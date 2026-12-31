import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {
  AlbumCatalogError,
  DEEZER_ALBUM_ENDPOINT,
  DEEZER_SEARCH_ENDPOINT,
  ITUNES_LOOKUP_ENDPOINT,
  ITUNES_SEARCH_ENDPOINT,
  createAlbumCatalog
} from '../album-catalog.mjs'
import {local} from '../local.mjs'
import {restore} from '../restore.mjs'
import worker from '../worker.mjs'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

const HEAVY = '1234567890'
const APPLE_URL = 'https://music.apple.com/us/album/heavy-metal/1234567890'
const ART_100 = 'https://is1-ssl.mzstatic.com/image/thumb/Music/100x100bb.jpg'
const ART_600 = 'https://is1-ssl.mzstatic.com/image/thumb/Music/600x600bb.jpg'
const DEEZER_ART = 'https://cdn-images.dzcdn.net/images/cover/fictional/500x500-000000-80-0-0.jpg'
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z7QAAAABJRU5ErkJggg==', 'base64')

function itunesAlbum(overrides = {}) {
  return {
    wrapperType: 'collection',
    collectionType: 'Album',
    artistId: 987654321,
    collectionId: Number(HEAVY),
    artistName: 'Cameron Winter',
    collectionName: 'Heavy Metal',
    releaseDate: '2025-03-07T08:00:00Z',
    trackCount: 2,
    artworkUrl100: ART_100,
    collectionViewUrl: APPLE_URL + '?uo=4',
    country: 'USA',
    primaryGenreName: 'Alternative',
    ...overrides
  }
}

function itunesLookup() {
  return {
    resultCount: 3,
    results: [
      itunesAlbum(),
      {wrapperType: 'track', collectionId: Number(HEAVY), trackId: 1, discNumber: 1, trackNumber: 1, trackName: 'Heavy Metal', trackTimeMillis: 246000},
      {wrapperType: 'track', collectionId: Number(HEAVY), trackId: 2, discNumber: 1, trackNumber: 2, trackName: 'Nausicaa', trackTimeMillis: 278000}
    ]
  }
}

function fallbackCatalog(fetchImpl, options = {}) {
  return createAlbumCatalog({
    fetchImpl,
    now: options.now ?? (() => 0),
    sleep: options.sleep ?? (async () => {}),
    maxAttempts: 1,
    itunesMinIntervalMs: 0,
    itunesTimeoutMs: 1000,
    deezerMinIntervalMs: 0,
    ...options
  })
}

test('META-02 secondary provider normalizes metadata, bounds calls and exposes no fake MusicBrainz IDs', async () => {
  const calls = []
  const pending = new Promise(() => {})
  const catalog = fallbackCatalog(async input => {
    const url = new URL(String(input))
    calls.push(url.href)
    if (url.hostname === 'musicbrainz.org') return pending
    if (url.href.startsWith(ITUNES_SEARCH_ENDPOINT)) return Response.json({results: [itunesAlbum()]})
    if (url.href.startsWith(ITUNES_LOOKUP_ENDPOINT)) return Response.json(itunesLookup())
    if (url.href === ART_600) return new Response(PNG, {headers: {'Content-Type': 'image/png'}})
    throw Error('Unexpected URL ' + url.href)
  })

  const fallback = await catalog.searchWithFallback({artist: 'Cameron Winter', title: 'Heavy Metal'}, {fallbackDelayMs: 10})
  assert.equal(fallback.provider, 'itunes')
  assert.equal(fallback.fallback, true)
  assert.equal(fallback.groups[0].title, 'Heavy Metal')
  assert.equal(fallback.groups[0].artist, 'Cameron Winter')
  assert.equal(fallback.groups[0].editions[0].id, 'itunes:' + HEAVY)
  assert.equal(fallback.groups[0].editions[0].provider, 'itunes')
  assert.equal(fallback.groups[0].editions[0].hasFrontArt, true)
  assert.equal(calls.some(url => url.includes('musicbrainz.org')), true, 'primary was attempted first')
  assert.equal(calls.some(url => url.startsWith(ITUNES_SEARCH_ENDPOINT)), true, 'fallback started while primary was slow')

  const details = await catalog.fallbackRelease('itunes:' + HEAVY)
  assert.equal(details.id, 'itunes:' + HEAVY)
  assert.deepEqual(details.tracks.map(track => track.title), ['Heavy Metal', 'Nausicaa'])
  assert.deepEqual(details.tracks.map(track => track.recordingId), ['', ''])
  assert.deepEqual(details.streaming, {spotify: '', appleMusic: APPLE_URL})
  const artwork = await catalog.fallbackArt('itunes:' + HEAVY)
  assert.equal(artwork.type, 'image/png')
  assert.deepEqual(Buffer.from(artwork.bytes), PNG)
  assert.equal(calls.includes('https://evil.example/100x100bb.jpg'), false)

  const beforeWarm = calls.length
  assert.deepEqual(await catalog.fallbackSearch({artist: 'Cameron Winter', title: 'Heavy Metal'}), fallback)
  assert.equal((await catalog.fallbackRelease('itunes:' + HEAVY)).tracks.length, 2)
  assert.equal((await catalog.fallbackArt('itunes:' + HEAVY)).bytes.length, PNG.length)
  assert.equal(calls.length, beforeWarm, 'successful fallback search, lookup and art cache independently')
})

