import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {deflateSync} from 'node:zlib'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

const RELEASE_ID = '11111111-1111-4111-8111-111111111111'
const GROUP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let index = 0; index < 8; index += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const name = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])))
  return Buffer.concat([length, name, data, crc])
}

function solidPng(width, height, rgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height)
  let offset = 0
  for (let y = 0; y < height; y += 1) {
    raw[offset++] = 0
    for (let x = 0; x < width; x += 1) raw[offset++] = rgb[0], raw[offset++] = rgb[1], raw[offset++] = rgb[2]
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0))
  ])
}

const CAA_PNG = solidPng(12, 12, [230, 120, 30])
const THUMB_PNG = solidPng(6, 6, [60, 150, 190])
const APPLE_LINK = 'https://music.apple.com/us/album/blue-hour/123456789'

function fictionalResults() {
  const release = {
    id: RELEASE_ID,
    releaseGroupId: GROUP_ID,
    releaseGroupTitle: 'Blue Hour',
    title: 'Blue Hour',
    artist: 'The Dusk Ensemble',
    date: '2025-01-10',
    year: '2025',
    country: 'GB',
    status: 'Official',
    disambiguation: 'Fictional MusicBrainz edition',
    primaryType: 'Album',
    secondaryTypes: [],
    formats: ['Digital Media'],
    trackCount: 9,
    label: 'Lantern Test Records',
    catalogNumber: 'LT-01',
    hasFrontArt: true
  }
  return {
    primary: {
      releases: [release],
      groups: [{
        key: GROUP_ID,
        releaseGroupId: GROUP_ID,
        title: 'Blue Hour',
        artist: 'The Dusk Ensemble',
        year: '2025',
        primaryType: 'Album',
        trackCount: 9,
        editions: [release]
      }],
      query: 'release:"Blue Hour" AND artist:"The Dusk Ensemble"'
    },
    fallback: {
      releases: [{
        ...release,
        id: 'itunes:123456789',
        provider: 'itunes',
        releaseGroupId: '',
        disambiguation: 'Apple iTunes Search'
      }],
      groups: [{
        key: 'fallback:blue hour|the dusk ensemble',
        releaseGroupId: '',
        title: 'Blue Hour',
        artist: 'The Dusk Ensemble',
        year: '2025',
        primaryType: 'Album',
        trackCount: 9,
        editions: [{
          ...release,
          id: 'itunes:123456789',
          provider: 'itunes',
          releaseGroupId: '',
          disambiguation: 'Apple iTunes Search'
        }]
      }],
      query: 'release:"Blue Hour" AND artist:"The Dusk Ensemble"',
      provider: 'itunes',
      fallback: true
    }
  }
}

function catalogFixture() {
  const calls = []
  const results = fictionalResults()
  let forceFallback = false
  return {
    calls,
    forceFallback(value) { forceFallback = value },
    catalog: {
      async searchWithFallback() {
        calls.push('search')
        return structuredClone(forceFallback ? results.fallback : results.primary)
      },
      async art(releaseId) {
        assert.equal(releaseId, RELEASE_ID)
        calls.push('art:' + releaseId)
        return {bytes: new Uint8Array(CAA_PNG), type: 'image/png'}
      },
      async groupArt(groupId) {
        assert.equal(groupId, GROUP_ID)
        calls.push('group-art:' + groupId)
        return {bytes: new Uint8Array(THUMB_PNG), type: 'image/png'}
      },
      async fallbackRelease(handle) {
        assert.equal(handle, 'itunes:123456789')
        calls.push('saved-provider:' + handle)
        return {
          id: handle,
          provider: 'itunes',
          status: 'ready',
          title: 'Blue Hour',
          artist: 'The Dusk Ensemble',
          tracks: [
            {discNumber: 1, position: 1, number: '1', title: 'Opening Light', recordingId: '', lengthMs: 201000},
            {discNumber: 1, position: 2, number: '2', title: 'Closing Light', recordingId: '', lengthMs: 224000}
          ],
          streaming: {spotify: '', appleMusic: APPLE_LINK}
        }
      }
    }
  }
}

async function currentCampaign(app, name, currentWeekOne = false) {
  const today = new Date()
  const offset = (today.getUTCDay() + 6) % 7
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - offset - (currentWeekOne ? 0 : 7))).toISOString().slice(0, 10)
  const campaign = await app.call('A', 'campaigns', {name, start, weeks: 8, members: [1, 2]})
  app.setCampaign(campaign.id)
  return campaign
}

