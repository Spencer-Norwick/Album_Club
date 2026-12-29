import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AlbumCatalogError,
  buildStructuredQuery,
  createAlbumCatalog,
  groupAlbumReleases,
  normalizeMusicBrainzSearch
} from '../album-catalog.mjs'

const IDS = {
  revolverOriginal: '10000000-0000-4000-8000-000000000001',
  revolverRemaster: '10000000-0000-4000-8000-000000000002',
  revolverBootleg: '10000000-0000-4000-8000-000000000003',
  howard: '20000000-0000-4000-8000-000000000001',
  alter: '30000000-0000-4000-8000-000000000001',
  groupRevolver: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  groupHoward: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
  groupAlter: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
  milesReel: '80000000-0000-4000-8000-000000000001',
  milesStandard: '80000000-0000-4000-8000-000000000002',
  milesVinyl: '80000000-0000-4000-8000-000000000003',
  milesDigital: '80000000-0000-4000-8000-000000000004',
  milesExpanded: '80000000-0000-4000-8000-000000000005',
  milesAlternate: '80000000-0000-4000-8000-000000000006',
  groupKind: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  radioheadCollector: '90000000-0000-4000-8000-000000000001',
  radioheadKidA: '90000000-0000-4000-8000-000000000002',
  radioheadComputer: '90000000-0000-4000-8000-000000000003',
  radioheadRainbows: '90000000-0000-4000-8000-000000000004',
  smallGreen: 'a0000000-0000-4000-8000-000000000001',
  titleRival: 'a0000000-0000-4000-8000-000000000002',
  groupKidA: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
  groupComputer: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',
  groupRainbows: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',
  groupSmall: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc4',
  groupTitleRival: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc5'
}

function rawRelease({
  id, title, artist, date = '', country = '', status = 'Official',
  groupId = '', groupTitle = title, primaryType = 'Album', secondaryTypes = [],
  trackCount = 0, formats = ['Digital Media'], label = '', catalogNumber = '',
  disambiguation = '', front = undefined
}) {
  return {
    id,
    title,
    date,
    country,
    status,
    disambiguation,
    'artist-credit': [{ name: artist, joinphrase: '' }],
    'release-group': {
      id: groupId,
      title: groupTitle,
      'primary-type': primaryType,
      ...(secondaryTypes.length ? { 'secondary-types': secondaryTypes } : {})
    },
    media: [{ format: formats[0], 'track-count': trackCount }],
    'track-count': trackCount,
    'label-info': label ? [{ label: { name: label }, 'catalog-number': catalogNumber }] : [],
    ...(front === undefined ? {} : { 'cover-art-archive': { front } })
  }
}

test('META-02 structured queries escape fields and build title, artist, and combined searches', () => {
  assert.deepEqual(buildStructuredQuery({ artist: 'The Beatles', title: 'Revolver' }), {
    artist: 'The Beatles',
    title: 'Revolver',
    query: 'release:"Revolver" AND artist:"The Beatles"'
  })
  assert.equal(buildStructuredQuery({ artist: 'Radiohead', title: '' }).query, 'artist:"Radiohead"')
  assert.equal(buildStructuredQuery({ artist: '   ', title: '  Blue  ' }).query, 'release:"Blue"')
  assert.equal(
    buildStructuredQuery({ artist: 'AC\\DC "Live"', title: 'Back \\ "Tracks"' }).query,
    'release:"Back \\\\ \\"Tracks\\"" AND artist:"AC\\\\DC \\"Live\\""'
  )
  assert.throws(() => buildStructuredQuery({ artist: ' ', title: '' }), /Enter an artist, an album, or both/i)
  assert.throws(() => buildStructuredQuery({ artist: 'x'.repeat(181), title: '' }), /up to 180/i)
})

