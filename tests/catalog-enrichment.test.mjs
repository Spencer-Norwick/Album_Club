import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {createAlbumCatalog} from '../album-catalog.mjs'

const releaseId = '12222222-3333-4444-8888-555555555555'
const groupId = '12222222-3333-4444-8888-666666666666'
const spotify = 'https://open.spotify.com/album/FictionalAlbum12'
const apple = 'https://music.apple.com/us/album/fog-lantern/72'
const artist = 'Paper Weather'
const title = 'Fog Lantern'
const tracks = ['Salt Road', 'Dawn Bell']
const collection = (id, fields = {}) => ({
  wrapperType: 'collection', collectionType: 'Album', collectionId: id, artistName: artist,
  collectionName: title, trackCount: 2, releaseDate: '2002-04-01', ...fields
})
const mb = {
  id: releaseId, title, date: '2002-04-01', status: 'Official', barcode: '123456789012',
  'artist-credit': [{name: artist}], 'release-group': {id: groupId, 'primary-type': 'Album'},
  'cover-art-archive': {front: true},
  media: [{position: 1, 'track-count': 2, tracks: tracks.map((title, index) => ({title, number: String(index + 1), position: index + 1}))}]
}
const appleLookup = (id, names = tracks) => ({results: [
  collection(id, {collectionViewUrl: apple}),
  ...names.map((trackName, index) => ({wrapperType: 'track', collectionId: id, trackName, trackNumber: index + 1}))
]})
const response = payload => Response.json(payload)
const create = fetchImpl => createAlbumCatalog({
  fetchImpl: url => fetchImpl(new URL(url)), minIntervalMs: 0, itunesMinIntervalMs: 0,
  deezerMinIntervalMs: 0, maxAttempts: 1, enrichmentTimeoutMs: 2500
})

test('META-04 selected MusicBrainz edition fills missing Apple link from verified lookup and retains track identity', async () => {
  const paths = []
  const catalog = create(url => {
    paths.push(url.pathname)
    if (url.pathname === '/ws/2/release/' + releaseId) {
      return response({...mb, relations: [{url: {resource: spotify}}]})
    }
    if (url.pathname === '/ws/2/release-group/' + groupId) return response({id: groupId})
    if (url.pathname === '/search') return response({results: [
      collection(70, {collectionName: title + ' (Deluxe)'}),
      collection(71, {artistName: artist + ' Tribute'}),
      collection(72, {collectionViewUrl: 'https://music.apple.com/us/album/wrong/73'})
    ]})
    if (url.pathname === '/lookup') {
      assert.equal(url.searchParams.get('id'), '72')
      return response(appleLookup(72))
    }
    assert.fail(url.href)
  })
  const result = await catalog.enrichRelease(releaseId)
  assert.equal(result.id, releaseId)
  assert.equal(result.releaseGroupId, groupId)
  assert.deepEqual(result.tracks.map(track => track.title), tracks)
  assert.deepEqual(result.streaming, {spotify, appleMusic: apple})
  assert.deepEqual(result.provenance.streaming, {spotify: 'musicbrainz', appleMusic: 'itunes'})
  assert.equal(result.enrichment.missing.length, 0)
  assert.deepEqual(await catalog.enrichRelease(releaseId), result)
  assert.deepEqual(paths.sort(), ['/lookup', '/search', '/ws/2/release-group/' + groupId, '/ws/2/release/' + releaseId].sort())
})

