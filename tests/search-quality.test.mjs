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
  groupAlter: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3'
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
  assert.equal(calls, 3)
  assert.deepEqual(starts, [0, 1200, 3400])
  assert.deepEqual(waits, [1200, 2200])
  await catalog.search({ artist: 'the beatles', title: 'REVOLVER' })
  assert.equal(calls, 3, 'normalized structured searches are cached')

  let failures = 0
  const unavailable = createAlbumCatalog({
    fetchImpl: async () => {
      failures += 1
      return new Response('busy', { status: 503 })
    },
    now: () => time,
    sleep: async milliseconds => { time += milliseconds }
  })
  await assert.rejects(
    () => unavailable.search({ artist: 'Joni Mitchell', title: 'Blue' }),
    error => error instanceof AlbumCatalogError && /temporarily unavailable/i.test(error.message)
  )
  assert.equal(failures, 3, 'provider retries are bounded')
})