test('META-02 ranking prioritizes exact official albums and groups editions', () => {
  const releases = [
    rawRelease({
      id: IDS.howard,
      title: "Howard Stern Presents: The Beatles' Revolver",
      artist: 'Various Artists',
      groupId: IDS.groupHoward,
      groupTitle: "Howard Stern Presents: The Beatles' Revolver",
      primaryType: 'Album',
      date: '2016-10-07',
      trackCount: 20
    }),
    rawRelease({
      id: IDS.alter,
      title: 'Revolver Revolver',
      artist: 'Alter.',
      groupId: IDS.groupAlter,
      groupTitle: 'Revolver Revolver',
      primaryType: 'Album',
      status: 'Bootleg',
      date: '2021-11-18',
      trackCount: 8
    }),
    rawRelease({
      id: IDS.revolverBootleg,
      title: 'Revolver',
      artist: 'The Beatles',
      groupId: IDS.groupRevolver,
      status: 'Bootleg',
      date: '1966',
      country: 'GB',
      formats: ['CD'],
      trackCount: 14
    }),
    rawRelease({
      id: IDS.revolverRemaster,
      title: 'Revolver',
      artist: 'The Beatles',
      groupId: IDS.groupRevolver,
      status: 'Official',
      date: '2009-09-09',
      country: 'GB',
      formats: ['CD'],
      label: 'Parlophone',
      catalogNumber: '0946 3 82468 2 4',
      trackCount: 14
    }),
    rawRelease({
      id: IDS.revolverOriginal,
      title: 'Revolver',
      artist: 'The Beatles',
      groupId: IDS.groupRevolver,
      status: 'Official',
      date: '1966-08-05',
      country: 'GB',
      formats: ['12" Vinyl'],
      label: 'Parlophone',
      catalogNumber: 'PMC 7009',
      trackCount: 14,
      front: true
    })
  ]
  const groups = groupAlbumReleases(normalizeMusicBrainzSearch({ releases }), { artist: 'The Beatles', title: 'Revolver' })
  assert.equal(groups.length, 3)
  assert.equal(groups[0].title, 'Revolver')
  assert.equal(groups[0].artist, 'The Beatles')
  assert.equal(groups[0].releaseGroupId, IDS.groupRevolver)
  assert.equal(groups[0].year, '1966')
  assert.equal(groups[0].trackCount, 14)
  assert.equal(groups[0].primaryType, 'Album')
  assert.deepEqual(groups[0].editions.map(edition => edition.id), [
    IDS.revolverOriginal,
    IDS.revolverRemaster,
    IDS.revolverBootleg
  ], 'original artwork-bearing official edition leads its group')
  assert.equal(groups[0].editions[0].status, 'Official')
  assert.equal(groups[0].editions[0].hasFrontArt, true)
  assert.ok(groups[0].editions.every(edition => edition.releaseGroupId === IDS.groupRevolver))
  assert.deepEqual(groups.slice(1).map(group => group.title), [
    "Howard Stern Presents: The Beatles' Revolver",
    'Revolver Revolver'
  ])
})