test('META-04 fallback selection resolves MusicBrainz release and group without replacing its primary release', async () => {
  const catalog = create(url => {
    if (url.hostname === 'api.deezer.com') {
      assert.equal(url.pathname, '/album/82')
      return response({
        id: 82, artist: {name: artist}, title, upc: '0123456789012',
        release_date: '2002-04-01', nb_tracks: 2,
        tracks: {data: tracks.map(title => ({title}))}
      })
    }
    if (url.pathname === '/ws/2/release/') return response({releases: [mb]})
    if (url.pathname === '/ws/2/release/' + releaseId) return response(mb)
    if (url.pathname === '/ws/2/release-group/' + groupId) {
      return response({id: groupId, relations: [{url: {resource: spotify}}]})
    }
    if (url.pathname === '/search') return response({results: [collection(72)]})
    if (url.pathname === '/lookup') return response(appleLookup(72))
    assert.fail(url.href)
  })
  const result = await catalog.enrichRelease('deezer:82')
  assert.equal(result.id, 'deezer:82')
  assert.equal(result.releaseGroupId, '')
  assert.deepEqual(result.streaming, {spotify, appleMusic: apple})
  assert.deepEqual(result.provenance.artwork, {provider: 'musicbrainz', releaseId, releaseGroupId: groupId})
})

test('META-04 track conflicts block cross-provider links and clean misses expire before complete results', async () => {
  let now = 0
  let replacement = false
  let searches = 0
  const catalog = createAlbumCatalog({
    now: () => now, minIntervalMs: 0, itunesMinIntervalMs: 0, maxAttempts: 1,
    degradedSearchTtlMs: 100, itunesReleaseTtlMs: 100, enrichmentTimeoutMs: 2500,
    fetchImpl: raw => {
      const url = new URL(raw)
      if (url.pathname === '/ws/2/release/' + releaseId) return response({...mb, relations: [{url: {resource: spotify}}]})
      if (url.pathname === '/ws/2/release-group/' + groupId) return response({id: groupId})
      if (url.pathname === '/search') {
        searches += 1
        return response({results: [collection(72)]})
      }
      if (url.pathname === '/lookup') return response(appleLookup(72, replacement ? tracks : [...tracks].reverse()))
      assert.fail(url.href)
    }
  })
  const result = await catalog.enrichRelease(releaseId)
  assert.equal(result.streaming.appleMusic, '')
  assert.deepEqual(result.enrichment.missing, ['appleMusic'])
  assert.deepEqual(await catalog.enrichRelease(releaseId), result)
  assert.equal(searches, 1)
  replacement = true
  now = 101
  assert.equal((await catalog.enrichRelease(releaseId)).streaming.appleMusic, apple)
  assert.equal(searches, 2)
})


test('META-04 provider outage preserves primary results and cancellation avoids caching stale work', async () => {
  let appleCalls = 0
  let fail = true
  let controller
  const catalog = create(url => {
    if (url.pathname === '/ws/2/release/' + releaseId) return response({...mb, relations: [{url: {resource: spotify}}]})
    if (url.pathname === '/ws/2/release-group/' + groupId) return response({id: groupId})
    if (url.pathname === '/search') {
      appleCalls++
      if (controller) controller.abort()
      return fail ? new Response(null, {status: 503}) : response({results: [collection(72)]})
    }
    if (url.pathname === '/lookup') return response(appleLookup(72))
    assert.fail(url.href)
  })
  const unavailable = await catalog.enrichRelease(releaseId)
  assert.equal(unavailable.streaming.spotify, spotify)
  assert.deepEqual(unavailable.enrichment, {missing: ['appleMusic'], unavailable: ['itunes']})
  controller = new AbortController()
  await assert.rejects(catalog.enrichRelease(releaseId, {signal: controller.signal}), {name: 'AbortError'})
  controller = null
  fail = false
  assert.equal((await catalog.enrichRelease(releaseId)).streaming.appleMusic, apple)
  assert.equal(appleCalls, 3)
})

