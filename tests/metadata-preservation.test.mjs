import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {
  AlbumCatalogError,
  createAlbumCatalog,
  mergeReleaseMetadata,
  normalizeReleaseDetails
} from '../album-catalog.mjs'
import {local} from '../local.mjs'
import {restore} from '../restore.mjs'
import worker from '../worker.mjs'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

const IDS = {
  garden: '11111111-1111-4111-8111-111111111111',
  other: '22222222-2222-4222-8222-222222222222',
  group: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  recordOne: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  recordTwo: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
  recordThree: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3'
}
const SPOTIFY = 'https://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv'
const APPLE_AUTO = 'https://music.apple.com/us/album/signal-garden/123456789'
const APPLE_MANUAL = 'https://music.apple.com/us/album/signal-garden/777'

function fullDetails(id = IDS.garden) {
  return {
    id,
    releaseGroupId: IDS.group,
    status: 'ready',
    title: 'Signal Garden',
    artist: 'Tidal Octet',
    date: '2025-03-07',
    tracks: [
      {discNumber: 1, position: 1, number: '1', title: 'Opening Bell', recordingId: IDS.recordOne, lengthMs: 185000},
      {discNumber: 1, position: 2, number: '2', title: 'Neon Weather', recordingId: IDS.recordTwo, lengthMs: 219000},
      {discNumber: 2, position: 1, number: '1', title: 'After the Rain', recordingId: IDS.recordThree, lengthMs: 264000}
    ],
    streaming: {spotify: SPOTIFY, appleMusic: APPLE_AUTO}
  }
}

function rawProviderPayload({id = IDS.garden, recordingId = IDS.recordOne} = {}) {
  return {
    id,
    title: 'Signal Garden',
    date: '2025-03-07',
    'artist-credit': [{name: 'Tidal Octet', joinphrase: ''}],
    'release-group': {id: IDS.group, title: 'Signal Garden', 'primary-type': 'Album'},
    media: [{
      position: 1,
      tracks: [{position: 1, number: '1', title: 'Opening Bell', length: 185000, recording: {id: recordingId}}]
    }],
    relations: [
      {type: 'streaming', url: {resource: SPOTIFY}},
      {type: 'streaming', url: {resource: APPLE_AUTO}}
    ]
  }
}

function savedRow(details = fullDetails()) {
  return {
    release_id: details.id,
    status: 'ready',
    tracks: JSON.stringify(details.tracks),
    spotify_url: details.streaming.spotify,
    spotify_source: details.streaming.spotify ? 'musicbrainz' : '',
    apple_music_url: APPLE_MANUAL,
    apple_music_source: 'manual'
  }
}

function fakeCatalog(details = fullDetails()) {
  const catalog = {
    mode: 'ready',
    details,
    async search() {
      throw new AlbumCatalogError('MusicBrainz is busy. Your artist and album are still here. Try Search again, or save manually.', 'upstream')
    },
    async release() {
      if (catalog.mode === 'down') {
        throw new AlbumCatalogError('MusicBrainz is temporarily unavailable. Try again shortly.', 'upstream')
      }
      return structuredClone(catalog.details)
    },
    async art() { return null },
    async groupArt() { return null }
  }
  return catalog
}

test('META-02 metadata helper preserves same-edition data and rejects mismatched or unsupported IDs', () => {
  assert.throws(
    () => normalizeReleaseDetails(rawProviderPayload({recordingId: 't9_A'})),
    error => error instanceof AlbumCatalogError && /unsupported recording/i.test(error.message)
  )
  assert.throws(
    () => normalizeReleaseDetails(rawProviderPayload({id: IDS.other}), IDS.garden),
    error => error instanceof AlbumCatalogError && /different release/i.test(error.message)
  )

  const existing = savedRow()
  const merged = mergeReleaseMetadata(existing, {
    id: IDS.garden,
    status: 'ready',
    tracks: fullDetails().tracks.slice(0, 1),
    streaming: {spotify: '', appleMusic: ''}
  }, IDS.garden)
  assert.deepEqual(JSON.parse(merged.row.tracks), fullDetails().tracks, 'a shorter partial response keeps the complete saved tracklist')
  assert.equal(merged.row.spotify_url, SPOTIFY)
  assert.equal(merged.row.spotify_source, 'musicbrainz', 'a missing provider relation keeps the imported Spotify link')
  assert.equal(merged.row.apple_music_url, APPLE_MANUAL)
  assert.equal(merged.row.apple_music_source, 'manual', 'a manual override stays authoritative')
  assert.deepEqual(merged.automatic, {spotify: '', appleMusic: ''})

  const changedEdition = mergeReleaseMetadata(existing, {
    ...fullDetails(IDS.other),
    streaming: {spotify: '', appleMusic: ''}
  }, IDS.other)
  assert.equal(changedEdition.row.spotify_url, '', 'the old edition’s imported link is not reused')
  assert.equal(changedEdition.row.apple_music_url, APPLE_MANUAL, 'a saved manual override survives explicit edition changes')
  assert.equal(changedEdition.row.apple_music_source, 'manual')

  assert.throws(
    () => mergeReleaseMetadata(existing, {...fullDetails(IDS.other)}, IDS.garden),
    error => error instanceof AlbumCatalogError && /different release/i.test(error.message)
  )
  assert.throws(
    () => mergeReleaseMetadata(existing, {
      ...fullDetails(),
      tracks: [{...fullDetails().tracks[0], recordingId: 't9_A'}]
    }, IDS.garden),
    error => error instanceof AlbumCatalogError && /unsupported recording/i.test(error.message)
  )
})