test('META-02 secondary provider gate spaces distinct calls and caches expiry honestly', async () => {
  let time = 0
  const starts = []
  const catalog = fallbackCatalog(async input => {
    const url = new URL(String(input))
    if (url.hostname !== 'itunes.apple.com') throw Error('Unexpected provider')
    starts.push(time)
    return Response.json({results: [itunesAlbum()]})
  }, {
    now: () => time,
    sleep: async milliseconds => { time += milliseconds },
    itunesMinIntervalMs: 3000,
    itunesSearchTtlMs: 1000
  })
  await catalog.fallbackSearch({artist: 'Cameron Winter', title: 'Heavy Metal'})
  await catalog.fallbackSearch({artist: 'Dear Nora', title: 'Mountain Rock'})
  assert.deepEqual(starts, [0, 3000])
  time = 3001
  await catalog.fallbackSearch({artist: 'Cameron Winter', title: 'Heavy Metal'})
  assert.deepEqual(starts, [0, 3000, 6000], 'expired successful metadata refetches after the provider gate')
})

test('META-02 fallback enriches Apple artist albums and ranks standard Currents above variants', async () => {
  const calls = []
  const variant = itunesAlbum({
    artistId: 290242959,
    artistName: 'Tame Impala',
    collectionId: 1440875696,
    collectionName: 'Currents B-Sides & Remixes - EP',
    trackCount: 5,
    releaseDate: '2017-11-16T08:00:00Z'
  })
  const standard = itunesAlbum({
    artistId: 290242959,
    artistName: 'Tame Impala',
    collectionId: 1440838039,
    collectionName: 'Currents',
    trackCount: 13,
    releaseDate: '2015-07-17T07:00:00Z',
    collectionViewUrl: 'https://music.apple.com/us/album/currents/1440838039?uo=4'
  })
  const catalog = fallbackCatalog(async input => {
    const url = new URL(String(input))
    calls.push(url.href)
    if (url.href.startsWith(ITUNES_SEARCH_ENDPOINT)) {
      assert.equal(url.searchParams.get('term'), 'Tame Impala')
      assert.equal(url.searchParams.get('attribute'), 'artistTerm')
      return Response.json({results: [variant]})
    }
    if (url.href.startsWith(ITUNES_LOOKUP_ENDPOINT)) {
      assert.equal(url.searchParams.get('id'), '290242959')
      assert.equal(url.searchParams.get('entity'), 'album')
      assert.equal(url.searchParams.get('limit'), '200')
      return Response.json({results: [variant, standard]})
    }
    throw Error('Unexpected URL ' + url.href)
  })

  const result = await catalog.fallbackSearch({artist: 'Tame Impala', title: 'Currents'})
  assert.equal(result.provider, 'itunes')
  assert.equal(result.degraded, undefined)
  assert.equal(result.groups[0].title, 'Currents')
  assert.equal(result.groups[0].artist, 'Tame Impala')
  assert.equal(result.groups[0].trackCount, 13)
  assert.equal(result.groups[0].editions[0].id, 'itunes:1440838039')
  assert.equal(result.groups.some(group => group.title === 'Currents B-Sides & Remixes - EP'), true)
  assert.equal(calls.some(url => url.startsWith(ITUNES_LOOKUP_ENDPOINT)), true, 'artist discography lookup recovered the omitted studio album')

  const beforeWarm = calls.length
  const warm = await catalog.fallbackSearch({artist: 'Tame Impala', title: 'Currents'})
  assert.equal(warm.groups[0].editions[0].id, 'itunes:1440838039')
  assert.equal(calls.length, beforeWarm, 'the recovered studio album is cached as a complete result')
})