test('META-04 enriched selections keep manual links and restore exact provider references', async () => {
  const {default: worker} = await import('../worker.mjs')
  const {local} = await import('../local.mjs')
  const {restore} = await import('../restore.mjs')
  const {DatabaseSync} = await import('node:sqlite')
  const env = local()
  env.ALBUM_CATALOG = create(url => {
    if (url.pathname === '/ws/2/release/' + releaseId) return response({...mb, relations: [{url: {resource: spotify}}]})
    if (url.pathname === '/ws/2/release-group/' + groupId) return response({id: groupId})
    if (url.pathname === '/search') return response({results: [collection(72)]})
    if (url.pathname === '/lookup') return response(appleLookup(72))
    if (url.hostname === 'coverartarchive.org') {
      return new Response(Uint8Array.of(255, 216, 255, 217), {headers: {'Content-Type': 'image/jpeg'}})
    }
    assert.fail(url.href)
  })
  const headers = {Authorization: 'Bearer A', 'X-Campaign': '1'}
  const request = (path, body) => worker.fetch(new Request('https://club.test/api/' + path, {
    headers, ...(body ? {method: 'POST', body: JSON.stringify(body)} : {})
  }), env)
  const primary = await (await request('album-release/' + releaseId + '?catalog=primary')).json()
  assert.equal(primary.streaming.appleMusic, '')
  const preview = await (await request('album-release/' + releaseId + '?catalog=enriched')).json()
  assert.equal(preview.streaming.appleMusic, apple)
  const manualSpotify = 'https://open.spotify.com/album/ASeparateManualAlbum'
  const pick = {week: 1, title, artist, releaseId, catalogEnrichment: true, manualSpotify}
  assert.equal((await request('pick', pick)).status, 200)
  assert.equal((await request('pick', {...pick, note: 'Fictional note.'})).status, 200)
  const club = await (await request('club')).json()
  const saved = club.releaseDetails[0]
  assert.equal(saved.releaseId, releaseId)
  assert.deepEqual(saved.streaming.spotify, {url: manualSpotify, source: 'manual'})
  assert.equal(saved.streaming.appleMusic.url, apple)
  assert.deepEqual(saved.provenance, {
    release: 'musicbrainz', tracks: 'musicbrainz', streaming: {appleMusic: 'itunes'},
    artwork: {provider: 'musicbrainz', releaseId, releaseGroupId: groupId}
  })
  const {membership, ...data} = club
  const snapshot = {...data, policies: membership.map(({id, ...policy}) => policy), artwork: {}}
  const db = new DatabaseSync(':memory:')
  try {
    restore(db, snapshot)
    const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8')
    db.exec(schema)
    const rebuilt = db.prepare('SELECT release_id, details FROM release_catalog_provenance WHERE campaign=1 AND week=1').get()
    assert.equal(rebuilt.release_id, releaseId)
    assert.deepEqual(JSON.parse(rebuilt.details), saved.provenance)
    const bad = structuredClone(snapshot)
    bad.releaseDetails[0].provenance.artwork.provider = 'itunes'
    assert.throws(() => restore(db, bad), /Invalid catalog provenance/)
    // A pre-enrichment Worker can edit the legacy row but has no provenance write path.
    const rollbackApple = 'https://music.apple.com/us/album/fictional-manual/99'
    env.DB.prepare("UPDATE release_details SET apple_music_url=?, apple_music_source='manual' WHERE campaign=1 AND week=1")
      .bind(rollbackApple).run()
    const rolledBack = await (await request('club')).json()
    const reconciled = rolledBack.releaseDetails[0]
    assert.deepEqual(reconciled.streaming.appleMusic, {url: rollbackApple, source: 'manual'})
    assert.deepEqual(reconciled.provenance, {...saved.provenance, streaming: {}})
    const {membership: rollbackMembers, ...rollbackData} = rolledBack
    const rollbackSnapshot = {
      ...rollbackData, policies: rollbackMembers.map(({id, ...policy}) => policy), artwork: {}
    }
    const rollbackDb = new DatabaseSync(':memory:')
    try {
      restore(rollbackDb, rollbackSnapshot)
      const row = rollbackDb.prepare('SELECT apple_music_url, apple_music_source FROM release_details WHERE campaign=1 AND week=1').get()
      assert.equal(row.apple_music_url, rollbackApple)
      assert.equal(row.apple_music_source, 'manual')
      rollbackSnapshot.releaseDetails[0].provenance.streaming.appleMusic = 'itunes'
      assert.throws(() => restore(rollbackDb, rollbackSnapshot), /Invalid catalog provenance/)
    } finally {
      rollbackDb.close()
    }
    assert.equal((await request('pick', {week: 1, title: 'The Kite', artist, replace: true})).status, 200)
    const replacement = await (await request('club')).json()
    assert.deepEqual(replacement.releaseDetails, [])
    assert.equal(env.DB.prepare('SELECT count(*) AS n FROM release_catalog_provenance').all().results[0].n, 0)
  } finally {
    db.close()
  }
})