test('META-02 ranking prefers standard editions without hiding unusual pressings', () => {
  const releases = [
    rawRelease({
      id: IDS.milesReel,
      title: 'Kind of Blue',
      artist: 'Miles Davis',
      groupId: IDS.groupKind,
      date: '1959',
      country: 'US',
      formats: ['Reel-to-reel'],
      trackCount: 3,
      front: true
    }),
    rawRelease({
      id: IDS.milesStandard,
      title: 'Kind of Blue',
      artist: 'Miles Davis',
      groupId: IDS.groupKind,
      date: '1987',
      country: 'US',
      formats: ['CD'],
      label: 'Columbia',
      trackCount: 5,
      front: true
    }),
    rawRelease({
      id: IDS.milesExpanded,
      title: 'Kind of Blue',
      artist: 'Miles Davis',
      groupId: IDS.groupKind,
      date: '2004',
      country: 'US',
      formats: ['DualDisc'],
      trackCount: 19,
      front: true
    }),
    rawRelease({
      id: IDS.milesAlternate,
      title: 'Kind of Blue',
      artist: 'Miles Davis',
      groupId: IDS.groupKind,
      date: '1997',
      country: 'CA',
      formats: ['CD'],
      trackCount: 6,
      front: true
    }),
    rawRelease({
      id: IDS.milesVinyl,
      title: 'Kind of Blue',
      artist: 'Miles Davis',
      groupId: IDS.groupKind,
      date: '2001-09-17',
      country: 'US',
      formats: ['12" Vinyl'],
      trackCount: 5,
      front: false
    }),
    rawRelease({
      id: IDS.milesDigital,
      title: 'Kind of Blue',
      artist: 'Miles Davis',
      groupId: IDS.groupKind,
      date: '2011-11-08',
      country: 'XW',
      formats: ['Digital Media'],
      trackCount: 5,
      front: true
    })
  ]
  const groups = groupAlbumReleases(normalizeMusicBrainzSearch({ releases }), {
    artist: 'Miles Davis',
    title: 'Kind of Blue'
  })
  assert.equal(groups.length, 1)
  assert.equal(groups[0].year, '1959')
  assert.equal(groups[0].trackCount, 5)
  assert.equal(groups[0].editions[0].id, IDS.milesStandard)
  assert.equal(groups[0].editions[0].trackCount, 5)
  assert.deepEqual(groups[0].editions[0].formats, ['CD'])
  for (const id of [IDS.milesReel, IDS.milesExpanded, IDS.milesAlternate, IDS.milesVinyl, IDS.milesDigital]) {
    assert.ok(groups[0].editions.some(edition => edition.id === id), id + ' remains an available edition')
  }
})

