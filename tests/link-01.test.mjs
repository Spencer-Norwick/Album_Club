import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {
  AlbumCatalogError,
  MUSICBRAINZ_RELEASE_GROUP_ENDPOINT,
  MUSICBRAINZ_RELEASE_ENDPOINT,
  createAlbumCatalog,
  normalizeReleaseDetails,
  normalizeStreamingUrl,
  parseStreamingUrl
} from '../album-catalog.mjs'
import {local} from '../local.mjs'
import worker from '../worker.mjs'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

const IDS = {
  garden: '11111111-1111-4111-8111-111111111111',
  moons: '22222222-2222-4222-8222-222222222222',
  fields: '33333333-3333-4333-8333-333333333333',
  groupGarden: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  groupMoons: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
  groupFields: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3'
}

const SPOTIFY = 'https://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv'
const APPLE = 'https://music.apple.com/us/album/signal-garden/123456789'

function releaseFixture(kind = 'auto') {
  if (kind === 'moons') {
    return {
      id: IDS.moons,
      releaseGroupId: IDS.groupMoons,
      status: 'ready',
      title: 'Paper Moons',
      artist: 'Lantern Trio',
      date: '2024-06-14',
      tracks: [
        {discNumber: 1, position: 1, number: '1', title: 'Paper Moons', recordingId: '', lengthMs: 201000},
        {discNumber: 1, position: 2, number: '2', title: 'Slow Orbit', recordingId: '', lengthMs: 248000}
      ],
      streaming: {spotify: SPOTIFY, appleMusic: ''}
    }
  }
  if (kind === 'fields') {
    return {
      id: IDS.fields,
      releaseGroupId: IDS.groupFields,
      status: 'ready',
      title: 'Quiet Fields',
      artist: 'Juniper Line',
      date: '2023-09-08',
      tracks: [
        {discNumber: 1, position: 1, number: '1', title: 'Quiet Fields', recordingId: '', lengthMs: 173000},
        {discNumber: 1, position: 2, number: '2', title: 'Low Horizon', recordingId: '', lengthMs: 226000}
      ],
      streaming: {spotify: '', appleMusic: ''}
    }
  }
  return {
    id: IDS.garden,
    releaseGroupId: IDS.groupGarden,
    status: 'ready',
    title: 'Signal Garden',
    artist: 'Tidal Octet',
    date: '2025-03-07',
    tracks: [
      {discNumber: 1, position: 1, number: '1', title: 'Opening Bell', recordingId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', lengthMs: 185000},
      {discNumber: 1, position: 2, number: '2', title: 'Neon Weather', recordingId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', lengthMs: 219000},
      {discNumber: 2, position: 1, number: '1', title: 'After the Rain', recordingId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3', lengthMs: 264000}
    ],
    streaming: {spotify: SPOTIFY, appleMusic: APPLE}
  }
}

function summary(details) {
  return {
    id: details.id,
    releaseGroupId: details.releaseGroupId,
    releaseGroupTitle: details.title,
    title: details.title,
    artist: details.artist,
    date: details.date,
    year: details.date.slice(0, 4),
    country: 'GB',
    status: 'Official',
    disambiguation: 'Fictional LINK-01 edition',
    primaryType: 'Album',
    secondaryTypes: [],
    formats: ['Digital Media'],
    trackCount: details.tracks.length,
    label: 'Fixture Records',
    catalogNumber: 'LINK-01',
    hasFrontArt: false
  }
}

function fakeCatalog(kinds = ['auto'], {delayed = new Map()} = {}) {
  const map = new Map(kinds.map(kind => {
    const details = releaseFixture(kind)
    return [details.id, details]
  }))
  const calls = []
  const editions = [...map.values()].map(summary)
  return {
    calls,
    editions,
    async search() {
      const groups = editions.map(edition => ({
        key: edition.releaseGroupId,
        releaseGroupId: edition.releaseGroupId,
        title: edition.title,
        artist: edition.artist,
        year: edition.year,
        primaryType: 'Album',
        trackCount: edition.trackCount,
        editions: [edition]
      }))
      return {releases: editions, groups, query: 'fictional'}
    },
    async release(id) {
      calls.push(id)
      if (delayed.has(id)) return delayed.get(id)()
      if (!map.has(id)) throw new AlbumCatalogError('Release unavailable.', 'upstream')
      return structuredClone(map.get(id))
    },
    async art() { return null },
    async groupArt() { return null }
  }
}

test('LINK-01 catalog imports ordered multi-disc tracks and provider relationships with validation and caching', async () => {
  const releaseId = IDS.garden
  const groupId = IDS.groupGarden
  const recordOne = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'
  const recordTwo = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'
  const payload = {
    id: releaseId,
    title: 'Signal Garden',
    date: '2025-03-07',
    'artist-credit': [{name: 'Tidal Octet', joinphrase: ''}],
    'release-group': {id: groupId},
    relations: [{type: 'streaming', url: {resource: 'https://open.spotify.com/intl-es/album/AbCdEfGhIjKlMnOpQrStUv?si=fixture'}}],
    media: [
      {position: 1, tracks: [
        {position: 1, number: '1', title: 'Opening Bell', length: 185000, recording: {id: recordOne}},
        {position: 2, number: '2', title: 'Neon Weather', length: 219000, recording: {id: recordTwo}}
      ]},
      {position: 2, tracks: [
        {position: 1, number: '1', title: 'After the Rain', length: 264000, recording: {id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3'}}
      ]}
    ]
  }
  const clock = {now: 0}
  const sleeps = []
  const calls = []
  const catalog = createAlbumCatalog({
    fetchImpl: async input => {
      const url = new URL(String(input))
      calls.push(url)
      if (url.pathname.includes('/release-group/')) {
        return Response.json({relations: [{type: 'streaming', url: {resource: APPLE + '?i=42'}}]})
      }
      return Response.json(payload)
    },
    now: () => clock.now,
    sleep: async milliseconds => { sleeps.push(milliseconds); clock.now += milliseconds }
  })
  const first = await catalog.release(releaseId.toUpperCase())
  assert.equal(first.id, releaseId)
  assert.equal(first.status, 'ready')
  assert.deepEqual(first.tracks.map(track => [track.discNumber, track.position, track.number, track.title]), [
    [1, 1, '1', 'Opening Bell'],
    [1, 2, '2', 'Neon Weather'],
    [2, 1, '1', 'After the Rain']
  ])
  assert.equal(first.streaming.spotify, SPOTIFY)
  assert.equal(first.streaming.appleMusic, APPLE)
  assert.equal(calls[0].origin + calls[0].pathname, MUSICBRAINZ_RELEASE_ENDPOINT + releaseId)
  assert.match(calls[0].searchParams.get('inc'), /recordings.*url-rels.*release-groups/)
  assert.equal(calls[1].origin + calls[1].pathname, MUSICBRAINZ_RELEASE_GROUP_ENDPOINT + groupId)
  assert.deepEqual(sleeps, [1200])
  const count = calls.length
  assert.deepEqual(await catalog.release(releaseId), first)
  assert.equal(calls.length, count, 'settled release metadata is cached')

  const normalized = normalizeReleaseDetails(payload)
  assert.equal(normalized.tracks.length, 3)
  assert.equal(parseStreamingUrl('https://open.spotify.com/track/AbCdEfGhIjKlMnOpQrStUv', 'spotify'), '')
  assert.equal(parseStreamingUrl('https://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv?si=abc', 'spotify'), SPOTIFY)
  assert.equal(parseStreamingUrl('https://music.apple.com/gb/album/paper-moons/123456?i=9', 'appleMusic'), 'https://music.apple.com/gb/album/paper-moons/123456')
  for (const bad of [
    'http://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv',
    'https://open.spotify.com.evil.test/album/AbCdEfGhIjKlMnOpQrStUv',
    'https://user@open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv',
    'https://music.apple.com/us/playlist/demo/12345',
    'https://example.org/album/12345'
  ]) assert.equal(parseStreamingUrl(bad, bad.includes('music.apple') ? 'appleMusic' : 'spotify'), '')
  assert.throws(() => normalizeStreamingUrl('https://example.org/album/1', 'spotify'), /Spotify link must be/)
  assert.throws(() => normalizeStreamingUrl('https://example.org/album/1', 'appleMusic'), /Apple Music link must be/)

  let attempts = 0
  const waits = []
  const flaky = createAlbumCatalog({
    fetchImpl: async input => {
      const url = new URL(String(input))
      if (url.pathname.includes('/release-group/')) return Response.json({relations: []})
      attempts += 1
      return attempts < 3 ? new Response('busy', {status: 503}) : Response.json(payload)
    },
    now: () => clock.now,
    sleep: async milliseconds => { waits.push(milliseconds); clock.now += milliseconds }
  })
  assert.equal((await flaky.release(releaseId)).tracks.length, 3)
  assert.equal(attempts, 3, 'release metadata recovers from two bounded busy responses')
  assert.ok(waits.length >= 2)
})

test('LINK-01 favorite labels name a disc only when tracks span multiple populated media', () => {
  const context = {}
  runInNewContext(readFileSync('public/release-display.js', 'utf8'), context)
  const sparse = [{discNumber: 2, position: 3, number: 'A3', title: 'Nude'}]
  assert.equal(context.AlbumRelease.trackLabel(sparse[0], sparse), 'A3. Nude')
  const multi = [
    {discNumber: 1, position: 1, number: '1', title: 'Opening Bell'},
    {discNumber: 2, position: 3, number: 'A3', title: 'Nude'}
  ]
  assert.equal(context.AlbumRelease.trackLabel(multi[1], multi), 'Disc 2 · A3. Nude')
})

test('LINK-01 API validates links, imports tracks without blocking saves, and preserves favorites and legacy data', async () => {
  const env = local()
  let catalog = fakeCatalog(['auto', 'moons', 'fields'])
  env.ALBUM_CATALOG = catalog
  const request = (key, path = 'club', body, campaign = 1) => worker.fetch(new Request('https://club.test/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {Authorization: 'Bearer ' + key, 'X-Campaign': String(campaign)},
    body: body === undefined ? undefined : JSON.stringify(body)
  }), env)
  const pick = (key, data) => request(key, 'pick', {week: 1, artist: 'Tidal Octet', title: 'Signal Garden', ...data})

  assert.equal((await request('wrong', 'album-release/' + IDS.garden)).status, 401)
  assert.equal((await request('A', 'album-release/not-a-release')).status, 400)
  const lookup = await request('A', 'album-release/' + IDS.garden)
  assert.equal(lookup.status, 200)
  const lookedUp = await lookup.json()
  assert.equal(lookedUp.tracks.length, 3)
  assert.equal(lookedUp.streaming.spotify, SPOTIFY)
  assert.equal(lookedUp.streaming.appleMusic, APPLE)

  assert.equal((await request('C', 'pick', {week: 1, title: 'Nope', artist: 'Nope'})).status, 403)
  assert.equal((await pick('A', {releaseId: '../'})).status, 400)
  assert.equal((await pick('A', {releaseId: IDS.garden, manualSpotify: 'http://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv'})).status, 400)
  assert.equal((await pick('A', {releaseId: IDS.garden, manualAppleMusic: 'https://music.apple.com/us/playlist/demo/123'})).status, 400)
  const manualApple = 'https://music.apple.com/us/album/signal-garden/999?i=7'
  const saved = await pick('A', {releaseId: IDS.garden, manualAppleMusic: manualApple, note: 'Imported release'})
  assert.equal(saved.status, 200)
  assert.equal((await saved.json()).metadataStatus, 'ready')
  let data = await (await request('C')).json()
  let details = data.releaseDetails.find(item => item.week === 1)
  assert.equal(details.status, 'ready')
  assert.equal(details.releaseId, IDS.garden)
  assert.deepEqual(details.tracks.map(track => track.title), ['Opening Bell', 'Neon Weather', 'After the Rain'])
  assert.deepEqual(details.streaming.spotify, {url: SPOTIFY, source: 'musicbrainz'})
  assert.deepEqual(details.streaming.appleMusic, {url: 'https://music.apple.com/us/album/signal-garden/999', source: 'manual'})
  assert.deepEqual(Object.keys(data.picks[0]).toSorted(), ['artist', 'link', 'note', 'owner', 'title', 'updated', 'week'])

  for (const manualSpotify of ['javascript:alert(1)', 'https://open.spotify.com/track/AbCdEfGhIjKlMnOpQrStUv', 'https://open.spotify.com.evil.test/album/AbCdEfGhIjKlMnOpQrStUv']) {
    assert.equal((await pick('A', {releaseId: IDS.garden, manualSpotify})).status, 400)
  }
  details = (await (await request('C')).json()).releaseDetails.find(item => item.week === 1)
  assert.equal(details.streaming.spotify.url, SPOTIFY)
  assert.equal(details.streaming.spotify.source, 'musicbrainz')

  assert.equal((await request('B', 'review', {week: 1, reaction: 'The closer stayed with me.', track: 'Disc 2 · 1. After the Rain'})).status, 200)
  assert.equal((await request('C', 'review', {week: 1, reaction: 'I kept humming this one.', track: 'A favorite not on the tracklist'})).status, 200)
  assert.equal((await request('B', 'review', {week: 1, reaction: 'Edited favorite.', track: 'Free-text favorite'})).status, 200)
  data = await (await request('C')).json()
  assert.deepEqual(data.reviews.map(row => [row.member, row.track]), [[1, 'Free-text favorite'], [2, 'A favorite not on the tracklist']])
  assert.equal((await pick('A', {title: 'Late edit'})).status, 409, 'album links lock after the first reaction')

  const partial = await request('B', 'pick', {week: 2, title: 'Paper Moons', artist: 'Lantern Trio', releaseId: IDS.moons})
  assert.equal(partial.status, 200)
  data = await (await request('C')).json()
  details = data.releaseDetails.find(item => item.week === 2)
  assert.equal(details.streaming.spotify.source, 'musicbrainz')
  assert.deepEqual(details.streaming.appleMusic, {url: '', source: ''})
  const weekTwoPick = structuredClone(data.picks.find(item => item.week === 2))
  assert.equal((await request('B', 'review', {week: 2, reaction: 'A missing link should not block this.', track: 'Paper Moons'})).status, 200)
  const weekTwoReview = structuredClone((await (await request('C')).json()).reviews.find(item => item.week === 2 && item.member === 1))
  const outsider = await (await request('A', 'keys', {name: 'Outside LINK Member'})).json()
  assert.equal((await request(outsider.key, 'streaming-link', {week: 2, provider: 'appleMusic', url: 'https://music.apple.com/gb/album/paper-moons/999'})).status, 403)
  assert.equal((await request('C', 'streaming-link', {week: 9, provider: 'appleMusic', url: 'https://music.apple.com/gb/album/paper-moons/999'})).status, 409)
  for (const bad of [
    {week: 2, provider: 'bandcamp', url: 'https://example.org/album/1'},
    {week: 2, provider: 'appleMusic', url: ''},
    {week: 2, provider: 'appleMusic', url: 'https://music.apple.com/gb/playlist/demo/999'}
  ]) assert.equal((await request('C', 'streaming-link', bad)).status, 400)
  const added = await request('C', 'streaming-link', {
    week: 2, provider: 'appleMusic', url: 'https://music.apple.com/gb/album/paper-moons/555?si=member'
  })
  assert.equal(added.status, 200)
  assert.deepEqual(await added.json(), {
    saved: true, week: 2, provider: 'appleMusic', url: 'https://music.apple.com/gb/album/paper-moons/555'
  })
  data = await (await request('C')).json()
  details = data.releaseDetails.find(item => item.week === 2)
  assert.equal(details.streaming.spotify.source, 'musicbrainz')
  assert.deepEqual(details.streaming.appleMusic, {url: 'https://music.apple.com/gb/album/paper-moons/555', source: 'manual'})
  assert.deepEqual(data.picks.find(item => item.week === 2), weekTwoPick, 'adding a link never unlocks or edits the pick')
  assert.deepEqual(data.reviews.find(item => item.week === 2 && item.member === 1), weekTwoReview, 'adding a link never edits a reaction')
  assert.equal((await request('B', 'streaming-link', {week: 2, provider: 'appleMusic', url: 'https://music.apple.com/gb/album/paper-moons/777'})).status, 409)
  assert.equal((await request('C', 'streaming-link', {week: 2, provider: 'spotify', url: 'https://open.spotify.com/album/DifferentAlbum12345678'})).status, 409)
  data = await (await request('A')).json()
  details = data.releaseDetails.find(item => item.week === 2)
  assert.equal(details.streaming.spotify.url, SPOTIFY, 'an auto-supplied provider link is never overwritten')
  assert.equal(details.streaming.appleMusic.url, 'https://music.apple.com/gb/album/paper-moons/555', 'the first supplied manual link is kept')

  const manual = await request('B', 'pick', {week: 5, title: 'Hand Entered', artist: 'Manual Band'})
  assert.equal(manual.status, 200)
  assert.equal((await manual.json()).metadataStatus, 'none')
  assert.equal((await request('B', 'pick', {
    week: 5, title: 'Hand Entered', artist: 'Manual Band', releaseId: '',
    manualSpotify: 'https://open.spotify.com/intl-gb/album/ManualAlbumId1234567890?si=1',
    manualAppleMusic: 'https://music.apple.com/us/album/hand-entered/777'
  })).status, 200)
  data = await (await request('C')).json()
  details = data.releaseDetails.find(item => item.week === 5)
  assert.equal(details.status, 'manual')
  assert.equal(details.streaming.spotify.url, 'https://open.spotify.com/album/ManualAlbumId1234567890')
  assert.equal(details.streaming.spotify.source, 'manual')
  assert.equal((await request('B', 'pick', {week: 5, title: 'Hand Entered', artist: 'Manual Band', note: 'Old client update'})).status, 200)
  data = await (await request('C')).json()
  assert.equal(data.releaseDetails.find(item => item.week === 5).streaming.appleMusic.url, 'https://music.apple.com/us/album/hand-entered/777', 'legacy updates preserve links')
  assert.equal((await request('B', 'pick', {week: 5, title: 'Hand Entered', artist: 'Manual Band', releaseId: '', manualSpotify: '', manualAppleMusic: ''})).status, 200)
  data = await (await request('C')).json()
  assert.deepEqual(data.releaseDetails.find(item => item.week === 5).streaming, {
    spotify: {url: '', source: ''}, appleMusic: {url: '', source: ''}
  })

  const downCatalog = {async release() { throw new AlbumCatalogError('MusicBrainz is busy', 'upstream') }}
  env.ALBUM_CATALOG = downCatalog
  const unavailable = await request('C', 'pick', {week: 3, title: 'Signal Garden', artist: 'Tidal Octet', releaseId: IDS.garden})
  assert.equal(unavailable.status, 200)
  assert.deepEqual(await unavailable.json(), {saved: true, metadataStatus: 'unavailable', metadataUnavailable: true})
  data = await (await request('A')).json()
  details = data.releaseDetails.find(item => item.week === 3)
  assert.equal(details.status, 'unavailable')
  assert.deepEqual(details.tracks, [])
  assert.equal((await request('C', 'review', {week: 3, reaction: 'Saved even while MusicBrainz was down.', track: 'Free text still works'})).status, 200)
  assert.equal((await request('A', 'album-release/' + IDS.garden)).status, 502)

  env.ALBUM_CATALOG = catalog = fakeCatalog(['auto', 'moons'])
  assert.equal((await request('A', 'pick', {week: 4, title: 'Signal Garden', artist: 'Tidal Octet', releaseId: IDS.garden})).status, 200)
  assert.equal((await request('A', 'pick', {week: 4, title: 'Paper Moons', artist: 'Lantern Trio', releaseId: IDS.moons})).status, 200)
  env.ALBUM_CATALOG = downCatalog
  assert.equal((await request('A', 'pick', {week: 4, title: 'Signal Garden', artist: 'Tidal Octet', releaseId: IDS.garden})).status, 200)
  data = await (await request('C')).json()
  details = data.releaseDetails.find(item => item.week === 4)
  assert.equal(details.releaseId, IDS.garden)
  assert.equal(details.status, 'unavailable')
  assert.deepEqual(details.tracks, [], 'a stale selection cannot retain older edition tracks')
  assert.equal(details.streaming.spotify.url, '')
  assert.equal(details.streaming.appleMusic.url, '')
})

async function setViewport(browser, width, height) {
  if (width <= 820) await browser.resize(width, height, 1, width, height)
  else await browser.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false, screenWidth: width, screenHeight: height
  })
}

async function currentCampaign(app, label) {
  const today = new Date()
  const mondayOffset = (today.getUTCDay() + 6) % 7
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - mondayOffset - 7))
    .toISOString().slice(0, 10)
  const campaign = await app.call('A', 'campaigns', {name: label, start, weeks: 8, members: [1, 2]})
  app.setCampaign(campaign.id)
  return campaign
}