async function seedApplePickAndReaction(app, selector = 'B', reviewer = 'B') {
  await app.call(selector, 'pick', {
    week: 2,
    title: 'Blue Hour',
    artist: 'The Dusk Ensemble',
    note: 'Apple-only cover state used by the recovery regression.',
    releaseId: 'itunes:123456789'
  })
  await app.call(reviewer, 'review', {week: 2, reaction: 'Fictional reaction locks the album details.', track: 'Opening Light'})
}

function metadataView(club) {
  return {
    picks: club.picks,
    reviews: club.reviews,
    releaseDetails: club.releaseDetails
  }
}

async function storedCover(browser, campaign) {
  return browser.evaluate(`(async()=>{
    const response = await fetch('/api/cover/2', {headers: {Authorization: 'Bearer B', 'X-Campaign': '${campaign.id}'}})
    if (!response.ok) return {status: response.status}
    const blob = await response.blob()
    const image = await createImageBitmap(blob)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 8
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0, 8, 8)
    return {status: response.status, type: blob.type, width: image.width, height: image.height, pixel: [...context.getImageData(4, 4, 1, 1).data].slice(0, 3)}
  })()`)
}

async function pressKey(send, key, code, virtualKeyCode, text) {
  const base = {key, code, windowsVirtualKeyCode: virtualKeyCode, nativeVirtualKeyCode: virtualKeyCode}
  await send('Input.dispatchKeyEvent', {type: text ? 'keyDown' : 'rawKeyDown', ...base, ...(text ? {text} : {})})
  await send('Input.dispatchKeyEvent', {type: 'keyUp', ...base})
}

async function capture(browser, name) {
  const dir = process.env.ART04_SCREENSHOT_DIR
  if (!dir) return
  mkdirSync(dir, {recursive: true})
  const shot = await browser.send('Page.captureScreenshot', {format: 'png'})
  writeFileSync(join(dir, name + '.png'), Buffer.from(shot.data, 'base64'))
}