test('META-04 complete selections skip alternative requests and shared lookups survive one cancelled subscriber', async () => {
  let starts = 0
  let finish
  const catalog = create(url => {
    assert.equal(url.pathname, '/ws/2/release/' + releaseId)
    starts++
    return new Promise(resolve => {finish = resolve})
  })
  const controller = new AbortController()
  const preview = catalog.enrichRelease(releaseId, {signal: controller.signal})
  const save = catalog.enrichRelease(releaseId)
  controller.abort()
  await assert.rejects(preview, {name: 'AbortError'})
  finish(response({...mb, relations: [{url: {resource: spotify}}, {url: {resource: apple}}]}))
  assert.deepEqual((await save).enrichment, {missing: [], unavailable: []})
  assert.equal(starts, 1)
})

test('META-04 compatible tracklist fill retains known recording IDs and primary destinations', async () => {
  const recordingId = '12222222-3333-4444-8888-777777777777'
  const catalog = create(url => {
    if (url.pathname === '/ws/2/release/' + releaseId) return response({
      ...mb,
      media: [{...mb.media[0], tracks: [{...mb.media[0].tracks[0], recording: {id: recordingId}}]}],
      relations: [{url: {resource: spotify}}, {url: {resource: apple}}]
    })
    if (url.pathname === '/search') return response(url.hostname === 'itunes.apple.com' ? {results: [collection(72)]} : {data: []})
    if (url.pathname === '/lookup') return response(appleLookup(72))
    if (url.pathname === '/search/album') return response({data: []})
    assert.fail(url.href)
  })
  const result = await catalog.enrichRelease(releaseId)
  assert.equal(result.id, releaseId)
  assert.deepEqual(result.tracks.map(track => track.title), tracks)
  assert.equal(result.tracks[0].recordingId, recordingId)
  assert.deepEqual(result.streaming, {spotify, appleMusic: apple})
  assert.equal(result.provenance.tracks, 'itunes')
})

test('META-04 dead advertised artwork recovers through verified compatible art and skips backup when primary works', async () => {
  for (const state of ['primary', 'group', 'fallback', 'timeout', 'missing']) {
    const calls = []
    const catalog = create(url => {
      calls.push(url.host + url.pathname)
      if (url.hostname === 'musicbrainz.org') {
        return response({...mb, relations: [{url: {resource: spotify}}, {url: {resource: apple}}]})
      }
      const image = () => new Response(Uint8Array.of(255, 216, 255, 217), {headers: {'Content-Type': 'image/jpeg'}})
      if (url.hostname === 'coverartarchive.org') {
        if (state === 'timeout') throw new DOMException('Fictional artwork timeout', 'TimeoutError')
        const available = url.pathname.startsWith('/release-group/') ? state === 'group' : state === 'primary'
        return available ? image() : new Response(null, {status: 404})
      }
      if (url.pathname === '/search/album') return response({data: [{id: 82, title, artist: {name: artist}}]})
      if (url.pathname === '/album/82') return response({
        id: 82, title, artist: {name: artist}, release_date: mb.date, nb_tracks: 2,
        cover_big: 'https://cdn-images.dzcdn.net/images/cover/fictional/500x500.jpg',
        tracks: {data: tracks.map(title => ({title}))}
      })
      if (url.hostname === 'cdn-images.dzcdn.net') return ['fallback', 'timeout'].includes(state) ? image() : new Response(null, {status: 404})
      assert.fail(url.href)
    })
    const details = await catalog.enrichRelease(releaseId, {verifyArtwork: true})
    const expected = state === 'missing' ? null : ['fallback', 'timeout'].includes(state) ? 'deezer:82' : releaseId
    assert.equal(details.provenance.artwork?.releaseId ?? null, expected, state)
    assert.equal(details.enrichment.missing.includes('artwork'), state === 'missing', state)
    assert.equal(calls.some(call => call.includes('/search/album')), ['fallback', 'timeout', 'missing'].includes(state), state)
  }
})

