import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AlbumCatalogError,
  DEEZER_ALBUM_ENDPOINT,
  DEEZER_SEARCH_ENDPOINT,
  ITUNES_LOOKUP_ENDPOINT,
  ITUNES_SEARCH_ENDPOINT,
  createAlbumCatalog
} from '../album-catalog.mjs'
import {local} from '../local.mjs'
import worker from '../worker.mjs'

const RELEASE_ID = '10000000-0000-4000-8000-000000000001'
const ART = 'https://is1-ssl.mzstatic.com/image/thumb/Music/100x100bb.jpg'
const DEEZER_ART = 'https://cdn-images.dzcdn.net/images/cover/fictional/500x500-000000-80-0-0.jpg'

const tick = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return {promise, resolve, reject}
}

function musicBrainzPayload() {
  return {
    releases: [{
      id: RELEASE_ID,
      title: 'Fictional Album',
      'artist-credit': [{name: 'Fictional Artist'}],
      media: [{'track-count': 9, format: 'CD'}],
      'release-group': {'primary-type': 'Album', 'secondary-types': []},
      status: 'Official',
      date: '2025-01-10',
      country: 'GB',
      'cover-art-archive': {front: true}
    }]
  }
}

function appleAlbum(overrides = {}) {
  return {
    wrapperType: 'collection',
    collectionType: 'Album',
    artistId: 123456,
    artistName: 'Fictional Artist',
    collectionId: 1001,
    collectionName: 'Fictional Album',
    releaseDate: '2025-01-10T08:00:00Z',
    trackCount: 9,
    artworkUrl100: ART,
    collectionViewUrl: 'https://music.apple.com/us/album/fictional-album/1001?uo=4',
    ...overrides
  }
}

function providerCatalog(fetchImpl, options = {}) {
  return createAlbumCatalog({
    fetchImpl,
    sleep: options.sleep ?? (async () => {}),
    maxAttempts: 1,
    minIntervalMs: 0,
    maxBackoffMs: 0,
    itunesMinIntervalMs: 0,
    itunesTimeoutMs: 1000,
    deezerMinIntervalMs: 0,
    deezerTimeoutMs: 1000,
    ...options
  })
}

test('META-03 slow healthy primary keeps priority over an earlier fallback hedge', async () => {
  const calls = []
  const primary = deferred()
  const catalog = providerCatalog(async input => {
    const url = new URL(String(input))
    if (url.hostname === 'musicbrainz.org') {
      calls.push('musicbrainz')
      return primary.promise
    }
    if (url.href.startsWith(ITUNES_SEARCH_ENDPOINT)) {
      calls.push('itunes')
      return Response.json({results: [appleAlbum()]})
    }
    throw Error('Unexpected URL ' + url.href)
  })

  const result = catalog.searchWithFallback(
    {artist: 'Fictional Artist', title: 'Fictional Album'},
    {fallbackDelayMs: 20, primaryPriorityMs: 120}
  )
  await tick(50)
  assert.equal(calls.includes('itunes'), true, 'the fallback hedge starts while the primary is slow')
  let settled = false
  result.then(() => { settled = true }, () => { settled = true })
  await Promise.resolve()
  assert.equal(settled, false, 'a ready backup waits until the primary priority window closes')

  primary.resolve(Response.json(musicBrainzPayload()))
  const answer = await result
  assert.equal(answer.releases[0].id, RELEASE_ID)
  assert.equal(answer.fallback, undefined, 'the healthy MusicBrainz result wins')
})

