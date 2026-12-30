import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {DatabaseSync} from 'node:sqlite'
import trackMarks from '../public/track-marks.js'
import {local} from '../local.mjs'
import worker from '../worker.mjs'
import {restore} from '../restore.mjs'
import {buildModel} from '../recap.mjs'
import * as data from '../public/data.mjs'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

const RELEASE_ID = '44444444-4444-4444-8444-444444444444'
const RECORDINGS = [
  'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
  'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',
  'cccccccc-cccc-4ccc-8ccc-ccccccccccc3'
]
const TRACKS = [
  {discNumber: 1, position: 1, number: '1', title: 'Opening Bell', recordingId: RECORDINGS[0], lengthMs: 185000},
  {discNumber: 1, position: 2, number: '2', title: 'Neon Weather', recordingId: RECORDINGS[1], lengthMs: 219000},
  {discNumber: 2, position: 1, number: '1', title: 'After the Rain', recordingId: RECORDINGS[2], lengthMs: 264000}
]
const LABELS = ['Disc 1 · 1. Opening Bell', 'Disc 1 · 2. Neon Weather', 'Disc 2 · 1. After the Rain']
let invalidCase = 0

function fixtureCatalog() {
  return {
    async release(id) {
      assert.equal(id, RELEASE_ID)
      return {
        id,
        title: 'Signal Garden',
        artist: 'Tidal Octet',
        date: '2025-03-07',
        status: 'ready',
        releaseGroupId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',
        tracks: structuredClone(TRACKS),
        streaming: {spotify: '', appleMusic: ''}
      }
    }
  }
}

function api(env) {
  const call = async (key, path, {method = 'GET', body, campaign = 1} = {}) => {
    const response = await worker.fetch(new Request('https://example.org/api/' + path, {
      method,
      headers: {Authorization: 'Bearer ' + key, 'X-Campaign': String(campaign)},
      body: method === 'GET' ? undefined : JSON.stringify(body)
    }), env)
    const data = (response.headers.get('content-type') || '').includes('application/json')
      ? await response.json()
      : null
    return {response, data}
  }
  return {
    call,
    post: (key, path, body, campaign = 1) => call(key, path, {method: 'POST', body, campaign}),
    club: async (key, campaign = 1) => {
      const result = await call(key, 'club', {campaign})
      assert.equal(result.response.status, 200, JSON.stringify(result.data))
      return result.data
    }
  }
}

async function seedRelease(env, post, week, requestId, campaign = 1) {
  const result = await post('A', 'pick', {
    week,
    title: 'Signal Garden',
    artist: 'Tidal Octet',
    releaseId: RELEASE_ID,
    requestId
  }, campaign)
  assert.equal(result.response.status, 200, JSON.stringify(result.data))
  assert.equal(result.data.metadataStatus, 'ready')
}

function exportArchive(env, key, locationHref) {
  const nodes = {}
  const node = selector => nodes[selector] ??= {
    value: '', textContent: '', innerHTML: '', children: [], replaceChildren() {},
    append() {}, insertAdjacentHTML() {}, addEventListener() {}
  }
  const document = {querySelector: node, querySelectorAll: () => [], createElement: () => node('created')}
  class FileReader {
    async readAsDataURL(blob) {
      this.result = 'data:image/jpeg;base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64')
      this.onload()
    }
  }
  const fetch = (path, init = {}) => worker.fetch(new Request(new URL(path, 'https://example.org'), init), env)
  const source = readFileSync('public/app.mjs', 'utf8').replace(/^import (.*) from .*$/m, 'const $1=data')
  const context = {
    document,
    localStorage: {clubKey: ''},
    location: {href: locationHref},
    fetch,
    FileReader,
    Response,
    Request,
    Blob,
    URL,
    Buffer,
    TextEncoder,
    setTimeout,
    crypto,
    data
  }
  return runInNewContext(source + `
    ;(async()=>{
      let output
      download=(ext,text)=>{output={ext,text}}
      key=${JSON.stringify(key)}
      await enter()
      archive()
      await $('#json').onclick()
      return output
    })()`, context)
}