test('META-02 fallback does not long-cache variant-only matches when exact album lookup is unavailable', async () => {
  let time = 0
  let calls = 0
  const tribute = itunesAlbum({
    artistId: 999999,
    artistName: 'Tame Impala Tribute',
    collectionId: 1440875000,
    collectionName: 'Currents',
    trackCount: 13
  })
  const catalog = fallbackCatalog(async input => {
    const url = new URL(String(input))
    calls += 1
    if (url.href.startsWith(ITUNES_SEARCH_ENDPOINT)) {
      return Response.json({results: [
        itunesAlbum({
          artistId: 290242959,
          artistName: 'Tame Impala',
          collectionId: 1440875696,
          collectionName: 'Currents B-Sides & Remixes - EP',
          trackCount: 5
        }),
        tribute
      ]})
    }
    if (url.href.startsWith(DEEZER_SEARCH_ENDPOINT)) {
      return Response.json({data: []})
    }
    throw Error('Unexpected URL ' + url.href)
  }, {
    now: () => time,
    sleep: async milliseconds => { time += milliseconds },
    itunesSearchTtlMs: 60_000,
    degradedSearchTtlMs: 30
  })

  const first = await catalog.fallbackSearch({artist: 'Tame Impala', title: 'Currents'})
  assert.equal(first.provider, 'itunes')
  assert.equal(first.degraded, true)
  assert.equal(first.groups[0].artist, 'Tame Impala')
  assert.equal(first.groups[0].title, 'Currents B-Sides & Remixes - EP', 'the exact artist outranks a misleading tribute with an exact title')
  assert.equal(first.groups[1].artist, 'Tame Impala Tribute')
  const callsAfterFirst = calls
  time = 31
  const retried = await catalog.fallbackSearch({artist: 'Tame Impala', title: 'Currents'})
  assert.equal(retried.degraded, true)
  assert.ok(calls > callsAfterFirst, 'degraded variants expire promptly instead of being cached as complete metadata')
})

test('META-02 fallback chain uses Deezer when Apple has no relevant album and keeps metadata provider-neutral', async () => {
  const deezerArt = 'https://cdn-images.dzcdn.net/images/cover/fictional/500x500-000000-80-0-0.jpg'
  const calls = []
  const catalog = fallbackCatalog(async input => {
    const url = new URL(String(input))
    calls.push(url.href)
    if (url.href.startsWith(ITUNES_SEARCH_ENDPOINT)) {
      return Response.json({results: [itunesAlbum({collectionName: 'Unrelated Tribute', artistName: 'Other Singer', collectionId: 99})]})
    }
    if (url.href.startsWith(DEEZER_SEARCH_ENDPOINT)) {
      return Response.json({data: [{
        id: 639620481,
        title: 'Heavy Metal',
        artist: {name: 'Cameron Winter'},
        cover_big: deezerArt,
        nb_tracks: 10,
        record_type: 'album'
      }]})
    }
    if (url.href === DEEZER_ALBUM_ENDPOINT + '639620481') {
      return Response.json({
        id: 639620481,
        title: 'Heavy Metal',
        artist: {name: 'Cameron Winter'},
        release_date: '2024-11-15',
        cover_big: deezerArt,
        nb_tracks: 2,
        tracks: {data: [
          {title: 'Heavy Metal', duration: 246, disk_number: 1, track_position: 1},
          {title: 'Nausicaa', duration: 278, disk_number: 1, track_position: 2}
        ]}
      })
    }
    if (url.href === deezerArt) return new Response(PNG, {headers: {'Content-Type': 'image/png'}})
    throw Error('Unexpected URL ' + url.href)
  }, {deezerMinIntervalMs: 0})
  const result = await catalog.fallbackSearch({artist: 'Cameron Winter', title: 'Heavy Metal'})
  assert.equal(result.provider, 'deezer')
  assert.equal(result.groups[0].title, 'Heavy Metal')
  assert.equal(result.groups[0].artist, 'Cameron Winter')
  assert.equal(result.groups[0].editions[0].id, 'deezer:639620481')
  assert.equal(calls.some(url => url.startsWith(ITUNES_SEARCH_ENDPOINT)), true)
  assert.equal(calls.some(url => url.startsWith(DEEZER_SEARCH_ENDPOINT)), true)
  const details = await catalog.fallbackRelease('deezer:639620481')
  assert.equal(details.provider, 'deezer')
  assert.deepEqual(details.tracks.map(track => track.title), ['Heavy Metal', 'Nausicaa'])
  assert.deepEqual(details.tracks.map(track => track.recordingId), ['', ''])
  assert.deepEqual(details.streaming, {spotify: '', appleMusic: ''})
  assert.deepEqual(Buffer.from((await catalog.fallbackArt('deezer:639620481')).bytes), PNG)
})