test('META-03 transient primary retry starts a hedge but still wins when it recovers', async () => {
  const calls = []
  const retry = deferred()
  const fallbackStarted = deferred()
  let attempts = 0
  const catalog = providerCatalog(async input => {
    const url = new URL(String(input))
    if (url.hostname === 'musicbrainz.org') {
      attempts += 1
      calls.push('musicbrainz:' + attempts)
      if (attempts === 1) return new Response('busy', {status: 503, headers: {'Retry-After': '0'}})
      return retry.promise
    }
    if (url.href.startsWith(ITUNES_SEARCH_ENDPOINT)) {
      calls.push('itunes')
      fallbackStarted.resolve()
      return Response.json({results: [appleAlbum()]})
    }
    throw Error('Unexpected URL ' + url.href)
  }, {maxAttempts: 2})

  const result = catalog.searchWithFallback(
    {artist: 'Fictional Artist', title: 'Fictional Album'},
    {fallbackDelayMs: 200, primaryPriorityMs: 200}
  )
  await Promise.race([
    fallbackStarted.promise,
    tick(100).then(() => { throw Error('the first transient response did not start the backup hedge') })
  ])
  let settled = false
  result.then(() => { settled = true }, () => { settled = true })
  await tick(20)
  assert.equal(settled, false, 'the recovering primary still has priority')

  retry.resolve(Response.json(musicBrainzPayload()))
  const answer = await result
  assert.equal(answer.releases[0].id, RELEASE_ID)
  assert.deepEqual(calls, ['musicbrainz:1', 'itunes', 'musicbrainz:2'])
})

test('META-03 a recovered primary cancels avoidable fallback enrichment requests', async () => {
  const retry = deferred()
  const lookupStarted = deferred()
  let attempts = 0
  let lookupAborted = false
  let lookupCalls = 0
  const catalog = providerCatalog(async (input, init = {}) => {
    const url = new URL(String(input))
    if (url.hostname === 'musicbrainz.org') {
      attempts += 1
      if (attempts === 1) return new Response('busy', {status: 503, headers: {'Retry-After': '0'}})
      return retry.promise
    }
    if (url.href.startsWith(ITUNES_SEARCH_ENDPOINT)) {
      return Response.json({results: [appleAlbum({
        artistId: 123456,
        collectionName: 'Fictional Album B-Sides',
        trackCount: 5
      })]})
    }
    if (url.href.startsWith(ITUNES_LOOKUP_ENDPOINT)) {
      lookupCalls += 1
      if (lookupCalls > 1) return Response.json({results: [appleAlbum()]})
      lookupStarted.resolve()
      return new Promise((resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          lookupAborted = true
          reject(new DOMException('aborted', 'AbortError'))
        }, {once: true})
      })
    }
    if (url.href.startsWith(DEEZER_SEARCH_ENDPOINT)) return new Response('busy', {status: 503})
    throw Error('Unexpected URL ' + url.href)
  }, {maxAttempts: 2})

  const result = catalog.searchWithFallback(
    {artist: 'Fictional Artist', title: 'Fictional Album'},
    {fallbackDelayMs: 200, primaryPriorityMs: 200}
  )
  await Promise.race([
    lookupStarted.promise,
    tick(100).then(() => { throw Error('the fallback artist lookup did not start') })
  ])
  retry.resolve(Response.json(musicBrainzPayload()))
  const answer = await result
  assert.equal(answer.releases[0].id, RELEASE_ID)
  await tick(10)
  assert.equal(lookupAborted, true, 'the exact-artist request is aborted once the primary recovers')
  const recovered = await catalog.fallbackSearch({artist: 'Fictional Artist', title: 'Fictional Album'})
  assert.equal(recovered.provider, 'itunes')
  assert.equal(recovered.groups[0].editions[0].id, 'itunes:1001')
  assert.equal(lookupCalls, 2, 'an aborted enrichment is not cached as a failed or empty result')
})

test('META-03 sustained primary failures return the alternative and cancel remaining retries', async () => {
  let attempts = 0
  let aborted = false
  const catalog = providerCatalog(async (input, init = {}) => {
    const url = new URL(String(input))
    if (url.hostname === 'musicbrainz.org') {
      attempts += 1
      init.signal?.addEventListener('abort', () => { aborted = true }, {once: true})
      return new Response('busy', {status: 503, headers: {'Retry-After': '0'}})
    }
    if (url.href.startsWith(ITUNES_SEARCH_ENDPOINT)) return Response.json({results: [appleAlbum()]})
    throw Error('Unexpected URL ' + url.href)
  }, {maxAttempts: 5})

  const started = Date.now()
  const answer = await catalog.searchWithFallback(
    {artist: 'Fictional Artist', title: 'Fictional Album'},
    {fallbackDelayMs: 500, primaryPriorityMs: 500}
  )
  assert.equal(answer.provider, 'itunes')
  assert.equal(answer.groups[0].editions[0].id, 'itunes:1001')
  assert.equal(attempts, 2, 'the background primary stops after the second failed attempt')
  assert.equal(aborted, true, 'the losing primary request is aborted')
  assert.ok(Date.now() - started < 250, 'the fallback answer does not wait for the old timer or exhausted retries')
})