test('LINK-02 track identity stays stable across reordered multi-disc editions and isolates fallback tracks', () => {
  const keys = trackMarks.stableTrackKeys(TRACKS)
  assert.deepEqual(keys, RECORDINGS.map(id => 'recording:' + id))
  assert.equal(new Set(keys).size, 3)
  const reordered = [
    {discNumber: 2, position: 7, number: 'A1', title: 'After the Rain (Edition)', recordingId: RECORDINGS[2].toUpperCase()},
    {discNumber: 1, position: 1, number: '1', title: 'Opening Bell', recordingId: RECORDINGS[0]},
    {discNumber: 3, position: 2, number: '3', title: 'Neon Weather', recordingId: RECORDINGS[1]}
  ]
  assert.deepEqual(
    new Set(trackMarks.stableTrackKeys(reordered)),
    new Set(keys),
    'a recording keeps its identity when an edition changes disc, position, number or title'
  )
  for (const key of keys) assert.equal(trackMarks.validTrackKey(key), true)

  const duplicates = trackMarks.stableTrackKeys([
    {discNumber: 1, position: 1, title: 'Echo', recordingId: RECORDINGS[0]},
    {discNumber: 2, position: 1, title: 'Echo reprise', recordingId: RECORDINGS[0]}
  ])
  assert.equal(duplicates.length, 2)
  assert.notEqual(duplicates[0], duplicates[1])
  assert.ok(duplicates.every(trackMarks.validTrackKey))

  const first = {discNumber: 1, position: 2, number: '2', title: 'No Identifier', recordingId: ''}
  const key = trackMarks.stableTrackKeys([first])[0]
  assert.match(key, /^fallback:1:2:[0-9a-f]{16}$/)
  assert.equal(trackMarks.stableTrackKeys([{...first}])[0], key)
  const moved = trackMarks.stableTrackKeys([{...first, discNumber: 2}])[0]
  const renamed = trackMarks.stableTrackKeys([{...first, title: 'Different Song'}])[0]
  assert.notEqual(moved, key, 'a positional fallback cannot attach a mark to another disc')
  assert.notEqual(renamed, key, 'a positional fallback cannot attach a mark to another title')
  for (const invalid of ['', '../track', 'recording:nope', 'fallback:0:2:0000000000000000', 123]) {
    assert.equal(trackMarks.validTrackKey(invalid), false)
  }
})