test('META-02 fallback selections persist tracks, valid provider links and history through restore', async () => {
  const env = local(':memory:')
  const details = {
    id: 'itunes:' + HEAVY,
    provider: 'itunes',
    status: 'ready',
    title: 'Heavy Metal',
    artist: 'Cameron Winter',
    tracks: [
      {discNumber: 1, position: 1, number: '1', title: 'Heavy Metal', recordingId: '', lengthMs: 246000},
      {discNumber: 1, position: 2, number: '2', title: 'Nausicaa', recordingId: '', lengthMs: 278000}
    ],
    streaming: {spotify: '', appleMusic: APPLE_URL}
  }
  env.ALBUM_CATALOG = {
    async fallbackRelease(handle) {
      assert.equal(handle, 'itunes:' + HEAVY)
      return structuredClone(details)
    }
  }
  const post = (body, week = 1) => worker.fetch(new Request('https://club.test/api/pick', {
    method: 'POST',
    headers: {Authorization: 'Bearer A', 'X-Campaign': '1'},
    body: JSON.stringify({week, title: 'Heavy Metal', artist: 'Cameron Winter', ...body})
  }), env)
  assert.equal((await post({releaseId: 'itunes:bad'})).status, 400)
  const saved = await post({releaseId: 'itunes:' + HEAVY, note: 'Selective fictional fallback save.'})
  assert.equal(saved.status, 200)
  assert.equal((await saved.json()).metadataStatus, 'ready')
  const club = await (await worker.fetch(new Request('https://club.test/api/club', {
    headers: {Authorization: 'Bearer A', 'X-Campaign': '1'}
  }), env)).json()
  const stored = club.releaseDetails.find(item => item.week === 1)
  assert.equal(stored.releaseId, 'itunes:' + HEAVY)
  assert.deepEqual(stored.tracks, details.tracks)
  assert.deepEqual(stored.streaming.appleMusic, {url: APPLE_URL, source: 'manual'})
  assert.deepEqual(stored.streaming.spotify, {url: '', source: ''})
  const created = club.events.find(event => event.entityType === 'pick' && event.action === 'created')
  assert.equal(created.changes.some(change => change.field === 'releaseId' && change.to === 'itunes:' + HEAVY), true)
  assert.equal(created.changes.some(change => change.field === 'tracks' && change.count === 2), true)

  const noteEdit = await post({releaseId: 'itunes:' + HEAVY, note: 'Reload-safe fictional note.'})
  assert.equal(noteEdit.status, 200)
  const afterEdit = await (await worker.fetch(new Request('https://club.test/api/club', {
    headers: {Authorization: 'Bearer A', 'X-Campaign': '1'}
  }), env)).json()
  assert.deepEqual(afterEdit.releaseDetails.find(item => item.week === 1).tracks, details.tracks)
  assert.equal(afterEdit.releaseDetails.find(item => item.week === 1).streaming.appleMusic.url, APPLE_URL)

  const {membership, ...data} = afterEdit
  const snapshot = {...data, policies: membership?.map(({id, ...policy}) => policy), artwork: {}}
  const db = new DatabaseSync(':memory:')
  try {
    assert.doesNotThrow(() => restore(db, snapshot))
    const row = db.prepare('SELECT release_id,status,tracks,apple_music_url FROM release_details WHERE week=1').get()
    assert.equal(row.release_id, 'itunes:' + HEAVY)
    assert.equal(row.status, 'ready')
    assert.equal(JSON.parse(row.tracks).length, 2)
    assert.equal(row.apple_music_url, APPLE_URL)
  } finally {
    db.close()
  }
})