test('META-02 single-field searches supplement and merge canonical album results without discarding editions', async () => {
  let time = 0
  const calls = []
  const payloads = new Map([
    ['release:"Revolver"', [
      rawRelease({
        id: IDS.howard,
        title: "Howard Stern Presents: The Beatles' Revolver",
        artist: 'Various Artists',
        groupId: IDS.groupHoward,
        groupTitle: "Howard Stern Presents: The Beatles' Revolver",
        date: '2016-10-07',
        trackCount: 20
      }),
      rawRelease({
        id: IDS.alter,
        title: 'Revolver Revolver',
        artist: 'Alter.',
        groupId: IDS.groupAlter,
        groupTitle: 'Revolver Revolver',
        status: 'Bootleg',
        date: '2021-11-18',
        trackCount: 8
      }),
      rawRelease({
        id: IDS.titleRival,
        title: 'Revolver',
        artist: 'Earlier Ensemble',
        groupId: IDS.groupTitleRival,
        date: '1960',
        country: 'US',
        formats: ['CD'],
        trackCount: 14,
        front: true
      })
    ]],
    ['release:"Revolver" AND primarytype:album AND status:official', [
      rawRelease({
        id: IDS.revolverOriginal,
        title: 'Revolver',
        artist: 'The Beatles',
        groupId: IDS.groupRevolver,
        date: '1966-08-05',
        country: 'GB',
        formats: ['12" Vinyl'],
        label: 'Parlophone',
        trackCount: 14,
        front: true
      }),
      rawRelease({
        id: IDS.revolverRemaster,
        title: 'Revolver',
        artist: 'The Beatles',
        groupId: IDS.groupRevolver,
        date: '1987-04-30',
        country: 'GB',
        formats: ['CD'],
        label: 'Parlophone',
        trackCount: 14,
        front: true
      })
    ]],
    ['artist:"Radiohead"', [
      rawRelease({
        id: IDS.radioheadCollector,
        title: 'Kid A',
        artist: 'Radiohead',
        groupId: IDS.groupKidA,
        date: '2009-08-31',
        country: 'XE',
        formats: ['CD'],
        trackCount: 26
      })
    ]],
    ['artist:"Radiohead" AND primarytype:album AND status:official', [
      rawRelease({
        id: IDS.radioheadKidA,
        title: 'Kid A',
        artist: 'Radiohead',
        groupId: IDS.groupKidA,
        date: '2000-10-02',
        country: 'GB',
        formats: ['CD'],
        trackCount: 10
      }),
      rawRelease({
        id: IDS.radioheadComputer,
        title: 'OK Computer',
        artist: 'Radiohead',
        groupId: IDS.groupComputer,
        date: '1997-05-21',
        country: 'GB',
        formats: ['CD'],
        trackCount: 12
      }),
      rawRelease({
        id: IDS.radioheadRainbows,
        title: 'In Rainbows',
        artist: 'Radiohead',
        groupId: IDS.groupRainbows,
        date: '2007-10-10',
        country: 'GB',
        formats: ['Digital Media'],
        trackCount: 10
      })
    ]]
  ])
  const catalog = createAlbumCatalog({
    fetchImpl: async input => {
      const url = new URL(String(input))
      const query = url.searchParams.get('query')
      calls.push({ query, limit: url.searchParams.get('limit'), start: time })
      if (!payloads.has(query)) throw Error('Unexpected MusicBrainz query ' + query)
      return Response.json({ releases: payloads.get(query) })
    },
    now: () => time,
    sleep: async milliseconds => { time += milliseconds }
  })

  const titleOnly = await catalog.search({ artist: '', title: 'Revolver' })
  assert.equal(titleOnly.groups[0].title, 'Revolver')
  assert.equal(titleOnly.groups[0].artist, 'The Beatles')
  assert.equal(titleOnly.groups[0].editions[0].id, IDS.revolverOriginal)
  assert.equal(titleOnly.groups[0].editions.length, 2)
  assert.deepEqual(new Set(titleOnly.groups.map(group => group.title)), new Set([
    'Revolver',
    "Howard Stern Presents: The Beatles' Revolver",
    'Revolver Revolver'
  ]), 'the broad primary results are retained alongside the canonical supplement')
  assert.equal(titleOnly.groups[1].artist, 'Earlier Ensemble')
  assert.equal(titleOnly.releases.length, 5, 'merged releases are deduplicated')

  const artistOnly = await catalog.search({ artist: 'Radiohead', title: '' })
  assert.equal(artistOnly.groups[0].title, 'OK Computer')
  assert.equal(artistOnly.groups[0].artist, 'Radiohead')
  const kidA = artistOnly.groups.find(group => group.title === 'Kid A')
  assert.deepEqual(new Set(kidA.editions.map(edition => edition.id)), new Set([
    IDS.radioheadCollector,
    IDS.radioheadKidA
  ]), 'the collector pressing remains available under Other editions')
  assert.equal(kidA.editions[0].id, IDS.radioheadKidA, 'the ten-track edition leads the collector pressing')

  assert.deepEqual(calls, [
    { query: 'release:"Revolver" AND primarytype:album AND status:official', limit: '100', start: 0 },
    { query: 'release:"Revolver"', limit: '25', start: 1200 },
    { query: 'artist:"Radiohead" AND primarytype:album AND status:official', limit: '100', start: 2400 },
    { query: 'artist:"Radiohead"', limit: '25', start: 3600 }
  ])
  const settled = calls.length
  await catalog.search({ artist: 'Radiohead', title: '' })
  assert.equal(calls.length, settled, 'the merged search result is cached')
})