test('META-02 catalog release rejects mismatched release and recording IDs before caching', async () => {
  let payload = rawProviderPayload({id: IDS.other})
  let calls = 0
  let time = 0
  const catalog = createAlbumCatalog({
    fetchImpl: async () => {
      calls += 1
      return Response.json(payload)
    },
    now: () => time,
    sleep: async milliseconds => { time += milliseconds }
  })
  await assert.rejects(
    () => catalog.release(IDS.garden),
    error => error instanceof AlbumCatalogError && error.code === 'upstream' && /different release/i.test(error.message)
  )
  payload = rawProviderPayload({recordingId: 't9_A'})
  await assert.rejects(
    () => catalog.release(IDS.garden),
    error => error instanceof AlbumCatalogError && error.code === 'upstream' && /unsupported recording/i.test(error.message)
  )
  payload = rawProviderPayload()
  const details = await catalog.release(IDS.garden)
  assert.equal(details.id, IDS.garden)
  assert.equal(details.tracks[0].recordingId, IDS.recordOne)
  assert.equal(calls, 3, 'rejected provider responses are never cached as valid release details')
})

test('META-02 pick saves preserve same-edition metadata and reject bad provider responses', async () => {
  const env = local(':memory:')
  const catalog = fakeCatalog()
  env.ALBUM_CATALOG = catalog
  const request = (key, path, body) => worker.fetch(new Request('https://club.test/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {Authorization: 'Bearer ' + key, 'X-Campaign': '1'},
    body: body === undefined ? undefined : JSON.stringify(body)
  }), env)
  const pick = body => request('A', 'pick', {
    week: 1,
    title: 'Signal Garden',
    artist: 'Tidal Octet',
    ...body
  })
  const detailsFor = async week => (await (await request('C', 'club')).json()).releaseDetails.find(item => item.week === week)

  let response = await pick({releaseId: IDS.garden, manualAppleMusic: APPLE_MANUAL, note: 'First save'})
  assert.equal(response.status, 200)
  assert.equal((await response.json()).metadataStatus, 'ready')
  let details = await detailsFor(1)
  assert.equal(details.tracks.length, 3)
  assert.deepEqual(details.streaming.spotify, {url: SPOTIFY, source: 'musicbrainz'})
  assert.deepEqual(details.streaming.appleMusic, {url: APPLE_MANUAL, source: 'manual'})

  catalog.details = {
    ...fullDetails(),
    tracks: fullDetails().tracks.slice(0, 1),
    streaming: {spotify: '', appleMusic: ''}
  }
  response = await pick({releaseId: IDS.garden, note: 'Note-only save after partial response'})
  assert.equal(response.status, 200)
  assert.equal((await response.json()).metadataStatus, 'ready')
  details = await detailsFor(1)
  assert.equal(details.releaseId, IDS.garden)
  assert.deepEqual(details.tracks, fullDetails().tracks)
  assert.deepEqual(details.streaming.spotify, {url: SPOTIFY, source: 'musicbrainz'})
  assert.deepEqual(details.streaming.appleMusic, {url: APPLE_MANUAL, source: 'manual'})

  catalog.details = fullDetails(IDS.other)
  response = await pick({releaseId: IDS.garden, note: 'Note-only save after mismatched response'})
  assert.equal(response.status, 200)
  details = await detailsFor(1)
  assert.equal(details.releaseId, IDS.garden)
  assert.deepEqual(details.tracks, fullDetails().tracks, 'mismatched response tracks never replace the saved edition')
  assert.deepEqual(details.streaming.spotify, {url: SPOTIFY, source: 'musicbrainz'})

  response = await request('A', 'pick', {
    week: 2,
    title: 'Signal Garden Other Pressing',
    artist: 'Tidal Octet',
    releaseId: IDS.garden,
    note: 'Mismatched first import'
  })
  assert.equal(response.status, 200)
  assert.equal((await response.json()).metadataStatus, 'unavailable')
  details = await detailsFor(2)
  assert.equal(details.releaseId, IDS.garden)
  assert.equal(details.status, 'unavailable')
  assert.deepEqual(details.tracks, [], 'a mismatched first import cannot save another edition as ready')

  const invalid = fullDetails(IDS.other)
  invalid.tracks = [{...invalid.tracks[0], recordingId: 't9_A'}]
  catalog.details = invalid
  response = await request('A', 'pick', {
    week: 3,
    title: 'Unsupported Recording',
    artist: 'Tidal Octet',
    releaseId: IDS.other,
    note: 'Invalid recording ID'
  })
  assert.equal(response.status, 200)
  assert.equal((await response.json()).metadataStatus, 'unavailable')
  details = await detailsFor(3)
  assert.equal(details.status, 'unavailable')
  assert.deepEqual(details.tracks, [], 'unsupported recording IDs are never persisted as ready tracks')

  const club = await (await request('A', 'club')).json()
  assert.equal(JSON.stringify(club.releaseDetails).includes('t9_A'), false)
  const {membership, ...data} = club
  const snapshot = {
    ...data,
    policies: membership?.map(({id, ...policy}) => policy),
    artwork: {}
  }
  const db = new DatabaseSync(':memory:')
  try {
    assert.doesNotThrow(() => restore(db, snapshot), 'every saved provider degradation remains archive-restorable')
    const stored = db.prepare('SELECT week,release_id,status,tracks FROM release_details ORDER BY week').all()
    assert.deepEqual(stored.map(row => [row.week, row.release_id, row.status, JSON.parse(row.tracks).length]), [
      [1, IDS.garden, 'ready', 3],
      [2, IDS.garden, 'unavailable', 0],
      [3, IDS.other, 'unavailable', 0]
    ])
  } finally {
    db.close()
  }
})