async function openEmptyView(browser, app, {view, width, height, campaign}) {
  await setViewport(browser, width, height)
  await browser.send('Page.navigate', {url: app.origin + (view === 'bar' ? '/prototype.html' : '/simple') + '?club=' + campaign.id})
  if (view === 'bar') {
    await browser.waitFor("document.querySelector('#add-album') && document.querySelector('.greeting')?.textContent.includes('Listener B')", 'empty Bar as selector')
    await browser.evaluate("document.querySelector('#add-album').click()")
    await browser.waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#album-search-button'))", 'Bar album form')
  } else {
    await browser.waitFor("document.querySelector('#pick')?.textContent.includes('Add album')", 'empty Simple as selector')
    await browser.evaluate("document.querySelector('#pick').click()")
    await browser.waitFor("document.querySelector('dialog[open] #album-search-button')", 'Simple album form')
  }
}

async function formEvaluate(browser, view, code) {
  return browser.evaluate(`(() => {
    const root = ${view === 'bar' ? "document.querySelector('#form-card')" : "document.querySelector('dialog[open]')"}
    ${code}
  })()`)
}

async function submitForm(browser, view) {
  if (view === 'bar') await browser.evaluate("document.querySelector('#card-form').requestSubmit()")
  else await browser.evaluate("document.querySelector('dialog[open] form').requestSubmit()")
}