test('META-03 a stalled primary is bounded, cancelled and yields the fallback', async () => {
  let aborted = false
  const catalog = providerCatalog(async (input, init = {}) => {
    const url = new URL(String(input))
    if (url.hostname === 'musicbrainz.org') {
      return new Promise((resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          aborted = true
          reject(new DOMException('aborted', 'AbortError'))
        }, {once: true})
      })
    }
    if (url.href.startsWith(ITUNES_SEARCH_ENDPOINT)) return Response.json({results: [appleAlbum()]})
    throw Error('Unexpected URL ' + url.href)
  })

  const started = Date.now()
  const answer = await catalog.searchWithFallback(
    {artist: 'Fictional Artist', title: 'Fictional Album'},
    {fallbackDelayMs: 20, primaryPriorityMs: 80}
  )
  assert.equal(answer.provider, 'itunes')
  assert.equal(aborted, true)
  assert.ok(Date.now() - started < 500, 'the stalled primary cannot hold the request open')
})

test('META-03 an empty primary reaches fallback immediately without waiting for the grace window', async () => {
  const calls = []
  const catalog = providerCatalog(async input => {
    const url = new URL(String(input))
    if (url.hostname === 'musicbrainz.org') {
      calls.push('musicbrainz')
      return Response.json({releases: []})
    }
    if (url.href.startsWith(ITUNES_SEARCH_ENDPOINT)) {
      calls.push('itunes')
      return Response.json({results: [appleAlbum()]})
    }
    throw Error('Unexpected URL ' + url.href)
  })

  const started = Date.now()
  const answer = await catalog.searchWithFallback(
    {artist: 'Fictional Artist', title: 'Fictional Album'},
    {fallbackDelayMs: 1000, primaryPriorityMs: 1000}
  )
  assert.equal(answer.provider, 'itunes')
  assert.deepEqual(calls, ['musicbrainz', 'musicbrainz', 'itunes'])
  assert.ok(Date.now() - started < 1000)
})

test('META-03 an Apple outage reaches Deezer without an avoidable second Apple request', async () => {
  let appleCalls = 0
  let deezerCalls = 0
  const catalog = providerCatalog(async input => {
    const url = new URL(String(input))
    if (url.href.startsWith(ITUNES_SEARCH_ENDPOINT)) {
      appleCalls += 1
      return new Response('busy', {status: 503})
    }
    if (url.href.startsWith(DEEZER_SEARCH_ENDPOINT)) {
      deezerCalls += 1
      return Response.json({data: [{
        id: 7001,
        title: 'Fictional Album',
        artist: {name: 'Fictional Artist'},
        cover_big: DEEZER_ART,
        nb_tracks: 9,
        record_type: 'album',
        release_date: '2025-01-10'
      }]})
    }
    throw Error('Unexpected URL ' + url.href)
  })

  const answer = await catalog.fallbackSearch({artist: 'Fictional Artist', title: 'Fictional Album'})
  assert.equal(answer.provider, 'deezer')
  assert.equal(answer.groups[0].editions[0].id, 'deezer:7001')
  assert.equal(appleCalls, 1, 'Apple is not retried while Deezer already has a useful exact match')
  assert.equal(deezerCalls, 1)
})