test('LINK-02 API keeps multiple hearts and one reaction favorite atomic, attributed and idempotent', async () => {
  const env = local()
  env.ALBUM_CATALOG = fixtureCatalog()
  const {post, club} = api(env)
  await seedRelease(env, post, 2, 'marks-pick')
  const keys = trackMarks.stableTrackKeys(TRACKS)
  const initial = await club('A')
  const pickId = initial.pickIds.find(item => item.week === 2).id
  const seededRevision = initial.revision

  let result = await post('B', 'track-like', {
    week: 2, trackId: keys[0], liked: true, revision: seededRevision, requestId: 'like-b-opening'
  })
  assert.equal(result.response.status, 200, JSON.stringify(result.data))
  assert.equal(result.data.saved, true)
  assert.equal(result.data.liked, true)
  assert.equal(result.data.trackId, keys[0])
  assert.equal(result.data.revision, seededRevision + 1)
  assert.match(result.data.updated, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)

  result = await post('B', 'track-like', {
    week: 2, trackId: keys[0], liked: true, revision: seededRevision, requestId: 'like-b-opening'
  })
  assert.equal(result.response.status, 200, JSON.stringify(result.data))
  assert.equal(result.data.idempotent, true)
  assert.equal(result.data.revision, seededRevision + 1)
  assert.equal((await club('A')).events.length, initial.events.length + 1, 'a repeated request appends no event')

  result = await post('B', 'track-like', {
    week: 2, trackId: keys[0], liked: false, requestId: 'like-b-opening'
  })
  assert.equal(result.response.status, 409, 'one request ID cannot be reused for a different change')

  result = await post('B', 'track-like', {
    week: 2, trackId: keys[0], liked: true, requestId: 'like-b-opening-again'
  })
  assert.equal(result.response.status, 200)
  assert.equal(result.data.unchanged, true)
  assert.equal((await club('A')).revision, seededRevision + 1, 'liking an already liked track does not revise the album')

  assert.equal((await post('B', 'track-like', {
    week: 2, trackId: keys[1], liked: true, requestId: 'like-b-neon'
  })).response.status, 200)
  assert.equal((await post('C', 'track-like', {
    week: 2, trackId: keys[0], liked: true, requestId: 'like-c-opening'
  })).response.status, 200)

  let snapshot = await club('B')
  assert.deepEqual(
    snapshot.trackLikes.map(({updated, ...row}) => {
      assert.match(updated, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)
      return row
    }).toSorted((a, b) => a.member - b.member || a.trackId.localeCompare(b.trackId)),
    [
      {week: 2, member: 1, trackId: keys[0]},
      {week: 2, member: 1, trackId: keys[1]},
      {week: 2, member: 2, trackId: keys[0]}
    ]
  )
  assert.deepEqual(Object.keys(snapshot.trackLikes[0]).toSorted(), ['member', 'trackId', 'updated', 'week'])
  assert.equal(snapshot.members[1], 'Listener B')
  assert.equal(snapshot.members[2], 'Listener C')

  assert.equal((await post('B', 'review', {
    week: 2, reaction: 'I kept returning to two tracks.', track: LABELS[1], requestId: 'favorite-b-one'
  })).response.status, 200)
  assert.equal((await post('C', 'review', {
    week: 2, reaction: 'Free text is still a favorite.', track: 'A favorite outside the tracklist', requestId: 'favorite-c-free'
  })).response.status, 200)
  snapshot = await club('A')
  assert.equal(snapshot.reviews.find(row => row.member === 1).track, LABELS[1])
  assert.equal(snapshot.reviews.find(row => row.member === 2).track, 'A favorite outside the tracklist')

  result = await post('B', 'review', {
    week: 2, reaction: 'I kept returning to two tracks.', track: LABELS[0], requestId: 'favorite-b-two'
  })
  assert.equal(result.response.status, 200)
  snapshot = await club('A')
  assert.deepEqual(snapshot.reviews.filter(row => row.member === 1).map(row => row.track), [LABELS[0]])
  assert.equal(snapshot.reviews.find(row => row.member === 2).track, 'A favorite outside the tracklist')
  const favoriteEvent = snapshot.events.find(event => event.requestId === 'favorite-b-two')
  assert.deepEqual(favoriteEvent.changes, [{field: 'favoriteTrack', change: 'changed', visibility: 'private'}])

  result = await post('B', 'review', {
    week: 2, reaction: 'I kept returning to two tracks.', track: '', requestId: 'favorite-b-clear'
  })
  assert.equal(result.response.status, 200)
  result = await post('B', 'review', {
    week: 2, reaction: 'I kept returning to two tracks.', track: '', requestId: 'favorite-b-clear'
  })
  assert.equal(result.response.status, 200)
  assert.equal(result.data.idempotent, true)
  snapshot = await club('A')
  assert.equal(snapshot.reviews.find(row => row.member === 1).reaction, 'I kept returning to two tracks.')
  assert.equal(snapshot.reviews.find(row => row.member === 1).track, '')
  assert.deepEqual(snapshot.events.filter(event => event.requestId === 'favorite-b-clear').length, 1)

  result = await post('B', 'track-like', {
    week: 2, trackId: keys[0], liked: false, requestId: 'unlike-b-opening'
  })
  assert.equal(result.response.status, 200)
  assert.equal(result.data.liked, false)
  result = await post('B', 'track-like', {
    week: 2, trackId: keys[0], liked: false, requestId: 'unlike-b-opening'
  })
  assert.equal(result.response.status, 200)
  assert.equal(result.data.idempotent, true)
  result = await post('B', 'track-like', {
    week: 2, trackId: keys[0], liked: false, requestId: 'unlike-b-opening-again'
  })
  assert.equal(result.response.status, 200)
  assert.equal(result.data.unchanged, true)
  snapshot = await club('A')
  assert.deepEqual(snapshot.trackLikes.map(row => [row.member, row.trackId]).toSorted(), [
    [1, keys[1]],
    [2, keys[0]]
  ])
  const likeEvents = snapshot.events.filter(event => event.changes.some(change => change.field === 'trackLike'))
  assert.deepEqual(likeEvents.map(event => [event.requestId, event.action, event.changes[0].change]), [
    ['like-b-opening', 'updated', 'added'],
    ['like-b-neon', 'updated', 'added'],
    ['like-c-opening', 'updated', 'added'],
    ['unlike-b-opening', 'updated', 'removed']
  ])
  for (const event of likeEvents) {
    assert.equal(event.actor.type, 'person')
    assert.equal(event.actor.id, event.contributorId)
    assert.equal(event.entityType, 'reaction')
    assert.equal(event.entityId, pickId + ':' + event.actor.id)
    assert.equal(event.scope, 'pick')
    assert.equal(event.week, 2)
    assert.equal(event.pickId, pickId)
    assert.equal(event.changes.length, 1)
    assert.equal(event.changes[0].field, 'trackLike')
    assert.equal(event.changes[0].ref, event.actor.id === '1'
      ? (event.requestId === 'like-b-neon' ? keys[1] : keys[0])
      : keys[0])
  }
  const historyContext = {}
  runInNewContext(readFileSync('public/history-view.js', 'utf8'), historyContext)
  const historyNames = {'0': 'Listener A', '1': 'Listener B', '2': 'Listener C'}
  const formattedLike = historyContext.AlbumHistory.formatHistoryEvent(likeEvents[0], historyNames)
  assert.equal(formattedLike.occurredAt, likeEvents[0].occurredAt)
  assert.equal(formattedLike.sequence, likeEvents[0].sequence)
  assert.equal(formattedLike.summary, 'Listener B liked a track on the album.')
  assert.deepEqual(Array.from(formattedLike.details), ['Track liked'])
  assert.equal(historyContext.AlbumHistory.formatHistoryEvent(likeEvents.at(-1), historyNames).details[0], 'Track heart removed')

  for (const [body, status] of [
    [{week: 2, trackId: keys[0], liked: 'yes'}, 400],
    [{week: 2, trackId: '../bad', liked: true}, 400],
    [{week: 0, trackId: keys[0], liked: true}, 400],
    [{week: 2, trackId: 'recording:dddddddd-dddd-4ddd-8ddd-dddddddddddd', liked: true}, 409],
    [{week: 4, trackId: keys[0], liked: true}, 409],
    [{week: 2, trackId: keys[0], liked: true, revision: seededRevision}, 409]
  ]) {
    result = await post('C', 'track-like', {...body, requestId: 'invalid-' + invalidCase++})
    assert.equal(result.response.status, status, JSON.stringify({body, data: result.data}))
  }

  const beforeFailure = await club('A')
  await env.DB.prepare(`CREATE TRIGGER track_mark_failure BEFORE INSERT ON album_events
    WHEN NEW.entity_type='reaction' AND NEW.changes LIKE '%trackLike%'
    BEGIN SELECT RAISE(ABORT,'forced history failure'); END`).bind().run()
  result = await post('C', 'track-like', {
    week: 2, trackId: keys[1], liked: true, requestId: 'like-c-forced-failure'
  })
  assert.equal(result.response.status, 500)
  assert.equal(result.data.error, 'History could not be recorded. No changes were saved.')
  snapshot = await club('A')
  assert.equal(snapshot.revision, beforeFailure.revision, 'a failed event rolls back the revision claim')
  assert.deepEqual(snapshot.trackLikes, beforeFailure.trackLikes, 'a failed event stores no heart')
  assert.equal(snapshot.events.length, beforeFailure.events.length)
  await env.DB.prepare('DROP TRIGGER track_mark_failure').bind().run()
  result = await post('C', 'track-like', {
    week: 2, trackId: keys[1], liked: true, requestId: 'like-c-forced-failure'
  })
  assert.equal(result.response.status, 200, JSON.stringify(result.data))
  snapshot = await club('A')
  assert.equal(snapshot.events.filter(event => event.requestId === 'like-c-forced-failure').length, 1)
  assert.ok(snapshot.trackLikes.some(row => row.member === 2 && row.trackId === keys[1]))
})