test('ART-04 explicit MusicBrainz cover recovery works after reactions without changing album data',
  {skip: skipWithoutChrome}, async t => {
    const fixture = catalogFixture()
    const app = await startAlbumClub()
    app.env.ALBUM_CATALOG = fixture.catalog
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
    const pressEnter = () => pressKey(send, 'Enter', 'Enter', 13, '\r')

    const barCampaign = await currentCampaign(app, 'Cover recovery Bar')
    await app.call('A', 'pick', {week: 1, title: 'First Signal', artist: 'The Lantern Room', note: 'Fictional week one record.'})
    await app.call('A', 'review', {week: 1, reaction: 'Fictional week one note.'})
    await seedApplePickAndReaction(app)
    const barBefore = await app.call('B', 'club')
    assert.deepEqual(barBefore.covers, [], 'saved Apple fallback begins without stored club art')
    assert.equal(barBefore.releaseDetails.find(item => item.week === 2).releaseId, 'itunes:123456789')

    let script = await send('Page.addScriptToEvaluateOnNewDocument', {source: "localStorage.setItem('clubKey','B')"})
    await browser.resize(375, 812, 1, 375, 812)
    await send('Page.navigate', {url: app.origin + '/?club=' + barCampaign.id + '&week=2'})
    await waitFor("document.querySelector('#album-title')?.textContent === 'Blue Hour' && Boolean(document.querySelector('#change-cover'))", 'locked Bar record')
    assert.equal(await evaluate("Boolean(document.querySelector('#edit-album'))"), false, 'reaction keeps album metadata locked')

    const openBarCover = async () => {
      await evaluate("document.querySelector('#change-cover').focus()")
      await pressEnter()
      await waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#album-search-button'))", 'Bar cover recovery dialog')
    }
    const searchCover = async () => {
      await evaluate("document.querySelector('#album-search-button').focus()")
      await pressEnter()
      await waitFor("document.querySelector('#album-search-button')?.textContent === 'Search' && !document.querySelector('[data-album-search]')?.hasAttribute('aria-busy')", 'cover search settle')
    }
    const chooseMusicBrainzResult = async () => {
      await evaluate("document.querySelector('.album-result').focus()")
      await pressEnter()
    }

    fixture.calls.length = 0
    await openBarCover()
    assert.equal(await evaluate("document.querySelector('#form-title').textContent"), 'Change cover')
    assert.equal(await evaluate("document.querySelector('#form-submit').textContent.trim()"), 'Save cover')
    assert.equal(await evaluate("document.activeElement?.id"), 'cover-art-field', 'manual upload stays the initial cover action')
    assert.match(await evaluate("document.querySelector('#form-fields').innerText"), /album details.*locked/i)
    assert.match(await evaluate("document.querySelector('#form-fields').innerText"), /Cover Art Archive/i)
    assert.deepEqual(await evaluate(`(()=>{
      const file = document.querySelector('#cover-art-field')
      return {
        artist: document.querySelector('#album-artist-field').value,
        title: document.querySelector('#album-title-field').value,
        fileRequired: file.required,
        fileAccept: file.getAttribute('accept')
      }
    })()`), {
      artist: 'The Dusk Ensemble',
      title: 'Blue Hour',
      fileRequired: false,
      fileAccept: 'image/*'
    })

    fixture.forceFallback(true)
    await searchCover()
    await waitFor("/MusicBrainz results are unavailable/i.test(document.querySelector('#album-search-status')?.textContent || '')", 'fallback rejection')
    assert.equal(await evaluate("document.querySelectorAll('.album-group').length"), 0, 'Apple fallback rows are never offered as cover recovery')
    assert.deepEqual(fixture.calls, ['search'], 'rejected fallback performs no artwork request')

    fixture.forceFallback(false)
    await searchCover()
    await waitFor("document.querySelectorAll('.album-group').length === 1", 'fictional MusicBrainz result')
    assert.match(await evaluate("document.querySelector('.album-result').innerText"), /Blue Hour/)
    assert.match(await evaluate("document.querySelector('.album-result').innerText"), /Fictional MusicBrainz edition/)
    await chooseMusicBrainzResult()
    await waitFor("/Cover Art Archive image will replace this cover/i.test(document.querySelector('#album-search-status')?.textContent || '')", 'explicit CAA selection')
    assert.equal(await evaluate("document.querySelectorAll('.release-preview:not([hidden])').length === 0"), true, 'cover recovery does not open track or streaming metadata')
    assert.equal(fixture.calls.includes('art:' + RELEASE_ID), true, 'selection previews only the CAA release image')

    await evaluate("document.querySelector('#form-cancel').click()")
    await waitFor("!document.querySelector('#form-card').open", 'cancel cover recovery')
    const cancelled = await app.call('B', 'club')
    assert.deepEqual(metadataView(cancelled), metadataView(barBefore), 'search and cancel do not alter pick, reactions or release details')
    assert.deepEqual(cancelled.covers, [], 'cancel stores no cover')
    assert.equal(cancelled.revision, barBefore.revision, 'cancel creates no activity event')
    assert.deepEqual(cancelled.events, barBefore.events)

    await openBarCover()
    await searchCover()
    await waitFor("document.querySelectorAll('.album-group').length === 1", 'second MusicBrainz result')
    await chooseMusicBrainzResult()
    await waitFor("/Cover Art Archive image will replace this cover/i.test(document.querySelector('#album-search-status')?.textContent || '')", 'confirmed second selection')
    await capture(browser, 'cover-recovery-bar-375-selected')
    await evaluate("document.querySelector('#form-submit').focus()")
    await pressEnter()
    await waitFor("!document.querySelector('#form-card').open && document.querySelector('.notice')?.textContent === 'Cover updated.'", 'confirmed CAA cover save')
    await waitFor("document.querySelector('#album-cover')?.naturalWidth === 800", 'saved CAA cover renders')
    await waitFor("document.activeElement?.id === 'change-cover'", 'keyboard save restores cover focus')
    await capture(browser, 'cover-recovery-bar-375-saved')

    const barAfter = await app.call('B', 'club')
    assert.deepEqual(metadataView(barAfter), metadataView(barBefore), 'explicit cover recovery never changes metadata, reactions or Apple provider details')
    assert.deepEqual(barAfter.covers, [2])
    assert.equal(barAfter.revision, barBefore.revision + 1)
    assert.equal(barAfter.events.length, barBefore.events.length + 1)
    assert.deepEqual(barAfter.events.slice(0, -1), barBefore.events)
    const artworkEvent = barAfter.events.at(-1)
    assert.equal(artworkEvent.entityType, 'artwork')
    assert.equal(artworkEvent.action, 'created')
    assert.deepEqual(artworkEvent.changes, [{field: 'artwork', change: 'added', ref: '/api/cover/2'}])
    const barCover = await storedCover(browser, barCampaign)
    assert.equal(barCover.status, 200)
    assert.equal(barCover.type, 'image/jpeg')
    assert.deepEqual([barCover.width, barCover.height], [800, 800])
    assert.ok(Math.abs(barCover.pixel[0] - 230) < 28 && Math.abs(barCover.pixel[1] - 120) < 28 && Math.abs(barCover.pixel[2] - 30) < 28, 'stored Bar cover came from the selected CAA image')
    assert.equal(fixture.calls.some(call => call.startsWith('fallback')), false, 'cover recovery never requests a preview-provider image')
    assert.equal(await evaluate("Boolean(document.querySelector('#edit-album'))"), false, 'album remains locked after CAA recovery')

    const simpleCampaign = await currentCampaign(app, 'Cover recovery Simple')
    await seedApplePickAndReaction(app, 'B', 'A')
    const simpleBefore = await app.call('B', 'club')
    await send('Page.removeScriptToEvaluateOnNewDocument', {identifier: script.identifier})
    script = await send('Page.addScriptToEvaluateOnNewDocument', {source: "localStorage.setItem('clubKey','A')"})
    fixture.calls.length = 0
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1280, height: 800, deviceScaleFactor: 1, mobile: false, screenWidth: 1280, screenHeight: 800
    })
    await send('Page.navigate', {url: app.origin + '/simple?club=' + simpleCampaign.id + '&week=2'})
    await waitFor("document.querySelector('.sleeve h2')?.textContent === 'Blue Hour' && Boolean(document.querySelector('#change-cover'))", 'locked Simple record as owner')
    await evaluate("document.querySelector('#change-cover').focus()")
    await pressEnter()
    await waitFor("document.querySelector('dialog[open]') && Boolean(document.querySelector('#album-search-button'))", 'Simple cover recovery dialog')
    assert.equal(await evaluate("document.querySelector('dialog h2').textContent"), 'Change cover')
    assert.equal(await evaluate("document.querySelector('form .solid').textContent.trim()"), 'Save cover')
    assert.equal(await evaluate("document.querySelector('[name=art]').required"), false, 'manual Simple upload remains optional and available')
    assert.equal(await evaluate("Boolean(document.querySelector('[name=manualSpotify],[name=manualAppleMusic]'))"), false, 'locked Simple cover editor exposes no metadata or streaming fields')
    await evaluate(`(()=>{
      document.querySelector('#album-title-field').value = 'Blue Hour alternate query only'
      document.querySelector('#album-artist-field').value = 'The Dusk Ensemble'
      document.querySelector('#album-search-button').focus()
    })()`)
    await pressEnter()
    await waitFor("document.querySelectorAll('.album-group').length === 1 && document.querySelector('#album-search-button')?.textContent === 'Search'", 'Simple cover search')
    await chooseMusicBrainzResult()
    await waitFor("/Cover Art Archive image will replace this cover/i.test(document.querySelector('#album-search-status')?.textContent || '')", 'Simple CAA selection')
    assert.equal(await evaluate("document.querySelectorAll('.release-preview:not([hidden])').length === 0"), true)
    await capture(browser, 'cover-recovery-simple-1280-selected')
    await evaluate("document.querySelector('dialog[open] form .solid').focus()")
    await pressEnter()
    await waitFor("!document.querySelector('dialog[open]') && document.querySelector('#clubStatus')?.textContent === 'Cover updated.'", 'Simple CAA cover save')
    await waitFor("(()=>{const image=document.querySelector('.sleeve img[data-week=\"2\"]');return image?.alt==='Album cover'&&image.naturalWidth===800})()", 'Simple CAA cover renders')
    await capture(browser, 'cover-recovery-simple-1280-saved')
    const simpleAfter = await app.call('B', 'club')
    assert.deepEqual(metadataView(simpleAfter), metadataView(simpleBefore), 'Simple search edits and recovery never replace saved metadata, reactions or provider details')
    assert.deepEqual(simpleAfter.covers, [2])
    assert.equal(simpleAfter.revision, simpleBefore.revision + 1)
    assert.equal(simpleAfter.events.length, simpleBefore.events.length + 1)
    assert.equal(simpleAfter.events.at(-1).entityType, 'artwork')
    const simpleCover = await storedCover(browser, simpleCampaign)
    assert.equal(simpleCover.status, 200)
    assert.equal(simpleCover.type, 'image/jpeg')
    assert.deepEqual([simpleCover.width, simpleCover.height], [800, 800])
    assert.ok(Math.abs(simpleCover.pixel[0] - 230) < 28 && Math.abs(simpleCover.pixel[1] - 120) < 28 && Math.abs(simpleCover.pixel[2] - 30) < 28)
    assert.equal(fixture.calls.some(call => call.startsWith('fallback')), false)

    await evaluate("document.querySelector('#change-cover').click()")
    await waitFor("document.querySelector('dialog[open]') && Boolean(document.querySelector('#album-search-button'))", 'manual cover fallback in Simple')
    const manualInput = await send('Runtime.evaluate', {expression: "document.querySelector('dialog[open] [name=art]')"})
    assert.ok(manualInput.result.objectId)
    await send('DOM.setFileInputFiles', {files: [join(process.cwd(), 'docs/art/blue.jpg')], objectId: manualInput.result.objectId})
    await evaluate("document.querySelector('dialog[open] form').requestSubmit()")
    await waitFor("!document.querySelector('dialog[open]') && document.querySelector('#clubStatus')?.textContent === 'Cover updated.'", 'manual cover after reaction in Simple')
    const manualAfter = await app.call('B', 'club')
    assert.deepEqual(metadataView(manualAfter), metadataView(simpleBefore), 'manual cover upload after reaction also preserves album metadata and reactions')
    assert.equal(manualAfter.events.length, simpleAfter.events.length + 1)
    assert.equal(manualAfter.events.at(-1).entityType, 'artwork')
    assert.equal(manualAfter.events.at(-1).action, 'replaced')
    const manualCover = await storedCover(browser, simpleCampaign)
    assert.equal(manualCover.status, 200)
    assert.deepEqual([manualCover.width, manualCover.height], [800, 800])
    assert.notDeepEqual(manualCover.pixel, simpleCover.pixel, 'manual upload takes precedence over any MusicBrainz recovery')

    const nonOwnerCampaign = await currentCampaign(app, 'Cover recovery non-owner', true)
    await app.call('A', 'pick', {week: 1, title: 'First Signal', artist: 'The Lantern Room', note: 'Fictional owner pick.'})
    await app.call('A', 'review', {week: 1, reaction: 'Fictional owner note locks the record.'})
    const nonOwnerBefore = await app.call('B', 'club')
    await send('Page.removeScriptToEvaluateOnNewDocument', {identifier: script.identifier})
    script = await send('Page.addScriptToEvaluateOnNewDocument', {source: "localStorage.setItem('clubKey','B')"})
    await browser.resize(375, 812, 1, 375, 812)
    await send('Page.navigate', {url: app.origin + '/?club=' + nonOwnerCampaign.id})
    await waitFor("document.querySelector('#album-title')?.textContent === 'First Signal'", 'non-owner Bar record')
    assert.match(await evaluate("document.querySelector('.greeting')?.textContent || ''"), /Listener B/, 'week-one record is viewed by Listener B rather than its selector or owner')
    assert.equal(await evaluate("Boolean(document.querySelector('#change-cover,#edit-album,#album-search-button'))"), false, 'ordinary listener receives no cover recovery entry point')
    const denied = await fetch(app.origin + '/api/cover/1', {
      method: 'PUT',
      headers: {Authorization: 'Bearer B', 'X-Campaign': String(nonOwnerCampaign.id), 'X-Request-Id': crypto.randomUUID()},
      body: CAA_PNG
    })
    assert.equal(denied.status, 403, 'direct non-owner cover write stays forbidden')
    await denied.arrayBuffer()
    const nonOwnerAfter = await app.call('B', 'club')
    assert.deepEqual(metadataView(nonOwnerAfter), metadataView(nonOwnerBefore), 'denied non-owner attempt changes nothing')
    assert.deepEqual(nonOwnerAfter.covers, [])
    assert.deepEqual(nonOwnerAfter.events, nonOwnerBefore.events)
  })