test('META-03 artist-only fallback uses the Apple rows it already received', async () => {
  const calls = []
  const catalog = providerCatalog(async input => {
    const url = new URL(String(input))
    calls.push(url.href)
    if (url.href.startsWith(ITUNES_SEARCH_ENDPOINT)) {
      assert.equal(url.searchParams.get('attribute'), 'artistTerm')
      return Response.json({results: [appleAlbum()]})
    }
    throw Error('Unexpected URL ' + url.href)
  })

  const answer = await catalog.fallbackSearch({artist: 'Fictional Artist', title: ''})
  assert.equal(answer.provider, 'itunes')
  assert.equal(answer.groups[0].title, 'Fictional Album')
  assert.equal(calls.some(url => url.startsWith(ITUNES_LOOKUP_ENDPOINT)), false)
  assert.equal(calls.some(url => url.startsWith(DEEZER_SEARCH_ENDPOINT)), false)
})

test('META-03 worker search gives the measured primary priority window by default', async () => {
  const env = local(':memory:')
  let received = null
  env.ALBUM_CATALOG = {
    async searchWithFallback(input, options) {
      received = {input, options}
      return {releases: [], groups: [], query: 'release:"Fictional Album" AND artist:"Fictional Artist"'}
    }
  }
  const response = await worker.fetch(new Request(
    'https://club.test/api/album-search?artist=Fictional%20Artist&title=Fictional%20Album',
    {headers: {Authorization: 'Bearer A', 'X-Campaign': '1'}}
  ), env)
  assert.equal(response.status, 200)
  assert.deepEqual(received.input, {artist: 'Fictional Artist', title: 'Fictional Album'})
  assert.equal(received.options.fallbackDelayMs, 4000)
})

test('META-03 iTunes artist lookup recovers a standard album when search rows normalize as singles', async () => {
  const calls = []
  const catalog = providerCatalog(async input => {
    const url = new URL(String(input))
    calls.push(url.href)
    if (url.href.startsWith(ITUNES_SEARCH_ENDPOINT)) {
      return Response.json({results: [{
        wrapperType: 'collection',
        collectionType: 'Single',
        artistId: 123456,
        artistName: 'Fictional Artist',
        collectionId: 900,
        collectionName: 'Singles - Single',
        trackCount: 2
      }]})
    }
    if (url.href.startsWith(ITUNES_LOOKUP_ENDPOINT)) {
      assert.equal(url.searchParams.get('id'), '123456')
      assert.equal(url.searchParams.get('entity'), 'album')
      return Response.json({results: [appleAlbum()]})
    }
    if (url.href.startsWith(DEEZER_SEARCH_ENDPOINT)) return new Response('busy', {status: 503})
    throw Error('Unexpected URL ' + url.href)
  })

  const answer = await catalog.fallbackSearch({artist: 'Fictional Artist', title: 'Fictional Album'})
  assert.equal(answer.provider, 'itunes')
  assert.equal(answer.groups[0].editions[0].id, 'itunes:1001')
  assert.equal(calls.some(url => url.startsWith(ITUNES_LOOKUP_ENDPOINT)), true)

  const count = calls.length
  assert.deepEqual(await catalog.fallbackSearch({artist: 'Fictional Artist', title: 'Fictional Album'}), answer)
  assert.equal(calls.length, count, 'the recovered Apple album is cached')
})

