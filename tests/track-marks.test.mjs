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
import {buildModel,buildRecap,renderRecap} from '../recap.mjs'
import {DEEZER_ALBUM_ENDPOINT,ITUNES_LOOKUP_ENDPOINT,createAlbumCatalog} from '../album-catalog.mjs'
import * as data from '../public/data.mjs'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

const RELEASE_ID = '44444444-4444-4444-8444-444444444444'
const SECOND_RELEASE_ID = '55555555-5555-4555-8555-555555555555'
const RECORDINGS = [
  'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
  'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',
  'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',
  'cccccccc-cccc-4ccc-8ccc-ccccccccccc4'
]
const TRACKS = [
  {discNumber: 1, position: 1, number: '1', title: 'Opening Bell', recordingId: RECORDINGS[0], lengthMs: 185000},
  {discNumber: 1, position: 2, number: '2', title: 'Neon Weather', recordingId: RECORDINGS[1], lengthMs: 219000},
  {discNumber: 2, position: 1, number: '1', title: 'After the Rain', recordingId: RECORDINGS[2], lengthMs: 264000}
]
const LABELS = ['Disc 1 · 1. Opening Bell', 'Disc 1 · 2. Neon Weather', 'Disc 2 · 1. After the Rain']
const SECOND_TRACKS = [
  {discNumber: 1, position: 1, number: '1', title: 'Neon Weather (Second Pressing)', recordingId: RECORDINGS[1], lengthMs: 221000},
  {discNumber: 1, position: 2, number: '2', title: 'New Bonus', recordingId: RECORDINGS[3], lengthMs: 188000}
]
const SECOND_LABELS = ['1. Neon Weather (Second Pressing)', '2. New Bonus']
let invalidCase = 0