async function waitForSaved(browser, title) {
  await browser.waitFor(`!document.querySelector('dialog[open]') && (document.querySelector('#album-title')?.textContent === ${JSON.stringify(title)} || document.querySelector('.sleeve h2')?.textContent === ${JSON.stringify(title)})`, 'album save')
}

async function capture(browser, name) {
  const dir = process.env.ALBUM_LINK_SCREENSHOT_DIR
  if (!dir) return
  await browser.wait(120)
  mkdirSync(dir, {recursive: true})
  const shot = await browser.send('Page.captureScreenshot', {format: 'png'})
  writeFileSync(join(dir, name + '.png'), Buffer.from(shot.data, 'base64'))
}

test('LINK-01 Bar and Simple exercise edition import, favorites, streaming links and manual fallback at 375 and 1280 px',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    const {identifier: keyScript} = await send('Page.addScriptToEvaluateOnNewDocument', {source: "localStorage.setItem('clubKey','B')"})
    let keyScriptRemoved = false
    const scenarios = [
      {view: 'bar', width: 375, height: 812, kind: 'auto', memberAdds: {}},
      {view: 'simple', width: 375, height: 812, kind: 'moons', memberAdds: {appleMusic: 'https://music.apple.com/gb/album/paper-moons/555'}},
      {view: 'bar', width: 1280, height: 800, kind: 'fields', memberAdds: {spotify: 'https://open.spotify.com/album/ManualFieldsAlbum12345', appleMusic: 'https://music.apple.com/us/album/quiet-fields/888'}},
      {view: 'simple', width: 1280, height: 800, kind: 'auto', memberAdds: {}}
    ]
    for (const scenario of scenarios) {
      const details = releaseFixture(scenario.kind)
      const catalog = fakeCatalog([scenario.kind])
      app.env.ALBUM_CATALOG = catalog
      const campaign = await currentCampaign(app, `LINK ${scenario.view} ${scenario.width}`)
      await openEmptyView(browser, app, {...scenario, campaign})
      await formEvaluate(browser, scenario.view, `
        for (const [selector, value] of [['#album-artist-field', ${JSON.stringify(details.artist)}], ['#album-title-field', ${JSON.stringify(details.title)}]]) {
          const input = root.querySelector(selector)
          input.value = value
          input.dispatchEvent(new Event('input', {bubbles: true}))
        }
        root.querySelector('#album-search-button').click()
      `)
      await waitFor(`!document.querySelector('[data-album-search]')?.hasAttribute('aria-busy') && document.querySelectorAll('.album-group').length === 1`, 'search settle')
      await formEvaluate(browser, scenario.view, `root.querySelector('.album-result').click()`)
      await waitFor("document.querySelector('.album-preview-slot .release-preview:not([hidden])')?.dataset.state === 'ready' && document.querySelectorAll('.album-preview-slot .release-preview:not([hidden]) .track-title').length === " + details.tracks.length, 'release preview')
      const preview = await evaluate(`(() => {
        const node = document.querySelector('.album-preview-slot .release-preview:not([hidden])')
        return {
          text: node.innerText.replace(/\\s+/g, ' ').trim(),
          discs: [...node.querySelectorAll('.track-disc h4')].map(item => item.textContent),
          providers: [...node.querySelectorAll('[data-streaming-provider]')].map(item => ({provider: item.dataset.streamingProvider, tag: item.tagName, href: item.getAttribute('href')}))
        }
      })()`)
      assert.match(preview.text, new RegExp(details.trackCount ? details.trackTitle : details.title))
      assert.match(preview.text, new RegExp(details.tracks.at(-1).title))
      if (details.tracks.some(track => track.discNumber > 1)) assert.deepEqual(preview.discs, ['Disc 1', 'Disc 2'])
      const spotify = details.streaming.spotify
      const apple = details.streaming.appleMusic
      assert.equal(preview.providers.find(item => item.provider === 'spotify').tag, spotify ? 'A' : 'SPAN')
      assert.equal(preview.providers.find(item => item.provider === 'appleMusic').tag, apple ? 'A' : 'SPAN')
      await capture(browser, `link-preview-${scenario.view}-${scenario.width}`)
      const overflow = await formEvaluate(browser, scenario.view, `return {client: root.clientWidth, scroll: root.scrollWidth}`)
      assert.ok(overflow.scroll <= overflow.client + 1, scenario.view + ' form fits at ' + scenario.width)
      await formEvaluate(browser, scenario.view, `root.querySelector('[name=note]').value = 'Fictional edition selected for LINK-01.'`)
      await submitForm(browser, scenario.view)
      await waitForSaved(browser, details.title)
      let saved = (await app.call('B', 'club')).releaseDetails.find(item => item.week === 2)
      assert.equal(saved.releaseId, details.id)
      assert.deepEqual(saved.tracks.map(track => track.title), details.tracks.map(track => track.title))
      assert.equal(saved.streaming.spotify.source, spotify ? 'musicbrainz' : '')
      assert.equal(saved.streaming.appleMusic.source, apple ? 'musicbrainz' : '')
      const beforeManual = await evaluate(`(() => [...document.querySelectorAll('main .album-art-block [data-streaming-provider]')].map(item => ({provider: item.dataset.streamingProvider, tag: item.tagName, state: item.dataset.state, href: item.getAttribute('href'), label: item.getAttribute('aria-label')})))()`)
      if (!spotify) assert.deepEqual([beforeManual.find(item => item.provider === 'spotify').tag, beforeManual.find(item => item.provider === 'spotify').state, beforeManual.find(item => item.provider === 'spotify').label], ['BUTTON', 'missing', 'Add Spotify link'])
      if (!apple) assert.deepEqual([beforeManual.find(item => item.provider === 'appleMusic').tag, beforeManual.find(item => item.provider === 'appleMusic').state, beforeManual.find(item => item.provider === 'appleMusic').label], ['BUTTON', 'missing', 'Add Apple Music link'])

      const links = await evaluate(`(() => [...document.querySelectorAll('main .album-art-block [data-streaming-provider]')].map(item => ({provider: item.dataset.streamingProvider, tag: item.tagName, href: item.getAttribute('href')})))()`)
      for (const [provider, expected] of [['spotify', spotify], ['appleMusic', apple]]) {
        const actual = links.find(item => item.provider === provider)
        if (expected) {
          assert.equal(actual.tag, 'A')
          assert.equal(actual.href, expected)
        } else {
          assert.equal(actual.tag, 'BUTTON')
        }
      }
      const geometry = await evaluate(`(() => {
        const extras = document.querySelector('main .release-extras')
        const list = document.querySelector('main .release-extras .tracklist-scroll')
        const rect = extras.getBoundingClientRect()
        return {
          documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          left: rect.left,
          right: rect.right,
          viewport: innerWidth,
          listOverflow: list ? list.scrollWidth - list.clientWidth : 0
        }
      })()`)
      assert.ok(geometry.documentOverflow <= 1, scenario.view + ' document has no horizontal overflow at ' + scenario.width)
      assert.ok(geometry.left >= -0.5 && geometry.right <= geometry.viewport + 0.5, 'release details fit the viewport')
      assert.ok(geometry.listOverflow <= 1, 'tracklist scrolls vertically without horizontal overflow')
      await capture(browser, `link-saved-${scenario.view}-${scenario.width}`)
      await send('Page.reload')
      await waitFor(`(document.querySelector('#album-title')?.textContent === ${JSON.stringify(details.title)} || document.querySelector('.sleeve h2')?.textContent === ${JSON.stringify(details.title)}) && document.querySelectorAll('main .release-extras .track-title').length === ${details.tracks.length}`, 'reload persisted record')

      if (scenario.view === 'bar') await evaluate("document.querySelector('#write-review').click()")
      else await evaluate("document.querySelector('#review').click()")
      await waitFor("Boolean(document.querySelector('#favorite-track-choice'))", 'favorite tracklist picker')
      const choices = await evaluate("[...document.querySelectorAll('#favorite-track-choice option')].map(option => option.value).filter(Boolean)")
      const expectedLabels = details.tracks.map(track => {
        const multiDisc = details.tracks.some(item => item.discNumber > 1)
        return (multiDisc ? 'Disc ' + track.discNumber + ' · ' : '') + track.number + '. ' + track.title
      })
      assert.deepEqual(choices, expectedLabels)
      const picked = choices.at(-1)
      await formEvaluate(browser, scenario.view, `
        const select = root.querySelector('#favorite-track-choice')
        select.value = ${JSON.stringify(picked)}
        select.dispatchEvent(new Event('change', {bubbles: true}))
        root.querySelector('[name=reaction]').value = 'Fictional reaction from the selected edition.'
      `)
      assert.equal(await formEvaluate(browser, scenario.view, `return root.querySelector('#track-field').value`), picked)
      await capture(browser, `link-review-${scenario.view}-${scenario.width}`)
      await submitForm(browser, scenario.view)
      await waitFor("!document.querySelector('dialog[open]')", 'reaction save')
      let view = await app.call('B', 'club')
      let review = view.reviews.find(item => item.week === 2 && item.member === 1)
      assert.equal(review.reaction, 'Fictional reaction from the selected edition.')
      assert.equal(review.track, picked)
      await waitFor(`document.querySelector('main')?.textContent.includes(${JSON.stringify(picked)})`, 'favorite displayed')

      let afterLinks = view.releaseDetails.find(item => item.week === 2)
      if (Object.keys(scenario.memberAdds).length) {
        if (!keyScriptRemoved) {
          await send('Page.removeScriptToEvaluateOnNewDocument', {identifier: keyScript})
          keyScriptRemoved = true
        }
        await evaluate("localStorage.setItem('clubKey','C')")
        await send('Page.reload')
        await waitFor(`document.querySelector('main')?.textContent.includes(${JSON.stringify(picked)}) && document.querySelectorAll('[data-add-streaming-link]').length === ${Object.keys(scenario.memberAdds).length}`, 'ordinary member sees missing-link actions')
        assert.equal(await evaluate("Boolean(document.querySelector('#edit-album,#change-cover,#pick'))"), false, 'ordinary member still sees no pick editing')
        for (const [provider, url] of Object.entries(scenario.memberAdds)) {
          await evaluate(`document.querySelector('[data-add-streaming-link="${provider}"]').click()`)
          if (scenario.view === 'bar') await waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#streaming-link-url'))", 'Bar missing-link form')
          else await waitFor("Boolean(document.querySelector('dialog[open] [name=url]'))", 'Simple missing-link form')
          await formEvaluate(browser, scenario.view, `root.querySelector('[name=url]').value = ${JSON.stringify(url)}`)
          await submitForm(browser, scenario.view)
          await waitFor(`!document.querySelector('dialog[open]') && Boolean(document.querySelector('main [data-streaming-provider="${provider}"][href]'))`, provider + ' link added')
        }
        afterLinks = (await app.call('C', 'club')).releaseDetails.find(item => item.week === 2)
        for (const [provider, url] of Object.entries(scenario.memberAdds)) assert.equal(afterLinks.streaming[provider].url, url)
        for (const [provider, url] of Object.entries(scenario.memberAdds)) assert.equal(afterLinks.streaming[provider].source, 'manual')
        await capture(browser, `link-member-added-${scenario.view}-${scenario.width}`)
        await evaluate("localStorage.setItem('clubKey','B')")
        await send('Page.reload')
      } else {
        await send('Page.reload')
      }
      await waitFor(`(document.querySelector('#edit-review') || document.querySelector('#review')) && document.querySelector('main')?.textContent.includes(${JSON.stringify(picked)})`, 'favorite persisted after reload')
      if (scenario.view === 'bar') await evaluate("document.querySelector('#edit-review').click()")
      else await evaluate("document.querySelector('#review').click()")
      await waitFor("Boolean(document.querySelector('#track-field'))", 'edit reaction')
      await formEvaluate(browser, scenario.view, `
        const field = root.querySelector('#track-field')
        field.value = 'My own free-text favorite'
        field.dispatchEvent(new Event('input', {bubbles: true}))
        root.querySelector('[name=reaction]').value = 'Edited reaction keeps a free-text favorite.'
      `)
      assert.equal(await formEvaluate(browser, scenario.view, `return root.querySelector('#favorite-track-choice').value`), '')
      await submitForm(browser, scenario.view)
      await waitFor("!document.querySelector('dialog[open]')", 'edited reaction save')
      view = await app.call('B', 'club')
      review = view.reviews.find(item => item.week === 2 && item.member === 1)
      assert.equal(review.track, 'My own free-text favorite')
      assert.equal(review.reaction, 'Edited reaction keeps a free-text favorite.')
      await waitFor("document.querySelector('main')?.textContent.includes('My own free-text favorite')", 'free-text favorite displayed')
    }
  })