test('META-04 Apple album lookup matches the exact song program despite non-song extras', async () => {
  const lookups = []
  const catalog = create(url => {
    if (url.pathname === '/ws/2/release/' + releaseId) return response({...mb, relations: [{url: {resource: spotify}}]})
    if (url.pathname === '/ws/2/release-group/' + groupId) return response({id: groupId})
    if (url.pathname === '/search') return response({results: [
      collection(71, {collectionName: title + ' (New Mix)'}),
      collection(72, {trackCount: 4})
    ]})
    if (url.pathname === '/lookup') {
      lookups.push(url.searchParams.get('id'))
      const data = appleLookup(72)
      data.results[0].trackCount = 4
      data.results.push({wrapperType: 'track', collectionId: 72, kind: 'music-video', trackName: 'Fictional video', trackNumber: 3})
      return response(data)
    }
    assert.fail(url.href)
  })
  const result = await catalog.enrichRelease(releaseId)
  assert.equal(result.streaming.appleMusic, apple)
  assert.deepEqual(result.tracks.map(track => track.title), tracks)
  assert.deepEqual(lookups, ['72'])
})

test('META-04 MusicBrainz global overload hands search to Apple without spending the full retry budget', async () => {
  let starts = 0
  const catalog = createAlbumCatalog({
    minIntervalMs: 0, itunesMinIntervalMs: 0, maxAttempts: 5,
    fetchImpl: async input => {
      const url = new URL(input)
      if (url.hostname === 'musicbrainz.org') {
        starts++
        return new Response(null, {status: 503, headers: {'x-ratelimit-zone': 'global'}})
      }
      assert.equal(url.hostname, 'itunes.apple.com')
      return response({results: [collection(72, {collectionViewUrl: apple})]})
    }
  })
  const results = await catalog.searchWithFallback({artist, title})
  assert.equal(results.provider, 'itunes')
  await assert.rejects(catalog.search({artist, title: 'Other Fictional Release'}), {code: 'upstream'})
  assert.equal(starts, 1)
})

test('META-04 a stalled MusicBrainz group leaves the verified Apple result available at the deadline', async () => {
  const keepAlive = setTimeout(() => {}, 2000)
  try {
    const catalog = createAlbumCatalog({
      minIntervalMs: 0, itunesMinIntervalMs: 0, enrichmentTimeoutMs: 1200,
      fetchImpl: async input => {
        const url = new URL(input)
        if (url.pathname === '/ws/2/release/' + releaseId) return response(mb)
        if (url.pathname === '/ws/2/release-group/' + groupId) return new Promise(() => {})
        if (url.pathname === '/search') return response({results: [collection(72)]})
        if (url.pathname === '/lookup') return response(appleLookup(72))
        assert.fail(url.href)
      }
    })
    const result = await catalog.enrichRelease(releaseId)
    assert.deepEqual(result.streaming, {spotify: '', appleMusic: apple})
    assert.deepEqual(result.enrichment, {missing: ['spotify'], unavailable: ['group']})
  } finally {
    clearTimeout(keepAlive)
  }
})