test('META-02 Deezer fallback selections export and restore provider-neutral metadata', async () => {
  const env = local(':memory:')
  const details = {
    id: 'deezer:639620481',
    provider: 'deezer',
    status: 'ready',
    title: 'Heavy Metal',
    artist: 'Cameron Winter',
    tracks: [
      {discNumber: 1, position: 1, number: '1', title: 'The Rolling Stones', recordingId: '', lengthMs: 198000},
      {discNumber: 1, position: 2, number: '2', title: 'Nausicaa (Love Will Be Revealed)', recordingId: '', lengthMs: 256000}
    ],
    streaming: {spotify: '', appleMusic: ''}
  }
  env.ALBUM_CATALOG = {
    async fallbackRelease(handle) {
      assert.equal(handle, 'deezer:639620481')
      return structuredClone(details)
    }
  }
  const saved = await worker.fetch(new Request('https://club.test/api/pick', {
    method: 'POST',
    headers: {Authorization: 'Bearer A', 'X-Campaign': '1'},
    body: JSON.stringify({week: 1, title: 'Heavy Metal', artist: 'Cameron Winter', releaseId: 'deezer:639620481'})
  }), env)
  assert.equal(saved.status, 200)
  assert.equal((await saved.json()).metadataStatus, 'ready')
  const club = await (await worker.fetch(new Request('https://club.test/api/club', {
    headers: {Authorization: 'Bearer A', 'X-Campaign': '1'}
  }), env)).json()
  const stored = club.releaseDetails.find(item => item.week === 1)
  assert.equal(stored.releaseId, 'deezer:639620481')
  assert.deepEqual(stored.tracks, details.tracks)
  assert.deepEqual(stored.streaming, {spotify: {url: '', source: ''}, appleMusic: {url: '', source: ''}})
  const created = club.events.find(event => event.entityType === 'pick' && event.action === 'created')
  assert.equal(created.changes.some(change => change.field === 'releaseId' && change.to === 'deezer:639620481'), true)

  const {membership, ...data} = club
  const snapshot = {...data, policies: membership?.map(({id, ...policy}) => policy), artwork: {}}
  const db = new DatabaseSync(':memory:')
  try {
    assert.doesNotThrow(() => restore(db, snapshot))
    const row = db.prepare('SELECT release_id,status,tracks,spotify_url,apple_music_url FROM release_details WHERE week=1').get()
    assert.equal(row.release_id, 'deezer:639620481')
    assert.equal(row.status, 'ready')
    assert.equal(JSON.parse(row.tracks).length, 2)
    assert.equal(row.spotify_url, '')
    assert.equal(row.apple_music_url, '')
  } finally {
    db.close()
  }
})

async function currentCampaign(app, label) {
  const today = new Date()
  const offset = (today.getUTCDay() + 6) % 7
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - offset - 7)).toISOString().slice(0, 10)
  const campaign = await app.call('A', 'campaigns', {name: label, start, weeks: 8, members: [1, 2]})
  app.setCampaign(campaign.id)
  return campaign
}