test('LINK-01 late release previews cannot replace a newer edition selection',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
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
    let releaseSlow
    const slow = new Promise(resolve => { releaseSlow = resolve })
    const catalog = fakeCatalog(['auto', 'moons'], {delayed: new Map([[IDS.garden, () => slow]])})
    app.env.ALBUM_CATALOG = catalog
    const campaign = await currentCampaign(app, 'LINK stale preview')
    await openEmptyView(browser, app, {view: 'bar', width: 375, height: 812, campaign})
    await formEvaluate(browser, 'bar', `
      for (const [selector, value] of [['#album-artist-field', 'Fictional'], ['#album-title-field', 'Albums']]) {
        const input = root.querySelector(selector)
        input.value = value
        input.dispatchEvent(new Event('input', {bubbles: true}))
      }
      root.querySelector('#album-search-button').click()
    `)
    await waitFor("document.querySelectorAll('.album-group').length === 2 && !document.querySelector('[data-album-search]')?.hasAttribute('aria-busy')", 'two fictional groups')
    await evaluate(`(() => {
      const buttons = document.querySelectorAll('#card-form .album-result')
      buttons[0].click()
      buttons[1].click()
    })()`)
    await waitFor("document.querySelector('.album-preview-slot .release-preview:not([hidden])')?.dataset.state === 'ready' && document.querySelector('.album-preview-slot .release-preview:not([hidden])')?.innerText.includes('Paper Moons')", 'newer preview')
    releaseSlow(structuredClone(releaseFixture('auto')))
    await browser.wait(180)
    const preview = await evaluate("document.querySelector('.album-preview-slot .release-preview:not([hidden])').innerText")
    assert.match(preview, /Paper Moons/)
    assert.doesNotMatch(preview, /Opening Bell/)
    assert.equal(await evaluate("document.querySelector('#album-title-field').value"), 'Paper Moons')
  })