test('META-02 failed search on an existing album preserves the saved edition and manual links',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    const catalog = fakeCatalog()
    app.env.ALBUM_CATALOG = catalog
    const initial = await app.call('A', 'pick', {
      week: 1,
      title: 'Signal Garden',
      artist: 'Tidal Octet',
      releaseId: IDS.garden,
      manualAppleMusic: APPLE_MANUAL,
      note: 'Initial fictional note.'
    })
    assert.equal(initial.metadataStatus, 'ready')
    catalog.mode = 'down'

    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    await send('Page.addScriptToEvaluateOnNewDocument', {source: "localStorage.setItem('clubKey','A')"})
    await send('Page.navigate', {url: app.origin + '/?club=1&week=1'})
    await waitFor("document.querySelector('#edit-album') && document.querySelector('#album-title')?.textContent === 'Signal Garden'", 'seeded album')
    await evaluate("document.querySelector('#edit-album').click()")
    await waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#album-search-button'))", 'edit album form')
    assert.equal(await evaluate("document.querySelector('#manualAppleMusic').value"), APPLE_MANUAL)
    await evaluate(`(() => {
      const note = document.querySelector('#album-note-field')
      note.value = 'Note-only fictional edit.'
      note.dispatchEvent(new Event('input', {bubbles: true}))
      document.querySelector('#album-search-button').click()
    })()`)
    await waitFor("document.querySelector('#album-search-button')?.textContent === 'Search' && /MusicBrainz is busy|Try Search again|manually/i.test(document.querySelector('#album-search-status')?.textContent || '')", 'failed search')
    assert.deepEqual(await evaluate("[document.querySelector('#album-title-field').value,document.querySelector('#album-artist-field').value,document.querySelector('#manualAppleMusic').value]"), [
      'Signal Garden',
      'Tidal Octet',
      APPLE_MANUAL
    ])
    await evaluate("document.querySelector('#card-form').requestSubmit()")
    await waitFor("!document.querySelector('#form-card')?.open && document.querySelector('#album-title')?.textContent === 'Signal Garden'", 'note-only save')
    let saved = await app.call('A', 'club')
    let details = saved.releaseDetails.find(item => item.week === 1)
    assert.equal(saved.picks.find(item => item.week === 1).note, 'Note-only fictional edit.')
    assert.equal(details.releaseId, IDS.garden)
    assert.equal(details.status, 'ready')
    assert.deepEqual(details.tracks, fullDetails().tracks)
    assert.deepEqual(details.streaming.spotify, {url: SPOTIFY, source: 'musicbrainz'})
    assert.deepEqual(details.streaming.appleMusic, {url: APPLE_MANUAL, source: 'manual'})

    await evaluate("document.querySelector('#edit-album').click()")
    await waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#album-title-field'))", 'second edit album form')
    await evaluate(`(() => {
      const title = document.querySelector('#album-title-field')
      title.value = 'Signal Garden Manual'
      title.dispatchEvent(new Event('input', {bubbles: true}))
      document.querySelector('#album-search-button').click()
    })()`)
    await waitFor("document.querySelector('#album-search-button')?.textContent === 'Search' && /MusicBrainz is busy|Try Search again|manually/i.test(document.querySelector('#album-search-status')?.textContent || '')", 'failed replacement search')
    await evaluate("document.querySelector('#card-form').requestSubmit()")
    await waitFor("!document.querySelector('#form-card')?.open && document.querySelector('#album-title')?.textContent === 'Signal Garden Manual'", 'manual mismatch save')
    saved = await app.call('A', 'club')
    details = saved.releaseDetails.find(item => item.week === 1)
    assert.equal(details.releaseId, '', 'a changed album clears the stale automatic edition')
    assert.equal(details.status, 'manual')
    assert.deepEqual(details.tracks, [])
    assert.deepEqual(details.streaming.spotify, {url: '', source: ''})
    assert.deepEqual(details.streaming.appleMusic, {url: APPLE_MANUAL, source: 'manual'}, 'manual fields survive stale automatic clearing')
  })