test('META-03 fallback ranking uses the family standard track count instead of a bonus-laden edition', async () => {
  const catalog = providerCatalog(async input => {
    const url = new URL(String(input))
    if (url.href.startsWith(ITUNES_SEARCH_ENDPOINT)) {
      if (url.searchParams.get('term') === 'Fictional Band') {
        return Response.json({results: [
          appleAlbum({
            artistName: 'Fictional Band',
            artistId: 44,
            collectionId: 2001,
            collectionName: 'Fictional Record',
            trackCount: 16,
            releaseDate: '1996-08-05T08:00:00Z'
          }),
          appleAlbum({
            artistName: 'Fictional Band',
            artistId: 44,
            collectionId: 2002,
            collectionName: 'Fictional Record (2022 Mix)',
            trackCount: 14,
            releaseDate: '2022-08-05T08:00:00Z'
          })
        ]})
      }
      if (url.searchParams.get('term') === 'Studio Trio') {
        return Response.json({results: [
          appleAlbum({
            artistName: 'Studio Trio',
            artistId: 45,
            collectionId: 3001,
            collectionName: 'Blue Session',
            trackCount: 5,
            releaseDate: '1959-08-17T08:00:00Z'
          }),
          appleAlbum({
            artistName: 'Studio Trio',
            artistId: 45,
            collectionId: 3002,
            collectionName: 'Blue Session (Legacy Edition)',
            trackCount: 22,
            releaseDate: '2009-08-17T08:00:00Z'
          })
        ]})
      }
    }
    throw Error('Unexpected URL ' + url.href)
  })

  const expanded = await catalog.fallbackSearch({artist: 'Fictional Band', title: 'Fictional Record'})
  assert.equal(expanded.groups[0].editions[0].trackCount, 14, 'the modal standard count leads the bare oversized row')
  assert.equal(expanded.groups.some(group => group.title === 'Fictional Record'), true, 'the oversized edition remains available')

  const legacy = await catalog.fallbackSearch({artist: 'Studio Trio', title: 'Blue Session'})
  assert.equal(legacy.groups[0].editions[0].trackCount, 5)
  assert.equal(legacy.groups[0].editions[0].title, 'Blue Session')
  assert.equal(legacy.groups.some(group => group.title === 'Blue Session (Legacy Edition)'), true)
})

test('META-03 Deezer fallback fetches every page of a long tracklist and never caches a partial result', async () => {
  const first = Array.from({length: 25}, (_, index) => ({
    title: 'Movement ' + (index + 1),
    duration: 180,
    disk_number: 1,
    track_position: index + 1
  }))
  const rest = Array.from({length: 5}, (_, index) => ({
    title: 'Bonus ' + (index + 1),
    duration: 200,
    disk_number: 2,
    track_position: index + 1
  }))
  const calls = []
  const catalog = providerCatalog(async input => {
    const url = new URL(String(input))
    calls.push(url.href)
    if (url.href === DEEZER_ALBUM_ENDPOINT + '42') {
      return Response.json({
        id: 42,
        title: 'Long Live Set',
        artist: {name: 'Fictional Band'},
        cover_big: DEEZER_ART,
        nb_tracks: 30,
        record_type: 'album',
        release_date: '2025-01-10',
        tracks: {data: first}
      })
    }
    if (url.href.startsWith(DEEZER_ALBUM_ENDPOINT + '42/tracks')) {
      assert.equal(url.searchParams.get('limit'), '100')
      assert.equal(url.searchParams.get('index'), '25')
      return Response.json({data: rest})
    }
    throw Error('Unexpected URL ' + url.href)
  })

  const details = await catalog.fallbackRelease('deezer:42')
  assert.equal(details.tracks.length, 30)
  assert.equal(details.tracks[24].title, 'Movement 25')
  assert.equal(details.tracks[25].title, 'Bonus 1')
  assert.equal(details.tracks[29].discNumber, 2)
  assert.equal(details.tracks[29].position, 5)
  const count = calls.length
  assert.equal((await catalog.fallbackRelease('deezer:42')).tracks.length, 30)
  assert.equal(calls.length, count, 'the complete paged tracklist is cached')

  let failedCalls = 0
  const failing = providerCatalog(async input => {
    const url = new URL(String(input))
    failedCalls += 1
    if (url.href === DEEZER_ALBUM_ENDPOINT + '77') {
      return Response.json({
        id: 77,
        title: 'Truncated Test',
        artist: {name: 'Fictional Band'},
        nb_tracks: 30,
        tracks: {data: first}
      })
    }
    if (url.href.startsWith(DEEZER_ALBUM_ENDPOINT + '77/tracks')) {
      return new Response('busy', {status: 503})
    }
    throw Error('Unexpected URL ' + url.href)
  })
  await assert.rejects(
    () => failing.fallbackRelease('deezer:77'),
    error => error instanceof AlbumCatalogError && /temporarily unavailable|incomplete/i.test(error.message)
  )
  assert.ok(failedCalls >= 2)
  await assert.rejects(() => failing.fallbackRelease('deezer:77'))
  assert.ok(failedCalls > 2, 'a failed page is not cached as a complete release')
})