test('META-02 Bar and Simple use slow-primary fallback, warm cache, preview tracks and save safely',
  {skip: skipWithoutChrome}, async t => {
    const calls = []
    const manualArt = join(process.cwd(), 'docs/art/blue.jpg')
    let fallbackProvider = 'itunes'
    const makeCatalog = provider => fallbackCatalog(async input => {
      const url = new URL(String(input))
      calls.push(url.href)
      if (url.hostname === 'musicbrainz.org') return new Promise(() => {})
      if (url.href.startsWith(ITUNES_SEARCH_ENDPOINT)) {
        if (provider === 'deezer') return Response.json({results: []})
        if (url.searchParams.get('term') === 'Tame Impala') {
          return Response.json({results: [itunesAlbum({
            artistId: 290242959,
            artistName: 'Tame Impala',
            collectionId: 1440875696,
            collectionName: 'Currents B-Sides & Remixes - EP',
            trackCount: 5
          })]})
        }
        return Response.json({results: [itunesAlbum()]})
      }
      if (url.href.startsWith(ITUNES_LOOKUP_ENDPOINT)) return Response.json(itunesLookup())
      if (url.href.startsWith(DEEZER_SEARCH_ENDPOINT)) {
        if (provider !== 'deezer') return new Response('busy', {status: 503})
        return Response.json({data: [{
          id: 639620481,
          title: 'Heavy Metal',
          artist: {name: 'Cameron Winter'},
          cover_big: DEEZER_ART,
          nb_tracks: 2,
          record_type: 'album',
          release_date: '2025-03-07'
        }]})
      }
      if (url.href === DEEZER_ALBUM_ENDPOINT + '639620481') {
        return Response.json({
          id: 639620481,
          title: 'Heavy Metal',
          artist: {name: 'Cameron Winter'},
          cover_big: DEEZER_ART,
          nb_tracks: 2,
          record_type: 'album',
          release_date: '2025-03-07',
          tracks: {data: [
            {title: 'Heavy Metal', duration: 246, disk_number: 1, track_position: 1},
            {title: 'Nausicaa', duration: 278, disk_number: 1, track_position: 2}
          ]}
        })
      }
      if (url.href === ART_600) return new Response(PNG, {headers: {'Content-Type': 'image/png'}})
      if (url.href === DEEZER_ART) return new Response(PNG, {headers: {'Content-Type': 'image/png'}})
      throw Error('Unexpected URL ' + url.href)
    }, {
      // This fixture freezes time and leaves MusicBrainz pending. Allow the
      // second lookup to start and exercise its real cancellation deadline.
      minIntervalMs: 0,
      enrichmentTimeoutMs: 500
    })
    const app = await startAlbumClub()
    app.env.ALBUM_FALLBACK_DELAY_MS = '25'
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('DOM.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    await send('Page.addScriptToEvaluateOnNewDocument', {source: "localStorage.setItem('clubKey','B')"})

    for (const scenario of [
      {view: 'bar', width: 375, height: 812, save: true},
      {view: 'simple', width: 1280, height: 800, save: true}
    ]) {
      if (scenario.view === 'simple') {
        await evaluate("Object.keys(localStorage).filter(key => key.startsWith('albumClub.search.v3:')).forEach(key => localStorage.removeItem(key))")
      }
      await send('Emulation.setDeviceMetricsOverride', {
        width: scenario.width,
        height: scenario.height,
        deviceScaleFactor: 1,
        mobile: scenario.width < 500,
        screenWidth: scenario.width,
        screenHeight: scenario.height
      })
      fallbackProvider = scenario.view === 'bar' ? 'itunes' : 'deezer'
      app.env.ALBUM_CATALOG = makeCatalog(fallbackProvider)
      const campaign = await currentCampaign(app, 'Fallback ' + scenario.view + ' ' + scenario.width)
      app.setCampaign(campaign.id)
      await send('Page.navigate', {
        url: app.origin + (scenario.view === 'bar'
          ? '/?club=' + campaign.id + '&week=2'
          : '/simple?club=' + campaign.id + '&week=2')
      })
      if (scenario.view === 'bar') {
        await waitFor("document.querySelector('#add-album')", 'empty Bar')
        await evaluate("document.querySelector('#add-album').click()")
        await waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#album-search-button'))", 'Bar album form')
      } else {
        await waitFor("document.querySelector('#pick')?.textContent.includes('Add album')", 'empty Simple')
        await evaluate("document.querySelector('#pick').click()")
        await waitFor("document.querySelector('dialog[open] #album-search-button')", 'Simple album form')
      }
      await evaluate(`(() => {
        for (const [selector, value] of [['#album-artist-field', 'Cameron Winter'], ['#album-title-field', 'Heavy Metal']]) {
          const field = document.querySelector(selector)
          field.value = value
          field.dispatchEvent(new Event('input', {bubbles: true}))
        }
        document.querySelector('#album-search-button').click()
      })()`)
      await waitFor("document.querySelectorAll('.album-group').length === 1 && /free backup catalog/i.test(document.querySelector('#album-search-status')?.textContent || '')", scenario.view + ' fallback results')
      const callsAfterSearch = calls.filter(url => url.includes('itunes.apple.com')).length
      await waitFor("document.querySelector('.album-thumbnail')?.dataset.cover === 'ready'", scenario.view + ' progressive artwork')
      await send('Page.navigate', {url: app.origin + (scenario.view === 'bar'
        ? '/?club=' + campaign.id + '&week=2'
        : '/simple?club=' + campaign.id + '&week=2')})
      if (scenario.view === 'bar') {
        await waitFor("document.querySelector('#add-album')", 'reloaded empty Bar')
        await evaluate("document.querySelector('#add-album').click()")
        await waitFor("document.querySelector('#form-card')?.open", 'reloaded Bar form')
      } else {
        await waitFor("document.querySelector('#pick')?.textContent.includes('Add album')", 'reloaded empty Simple')
        await evaluate("document.querySelector('#pick').click()")
        await waitFor("document.querySelector('dialog[open] #album-search-button')", 'reloaded Simple form')
      }
      await evaluate(`(() => {
        for (const [selector, value] of [['#album-artist-field', 'Cameron Winter'], ['#album-title-field', 'Heavy Metal']]) {
          const field = document.querySelector(selector)
          field.value = value
          field.dispatchEvent(new Event('input', {bubbles: true}))
        }
        document.querySelector('#album-search-button').click()
      })()`)
      await waitFor("/saved catalog cache/i.test(document.querySelector('#album-search-status')?.textContent || '')", scenario.view + ' warm cache')
      assert.equal(calls.filter(url => url.includes('itunes.apple.com')).length, callsAfterSearch, 'reload uses bounded browser cache without provider calls')
      await evaluate("document.querySelector('.album-result').click()")
      await waitFor("document.querySelector('.album-preview-slot .release-preview:not([hidden])')?.dataset.state === 'ready' && document.querySelectorAll('.album-preview-slot .release-preview:not([hidden]) .track-title').length === 2", scenario.view + ' progressive tracks')
      const preview = await evaluate("document.querySelector('.album-preview-slot .release-preview:not([hidden])').innerText")
      assert.match(preview, /Heavy Metal/)
      assert.match(preview, /Nausicaa/)
      assert.match(preview, /Apple Music/)
      assert.match(await evaluate("document.querySelector('#album-search-status').textContent"), /tracklist and Apple Music link will be saved|preview artwork/i)
      if (!scenario.save) continue
      await evaluate(`(() => {
        const form = ${scenario.view === 'bar' ? "document.querySelector('#card-form')" : "document.querySelector('dialog[open] form')"}
        form.querySelector('[name=note]').value = 'Fallback album saved offline.'
        form.requestSubmit()
      })()`)
      await waitFor(scenario.view === 'bar'
        ? "!document.querySelector('#form-card')?.open && document.querySelector('#album-title')?.textContent === 'Heavy Metal'"
        : "!document.querySelector('dialog[open]') && document.querySelector('.sleeve h2')?.textContent === 'Heavy Metal'", 'fallback save')
      const saved = await app.call('B', 'club')
      const detail = saved.releaseDetails.find(item => item.week === 2)
      assert.equal(detail.releaseId, scenario.view === 'bar' ? 'itunes:' + HEAVY : 'deezer:639620481')
      assert.equal(detail.tracks.length, 2)
      assert.equal(detail.streaming.appleMusic.url, scenario.view === 'bar' ? APPLE_URL : '')
      assert.deepEqual(saved.covers, [], 'provider preview artwork is not copied into club storage')
      assert.ok(saved.events.some(event => event.entityType === 'pick' && event.action === 'created'))
      await send('Page.reload')
      await waitFor((scenario.view === 'bar'
        ? "document.querySelector('#album-title')?.textContent === 'Heavy Metal'"
        : "document.querySelector('.sleeve h2')?.textContent === 'Heavy Metal'") +
        " && document.querySelector('main')?.innerText.includes('Nausicaa')", 'fallback reload metadata')
      if (scenario.view === 'bar') {
        assert.equal(await evaluate("document.querySelector('#album-cover')?.src.endsWith('/club.jpg') && document.querySelector('#album-cover')?.alt === 'Club artwork for this record'"), true, 'restricted Apple promotional artwork is not displayed after saving')
        assert.equal(await evaluate("Boolean(document.querySelector('main [data-streaming-provider=\"appleMusic\"][href]'))"), true, 'the saved Apple Music destination remains linked')

        await evaluate("document.querySelector('#edit-album').click()")
        await waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#album-search-button'))", 'edit fallback album')
        const fileInput = await send('Runtime.evaluate', {expression: "document.querySelector('#card-form [name=art]')"})
        assert.ok(fileInput.result.objectId)
        await send('DOM.setFileInputFiles', {files: [manualArt], objectId: fileInput.result.objectId})
        await evaluate("document.querySelector('#card-form [name=art]').dispatchEvent(new Event('change', {bubbles: true}))")
        await evaluate("document.querySelector('#card-form').requestSubmit()")
        await waitFor("!document.querySelector('#form-card')?.open", 'manual cover over fallback')
        assert.deepEqual((await app.call('B', 'club')).covers, [2], 'an explicit upload takes precedence over fallback preview artwork')
        await send('Page.reload')
        await waitFor("document.querySelector('#album-cover')?.src.startsWith('blob:') && document.querySelector('#album-cover')?.alt === 'Album cover'", 'stored manual cover after reload')
        const stored = await fetch(app.origin + '/api/cover/2', {headers: {Authorization: 'Bearer B', 'X-Campaign': String(campaign.id)}})
        assert.equal(stored.status, 200)
        assert.equal(stored.headers.get('content-type'), 'image/jpeg')
        await stored.arrayBuffer()
      } else {
        await waitFor("document.querySelector('.sleeve img[data-week=\"2\"]')?.src.startsWith('blob:') && document.querySelector('.sleeve img[data-week=\"2\"]')?.alt === 'Album cover'", 'provider-safe fallback Simple preview artwork after reload')
        assert.deepEqual((await app.call('B', 'club')).covers, [], 'Simple displays saved provider-safe preview artwork without copying it')
      }
    }
  })

test('META-02 fallback does not persist degraded browser results', {skip: skipWithoutChrome}, async t => {
  const catalog = fallbackCatalog(async input => {
    const url = new URL(String(input))
    if (url.hostname === 'musicbrainz.org') return new Promise(() => {})
    if (url.href.startsWith(ITUNES_SEARCH_ENDPOINT)) {
      return Response.json({results: [itunesAlbum({
        artistId: 290242959,
        artistName: 'Tame Impala',
        collectionId: 1440875696,
        collectionName: 'Currents B-Sides & Remixes - EP',
        trackCount: 5
      })]})
    }
    if (url.href.startsWith(ITUNES_LOOKUP_ENDPOINT)) return Response.json({results: []})
    if (url.href.startsWith(DEEZER_SEARCH_ENDPOINT)) return new Response('busy', {status: 503})
    throw Error('Unexpected URL ' + url.href)
  })
  const app = await startAlbumClub()
  app.env.ALBUM_CATALOG = catalog
  app.env.ALBUM_FALLBACK_DELAY_MS = '25'
  let browser
  t.after(async () => {
    await browser?.close()
    await app.close()
  })
  browser = await launchChrome()
  const {send, evaluate, waitFor} = browser
  await send('Page.enable')
  await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
  await send('Page.addScriptToEvaluateOnNewDocument', {source: "localStorage.setItem('clubKey','B')"})
  const campaign = await currentCampaign(app, 'Degraded fallback cache')
  app.setCampaign(campaign.id)
  await send('Page.navigate', {url: app.origin + '/?club=' + campaign.id + '&week=2'})
  await waitFor("document.querySelector('#add-album')", 'degraded empty Bar')
  await evaluate("document.querySelector('#add-album').click()")
  await waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#album-search-button'))", 'degraded album form')
  await evaluate("document.querySelector('#album-artist-field').value = 'Tame Impala'")
  await evaluate("document.querySelector('#album-title-field').value = 'Currents'")
  await evaluate("document.querySelector('#album-search-button').click()")
  await waitFor("document.querySelectorAll('.album-group').length === 1 && /free backup catalog/i.test(document.querySelector('#album-search-status')?.textContent || '')", 'degraded variant-only result')
  assert.equal(await evaluate("document.querySelector('.album-result-title').textContent"), 'Currents B-Sides & Remixes - EP')
  assert.equal(await evaluate("[...Object.keys(localStorage)].filter(key => key.startsWith('albumClub.search.v3:')).some(key => JSON.parse(localStorage.getItem(key) || 'null')?.payload?.groups?.[0]?.title === 'Currents B-Sides & Remixes - EP')"), false, 'degraded variants are not saved to persistent browser search cache')
})