test('LINK-02 marks respect membership, campaign isolation and member filtering across permissions', async () => {
  const env = local()
  env.ALBUM_CATALOG = fixtureCatalog()
  const {post, club} = api(env)
  const keys = trackMarks.stableTrackKeys(TRACKS)
  await seedRelease(env, post, 1, 'scope-pick-1')
  await seedRelease(env, post, 2, 'scope-pick-2')
  for (const [key, week, trackId, requestId] of [
    ['B', 1, keys[0], 'scope-b-1'],
    ['C', 1, keys[1], 'scope-c-1'],
    ['B', 2, keys[2], 'scope-b-2']
  ]) {
    const result = await post(key, 'track-like', {week, trackId, liked: true, requestId})
    assert.equal(result.response.status, 200, JSON.stringify(result.data))
  }

  const second = await post('A', 'campaigns', {
    name: 'Fictional Second Marks Club',
    start: '2027-01-04',
    weeks: 4,
    members: [1, 2]
  })
  assert.equal(second.response.status, 200)
  const secondId = second.data.id
  await seedRelease(env, post, 1, 'scope-second-pick', secondId)
  let result = await post('B', 'track-like', {
    week: 1, trackId: keys[0], liked: true, requestId: 'scope-second-b'
  }, secondId)
  assert.equal(result.response.status, 200, JSON.stringify(result.data))

  let firstClub = await club('A')
  assert.deepEqual(firstClub.trackLikes.map(row => row.week), [1, 1, 2])
  let otherClub = await club('A', secondId)
  assert.deepEqual(otherClub.trackLikes.map(row => [row.week, row.member, row.trackId]), [[1, 1, keys[0]]])
  assert.deepEqual(firstClub.events.filter(event => event.changes.some(change => change.field === 'trackLike')).length, 3)
  assert.deepEqual(otherClub.events.filter(event => event.changes.some(change => change.field === 'trackLike')).length, 1)

  const outsider = await post('A', 'keys', {name: 'Outside Track Marks Listener'})
  assert.equal(outsider.response.status, 200)
  assert.equal((await post(outsider.data.key, 'track-like', {
    week: 1, trackId: keys[0], liked: true, requestId: 'outsider-like'
  })).response.status, 403)

  result = await post('A', 'membership', {
    listener: 1, week: 1, action: 'remove', history: 'joined', requestId: 'scope-remove-b'
  })
  assert.equal(result.response.status, 200, JSON.stringify(result.data))
  const limited = await club('B')
  assert.deepEqual(limited.visibleWeeks, [1])
  assert.deepEqual(limited.trackLikes.map(row => row.week), [1, 1])
  assert.ok(limited.trackLikes.every(row => row.week === 1))
  assert.doesNotMatch(JSON.stringify(limited.trackLikes), /"week":2/)

  result = await post('A', 'membership', {
    listener: 1, week: 1, action: 'access', history: 'revoke', requestId: 'scope-revoke-b'
  })
  assert.equal(result.response.status, 200, JSON.stringify(result.data))
  assert.equal((await api(env).call('B', 'club')).response.status, 403)
  assert.equal((await post('B', 'track-like', {
    week: 1, trackId: keys[2], liked: true, requestId: 'revoked-b-like'
  })).response.status, 403)
  firstClub = await club('C')
  assert.ok(firstClub.trackLikes.some(row => row.member === 1 && row.week === 1))
  assert.equal(firstClub.members[1], 'Listener B')
  assert.ok(firstClub.trackLikes.some(row => row.week === 2), 'remaining authorized members still see shared marks they may read')
  assert.equal((await club('B', secondId)).trackLikes.length, 1, 'revocation in one club leaves another club intact')
})