test('META-02 combined searches use a relaxed fallback only when the exact query is empty', async () => {
  let time = 0
  const calls = []
  const exact = 'release:"AC\\\\DC \\"Live\\"" AND artist:"Back \\\\ \\"Tracks\\""'
  const relaxed = 'release:(ac dc live) AND artist:(back tracks)'
  const catalog = createAlbumCatalog({
    fetchImpl: async input => {
      const query = new URL(String(input)).searchParams.get('query')
      const limit = new URL(String(input)).searchParams.get('limit')
      calls.push({ query, limit, start: time })
      if (query === exact) return Response.json({ releases: [] })
      if (query === relaxed) {
        return Response.json({
          releases: [rawRelease({
            id: IDS.revolverOriginal,
            title: 'Back Tracks',
            artist: 'AC/DC Live',
            groupId: IDS.groupRevolver,
            date: '1966',
            trackCount: 14,
            front: true
          })]
        })
      }
      throw Error('Unexpected MusicBrainz query ' + query)
    },
    now: () => time,
    sleep: async milliseconds => { time += milliseconds }
  })
  const result = await catalog.search({ artist: 'Back \\ "Tracks"', title: 'AC\\DC "Live"' })
  assert.deepEqual(calls, [
    { query: exact, limit: '25', start: 0 },
    { query: relaxed, limit: '25', start: 1200 }
  ])
  assert.equal(result.query, exact)
  assert.equal(result.groups[0].title, 'Back Tracks')
  assert.equal(result.groups[0].artist, 'AC/DC Live')
})

test('META-02 catalog bounds degraded single-field fallbacks and their cache lifetime', async () => {
  let time = 0
  const calls = []
  let broadHealthy = false
  const canonical = [rawRelease({
    id: IDS.revolverOriginal,
    title: 'Revolver',
    artist: 'The Beatles',
    groupId: IDS.groupRevolver,
    date: '1966-08-05',
    country: 'GB',
    formats: ['12" Vinyl'],
    trackCount: 14,
    front: true
  })]
  const broadNoise = [rawRelease({
    id: IDS.howard,
    title: "Howard Stern Presents: The Beatles' Revolver",
    artist: 'Various Artists',
    groupId: IDS.groupHoward,
    groupTitle: "Howard Stern Presents: The Beatles' Revolver",
    date: '2016-10-07',
    trackCount: 20
  })]
  const highSignalFirst = createAlbumCatalog({
    fetchImpl: async input => {
      const query = new URL(String(input)).searchParams.get('query')
      calls.push({ query, limit: new URL(String(input)).searchParams.get('limit'), start: time })
      if (query.includes('primarytype:album')) return Response.json({ releases: canonical })
      if (!broadHealthy) return new Response('busy', { status: 503, headers: { 'Retry-After': '1' } })
      return Response.json({ releases: broadNoise })
    },
    now: () => time,
    sleep: async milliseconds => { time += milliseconds },
    maxAttempts: 2
  })

  const canonicalOnly = await highSignalFirst.search({ artist: '', title: 'Revolver' })
  assert.equal(canonicalOnly.groups.length, 1)
  assert.equal(canonicalOnly.groups[0].artist, 'The Beatles')
  assert.deepEqual(calls, [
    { query: 'release:"Revolver" AND primarytype:album AND status:official', limit: '100', start: 0 },
    { query: 'release:"Revolver"', limit: '25', start: 1200 },
    { query: 'release:"Revolver"', limit: '25', start: 2400 }
  ], 'the high-signal query runs first and a failed broad enrichment still keeps its results')
  broadHealthy = true
  assert.equal((await highSignalFirst.search({ artist: '', title: 'Revolver' })).groups.length, 1)
  assert.equal(calls.length, 3, 'a degraded result may serve only from its short cache window')
  time = 32401
  const recovered = await highSignalFirst.search({ artist: '', title: 'Revolver' })
  assert.equal(recovered.groups.length, 2)
  assert.equal(calls.length, 5, 'the degraded cache expires quickly and the next search refetches both queries')
  assert.deepEqual(calls.slice(3).map(call => call.start), [32401, 33601])

  let fallbackTime = 0
  const fallbackCalls = []
  let supplementHealthy = false
  const broadFallback = createAlbumCatalog({
    fetchImpl: async input => {
      const query = new URL(String(input)).searchParams.get('query')
      fallbackCalls.push({ query, start: fallbackTime })
      if (query.includes('primarytype:album')) {
        return supplementHealthy
          ? Response.json({ releases: canonical })
          : new Response('busy', { status: 503, headers: { 'Retry-After': '1' } })
      }
      return Response.json({
        releases: [rawRelease({
          id: IDS.smallGreen,
          title: 'Colour Green',
          artist: 'Sibylle Baier',
          groupId: IDS.groupSmall,
          date: '2006-02-07',
          country: 'US',
          formats: ['CD'],
          trackCount: 14,
          front: true
        })]
      })
    },
    now: () => fallbackTime,
    sleep: async milliseconds => { fallbackTime += milliseconds },
    maxAttempts: 2
  })
  const broadOnly = await broadFallback.search({ artist: 'Sibylle Baier', title: '' })
  assert.equal(broadOnly.groups[0].title, 'Colour Green')
  assert.deepEqual(fallbackCalls.map(call => call.start), [0, 1200, 2400])
  assert.ok(fallbackCalls[0].query.includes('primarytype:album'))
  assert.ok(fallbackCalls[1].query.includes('primarytype:album'))
  assert.equal(fallbackCalls[2].query, 'artist:"Sibylle Baier"')
  supplementHealthy = true
  await broadFallback.search({ artist: 'Sibylle Baier', title: '' })
  assert.equal(fallbackCalls.length, 3, 'primary-only fallback is not retained for the ten-minute TTL')
  fallbackTime = 32401
  await broadFallback.search({ artist: 'Sibylle Baier', title: '' })
  assert.equal(fallbackCalls.length, 5)
  assert.deepEqual(fallbackCalls.slice(3).map(call => call.start), [32401, 33601])

  let failingTime = 0
  const failing = createAlbumCatalog({
    fetchImpl: async input => {
      const query = new URL(String(input)).searchParams.get('query')
      if (query.includes('primarytype:album')) {
        return new Response('busy', { status: 503, headers: { 'Retry-After': '1' } })
      }
      return Response.json({ releases: [] })
    },
    now: () => failingTime,
    sleep: async milliseconds => { failingTime += milliseconds },
    maxAttempts: 2
  })
  await assert.rejects(
    () => failing.search({ artist: 'Nobody Known', title: '' }),
    error => error instanceof AlbumCatalogError && /temporarily unavailable/i.test(error.message),
    'an empty broad result still reports provider failure when the high-signal query is unavailable'
  )
})