function fixtureCatalog() {
  return {
    async release(id) {
      assert.ok([RELEASE_ID, SECOND_RELEASE_ID].includes(id))
      const second = id === SECOND_RELEASE_ID
      return {
        id,
        title: 'Signal Garden',
        artist: 'Tidal Octet',
        date: '2025-03-07',
        status: 'ready',
        releaseGroupId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',
        tracks: structuredClone(second ? SECOND_TRACKS : TRACKS),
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
  assert.deepEqual(keys, RECORDINGS.slice(0, TRACKS.length).map(id => 'recording:' + id))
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
    {discNumber: 1, position: 1, title: 'Main Theme', recordingId: RECORDINGS[0]},
    {discNumber: 2, position: 1, title: 'Hidden Reprise', recordingId: RECORDINGS[0]}
  ])
  assert.equal(duplicates.length, 2)
  assert.equal(duplicates[0], duplicates[1], 'duplicate appearances of one recording deliberately share one stable key')
  assert.ok(duplicates.every(trackMarks.validTrackKey))
  const reorderedDuplicates = trackMarks.stableTrackKeys([
    {discNumber: 2, position: 4, title: 'Hidden Reprise', recordingId: RECORDINGS[0]},
    {discNumber: 1, position: 1, title: 'Main Theme', recordingId: RECORDINGS[0]}
  ])
  assert.deepEqual(reorderedDuplicates, duplicates)
  assert.equal(trackMarks.trackLabel(
    {discNumber: 2, position: 4, number: 'B2', title: 'Hidden Reprise'},
    [{discNumber: 1, position: 1, number: 'A1', title: 'Main Theme'}, {discNumber: 2, position: 4, number: 'B2', title: 'Hidden Reprise'}]
  ), 'Disc 2 · B2. Hidden Reprise')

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
  const like = (key, body) => post(key, 'track-like', {pickId, ...body})

  let result = await like('B', {
    week: 2, trackId: keys[0], liked: true, revision: seededRevision, requestId: 'like-b-opening'
  })
  assert.equal(result.response.status, 200, JSON.stringify(result.data))
  assert.equal(result.data.saved, true)
  assert.equal(result.data.liked, true)
  assert.equal(result.data.trackId, keys[0])
  assert.equal(result.data.pickId, pickId)
  assert.equal(result.data.revision, seededRevision + 1)
  assert.match(result.data.updated, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)

  result = await like('B', {
    week: 2, trackId: keys[0], liked: true, revision: seededRevision, requestId: 'like-b-opening'
  })
  assert.equal(result.response.status, 200, JSON.stringify(result.data))
  assert.equal(result.data.idempotent, true)
  assert.equal(result.data.revision, seededRevision + 1)
  assert.equal((await club('A')).events.length, initial.events.length + 1, 'a repeated request appends no event')

  result = await like('B', {
    week: 2, trackId: keys[0], liked: false, requestId: 'like-b-opening'
  })
  assert.equal(result.response.status, 409, 'one request ID cannot be reused for a different change')

  result = await like('B', {
    week: 2, trackId: keys[0], liked: true, requestId: 'like-b-opening-again'
  })
  assert.equal(result.response.status, 200)
  assert.equal(result.data.unchanged, true)
  assert.equal((await club('A')).revision, seededRevision + 1, 'liking an already liked track does not revise the album')

  assert.equal((await like('B', {
    week: 2, trackId: keys[1], liked: true, requestId: 'like-b-neon'
  })).response.status, 200)
  assert.equal((await like('C', {
    week: 2, trackId: keys[0], liked: true, requestId: 'like-c-opening'
  })).response.status, 200)

  let snapshot = await club('B')
  assert.deepEqual(
    snapshot.trackLikes.map(({updated, ...row}) => {
      assert.match(updated, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)
      return row
    }).toSorted((a, b) => a.member - b.member || a.trackId.localeCompare(b.trackId)),
    [
      {week: 2, pickId, member: 1, trackId: keys[0], label: LABELS[0]},
      {week: 2, pickId, member: 1, trackId: keys[1], label: LABELS[1]},
      {week: 2, pickId, member: 2, trackId: keys[0], label: LABELS[0]}
    ]
  )
  assert.deepEqual(Object.keys(snapshot.trackLikes[0]).toSorted(), ['label', 'member', 'pickId', 'trackId', 'updated', 'week'])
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

  result = await like('B', {
    week: 2, trackId: keys[0], liked: false, requestId: 'unlike-b-opening'
  })
  assert.equal(result.response.status, 200)
  assert.equal(result.data.liked, false)
  result = await like('B', {
    week: 2, trackId: keys[0], liked: false, requestId: 'unlike-b-opening'
  })
  assert.equal(result.response.status, 200)
  assert.equal(result.data.idempotent, true)
  result = await like('B', {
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
    [{week: 2, trackId: keys[0], liked: true, pickId: 'bad'}, 400],
    [{week: 2, trackId: 'recording:dddddddd-dddd-4ddd-8ddd-dddddddddddd', liked: true}, 409],
    [{week: 4, trackId: keys[0], liked: true}, 409],
    [{week: 2, trackId: keys[0], liked: true, revision: seededRevision}, 409],
    [{week: 2, trackId: keys[0], liked: true, pickId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'}, 409]
  ]) {
    result = await like('C', {...body, requestId: 'invalid-' + invalidCase++})
    assert.equal(result.response.status, status, JSON.stringify({body, data: result.data}))
  }
  assert.equal((await post('C', 'track-like', {
    week: 2, trackId: keys[0], liked: true, requestId: 'missing-pick-id'
  })).response.status, 409)

  const beforeFailure = await club('A')
  await env.DB.prepare(`CREATE TRIGGER track_mark_failure BEFORE INSERT ON album_events
    WHEN NEW.entity_type='reaction' AND NEW.changes LIKE '%trackLike%'
    BEGIN SELECT RAISE(ABORT,'forced history failure'); END`).bind().run()
  result = await like('C', {
    week: 2, trackId: keys[1], liked: true, requestId: 'like-c-forced-failure'
  })
  assert.equal(result.response.status, 500)
  assert.equal(result.data.error, 'History could not be recorded. No changes were saved.')
  snapshot = await club('A')
  assert.equal(snapshot.revision, beforeFailure.revision, 'a failed event rolls back the revision claim')
  assert.deepEqual(snapshot.trackLikes, beforeFailure.trackLikes, 'a failed event stores no heart')
  assert.equal(snapshot.events.length, beforeFailure.events.length)
  await env.DB.prepare('DROP TRIGGER track_mark_failure').bind().run()
  result = await like('C', {
    week: 2, trackId: keys[1], liked: true, requestId: 'like-c-forced-failure'
  })
  assert.equal(result.response.status, 200, JSON.stringify(result.data))
  snapshot = await club('A')
  assert.equal(snapshot.events.filter(event => event.requestId === 'like-c-forced-failure').length, 1)
  assert.ok(snapshot.trackLikes.some(row => row.member === 2 && row.trackId === keys[1]))
})

test('LINK-02 replacement scopes hearts to the new pick occurrence without ghosts', async () => {
  const env = local()
  env.ALBUM_CATALOG = fixtureCatalog()
  const {post, club} = api(env)
  await seedRelease(env, post, 2, 'replace-pick-seed')
  const keys = trackMarks.stableTrackKeys(TRACKS)
  const initial = await club('A')
  const oldPickId = initial.pickIds.find(item => item.week === 2).id
  let result = await post('B', 'track-like', {
    week: 2, pickId: oldPickId, trackId: keys[0], liked: true, requestId: 'replace-old-heart'
  })
  assert.equal(result.response.status, 200, JSON.stringify(result.data))

  const beforeReplace = await club('A')
  result = await post('A', 'pick', {
    week: 2,
    title: 'Signal Garden',
    artist: 'Tidal Octet',
    // Re-select the same edition explicitly. A manual replacement must not
    // inherit the prior album's tracklist or links.
    releaseId: RELEASE_ID,
    replace: true,
    revision: beforeReplace.revision,
    requestId: 'replace-new-occurrence'
  })
  assert.equal(result.response.status, 200, JSON.stringify(result.data))
  const replaced = await club('B')
  const newPickId = replaced.pickIds.find(item => item.week === 2).id
  assert.notEqual(newPickId, oldPickId)
  assert.deepEqual(replaced.trackLikes, [], 'the old occurrence’s heart cannot appear on the replacement pick')
  const oldLike = replaced.events.find(event => event.requestId === 'replace-old-heart')
  const replacement = replaced.events.find(event => event.requestId === 'replace-new-occurrence')
  assert.equal(oldLike.pickId, oldPickId)
  assert.equal(oldLike.entityId, oldPickId + ':1')
  assert.equal(replacement.action, 'replaced')
  assert.equal(replacement.pickId, newPickId)
  assert.equal(replacement.replacesPickId, oldPickId)
  assert.deepEqual(
    env.DB.prepare('SELECT pick_id,member,track_id FROM track_like_marks WHERE campaign=1 AND week=2').all().results
      .map(row => ({...row})),
    [{pick_id: oldPickId, member: 1, track_id: keys[0]}],
    'the old heart remains attached to the historical pick occurrence'
  )

  result = await post('B', 'track-like', {
    week: 2, pickId: newPickId, trackId: keys[0], liked: true, requestId: 'replace-new-heart'
  })
  assert.equal(result.response.status, 200, JSON.stringify(result.data))
  let current = await club('B')
  assert.deepEqual(current.trackLikes.map(row => [row.pickId, row.member, row.trackId]), [[newPickId, 1, keys[0]]])
  assert.equal(current.events.find(event => event.requestId === 'replace-new-heart').pickId, newPickId)

  result = await post('B', 'track-like', {
    week: 2, pickId: oldPickId, trackId: keys[0], liked: true, requestId: 'replace-old-heart'
  })
  assert.equal(result.response.status, 200, 'an idempotent retry of the historical request remains idempotent')
  assert.equal(result.data.idempotent, true)
  current = await club('B')
  assert.deepEqual(current.trackLikes.map(row => [row.pickId, row.member, row.trackId]), [[newPickId, 1, keys[0]]])
  const archived = JSON.parse((await exportArchive(env, 'A', 'https://example.org/?club=1')).text)
  assert.deepEqual(archived.trackLikes.map(row => [row.pickId, row.member, row.trackId]), [[newPickId, 1, keys[0]]])
  assert.ok(archived.events.some(event => event.requestId === 'replace-old-heart' && event.pickId === oldPickId))
  const restored = new DatabaseSync(':memory:')
  try {
    restore(restored, archived)
    assert.deepEqual(
      restored.prepare('SELECT pick_id,member,track_id FROM track_like_marks').all().map(row => ({...row})),
      [{pick_id: newPickId, member: 1, track_id: keys[0]}]
    )
  } finally {
    restored.close()
  }
})

test('LINK-02 edition edits keep orphaned hearts attributed and removable', async () => {
  const env = local()
  env.ALBUM_CATALOG = fixtureCatalog()
  const {post, club} = api(env)
  await seedRelease(env, post, 2, 'edition-pick')
  const keys = trackMarks.stableTrackKeys(TRACKS)
  const initial = await club('A')
  const pickId = initial.pickIds.find(item => item.week === 2).id
  for (const [key, trackId, requestId] of [
    ['B', keys[0], 'edition-b-opening'],
    ['B', keys[2], 'edition-b-rain'],
    ['C', keys[1], 'edition-c-neon']
  ]) {
    const result = await post(key, 'track-like', {
      week: 2, pickId, trackId, liked: true, requestId
    })
    assert.equal(result.response.status, 200, JSON.stringify(result.data))
  }
  const beforeEdit = await club('A')
  const edit = await post('A', 'pick', {
    week: 2,
    title: 'Signal Garden',
    artist: 'Tidal Octet',
    releaseId: SECOND_RELEASE_ID,
    revision: beforeEdit.revision,
    requestId: 'edition-two'
  })
  assert.equal(edit.response.status, 200, JSON.stringify(edit.data))
  assert.equal(edit.data.metadataStatus, 'ready')

  const edited = await club('B')
  const details = edited.releaseDetails.find(item => item.week === 2)
  assert.deepEqual(details.tracks.map(track => track.title), SECOND_TRACKS.map(track => track.title))
  assert.deepEqual(
    edited.trackLikes.map(row => [row.pickId, row.member, row.trackId, row.label]).toSorted(),
    [
      [pickId, 1, keys[2], LABELS[2]],
      [pickId, 1, keys[0], LABELS[0]],
      [pickId, 2, keys[1], LABELS[1]]
    ].toSorted()
  )
  assert.equal(edited.revision, beforeEdit.revision + 1, 'an edition edit remains one revision and does not rewrite hearts')
  assert.equal(edited.events.filter(event => event.changes.some(change => change.field === 'trackLike')).length, 3)

  const markupContext = {}
  runInNewContext(readFileSync('public/track-marks.js', 'utf8'), markupContext)
  runInNewContext(readFileSync('public/release-display.js', 'utf8'), markupContext)
  const marks = markupContext.AlbumTrackMarks.marksFor(edited, 2, {editable: true})
  const markup = markupContext.AlbumRelease.releaseExtrasMarkup(details, {marks})
  assert.match(markup, /class="track-orphans"/)
  assert.match(markup, /Opening Bell/)
  assert.match(markup, /After the Rain/)
  assert.match(markup, /data-orphan="true"/)
  assert.match(markup, /aria-label="Remove heart from Disc 1 · 1\. Opening Bell \(not on this edition\)"/)
  assert.doesNotMatch(markup, /Hearts are shared with club members|track-mark-hint/)
  assert.match(markup, /aria-label="Like 1\. Neon Weather \(Second Pressing\) with a heart"/)
  assert.match(markup, /Liked by Listener C/)

  let result = await post('B', 'track-like', {
    week: 2, pickId, trackId: keys[0], liked: false, requestId: 'edition-unlike-orphan'
  })
  assert.equal(result.response.status, 200, JSON.stringify(result.data))
  const afterUnlike = await club('B')
  assert.deepEqual(afterUnlike.trackLikes.map(row => row.trackId).toSorted(), [keys[1], keys[2]].toSorted())
  const removed = afterUnlike.events.find(event => event.requestId === 'edition-unlike-orphan')
  assert.equal(removed.actor.id, '1')
  assert.equal(removed.contributorId, '1')
  assert.deepEqual(removed.changes, [{field: 'trackLike', change: 'removed', ref: keys[0]}])
  assert.ok(afterUnlike.trackLikes.some(row => row.member === 2 && row.trackId === keys[1]),
    'a heart whose recording survives the edition stays attached')
})

test('LINK-02 marks respect membership, campaign isolation and member filtering across permissions', async () => {
  const env = local()
  env.ALBUM_CATALOG = fixtureCatalog()
  const {post, club} = api(env)
  const keys = trackMarks.stableTrackKeys(TRACKS)
  await seedRelease(env, post, 1, 'scope-pick-1')
  await seedRelease(env, post, 2, 'scope-pick-2')
  const seeded = await club('A')
  const pickByWeek = new Map(seeded.pickIds.map(item => [item.week, item.id]))
  for (const [key, week, trackId, requestId] of [
    ['B', 1, keys[0], 'scope-b-1'],
    ['C', 1, keys[1], 'scope-c-1'],
    ['B', 2, keys[2], 'scope-b-2']
  ]) {
    const result = await post(key, 'track-like', {week, pickId: pickByWeek.get(week), trackId, liked: true, requestId})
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
  const secondPickId = (await club('A', secondId)).pickIds.find(item => item.week === 1).id
  let result = await post('B', 'track-like', {
    week: 1, pickId: secondPickId, trackId: keys[0], liked: true, requestId: 'scope-second-b'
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
  const {post, club} = api(env)
  const keys = trackMarks.stableTrackKeys(TRACKS)
  await seedRelease(env, post, 1, 'archive-pick-1')
  await seedRelease(env, post, 2, 'archive-pick-2')
  const seeded = await club('A')
  const pickByWeek = new Map(seeded.pickIds.map(item => [item.week, item.id]))
  for (const [key, week, trackId, requestId] of [
    ['B', 1, keys[0], 'archive-b-1'],
    ['C', 1, keys[1], 'archive-c-1'],
    ['B', 2, keys[2], 'archive-b-2']
  ]) {
    const result = await post(key, 'track-like', {week, pickId: pickByWeek.get(week), trackId, liked: true, requestId})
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
  assert.deepEqual(snapshot.trackLikes.map(row => [row.week, row.pickId, row.member, row.trackId, row.label]), [
    [1, pickByWeek.get(1), 1, keys[0], LABELS[0]],
    [1, pickByWeek.get(1), 2, keys[1], LABELS[1]],
    [2, pickByWeek.get(2), 1, keys[2], LABELS[2]]
  ])
  for (const row of snapshot.trackLikes) {
    assert.deepEqual(Object.keys(row).toSorted(), ['label', 'member', 'pickId', 'trackId', 'updated', 'week'])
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
    'SELECT campaign,week,pick_id,member,track_id,label,updated FROM track_like_marks ORDER BY week,member,track_id'
  ).all().map(row => ({...row}))
  assert.deepEqual(restoredLikes, snapshot.trackLikes
    .map(row => ({campaign: 1, week: row.week, pick_id: row.pickId, member: row.member, track_id: row.trackId, label: row.label, updated: row.updated}))
    .toSorted((a, b) => a.week - b.week || a.member - b.member || a.track_id.localeCompare(b.track_id)))
  restoredDb.exec(readFileSync('schema.sql', 'utf8'))
  assert.equal(restoredDb.prepare('SELECT count(*) AS n FROM track_like_marks').get().n, 3, 'reapplying schema preserves likes')
  assert.equal(restoredDb.prepare('SELECT count(*) AS n FROM album_events').get().n, snapshot.events.length)

  const beforeLikes = structuredClone(snapshot)
  delete beforeLikes.trackLikes
  const beforeDb = new DatabaseSync(':memory:')
  t.after(() => beforeDb.close())
  restore(beforeDb, beforeLikes)
  assert.equal(beforeDb.prepare('SELECT count(*) AS n FROM track_like_marks').get().n, 0)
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
  assert.equal(legacyDb.prepare('SELECT count(*) AS n FROM track_like_marks').get().n, 0)
  assert.equal(legacyDb.prepare('SELECT count(*) AS n FROM album_events').get().n, 0)

  const v2WithLikes = structuredClone(legacy)
  v2WithLikes.trackLikes = structuredClone(snapshot.trackLikes).map(({pickId, label, ...row}) => row)
  const v2LikesDb = new DatabaseSync(':memory:')
  t.after(() => v2LikesDb.close())
  restore(v2LikesDb, v2WithLikes)
  assert.equal(v2LikesDb.prepare('SELECT count(*) AS n FROM track_like_marks').get().n, 3)
  assert.equal(v2LikesDb.prepare('SELECT count(DISTINCT pick_id) AS n FROM track_like_marks').get().n, 2)
  assert.equal(v2LikesDb.prepare('SELECT count(*) AS n FROM pick_heads').get().n, 2,
    'legacy marks without pick IDs receive one stable restored occurrence per week')

  const olderV3 = structuredClone(snapshot)
  olderV3.trackLikes = olderV3.trackLikes.map(({pickId, label, ...row}) => row)
  const olderV3Db = new DatabaseSync(':memory:')
  t.after(() => olderV3Db.close())
  restore(olderV3Db, olderV3)
  assert.deepEqual(
    olderV3Db.prepare('SELECT week,pick_id,member,track_id,label FROM track_like_marks ORDER BY week,member,track_id')
      .all().map(row => ({...row})),
    olderV3.trackLikes
      .map(row => ({week: row.week, pick_id: pickByWeek.get(row.week), member: row.member, track_id: row.trackId, label: ''}))
      .toSorted((a, b) => a.week - b.week || a.member - b.member || a.track_id.localeCompare(b.track_id))
  )

  const migratedDb = new DatabaseSync(':memory:')
  t.after(() => migratedDb.close())
  migratedDb.exec(`
    CREATE TABLE track_likes(campaign INTEGER NOT NULL,week INTEGER NOT NULL,member INTEGER NOT NULL,
      track_id TEXT NOT NULL,updated TEXT NOT NULL,PRIMARY KEY(campaign,week,member,track_id));
    CREATE TABLE pick_heads(campaign INTEGER NOT NULL,week INTEGER NOT NULL,pick_id TEXT NOT NULL UNIQUE,
      PRIMARY KEY(campaign,week));
    INSERT INTO track_likes VALUES(1,1,1,'${keys[0]}','2027-01-12T00:00:00.000Z');
    INSERT INTO pick_heads VALUES(1,1,'99999999-9999-4999-8999-999999999999');
  `)
  migratedDb.exec(readFileSync('schema.sql', 'utf8'))
  assert.deepEqual(migratedDb.prepare('SELECT campaign,week,pick_id,member,track_id,label,updated FROM track_like_marks').all()
    .map(row => ({...row})), [{
    campaign: 1, week: 1, pick_id: '99999999-9999-4999-8999-999999999999',
    member: 1, track_id: keys[0], label: '', updated: '2027-01-12T00:00:00.000Z'
  }])
  assert.equal(migratedDb.prepare('SELECT count(*) AS n FROM track_likes').get().n, 1, 'the deprecated table remains available for rollback')
  migratedDb.prepare('DELETE FROM track_like_marks WHERE campaign=1 AND week=1').run()
  migratedDb.exec(readFileSync('schema.sql', 'utf8'))
  assert.equal(migratedDb.prepare('SELECT count(*) AS n FROM track_like_marks').get().n, 0,
    'reapplying schema cannot resurrect a migrated heart that was later removed')

  for (const mutate of [
    value => { value.trackLikes = {} },
    value => { value.trackLikes.push(structuredClone(value.trackLikes[0])) },
    value => { value.trackLikes[0].trackId = '../bad' },
    value => { value.trackLikes[0].label = 'x'.repeat(241) },
    value => { value.trackLikes[0].pickId = 'bad' },
    value => { value.trackLikes[0].pickId = value.trackLikes.at(-1).pickId },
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

test('LINK-02 provider-qualified iTunes and Deezer tracks keep stable marks through archive restore', async t => {
  const env = local()
  const appleId = '1234567890'
  const deezerId = '639620481'
  const art = 'https://is1-ssl.mzstatic.com/image/thumb/Music/100x100bb.jpg'
  const catalog = createAlbumCatalog({
    fetchImpl: async input => {
      const url = new URL(String(input))
      if (url.origin + url.pathname === ITUNES_LOOKUP_ENDPOINT) {
        return Response.json({results: [{
          wrapperType: 'collection', collectionType: 'Album', collectionId: Number(appleId),
          artistName: 'Cameron Winter', collectionName: 'Heavy Metal', releaseDate: '2025-03-07T08:00:00Z',
          trackCount: 2, artworkUrl100: art, collectionViewUrl: 'https://music.apple.com/us/album/heavy-metal/' + appleId,
          country: 'USA'
        },
        {wrapperType: 'track', collectionId: Number(appleId), trackId: 900001, discNumber: 1, trackNumber: 1, trackName: 'Heavy Metal', trackTimeMillis: 246000},
        {wrapperType: 'track', collectionId: Number(appleId), trackId: 900002, discNumber: 1, trackNumber: 2, trackName: 'Nausicaa', trackTimeMillis: 278000}
        ]})
      }
      if (url.origin + url.pathname === DEEZER_ALBUM_ENDPOINT + deezerId) {
        return Response.json({
          id: Number(deezerId), title: 'Heavy Metal', artist: {name: 'Cameron Winter'}, release_date: '2024-11-15',
          nb_tracks: 2, tracks: {data: [
            {id: 800001, title: 'Heavy Metal', duration: 246, disk_number: 1, track_position: 1},
            {id: 800002, title: 'Nausicaa', duration: 278, disk_number: 1, track_position: 2}
          ]}
        })
      }
      throw Error('Unexpected provider URL ' + url.href)
    },
    now: () => 0,
    sleep: async () => {},
    maxAttempts: 1,
    itunesMinIntervalMs: 0,
    itunesTimeoutMs: 1000,
    deezerMinIntervalMs: 0
  })
  env.ALBUM_CATALOG = catalog
  const {post, club} = api(env)
  let result = await post('A', 'pick', {
    week: 1,
    title: 'Heavy Metal',
    artist: 'Cameron Winter',
    releaseId: 'itunes:' + appleId,
    requestId: 'provider-itunes-pick'
  })
  assert.equal(result.response.status, 200, JSON.stringify(result.data))
  assert.equal(result.data.metadataStatus, 'ready')
  let snapshot = await club('B')
  let details = snapshot.releaseDetails.find(item => item.week === 1)
  assert.equal(details.releaseId, 'itunes:' + appleId)
  assert.deepEqual(details.tracks.map(track => [track.title, track.recordingId]), [
    ['Heavy Metal', ''],
    ['Nausicaa', '']
  ])
  assert.ok(details.tracks.every(track => !Object.hasOwn(track, 'trackId')),
    'provider track IDs are not presented as MusicBrainz recording IDs')
  const keys = trackMarks.stableTrackKeys(details.tracks)
  assert.ok(keys.every(key => key.startsWith('fallback:1:')))
  const pickId = snapshot.pickIds.find(item => item.week === 1).id
  result = await post('B', 'track-like', {
    week: 1, pickId, trackId: keys[0], liked: true, requestId: 'provider-itunes-heart'
  })
  assert.equal(result.response.status, 200, JSON.stringify(result.data))
  snapshot = await club('B')
  assert.deepEqual(snapshot.trackLikes.map(row => [row.pickId, row.trackId, row.label]), [
    [pickId, keys[0], '1. Heavy Metal']
  ])

  result = await post('A', 'pick', {
    week: 1,
    title: 'Heavy Metal',
    artist: 'Cameron Winter',
    releaseId: 'deezer:' + deezerId,
    requestId: 'provider-deezer-edition'
  })
  assert.equal(result.response.status, 200, JSON.stringify(result.data))
  assert.equal(result.data.metadataStatus, 'ready')
  snapshot = await club('B')
  details = snapshot.releaseDetails.find(item => item.week === 1)
  assert.equal(details.releaseId, 'deezer:' + deezerId)
  assert.deepEqual(details.tracks.map(track => [track.title, track.recordingId]), [
    ['Heavy Metal', ''],
    ['Nausicaa', '']
  ])
  assert.deepEqual(trackMarks.stableTrackKeys(details.tracks), keys,
    'same provider-neutral fallback identity survives an iTunes-to-Deezer edition change')
  assert.deepEqual(snapshot.trackLikes.map(row => [row.pickId, row.trackId, row.label]), [
    [pickId, keys[0], '1. Heavy Metal']
  ])

  const archive = JSON.parse((await exportArchive(env, 'A', 'https://example.org/?club=1')).text)
  assert.equal(archive.releaseDetails.find(item => item.week === 1).releaseId, 'deezer:' + deezerId)
  assert.deepEqual(archive.trackLikes.map(row => [row.pickId, row.trackId, row.label]), [
    [pickId, keys[0], '1. Heavy Metal']
  ])
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  restore(db, archive)
  assert.equal(db.prepare('SELECT release_id FROM release_details WHERE campaign=1 AND week=1').get().release_id,
    'deezer:' + deezerId)
  assert.deepEqual(db.prepare('SELECT pick_id,track_id,label FROM track_like_marks').all().map(row => ({...row})), [{
    pick_id: pickId, track_id: keys[0], label: '1. Heavy Metal'
  }])
})

test('LINK-02 offline recap classifies hearts separately from private reaction edits', async () => {
  const env = local()
  env.ALBUM_CATALOG = fixtureCatalog()
  const {post, club} = api(env)
  await seedRelease(env, post, 2, 'recap-marks-pick')
  const keys = trackMarks.stableTrackKeys(TRACKS)
  const pickId = (await club('A')).pickIds.find(item => item.week === 2).id
  let result = await post('B', 'track-like', {
    week: 2, pickId, trackId: keys[0], liked: true, requestId: 'recap-heart-add'
  })
  assert.equal(result.response.status, 200, JSON.stringify(result.data))
  result = await post('B', 'track-like', {
    week: 2, pickId, trackId: keys[0], liked: false, requestId: 'recap-heart-remove'
  })
  assert.equal(result.response.status, 200, JSON.stringify(result.data))
  result = await post('B', 'review', {
    week: 2,
    reaction: 'Private reaction token for recap privacy.',
    track: LABELS[0],
    requestId: 'recap-private-reaction'
  })
  assert.equal(result.response.status, 200, JSON.stringify(result.data))

  const snapshot = await club('A')
  const report = buildRecap(snapshot)
  assert.deepEqual(report.current, {picks: 1, reactions: 1, favorites: 1, media: 0, covers: 0})
  assert.deepEqual({
    contributions: report.activity.contributions,
    edits: report.activity.edits,
    removals: report.activity.removals,
    hearts: report.activity.hearts,
    clicks: report.activity.clicks,
    total: report.activity.total
  }, {contributions: 2, edits: 0, removals: 0, hearts: 2, clicks: 0, total: 4})
  assert.deepEqual(report.activity.heartsByAction, {added: 1, removed: 1})
  assert.equal(report.activity.removalsByEntity.reaction, 0)
  assert.deepEqual(report.charts.activityMix.find(item => item.key === 'hearts'),
    {key: 'hearts', label: 'Track hearts', value: 2})
  const heartEvents = report.events.filter(event => event.trackLike)
  assert.deepEqual(heartEvents.map(event => [event.category, event.trackLike]), [
    ['heart', 'added'],
    ['heart', 'removed']
  ])
  assert.doesNotMatch(JSON.stringify(heartEvents), /Opening Bell|Private reaction token/)
  assert.equal(report.coverage.gaps.some(gap => gap.code === 'missing-revisions'), false)

  const html = renderRecap(snapshot)
  assert.match(html, /track-hearts/)
  assert.match(html, /Track hearts/)
  assert.match(html, /Track heart added/)
  assert.match(html, /Track heart removed/)
  assert.match(html, /"trackLike":"added"/)
  assert.match(html, /"trackLike":"removed"/)
  assert.doesNotMatch(html, /Private reaction token/)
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
        const uiPickByWeek = new Map((await app.call('A', 'club')).pickIds.map(item => [item.week, item.id]))
        await app.call('C', 'review', {
          week: 2,
          reaction: 'The closer is my favorite on this pressing.',
          track: LABELS[2],
          requestId: `ui-c-review-${view}-${width}`
        })
        await app.call('C', 'track-like', {
          week: 2, pickId: uiPickByWeek.get(2), trackId: keys[0], liked: true, requestId: `ui-c-like-${view}-${width}`
        })
        await app.call('C', 'track-like', {
          week: 1, pickId: uiPickByWeek.get(1), trackId: keys[0], liked: true, requestId: `ui-c-previous-like-${view}-${width}`
        })

        const url = app.origin + (view === 'bar' ? '/prototype.html' : '/simple') + '?club=' + campaign.id + '&week=2'
        await send('Page.navigate', {url})
        await waitFor(`document.querySelectorAll('main .release-extras[data-release-week="2"] .track-list li').length === 3
          && document.querySelectorAll('main .release-extras[data-release-week="2"] [data-track-mark]').length === 6`,
        `${view} ${width} track marks`)

        assert.equal(await evaluate(`(${findButton})('like', ${JSON.stringify(keys[0])}).getAttribute('aria-label')`),
          'Like ' + LABELS[0] + ' with a heart')
        assert.equal(await evaluate(`(${findButton})('favorite', ${JSON.stringify(keys[0])}).getAttribute('aria-label')`),
          'Choose ' + LABELS[0] + ' as your single favorite star')
        assert.equal(await evaluate("document.querySelector('main .release-extras[data-release-week=\"2\"] .track-mark-hint')"), null,
          `${view} ${width} removes the redundant hearts and stars instruction`)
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
        if (view === 'simple') {
          const refreshedNote = await evaluate(`(() => {
            const note = document.querySelector('main details[data-club-notes] .simple-reaction-text')
            return note ? {text: note.textContent, whiteSpace: getComputedStyle(note).whiteSpace} : null
          })()`)
          assert.deepEqual(refreshedNote, {
            text: 'This opening track kept me at the bar.',
            whiteSpace: 'pre-wrap'
          }, 'direct favorite refresh preserves the multiline reaction markup')
        }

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
          const buttonStyles = buttons.map(button => {
            const style = getComputedStyle(button)
            const glyph = getComputedStyle(button.querySelector('span'))
            return {
              action: button.dataset.trackMark,
              pressed: button.getAttribute('aria-pressed'),
              radius: parseFloat(style.borderTopLeftRadius),
              border: parseFloat(style.borderTopWidth),
              color: glyph.color,
              background: style.backgroundColor
            }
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
            buttonStyles,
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
        const pressedHeart = visible.buttonStyles.find(button => button.action === 'like' && button.pressed === 'true')
        const pressedStar = visible.buttonStyles.find(button => button.action === 'favorite' && button.pressed === 'true')
        assert.ok(pressedHeart.radius >= 20, 'pressed heart keeps its circular shape in '+view)
        assert.ok(pressedStar.radius > 0 && pressedStar.radius <= 12, 'pressed star keeps its rounded-square shape in '+view)
        assert.equal(pressedHeart.border, 1, 'heart border survives component styles in '+view)
        assert.equal(pressedStar.border, 1, 'star border survives component styles in '+view)
        assert.notEqual(pressedHeart.color, pressedStar.color, 'heart and star glyph colors stay distinct in '+view)
        assert.notEqual(pressedHeart.color, 'rgb(196, 218, 219)', 'Bar button span styles do not recolor the heart glyph')
        assert.notEqual(pressedStar.color, 'rgb(196, 218, 219)', 'Bar button span styles do not recolor the star glyph')
        assert.notEqual(pressedHeart.background, pressedStar.background)
        if (view === 'bar') {
          await send('DOM.enable')
          await send('CSS.enable')
          const {root: documentRoot} = await send('DOM.getDocument', {depth: 1})
          const {nodeId} = await send('DOM.querySelector', {
            nodeId: documentRoot.nodeId,
            selector: `main .release-extras[data-release-week="2"] [data-track-mark="favorite"][data-track-id="${keys[1]}"]`
          })
          await send('CSS.forcePseudoState', {nodeId, forcedPseudoClasses: ['hover', 'active']})
          const touchHover = await evaluate(`(() => {
            const button = document.querySelector('main .release-extras[data-release-week="2"] [data-track-mark="favorite"][data-track-id="${keys[1]}"]')
            return {
              buttonLine: getComputedStyle(button).textDecorationLine,
              glyphLine: getComputedStyle(button.querySelector('span')).textDecorationLine,
              glyphColor: getComputedStyle(button.querySelector('span')).color
            }
          })()`)
          await send('CSS.forcePseudoState', {nodeId, forcedPseudoClasses: []})
          assert.deepEqual(touchHover, {
            buttonLine: 'none',
            glyphLine: 'none',
            glyphColor: pressedStar.color
          }, 'iPhone-style sticky hover and active states do not underline or recolor the selected star')
        }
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
          await evaluate("document.querySelector('#week-previous').click()")
          await waitFor("document.querySelector('article.bar-frame')?.dataset.week==='1' && Boolean(document.querySelector('main .release-extras[data-release-week=\"1\"] .track-likers .track-member'))", 'earlier-week marks visible')
          const previous = await evaluate(`({
            controls: document.querySelectorAll('main .release-extras[data-release-week="1"] [data-track-mark]').length,
            label: document.querySelector('main .release-extras[data-release-week="1"] .track-likers')?.getAttribute('aria-label'),
            duplicatePrevious: Boolean(document.querySelector('#previous-pick, #previous-record'))
          })`)
          assert.equal(previous.label, 'Liked by Listener C')
          assert.ok(previous.controls > 0, 'earlier week uses its real writable track controls')
          assert.equal(previous.duplicatePrevious, false, 'earlier week has no duplicate previous dialog')
        }
      }
    }
  })

test('LINK-02 legacy blank reactions can unset a favorite through its pressed star',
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
    const campaign = await app.call('A', 'campaigns', {
      name: 'Fictional Legacy Blank Reaction',
      start,
      weeks: 4,
      members: [1, 2]
    })
    app.setCampaign(campaign.id)
    await app.call('A', 'pick', {
      week: 2,
      title: 'Signal Garden',
      artist: 'Tidal Octet',
      releaseId: RELEASE_ID,
      requestId: 'legacy-blank-pick'
    })
    await app.call('B', 'review', {
      week: 2,
      reaction: 'Temporary prose before the legacy migration.',
      track: LABELS[0],
      requestId: 'legacy-blank-seed'
    })
    app.env.DB.prepare("UPDATE reactions SET reaction='' WHERE campaign=? AND week=2 AND member=1")
      .bind(campaign.id).run()

    await setViewport(browser, 375, 812)
    await send('Page.navigate', {url: app.origin + '/prototype.html?club=' + campaign.id + '&week=2'})
    const findButton = `(action, trackId) => Array.from(document.querySelectorAll('main .release-extras[data-release-week="2"] [data-track-mark]'))
      .find(button => button.dataset.trackMark === action && button.dataset.trackId === trackId)`
    await waitFor(`(${findButton})('favorite', ${JSON.stringify(keys[0])})?.getAttribute('aria-pressed') === 'true'`,
      'legacy favorite renders pressed')

    await evaluate(`(${findButton})('favorite', ${JSON.stringify(keys[0])}).click()`)
    await waitFor(`(${findButton})('favorite', ${JSON.stringify(keys[0])})?.getAttribute('aria-pressed') === 'false'`,
      'legacy blank reaction favorite unset')
    assert.equal(await evaluate("Boolean(document.querySelector('dialog[open]'))"), false,
      'unsetting an existing legacy favorite does not open a new-reaction form')
    let saved = await app.call('A', 'club')
    let mine = saved.reviews.filter(row => row.week === 2 && row.member === 1)
    assert.equal(mine.length, 1)
    assert.equal(mine[0].reaction, '')
    assert.equal(mine[0].track, '')
    assert.deepEqual(saved.events.at(-1).changes, [{field: 'favoriteTrack', change: 'removed', visibility: 'private'}])

    await evaluate(`(${findButton})('favorite', ${JSON.stringify(keys[1])}).click()`)
    await waitFor(`(${findButton})('favorite', ${JSON.stringify(keys[1])})?.getAttribute('aria-pressed') === 'true'`,
      'legacy blank reaction can choose another favorite without invented prose')
    assert.equal(await evaluate("Boolean(document.querySelector('dialog[open]'))"), false)
    saved = await app.call('A', 'club')
    mine = saved.reviews.filter(row => row.week === 2 && row.member === 1)
    assert.equal(mine.length, 1)
    assert.equal(mine[0].reaction, '')
    assert.equal(mine[0].track, LABELS[1])
  })

test('LINK-02 edition-orphan hearts render with attribution and can be removed from the tracklist',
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
    const campaign = await app.call('A', 'campaigns', {
      name: 'Fictional Edition Orphans',
      start,
      weeks: 4,
      members: [1, 2]
    })
    app.setCampaign(campaign.id)
    await app.call('A', 'pick', {
      week: 2,
      title: 'Signal Garden',
      artist: 'Tidal Octet',
      releaseId: RELEASE_ID,
      requestId: 'orphan-ui-pick'
    })
    const pickId = (await app.call('A', 'club')).pickIds.find(item => item.week === 2).id
    for (const [key, trackId, requestId] of [
      ['B', keys[0], 'orphan-ui-b-opening'],
      ['B', keys[2], 'orphan-ui-b-rain'],
      ['C', keys[1], 'orphan-ui-c-neon']
    ]) {
      await app.call(key, 'track-like', {week: 2, pickId, trackId, liked: true, requestId})
    }
    await app.call('A', 'pick', {
      week: 2,
      title: 'Signal Garden',
      artist: 'Tidal Octet',
      releaseId: SECOND_RELEASE_ID,
      requestId: 'orphan-ui-edition-two'
    })

    await setViewport(browser, 375, 812)
    await send('Page.navigate', {url: app.origin + '/prototype.html?club=' + campaign.id + '&week=2'})
    await waitFor("document.querySelectorAll('main .track-orphans .track-orphan-item').length === 2", 'two orphan hearts render')
    const before = await evaluate(`(() => {
      const section = document.querySelector('main .track-orphans')
      const button = section.querySelector('[data-orphan="true"]')
      const style = getComputedStyle(button)
      return {
        text: section.textContent,
        label: section.querySelector('.track-likers')?.getAttribute('aria-label'),
        controls: section.querySelectorAll('[data-orphan="true"]').length,
        radius: parseFloat(style.borderTopLeftRadius),
        border: parseFloat(style.borderTopWidth),
        glyph: getComputedStyle(button.querySelector('span')).color
      }
    })()`)
    assert.match(before.text, /Opening Bell/)
    assert.match(before.text, /After the Rain/)
    assert.equal(before.label, 'Liked by Listener B')
    assert.equal(before.controls, 2)
    assert.ok(before.radius >= 20)
    assert.equal(before.border, 1)
    assert.notEqual(before.glyph, 'rgb(196, 218, 219)')
    await evaluate("document.querySelector('main .release-extras[data-release-week=\"2\"]').scrollIntoView({block:'center'})")
    await capture(browser, 'track-orphans-bar-375')

    await evaluate("document.querySelector('main .track-orphans [data-orphan=\"true\"]').click()")
    await waitFor("document.querySelectorAll('main .track-orphans .track-orphan-item').length === 1", 'orphan heart removed')
    assert.equal(await evaluate("document.querySelector('[data-track-mark-status]')?.textContent"),
      'Removed your like from Disc 1 · 1. Opening Bell.')
    assert.equal(await evaluate("document.activeElement?.hasAttribute('data-track-mark')"), true,
      'focus moves to a remaining track control when an orphan heart disappears')
    const saved = await app.call('A', 'club')
    assert.deepEqual(saved.trackLikes.map(row => row.trackId).toSorted(), [keys[1], keys[2]].toSorted())
  })