test('LINK-02 archives remain compatible with v2, v3 and offline recap while restoring minimized likes', async t => {
  const env = local()
  env.ALBUM_CATALOG = fixtureCatalog()
  const {post} = api(env)
  const keys = trackMarks.stableTrackKeys(TRACKS)
  await seedRelease(env, post, 1, 'archive-pick-1')
  await seedRelease(env, post, 2, 'archive-pick-2')
  for (const [key, week, trackId, requestId] of [
    ['B', 1, keys[0], 'archive-b-1'],
    ['C', 1, keys[1], 'archive-c-1'],
    ['B', 2, keys[2], 'archive-b-2']
  ]) {
    const result = await post(key, 'track-like', {week, trackId, liked: true, requestId})
    assert.equal(result.response.status, 200, JSON.stringify(result.data))
  }
  assert.equal((await post('A', 'membership', {
    listener: 1, week: 1, action: 'remove', history: 'joined', requestId: 'archive-remove-b'
  })).response.status, 200)

  const ownerFile = await exportArchive(env, 'A', 'https://example.org/?club=1')
  assert.equal(ownerFile.ext, 'json')
  const snapshot = JSON.parse(ownerFile.text)
  assert.equal(snapshot.version, 3)
  assert.equal(snapshot.trackLikes.length, 3)
  assert.deepEqual(snapshot.trackLikes.map(row => [row.week, row.member, row.trackId]), [
    [1, 1, keys[0]],
    [1, 2, keys[1]],
    [2, 1, keys[2]]
  ])
  for (const row of snapshot.trackLikes) {
    assert.deepEqual(Object.keys(row).toSorted(), ['member', 'trackId', 'updated', 'week'])
    assert.match(row.updated, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)
  }

  const memberFile = await exportArchive(env, 'B', 'https://example.org/?club=1')
  const memberSnapshot = JSON.parse(memberFile.text)
  assert.equal(memberSnapshot.version, 3)
  assert.deepEqual(memberSnapshot.visibleWeeks, [1])
  assert.ok(memberSnapshot.trackLikes.every(row => row.week === 1))
  assert.doesNotMatch(memberFile.text, new RegExp(keys[2]))

  const restoredDb = new DatabaseSync(':memory:')
  t.after(() => restoredDb.close())
  restore(restoredDb, snapshot)
  const restoredLikes = restoredDb.prepare(
    'SELECT campaign,week,member,track_id,updated FROM track_likes ORDER BY week,member,track_id'
  ).all().map(row => ({...row}))
  assert.deepEqual(restoredLikes, snapshot.trackLikes
    .map(row => ({campaign: 1, week: row.week, member: row.member, track_id: row.trackId, updated: row.updated}))
    .toSorted((a, b) => a.week - b.week || a.member - b.member || a.track_id.localeCompare(b.track_id)))
  restoredDb.exec(readFileSync('schema.sql', 'utf8'))
  assert.equal(restoredDb.prepare('SELECT count(*) AS n FROM track_likes').get().n, 3, 'reapplying schema preserves likes')
  assert.equal(restoredDb.prepare('SELECT count(*) AS n FROM album_events').get().n, snapshot.events.length)

  const beforeLikes = structuredClone(snapshot)
  delete beforeLikes.trackLikes
  const beforeDb = new DatabaseSync(':memory:')
  t.after(() => beforeDb.close())
  restore(beforeDb, beforeLikes)
  assert.equal(beforeDb.prepare('SELECT count(*) AS n FROM track_likes').get().n, 0)
  assert.equal(beforeDb.prepare('SELECT count(*) AS n FROM records').get().n, snapshot.picks.length)

  const legacy = structuredClone(snapshot)
  legacy.version = 2
  delete legacy.trackLikes
  delete legacy.events
  delete legacy.identities
  delete legacy.pickIds
  delete legacy.historyCoverage
  delete legacy.revision
  const legacyDb = new DatabaseSync(':memory:')
  t.after(() => legacyDb.close())
  restore(legacyDb, legacy)
  assert.equal(legacyDb.prepare('SELECT count(*) AS n FROM track_likes').get().n, 0)
  assert.equal(legacyDb.prepare('SELECT count(*) AS n FROM album_events').get().n, 0)

  const v2WithLikes = structuredClone(legacy)
  v2WithLikes.trackLikes = structuredClone(snapshot.trackLikes)
  const v2LikesDb = new DatabaseSync(':memory:')
  t.after(() => v2LikesDb.close())
  restore(v2LikesDb, v2WithLikes)
  assert.equal(v2LikesDb.prepare('SELECT count(*) AS n FROM track_likes').get().n, 3)

  for (const mutate of [
    value => { value.trackLikes = {} },
    value => { value.trackLikes.push(structuredClone(value.trackLikes[0])) },
    value => { value.trackLikes[0].trackId = '../bad' },
    value => { value.trackLikes[0].member = 99 },
    value => { value.trackLikes[0].week = 99 }
  ]) {
    const broken = structuredClone(snapshot)
    mutate(broken)
    const db = new DatabaseSync(':memory:')
    t.after(() => db.close())
    assert.throws(() => restore(db, broken), /Invalid track likes|Invalid track like/)
  }

  const model = buildModel(snapshot)
  assert.equal(model.events.length, snapshot.events.length)
  assert.equal(model.coverage.historyAvailable, true)
  assert.doesNotMatch(JSON.stringify(model), /Opening Bell|After the Rain/)
})