test('META-02 catalog retries transient provider failures with bounded backoff and caches settled searches', async () => {
  let time = 0
  let calls = 0
  const starts = []
  const waits = []
  const payload = {
    releases: [rawRelease({
      id: IDS.revolverOriginal,
      title: 'Revolver',
      artist: 'The Beatles',
      groupId: IDS.groupRevolver,
      date: '1966-08-05',
      trackCount: 14
    })]
  }
  const catalog = createAlbumCatalog({
    fetchImpl: async () => {
      calls += 1
      starts.push(time)
      if (calls === 1) return new Response('busy', { status: 503, headers: { 'Retry-After': '1' } })
      if (calls === 2) throw new DOMException('timed out', 'TimeoutError')
      if (calls === 3) return new Response('slow down', { status: 429, headers: { 'Retry-After': '1' } })
      if (calls === 4) return new Response('busy', { status: 503 })
      return Response.json(payload)
    },
    now: () => time,
    sleep: async milliseconds => {
      waits.push(milliseconds)
      time += milliseconds
    }
  })
  const result = await catalog.search({ artist: 'The Beatles', title: 'Revolver' })
  assert.equal(result.groups.length, 1)
  assert.equal(calls, 5, 'four transient retries may recover the fifth attempt')
  assert.deepEqual(starts, [0, 1200, 3000, 4800, 6600])
  assert.deepEqual(waits, [1200, 1800, 1800, 1800])
  await catalog.search({ artist: 'the beatles', title: 'REVOLVER' })
  assert.equal(calls, 5, 'normalized structured searches are cached')

  let failures = 0
  const failedStarts = []
  const unavailable = createAlbumCatalog({
    fetchImpl: async () => {
      failures += 1
      failedStarts.push(time)
      return new Response('busy', { status: 503 })
    },
    now: () => time,
    sleep: async milliseconds => { time += milliseconds }
  })
  await assert.rejects(
    () => unavailable.search({ artist: 'Joni Mitchell', title: 'Blue' }),
    error => error instanceof AlbumCatalogError && /temporarily unavailable/i.test(error.message)
  )
  assert.equal(failures, 5, 'provider retries are bounded to four retries')
  assert.deepEqual(failedStarts.map((start, index) => start - failedStarts[0]), [0, 1200, 3000, 4800, 6600])

  let timedAttempts = 0
  let timedClock = 0
  const timeBoxed = createAlbumCatalog({
    fetchImpl: async () => {
      timedAttempts += 1
      return new Response('busy', { status: 503 })
    },
    now: () => timedClock,
    sleep: async milliseconds => { timedClock += milliseconds },
    totalTimeoutMs: 3000
  })
  await assert.rejects(
    () => timeBoxed.search({ artist: 'Joni Mitchell', title: 'Blue' }),
    error => error instanceof AlbumCatalogError && /temporarily unavailable/i.test(error.message)
  )
  assert.equal(timedAttempts, 2, 'the total deadline stops retries before the next backoff')
  assert.equal(timedClock, 1200)
})

test('META-02 catalog spaces contending starts and shares Retry-After cooldown across searches', async () => {
  let time = 0
  let blockFirstSleep = true
  let releaseFirstSleep
  const starts = []
  const results = {
    'release:"First Album" AND artist:"First Artist"': [rawRelease({
      id: IDS.revolverOriginal,
      title: 'First Album',
      artist: 'First Artist',
      groupId: IDS.groupRevolver,
      date: '1966',
      trackCount: 14
    })],
    'release:"Second Album" AND artist:"Second Artist"': [rawRelease({
      id: IDS.revolverRemaster,
      title: 'Second Album',
      artist: 'Second Artist',
      groupId: IDS.groupRevolver,
      date: '2009',
      trackCount: 14
    })]
  }
  const catalog = createAlbumCatalog({
    fetchImpl: async input => {
      const query = new URL(String(input)).searchParams.get('query')
      starts.push({ query, time })
      if (starts.length === 1) return new Response('busy', { status: 503, headers: { 'Retry-After': '3' } })
      return Response.json({ releases: results[query] })
    },
    now: () => time,
    sleep: milliseconds => {
      if (blockFirstSleep) {
        blockFirstSleep = false
        const wake = time + milliseconds
        return new Promise(resolve => {
          releaseFirstSleep = () => {
            time = Math.max(time, wake)
            resolve()
          }
        })
      }
      time += milliseconds
      return Promise.resolve()
    }
  })

  const first = catalog.search({ artist: 'First Artist', title: 'First Album' })
  for (let index = 0; index < 20 && !releaseFirstSleep; index += 1) await Promise.resolve()
  assert.equal(typeof releaseFirstSleep, 'function', 'first request is waiting after Retry-After')
  const second = catalog.search({ artist: 'Second Artist', title: 'Second Album' })
  for (let index = 0; index < 20 && starts.length < 2; index += 1) await Promise.resolve()
  assert.deepEqual(starts.map(entry => ({ query: entry.query, time: entry.time })), [
    { query: 'release:"First Album" AND artist:"First Artist"', time: 0 },
    { query: 'release:"Second Album" AND artist:"Second Artist"', time: 3000 }
  ], 'a contending request starts while the first is waiting but not before the shared cooldown')
  assert.equal((await second).groups[0].title, 'Second Album')
  releaseFirstSleep()
  assert.equal((await first).groups[0].title, 'First Album')
  assert.deepEqual(starts.map(entry => entry.time), [0, 3000, 4200])
  assert.deepEqual(starts.map(entry => entry.query), [
    'release:"First Album" AND artist:"First Artist"',
    'release:"Second Album" AND artist:"Second Artist"',
    'release:"First Album" AND artist:"First Artist"'
  ], 'the retried request and contending request are both at least 1.2 seconds apart')
})