async function setViewport(browser, width, height) {
  if (width <= 820) await browser.resize(width, height, 1, width, height)
  else await browser.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false, screenWidth: width, screenHeight: height
  })
}

async function pressEnter(browser) {
  const common = {key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13}
  await browser.send('Input.dispatchKeyEvent', {type: 'keyDown', text: '\r', unmodifiedText: '\r', ...common})
  await browser.send('Input.dispatchKeyEvent', {type: 'keyUp', ...common})
}

async function capture(browser, name) {
  const dir = process.env.ALBUM_TRACK_MARKS_SCREENSHOT_DIR
  if (!dir) return
  await browser.wait(120)
  mkdirSync(dir, {recursive: true})
  const shot = await browser.send('Page.captureScreenshot', {format: 'png'})
  writeFileSync(join(dir, name + '.png'), Buffer.from(shot.data, 'base64'))
}

test('LINK-02 Bar and Simple show attributed hearts and one favorite with keyboard and tap controls at both widths',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    const keys = trackMarks.stableTrackKeys(TRACKS)
    app.env.ALBUM_CATALOG = fixtureCatalog()
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    await send('Page.addScriptToEvaluateOnNewDocument', {source: "localStorage.setItem('clubKey','B')"})

    const today = new Date()
    const mondayOffset = (today.getUTCDay() + 6) % 7
    const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - mondayOffset - 7))
      .toISOString().slice(0, 10)

    const findButton = `(action, trackId) => Array.from(document.querySelectorAll('main [data-track-mark]'))
      .find(button => button.dataset.trackMark === action && button.dataset.trackId === trackId)`
    const waitForButton = async (action, trackId, pressed, label) => {
      await waitFor(`(() => {
        const button = (${findButton})(${JSON.stringify(action)}, ${JSON.stringify(trackId)})
        return button && button.getAttribute('aria-pressed') === ${JSON.stringify(String(pressed))}
      })()`, label)
    }

    for (const view of ['bar', 'simple']) {
      for (const width of [375, 1280]) {
        const height = width === 375 ? 812 : 800
        await setViewport(browser, width, height)
        const campaign = await app.call('A', 'campaigns', {
          name: `Fictional Track Marks ${view} ${width}`,
          start,
          weeks: 8,
          members: [1, 2]
        })
        app.setCampaign(campaign.id)
        for (const week of [1, 2]) {
          await app.call('A', 'pick', {
            week,
            title: week === 2 ? 'Signal Garden' : 'Signal Garden Preview',
            artist: 'Tidal Octet',
            releaseId: RELEASE_ID,
            requestId: `ui-pick-${view}-${width}-${week}`
          })
        }
        await app.call('C', 'review', {
          week: 2,
          reaction: 'The closer is my favorite on this pressing.',
          track: LABELS[2],
          requestId: `ui-c-review-${view}-${width}`
        })
        await app.call('C', 'track-like', {
          week: 2, trackId: keys[0], liked: true, requestId: `ui-c-like-${view}-${width}`
        })
        await app.call('C', 'track-like', {
          week: 1, trackId: keys[0], liked: true, requestId: `ui-c-previous-like-${view}-${width}`
        })

        const url = app.origin + (view === 'bar' ? '/prototype.html' : '/simple') + '?club=' + campaign.id + '&week=2'
        await send('Page.navigate', {url})
        await waitFor(`document.querySelectorAll('main .release-extras[data-release-week="2"] .track-list li').length === 3
          && document.querySelectorAll('main .release-extras[data-release-week="2"] [data-track-mark]').length === 6`,
        `${view} ${width} track marks`)

        assert.equal(await evaluate(`(${findButton})('like', ${JSON.stringify(keys[0])}).getAttribute('aria-label')`),
          'Like ' + LABELS[0])
        assert.equal(await evaluate(`(${findButton})('favorite', ${JSON.stringify(keys[0])}).getAttribute('aria-label')`),
          'Favorite ' + LABELS[0])
        assert.equal(await evaluate(`(${findButton})('like', ${JSON.stringify(keys[0])}).getAttribute('aria-pressed')`), 'false')

        const initialAttribution = await evaluate(`(() => {
          const root = document.querySelector('main .release-extras[data-release-week="2"]')
          const row = Array.from(root.querySelectorAll('.track-list li'))
            .find(item => item.dataset.trackId === ${JSON.stringify(keys[0])})
          return {
            likers: row.querySelector('.track-likers')?.getAttribute('aria-label'),
            initials: Array.from(row.querySelectorAll('.track-likers .track-member')).map(node => node.textContent.trim()),
            favorites: Array.from(root.querySelectorAll('.track-list li'))
              .find(item => item.dataset.trackId === ${JSON.stringify(keys[2])})
              .querySelector('.track-favorites')?.getAttribute('aria-label')
          }
        })()`)
        assert.equal(initialAttribution.likers, 'Liked by Listener C')
        assert.deepEqual(initialAttribution.initials, ['LC'])
        assert.equal(initialAttribution.favorites, 'Favorite track of Listener C')

        await evaluate(`(${findButton})('favorite', ${JSON.stringify(keys[0])}).click()`)
        await waitFor("Boolean(document.querySelector('dialog[open]'))", `${view} favorite opens reaction form`)
        const draft = await evaluate(`({
          track: document.querySelector('#track-field').value,
          choice: document.querySelector('#favorite-track-choice').value,
          reaction: document.querySelector('[name=reaction]').value
        })`)
        assert.deepEqual(draft, {track: LABELS[0], choice: LABELS[0], reaction: ''},
          'choosing a favorite without a reaction opens the existing reaction form instead of inventing a reaction')
        await evaluate(`(() => {
          const field = document.querySelector('[name=reaction]')
          field.value = 'This opening track kept me at the bar.'
          field.dispatchEvent(new Event('input', {bubbles: true}))
          document.querySelector('dialog[open] form').requestSubmit()
        })()`)
        await waitFor(`!document.querySelector('dialog[open]')`, `${view} reaction saved`)
        await waitForButton('favorite', keys[0], true, `${view} favorite saved`)

        await evaluate(`(${findButton})('favorite', ${JSON.stringify(keys[1])}).click()`)
        await waitForButton('favorite', keys[1], true, `${view} favorite moved`)
        await waitForButton('favorite', keys[0], false, `${view} previous favorite cleared`)
        let saved = await app.call('A', 'club')
        let mine = saved.reviews.find(row => row.week === 2 && row.member === 1)
        assert.equal(mine.reaction, 'This opening track kept me at the bar.')
        assert.equal(mine.track, LABELS[1], 'one reaction row holds the single favorite')
        assert.equal(saved.reviews.filter(row => row.week === 2 && row.member === 1).length, 1)
        const notesText = await evaluate(view === 'bar'
          ? "document.querySelector('#notes [data-notes-body]')?.textContent"
          : "document.querySelector('main details[data-club-notes]')?.textContent")
        assert.match(notesText, new RegExp(LABELS[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
        assert.doesNotMatch(notesText, new RegExp(LABELS[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))

        await evaluate(`(${findButton})('like', ${JSON.stringify(keys[0])}).click()`)
        await waitForButton('like', keys[0], true, `${view} first heart`)
        await evaluate(`(${findButton})('like', ${JSON.stringify(keys[1])}).focus()`)
        await pressEnter(browser)
        await waitForButton('like', keys[1], true, `${view} keyboard second heart`)
        assert.equal(await evaluate(`document.activeElement.dataset.trackMark + ':' + document.activeElement.dataset.trackId`),
          'like:' + keys[1], 'redrawing the tracklist keeps keyboard focus on the pressed heart')
        saved = await app.call('A', 'club')
        assert.deepEqual(saved.trackLikes.filter(row => row.week === 2 && row.member === 1).map(row => row.trackId).toSorted(),
          [keys[0], keys[1]].toSorted())

        await send('Page.reload')
        await waitFor(`document.querySelectorAll('main [data-track-mark]').length === 6`, `${view} marks after reload`)
        await waitForButton('like', keys[1], true, `${view} multiple hearts persisted`)
        const visible = await evaluate(`(() => {
          const root = document.querySelector('main .release-extras[data-release-week="2"]')
          const rows = Array.from(root.querySelectorAll('.track-list li'))
          const first = rows.find(item => item.dataset.trackId === ${JSON.stringify(keys[0])})
          const second = rows.find(item => item.dataset.trackId === ${JSON.stringify(keys[2])})
          const badges = Array.from(first.querySelectorAll('.track-likers .track-member'))
          const buttons = Array.from(root.querySelectorAll('[data-track-mark]'))
          const rects = buttons.map(button => {
            const rect = button.getBoundingClientRect()
            return {width: rect.width, height: rect.height}
          })
          const styles = badges.map(node => getComputedStyle(node).backgroundColor)
          const scroll = root.querySelector('.tracklist-scroll')
          const extras = root
          return {
            likers: first.querySelector('.track-likers')?.getAttribute('aria-label'),
            badges: badges.map(node => ({
              member: node.dataset.member,
              hue: node.dataset.memberHue,
              text: node.textContent.trim(),
              label: node.getAttribute('title'),
              hiddenFromAssistiveTech: node.getAttribute('aria-hidden')
            })),
            favorite: second.querySelector('.track-favorites')?.getAttribute('aria-label'),
            favoriteBadges: Array.from(second.querySelectorAll('.track-favorites .track-member'))
              .map(node => node.textContent.trim()),
            rects,
            styles,
            documentOverflow: document.documentElement.scrollWidth - innerWidth,
            tracklistOverflow: scroll.scrollWidth - scroll.clientWidth,
            extrasRight: extras.getBoundingClientRect().right,
            viewport: innerWidth
          }
        })()`)
        assert.equal(visible.likers, 'Liked by Listener B and Listener C')
        assert.deepEqual(visible.badges.map(badge => [badge.member, badge.text, badge.label, badge.hiddenFromAssistiveTech]), [
          ['1', 'LB', 'Listener B', 'true'],
          ['2', 'LC', 'Listener C', 'true']
        ])
        assert.notEqual(visible.badges[0].hue, visible.badges[1].hue)
        assert.notEqual(visible.styles[0], visible.styles[1])
        assert.ok(visible.styles.every(color => color !== 'rgba(0, 0, 0, 0)'))
        assert.equal(visible.favorite, 'Favorite track of Listener C')
        assert.deepEqual(visible.favoriteBadges, ['LC'])
        assert.ok(visible.rects.every(rect => rect.width >= 44 && rect.height >= 44),
          JSON.stringify(visible.rects))
        assert.ok(visible.documentOverflow <= 1, 'document fits '+width+'px without horizontal overflow')
        assert.ok(visible.tracklistOverflow <= 1, 'tracklist fits '+width+'px without horizontal overflow')
        assert.ok(visible.extrasRight <= visible.viewport + 1, 'track controls stay inside the viewport')

        await capture(browser, `track-marks-${view}-${width}`)
        await evaluate("document.querySelector('main .release-extras[data-release-week=\"2\"] .tracklist-panel').scrollIntoView({block:'center'})")
        await capture(browser, `track-marks-panel-${view}-${width}`)

        await evaluate(`(${findButton})('favorite', ${JSON.stringify(keys[1])}).focus()`)
        await waitFor(`document.activeElement?.dataset.trackMark === 'favorite'
          && document.activeElement?.dataset.trackId === ${JSON.stringify(keys[1])}`, `${view} favorite focused`)
        await pressEnter(browser)
        await waitForButton('favorite', keys[1], false, `${view} keyboard favorite unmarked`)
        assert.equal(await evaluate(`document.activeElement.dataset.trackMark + ':' + document.activeElement.dataset.trackId`),
          'favorite:' + keys[1])
        saved = await app.call('A', 'club')
        mine = saved.reviews.find(row => row.week === 2 && row.member === 1)
        assert.equal(mine.reaction, 'This opening track kept me at the bar.')
        assert.equal(mine.track, '')

        await evaluate(`(${findButton})('like', ${JSON.stringify(keys[0])}).focus()`)
        await waitFor(`document.activeElement?.dataset.trackMark === 'like'
          && document.activeElement?.dataset.trackId === ${JSON.stringify(keys[0])}`, `${view} heart focused`)
        await pressEnter(browser)
        await waitForButton('like', keys[0], false, `${view} keyboard heart unmarked`)
        saved = await app.call('A', 'club')
        assert.deepEqual(saved.trackLikes.filter(row => row.week === 2 && row.member === 1).map(row => row.trackId),
          [keys[1]], 'only the selected heart is removed')

        if (view === 'bar') {
          await evaluate("document.querySelector('#previous-pick').click()")
          await waitFor("document.querySelector('#previous-record')?.open && document.querySelector('#previous-record .release-extras .track-likers .track-member')", 'previous marks visible')
          const previous = await evaluate(`({
            controls: document.querySelectorAll('#previous-record [data-track-mark]').length,
            label: document.querySelector('#previous-record .track-likers')?.getAttribute('aria-label')
          })`)
          assert.deepEqual(previous, {controls: 0, label: 'Liked by Listener C'})
          await evaluate("document.querySelector('#previous-record').close()")
          await waitFor("!document.querySelector('#previous-record').open && document.activeElement?.id === 'previous-pick'", 'previous dialog focus restored')
        }
      }
    }
  })
