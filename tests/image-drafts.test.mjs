import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {deflateSync} from 'node:zlib'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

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
    for (let x = 0; x < width; x += 1) {
      raw[offset++] = rgb[0]
      raw[offset++] = rgb[1]
      raw[offset++] = rgb[2]
    }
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

const RED = solidPng(400, 300, [210, 40, 40])
const BLUE = solidPng(300, 400, [20, 60, 200])
const GREEN = solidPng(320, 320, [30, 160, 60])
const ORANGE = solidPng(320, 320, [230, 110, 30])
const RELEASE_ID = '11111111-1111-4111-8111-111111111111'
const GROUP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'

function startDate() {
  const today = new Date()
  const offset = (today.getUTCDay() + 6) % 7
  return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - offset - 7))
    .toISOString().slice(0, 10)
}

async function openFixture(width, {catalog = null} = {}) {
  const app = await startAlbumClub()
  if (catalog) app.env.ALBUM_CATALOG = catalog
  const campaign = await app.call('A', 'campaigns', {
    name: 'Fictional Paste Room',
    start: startDate(),
    weeks: 8,
    members: [1, 2]
  })
  app.setCampaign(campaign.id)
  let browser
  try {
    browser = await launchChrome()
    const {send, evaluate, waitFor, resize} = browser
    await send('Page.enable')
    await send('DOM.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    const authScript = await send('Page.addScriptToEvaluateOnNewDocument', {source: "localStorage.setItem('clubKey','A')"})
    await resize(width, width === 375 ? 812 : 900, 1, width, width === 375 ? 812 : 900)
    const close = async () => {
      await browser?.close()
      await app.close()
    }
    return {app, campaign, browser, send, evaluate, waitFor, resize, authScriptId: authScript.identifier, close}
  } catch (error) {
    await browser?.close()
    await app.close()
    throw error
  }
}

async function pasteBytes(evaluate, bytes, name, type = 'image/png') {
  const base64 = Buffer.from(bytes).toString('base64')
  return evaluate(`(async()=>{
    const binary=atob(${JSON.stringify(base64)})
    const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0))
    const file=new File([bytes],${JSON.stringify(name)},{type:${JSON.stringify(type)}})
    const transfer=new DataTransfer()
    transfer.items.add(file)
    const event=new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true})
    if(!event.clipboardData)Object.defineProperty(event,'clipboardData',{value:transfer})
    const target=document.activeElement||document.body
    target.dispatchEvent(event)
    await new Promise(resolve=>setTimeout(resolve,80))
    return {prevented:event.defaultPrevented}
  })()`)
}

async function pastedDomHtml(evaluate, html) {
  return evaluate(`(async()=>{
    const transfer=new DataTransfer()
    transfer.setData('text/html',${JSON.stringify(html)})
    const event=new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true})
    if(!event.clipboardData)Object.defineProperty(event,'clipboardData',{value:transfer})
    ;(document.activeElement||document.body).dispatchEvent(event)
    await new Promise(resolve=>setTimeout(resolve,80))
    return event.defaultPrevented
  })()`)
}

async function storedCover(browser, campaign, week) {
  return browser.evaluate(`(async()=>{
    const response=await fetch('/api/cover/${week}',{headers:{Authorization:'Bearer A','X-Campaign':'${campaign.id}'}})
    if(!response.ok)return {status:response.status}
    const blob=await response.blob()
    const image=await createImageBitmap(blob)
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=5
    const context=canvas.getContext('2d')
    context.drawImage(image,0,0,5,5)
    return {
      status:response.status,type:blob.type,width:image.width,height:image.height,
      pixel:[...context.getImageData(2,2,1,1).data].slice(0,3)
    }
  })()`)
}

function closeTo(actual, expected, tolerance = 25) {
  return actual.every((value, index) => Math.abs(value - expected[index]) <= tolerance)
}

function previewState(evaluate) {
  return evaluate(`(()=>{
    const root=document.querySelector('[data-album-image-input]')
    const preview=root?.querySelector('[data-image-preview]')
    const image=preview?.querySelector('img')
    const paste=root?.querySelector('[data-image-paste]')
    const clear=root?.querySelector('[data-image-clear]')
    const status=root?.querySelector('[data-image-status]')
    const dialog=root?.closest('dialog')
    const rect=node=>node?.getBoundingClientRect()
    return {
      exists:Boolean(root),previewHidden:preview?.hidden,src:image?.getAttribute('src')||'',
      complete:Boolean(image?.complete),naturalWidth:image?.naturalWidth||0,alt:image?.alt||'',
      pasteLabel:paste?.textContent.trim(),pasteHeight:rect(paste)?.height||0,clearHeight:rect(clear)?.height||0,
      clearHidden:clear?.hidden,status:status?.textContent||'',statusRole:status?.getAttribute('role'),
      files:root?.querySelector('input[type=file]')?.files?.length||0,
      inputDisabled:Boolean(root?.querySelector('input[type=file]')?.disabled),
      dialogOverflow:dialog?dialog.scrollWidth>dialog.clientWidth:false,
      documentOverflow:document.documentElement.scrollWidth>innerWidth
    }
  })()`)
}

function fictionalCatalog() {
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
    disambiguation: 'Fictional paste edition',
    primaryType: 'Album',
    secondaryTypes: [],
    formats: ['Digital Media'],
    trackCount: 2,
    label: 'Lantern Test Records',
    catalogNumber: 'LT-PASTE',
    hasFrontArt: true
  }
  return {
    async searchWithFallback() {
      return {
        releases: [release],
        groups: [{
          key: GROUP_ID,
          releaseGroupId: GROUP_ID,
          title: release.title,
          artist: release.artist,
          year: release.year,
          primaryType: release.primaryType,
          trackCount: release.trackCount,
          editions: [release]
        }]
      }
    },
    async art(releaseId) {
      assert.equal(releaseId, RELEASE_ID)
      return {bytes: new Uint8Array(ORANGE), type: 'image/png'}
    },
    async groupArt(groupId) {
      assert.equal(groupId, GROUP_ID)
      return {bytes: new Uint8Array(ORANGE), type: 'image/png'}
    },
    async release(releaseId) {
      assert.equal(releaseId, RELEASE_ID)
      return {
        id: RELEASE_ID,
        status: 'ready',
        title: release.title,
        artist: release.artist,
        tracks: [
          {discNumber: 1, position: 1, number: '1', title: 'First Light', recordingId: '', lengthMs: 201000},
          {discNumber: 1, position: 2, number: '2', title: 'Last Light', recordingId: '', lengthMs: 224000}
        ],
        streaming: {spotify: {url: '', source: ''}, appleMusic: {url: '', source: ''}}
      }
    }
  }
}

test('Image paste and scoped draft modules validate safely and expire without leaking fields', async () => {
  const imageSource = readFileSync('public/image-input.js', 'utf8')
  const draftSource = readFileSync('public/draft-store.js', 'utf8')
  assert.doesNotMatch(imageSource, /clipboardData\.getData|navigator\.clipboard\.readText|\.innerHTML\s*=/,
    'pasted image input never parses clipboard HTML, requests text, or injects markup')

  const imageContext = {
    Uint8Array,
    ArrayBuffer,
    File,
    Blob,
    URL,
    Map,
    Set,
    Promise,
    createImageBitmap: async () => ({width: 10, height: 10, close() {}})
  }
  runInNewContext(imageSource, imageContext)
  const imageUi = imageContext.AlbumImageInput
  assert.equal(typeof imageUi?.enhance, 'function')
  assert.equal(typeof imageUi?.imageInputMarkup, 'function')
  const markup = imageUi.imageInputMarkup({id: 'album-art-field', name: 'art', label: 'Cover artwork'})
  assert.match(markup, /data-image-paste/)
  assert.match(markup, /data-image-clear/)
  assert.match(markup, /data-image-preview/)
  assert.match(markup, /role="status"/)
  assert.match(markup, /accept="image\/\*"/)
  assert.equal((await imageUi.validateFile(new File([RED], 'portrait.png', {type: 'image/png'}))).ok, true)
  const htmlDisguised = new File(['<img src="https://example.invalid/remote.png">'], 'fake.png', {type: 'image/png'})
  const rejected = await imageUi.validateFile(htmlDisguised)
  assert.equal(rejected.ok, false)
  assert.match(rejected.error, /JPEG|PNG|WebP|image/i)
  assert.equal((await imageUi.validateFile(new File(['not an image'], 'notes.txt', {type: 'text/plain'}))).ok, false)
  assert.equal((await imageUi.validateFile(new File([Buffer.alloc(20_000_001)], 'huge.png', {type: 'image/png'}))).ok, false)

  const values = new Map()
  const storage = {
    get length() { return values.size },
    key(index) { return [...values.keys()][index] ?? null },
    getItem(key) { return values.has(key) ? values.get(key) : null },
    setItem(key, value) { values.set(key, String(value)) },
    removeItem(key) { values.delete(key) }
  }
  const draftContext = {sessionStorage: storage, Date, JSON, Object, Array, String, Number, Boolean}
  runInNewContext(draftSource, draftContext)
  const drafts = draftContext.AlbumDrafts
  const scope = {campaign: 7, user: 1, week: 2}
  assert.equal(drafts.write(scope, 'album', {
    title: 'Private Fictional Album',
    artist: 'Private Fictional Artist',
    link: 'https://example.org/listen',
    note: 'Line one\nLine two',
    manualSpotify: '',
    manualAppleMusic: '',
    key: 'SECRET-KEY',
    password: 'SECRET-PASSWORD'
  }, {
    to: 'bar',
    omitted: ['image'],
    selection: {
      id: RELEASE_ID,
      title: 'Blue Hour',
      artist: 'The Dusk Ensemble',
      releaseGroupId: GROUP_ID,
      provider: 'musicbrainz',
      formats: ['Digital Media'],
      trackCount: 9,
      privateKey: 'SECRET-SELECTION'
    },
    now: 1_000
  }), true)
  const key = drafts.keyFor(scope, 'album')
  assert.match(key, /^albumClub\.draft\.v1:7:1:2:album$/)
  assert.equal(storage.getItem(key).includes('SECRET'), false)
  const saved = drafts.read(scope, 'album', {to: 'bar', now: 2_000})
  assert.equal(saved.values.note, 'Line one\nLine two')
  assert.deepEqual(Array.from(saved.omitted), ['image'])
  assert.equal('key' in saved.values || 'password' in saved.values, false)
  assert.equal(saved.selection.id, RELEASE_ID)
  assert.equal(saved.selection.title, 'Blue Hour')
  assert.equal('privateKey' in saved.selection, false)
  assert.equal(storage.getItem(key).includes('SECRET-SELECTION'), false)
  assert.equal(drafts.read(scope, 'album', {to: 'simple', now: 2_000}), null)
  assert.equal(drafts.read({...scope, campaign: 8}, 'album', {to: 'bar', now: 2_000}), null)
  assert.equal(drafts.read({...scope, user: 0}, 'album', {to: 'bar', now: 2_000}), null)
  assert.equal(drafts.read({...scope, week: 3}, 'album', {to: 'bar', now: 2_000}), null)
  assert.equal(drafts.read(scope, 'album', {to: 'bar', now: 1_000 + 30 * 60 * 1000 + 1}), null)
  assert.equal(storage.getItem(key), null)

  drafts.write(scope, 'reaction', {reaction: 'Fictional <unsafe> draft', track: 'Track one'},
    {to: 'simple', now: 5_000})
  drafts.write({...scope, week: 3}, 'reaction', {reaction: 'Another week', track: ''},
    {to: 'simple', now: 6_000})
  const newest = drafts.newest(scope, {to: 'simple', kinds: ['album', 'reaction'], now: 7_000})
  assert.equal(newest.kind, 'reaction')
  assert.equal(newest.values.reaction, 'Fictional <unsafe> draft')
  drafts.clearAll()
  assert.equal(values.size, 0)
})

test('Album image paste validates, previews, clears and saves in every album editor at 375 and 1280 px',
  {skip: skipWithoutChrome}, async () => {
    for (const [view, width] of [['simple', 375], ['bar', 375], ['simple', 1280], ['bar', 1280]]) {
      const fixture = await openFixture(width)
      const {app, campaign, evaluate, waitFor, browser} = fixture
      try {
        await app.call('A', 'pick', {week: 1, title: 'First Signal', artist: 'Lantern Room', link: 'https://example.org/legacy-listen'})
        await app.call('A', 'pick', {week: 3, title: 'Locked Light', artist: 'Locked Room'})
        await app.call('A', 'review', {week: 3, reaction: 'Fictional reaction locks the cover editor.'})
        const base = view === 'simple' ? '/simple' : '/'
        await browser.send('Page.navigate', {url: app.origin + base + '?club=' + campaign.id + '&week=2'})
        await waitFor(`Boolean(document.querySelector(${JSON.stringify(view === 'simple' ? '#pick' : '#add-album')}))`, 'add album action')
        await evaluate(`document.querySelector(${JSON.stringify(view === 'simple' ? '#pick' : '#add-album')}).click()`)
        await waitFor("Boolean(document.querySelector('dialog[open] [data-album-image-input]'))", 'album paste input')

        const initial = await previewState(evaluate)
        assert.equal(initial.exists, true)
        assert.equal(initial.previewHidden, true)
        assert.equal(initial.clearHidden, true)
        assert.equal(initial.alt, 'Selected cover preview')
        assert.equal(initial.statusRole, 'status')
        assert.match(initial.pasteLabel, /Paste image/i)
        assert.equal(initial.dialogOverflow, false, view + ' dialog has no horizontal overflow')
        assert.equal(initial.documentOverflow, false, view + ' page has no horizontal overflow')

        if (view === 'simple' && width === 375) {
          const remote = `<img src="${app.origin}/remote-paste-probe.png" alt="remote">`
          await pastedDomHtml(evaluate, remote)
          assert.equal((await previewState(evaluate)).previewHidden, true, 'clipboard HTML is never rendered or fetched')
          assert.equal(await evaluate("performance.getEntriesByType('resource').some(entry=>entry.name.includes('remote-paste-probe.png'))"), false)

          await evaluate(`(()=>{
            const transfer=new DataTransfer()
            transfer.items.add(new File(['<img src="${app.origin}/remote-paste-probe.png">'],'fake.png',{type:'image/png'}))
            const event=new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true})
            ;(document.activeElement||document.body).dispatchEvent(event)
          })()`)
          await waitFor("/supported image|couldn.t read|JPEG, PNG or WebP/i.test(document.querySelector('[data-image-status]')?.textContent || '')", 'invalid image fallback')
          const invalid = await previewState(evaluate)
          assert.equal(invalid.previewHidden, true)
          assert.equal(invalid.inputDisabled, false, 'upload remains usable after an invalid paste')
          assert.equal(await evaluate("performance.getEntriesByType('resource').some(entry=>entry.name.includes('remote-paste-probe.png'))"), false)
        }

        if (width === 375) {
          await evaluate(`(()=>{
            window.__clipboardReads=0
            Object.defineProperty(navigator,'clipboard',{configurable:true,value:{read:async()=>{
              window.__clipboardReads++
              throw new DOMException('Denied','NotAllowedError')
            }}})
          })()`)
          await evaluate("document.querySelector('[data-image-paste]').click()")
          await waitFor("/camera roll|Upload|clipboard/i.test(document.querySelector('[data-image-status]')?.textContent || '')", 'clipboard button fallback')
          assert.equal(await evaluate('window.__clipboardReads'), 1)
          assert.equal((await previewState(evaluate)).previewHidden, true)
        }

        await pasteBytes(evaluate, RED, 'pasted-portrait.png')
        await waitFor("(()=>{const r=document.querySelector('[data-album-image-input]');const p=r.querySelector('[data-image-preview]');return !p.hidden&&p.querySelector('img').complete&&p.querySelector('img').naturalWidth>0})()", 'pasted preview')
        if (width === 375) assert.equal(await evaluate('window.__clipboardReads'), 1, 'native paste never requests clipboard permission')
        const first = await previewState(evaluate)
        assert.equal(first.previewHidden, false)
        assert.equal(first.naturalWidth, 400)
        assert.equal(first.clearHidden, false)
        assert.ok(first.pasteHeight >= 44 && first.clearHeight >= 44, 'paste and remove targets are 44px')
        assert.match(first.status, /Pasted image selected/i)
        assert.equal(first.files, 1)

        await pasteBytes(evaluate, BLUE, 'pasted-landscape.png')
        await waitFor(`(()=>{const p=document.querySelector('[data-image-preview] img');return p?.src && p.src!==${JSON.stringify(first.src)}&&p.complete&&p.naturalWidth===300})()`, 'changed pasted preview')
        assert.equal((await previewState(evaluate)).naturalWidth, 300)
        await evaluate("document.querySelector('[data-image-clear]').click()")
        await waitFor("document.querySelector('[data-image-preview]')?.hidden===true && document.querySelector('[data-album-image-input] input[type=file]').files.length===0", 'cleared preview')
        assert.match((await previewState(evaluate)).status, /removed/i)

        await pasteBytes(evaluate, BLUE, 'album-cover.png')
        await waitFor("document.querySelector('[data-image-preview]')?.hidden===false", 'final add album preview')
        await evaluate(`(()=>{
          const title=document.querySelector('[name=title]'),artist=document.querySelector('[name=artist]')
          title.value='Pasted Blue Hour';title.dispatchEvent(new Event('input',{bubbles:true}))
          artist.value='Fictional Paste Ensemble';artist.dispatchEvent(new Event('input',{bubbles:true}))
          document.querySelector('dialog[open] form').requestSubmit()
        })()`)
        await waitFor("!document.querySelector('dialog[open]')", view + ' add album saved')
        const added = await storedCover(browser, campaign, 2)
        assert.equal(added.status, 200)
        assert.deepEqual([added.width, added.height], [800, 800])
        assert.ok(closeTo(added.pixel, [20, 60, 200]), view + ' pasted add cover stored')

        const openEdit = async (week, button) => {
          await browser.send('Page.navigate', {url: app.origin + base + '?club=' + campaign.id + '&week=' + week})
          await waitFor(`Boolean(document.querySelector(${JSON.stringify(button)}))`, view + ' week ' + week + ' editor action')
          await evaluate(`document.querySelector(${JSON.stringify(button)}).click()`)
          await waitFor("Boolean(document.querySelector('dialog[open] [data-album-image-input]'))", view + ' week ' + week + ' cover editor')
        }
        await openEdit(1, view === 'simple' ? '#pick' : '#edit-album')
        await pasteBytes(evaluate, GREEN, 'edited-cover.png')
        await waitFor("document.querySelector('[data-image-preview]')?.hidden===false", 'edit pasted preview')
        await evaluate("document.querySelector('dialog[open] form').requestSubmit()")
        await waitFor("!document.querySelector('dialog[open]')", view + ' edit saved')
        const edited = await storedCover(browser, campaign, 1)
        assert.equal(edited.status, 200)
        assert.ok(closeTo(edited.pixel, [30, 160, 60]), view + ' pasted edit cover stored')
        assert.equal((await app.call('A', 'club')).picks.find(item => item.week === 1).link, 'https://example.org/legacy-listen',
          view + ' pasted cover edit preserves the existing legacy listening link')

        await openEdit(3, '#change-cover')
        await pasteBytes(evaluate, RED, 'replacement-cover.png')
        await waitFor("document.querySelector('[data-image-preview]')?.hidden===false", 'cover recovery pasted preview')
        await evaluate("document.querySelector('dialog[open] form').requestSubmit()")
        await waitFor("!document.querySelector('dialog[open]')", view + ' cover recovery saved')
        const recovered = await storedCover(browser, campaign, 3)
        assert.equal(recovered.status, 200)
        assert.ok(closeTo(recovered.pixel, [210, 40, 40]), view + ' pasted cover recovery stored')
      } finally {
        await fixture.close()
      }
    }
  })

test('Pasted manual artwork overrides automatic CAA and clearing restores automatic artwork in both views',
  {skip: skipWithoutChrome}, async () => {
    for (const [view, width] of [['simple', 1280], ['bar', 375]]) {
      const fixture = await openFixture(width, {catalog: fictionalCatalog()})
      const {app, campaign, evaluate, waitFor, browser} = fixture
      try {
        await app.call('A', 'pick', {week: 2, title: 'Blue Hour', artist: 'The Dusk Ensemble'})
        await app.call('A', 'review', {week: 2, reaction: 'Fictional reaction locks cover editing.'})
        const base = view === 'simple' ? '/simple' : '/'
        await browser.send('Page.navigate', {url: app.origin + base + '?club=' + campaign.id + '&week=2'})
        const openCover = async () => {
          const trigger = '#change-cover'
          await waitFor(`Boolean(document.querySelector(${JSON.stringify(trigger)}))`, view + ' cover action')
          await evaluate(`document.querySelector(${JSON.stringify(trigger)}).click()`)
          await waitFor("document.querySelector('dialog[open]') && Boolean(document.querySelector('#album-search-button'))", view + ' cover dialog')
        }
        const selectMusicBrainz = async () => {
          await evaluate("document.querySelector('#album-search-button').click()")
          await waitFor("document.querySelectorAll('.album-result').length===1", view + ' fictional CAA result')
          await evaluate("document.querySelector('.album-result').click()")
          await waitFor("/Cover Art Archive image will replace this cover/i.test(document.querySelector('#album-search-status')?.textContent || '')", view + ' CAA artwork ready')
        }

        await openCover()
        await selectMusicBrainz()
        await pasteBytes(evaluate, BLUE, 'manual-before-clear.png')
        await waitFor("document.querySelector('[data-image-preview]')?.hidden===false && /Manual cover selected/i.test(document.querySelector('#album-search-status')?.textContent || '')", view + ' manual precedence status')
        await evaluate("document.querySelector('[data-image-clear]').click()")
        await waitFor("document.querySelector('[data-image-preview]')?.hidden===true && !/Manual cover selected/i.test(document.querySelector('#album-search-status')?.textContent || '')", view + ' manual cleared')
        await evaluate("document.querySelector('dialog[open] form').requestSubmit()")
        await waitFor("!document.querySelector('dialog[open]')", view + ' CAA cover saved')
        const automatic = await storedCover(browser, campaign, 2)
        assert.equal(automatic.status, 200)
        assert.ok(closeTo(automatic.pixel, [230, 110, 30]), view + ' clearing paste uses automatic CAA image')

        await openCover()
        await selectMusicBrainz()
        await pasteBytes(evaluate, BLUE, 'manual-overrides-caa.png')
        await waitFor("document.querySelector('[data-image-preview]')?.hidden===false && /Manual cover selected/i.test(document.querySelector('#album-search-status')?.textContent || '')", view + ' pasted manual ready')
        await evaluate("document.querySelector('dialog[open] form').requestSubmit()")
        await waitFor("!document.querySelector('dialog[open]')", view + ' manual cover saved')
        const manual = await storedCover(browser, campaign, 2)
        assert.equal(manual.status, 200)
        assert.ok(closeTo(manual.pixel, [20, 60, 200]), view + ' pasted manual image takes precedence over CAA')

        await openCover()
        await selectMusicBrainz()
        await evaluate(`(()=>{
          window.__editionWarnings=[]
          window.confirm=message=>{window.__editionWarnings.push(message);return false}
          document.querySelector('dialog[open] [data-switch]').click()
        })()`)
        assert.equal(await evaluate("Boolean(document.querySelector('dialog[open]'))"), true)
        assert.match(await evaluate('window.__editionWarnings[0]'), /selected MusicBrainz edition/i)
        assert.match(await evaluate('window.__editionWarnings[0]'), /won.t transfer/i)
        assert.equal(await evaluate("[...Array(sessionStorage.length)].map((_,index)=>sessionStorage.key(index)).filter(key=>key.startsWith('albumClub.draft.')).length"), 0,
          view + ' cover-only edition choice warns before persisting anything')
        await evaluate("document.querySelector('dialog[open] #form-cancel, dialog[open] #cancel').click()")
      } finally {
        await fixture.close()
      }
    }
  })

test('Album drafts carry a selected edition and manual link across views without falling back to a stale release',
  {skip: skipWithoutChrome}, async () => {
    for (const [startView, width] of [['simple', 375], ['bar', 1280]]) {
      const fixture = await openFixture(width, {catalog: fictionalCatalog()})
      const {app, campaign, evaluate, waitFor, browser} = fixture
      try {
        const start = startView === 'simple' ? '/simple' : '/'
        const target = startView === 'simple' ? '/' : '/simple'
        await browser.send('Page.navigate', {url: app.origin + start + '?club=' + campaign.id + '&week=2'})
        const trigger = startView === 'simple' ? '#pick' : '#add-album'
        const manualSpotify = 'https://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv'
        await waitFor(`Boolean(document.querySelector(${JSON.stringify(trigger)}))`, startView + ' add action')
        await evaluate(`(()=>{
          sessionStorage.removeItem('testConfirm')
          window.confirm=message=>{
            sessionStorage.setItem('testConfirm',JSON.stringify([...(JSON.parse(sessionStorage.getItem('testConfirm')||'[]')),message]))
            return false
          }
          document.querySelector(${JSON.stringify(trigger)}).click()
          const title=document.querySelector('[name=title]'),artist=document.querySelector('[name=artist]')
          title.value='Blue Hour';title.dispatchEvent(new Event('input',{bubbles:true}))
          artist.value='The Dusk Ensemble';artist.dispatchEvent(new Event('input',{bubbles:true}))
          document.querySelector('#album-search-button').click()
        })()`)
        await waitFor("document.querySelectorAll('.album-result').length===1", startView + ' fictional edition result')
        await evaluate(`(()=>{
          document.querySelector('.album-result').click()
          document.querySelector('[name=manualSpotify]').value=${JSON.stringify(manualSpotify)}
        })()`)
        await waitFor("/is ready/i.test(document.querySelector('#album-search-status')?.textContent || '')", startView + ' selected edition ready')
        await evaluate("document.querySelector('dialog[open] [data-switch]').click()")
        await waitFor(`location.pathname===${JSON.stringify(target)} && Boolean(document.querySelector('dialog[open] [data-album-search]')) && document.querySelector('[name=manualSpotify]')?.value===${JSON.stringify(manualSpotify)}`, startView + ' draft restored with edition and link')
        assert.equal(await evaluate("sessionStorage.getItem('testConfirm')"), null, 'serializable edition carries without an unsupported-choice warning')
        assert.equal(await evaluate("document.querySelector('[name=title]').value"), 'Blue Hour')
        assert.match(await evaluate("document.querySelector('#album-search-status')?.textContent || ''"), /restored with this draft/i)
        const savedDraft = await evaluate(`JSON.parse(sessionStorage.getItem('albumClub.draft.v1:${campaign.id}:0:2:album'))`)
        assert.equal(savedDraft.selection.id, RELEASE_ID)
        assert.equal(savedDraft.selection.artist, 'The Dusk Ensemble')
        assert.equal(savedDraft.values.manualSpotify, manualSpotify)
        assert.deepEqual(savedDraft.omitted, [])
        assert.equal(JSON.stringify(savedDraft).includes('clubKey'), false)
        await evaluate("document.querySelector('dialog[open] form').requestSubmit()")
        await waitFor("!document.querySelector('dialog[open]')", startView + ' restored edition saved')
        const saved = await app.call('A', 'club')
        const details = saved.releaseDetails.find(item => item.week === 2)
        assert.equal(details.releaseId, RELEASE_ID, 'restored selection keeps the chosen MusicBrainz release identity')
        assert.equal(details.status, 'ready')
        assert.equal(details.streaming.spotify.source, 'manual')
        assert.equal(details.streaming.spotify.url, manualSpotify)
        const cover = await storedCover(browser, campaign, 2)
        assert.equal(cover.status, 200, 'restored selection keeps automatic artwork behavior')
        assert.ok(closeTo(cover.pixel, [230, 110, 30]))
        assert.equal(await evaluate("[...Array(sessionStorage.length)].map((_,index)=>sessionStorage.key(index)).filter(key=>key.startsWith('albumClub.draft.')).length"), 0)
      } finally {
        await fixture.close()
      }
    }
  })

test('Changing only album or artist clears stale release identity and artwork while deliberate corrections keep them',
  {skip: skipWithoutChrome}, async () => {
    const fixture = await openFixture(375, {catalog: fictionalCatalog()})
    const {app, campaign, evaluate, waitFor, browser} = fixture
    const openAdd = async (view, week, trigger, title, artist) => {
      const base = view === 'simple' ? '/simple' : '/'
      await browser.send('Page.navigate', {url: app.origin + base + '?club=' + campaign.id + '&week=' + week})
      await waitFor(`Boolean(document.querySelector(${JSON.stringify(trigger)}))`, view + ' week ' + week + ' add action')
      await evaluate(`document.querySelector(${JSON.stringify(trigger)}).click()`)
      await waitFor("document.querySelector('dialog[open]') && Boolean(document.querySelector('#album-search-button'))", view + ' add form')
      await evaluate(`(()=>{
        const title=document.querySelector('[name=title]'),artist=document.querySelector('[name=artist]')
        title.value=${JSON.stringify(title)};title.dispatchEvent(new Event('input',{bubbles:true}))
        artist.value=${JSON.stringify(artist)};artist.dispatchEvent(new Event('input',{bubbles:true}))
        document.querySelector('#album-search-button').click()
      })()`)
      await waitFor("document.querySelectorAll('.album-result').length===1", view + ' edition result')
      await evaluate("document.querySelector('.album-result').click()")
      await waitFor("/is ready/i.test(document.querySelector('#album-search-status')?.textContent || '')", view + ' edition ready')
    }
    const replaceField = (name, value) => evaluate(`(()=>{
      const field=document.querySelector('[name=${name}]')
      field.value=${JSON.stringify(value)}
      field.dispatchEvent(new Event('input',{bubbles:true}))
    })()`)
    try {
      await openAdd('simple', 1, '#pick', 'Blue Hour', 'The Dusk Ensemble')
      await replaceField('title', 'Completely Different Record')
      await waitFor("/manual entry/i.test(document.querySelector('#album-search-status')?.textContent || '')", 'title replacement drops selection')
      await evaluate("document.querySelector('dialog[open] form').requestSubmit()")
      await waitFor("!document.querySelector('dialog[open]')", 'title replacement saved')

      await openAdd('bar', 2, '#add-album', 'Blue Hour', 'The Dusk Ensemble')
      await replaceField('artist', 'Completely Different Artist')
      await waitFor("/manual entry/i.test(document.querySelector('#album-search-status')?.textContent || '')", 'artist replacement drops selection')
      await evaluate("document.querySelector('dialog[open] form').requestSubmit()")
      await waitFor("!document.querySelector('dialog[open]')", 'artist replacement saved')

      await app.call('A', 'pick', {week: 3, title: 'Blue Hour', artist: 'The Dusk Ensemble', releaseId: RELEASE_ID})
      await browser.send('Page.navigate', {url: app.origin + '/simple?club=' + campaign.id + '&week=3'})
      await waitFor("Boolean(document.querySelector('#pick'))", 'initial release edit action')
      await evaluate("document.querySelector('#pick').click()")
      await waitFor("Boolean(document.querySelector('[data-album-search]'))", 'initial release edit form')
      await replaceField('artist', 'Another Saved Artist')
      await evaluate("document.querySelector('dialog[open] form').requestSubmit()")
      await waitFor("!document.querySelector('dialog[open]')", 'initial release artist replacement saved')

      await openAdd('simple', 4, '#pick', 'Blue Hour', 'The Dusk Ensemble')
      await replaceField('title', 'Blue Hour · Fictional Club Edition')
      await evaluate("document.querySelector('[name=manualSpotify]').value='https://open.spotify.com/album/ZyXwVuTsRqPoNmLkJiHgFe'")
      assert.match(await evaluate("document.querySelector('#album-search-status')?.textContent || ''"), /Automatic artwork.*still be used/i)
      await evaluate("document.querySelector('dialog[open] form').requestSubmit()")
      await waitFor("!document.querySelector('dialog[open]')", 'deliberate correction saved')

      const saved = await app.call('A', 'club')
      const detail = week => saved.releaseDetails.find(item => item.week === week)
      assert.equal(detail(1).releaseId, '', 'title-only replacement clears automatic release identity')
      assert.equal(detail(1).status, 'manual')
      assert.deepEqual(detail(1).tracks, [])
      assert.equal(detail(2).releaseId, '', 'artist-only replacement clears automatic release identity')
      assert.equal(detail(2).status, 'manual')
      assert.deepEqual(detail(2).tracks, [])
      assert.equal(detail(3).releaseId, '', 'changed saved identity clears the stale initial release ID')
      assert.equal(detail(3).status, 'manual')
      assert.equal(saved.covers.includes(1), false)
      assert.equal(saved.covers.includes(2), false)
      assert.equal(saved.covers.includes(3), false)
      assert.equal(detail(4).releaseId, RELEASE_ID, 'deliberate related title correction keeps the selected edition')
      assert.equal(detail(4).streaming.spotify.source, 'manual')
      assert.equal(detail(4).streaming.spotify.url, 'https://open.spotify.com/album/ZyXwVuTsRqPoNmLkJiHgFe')
      assert.equal(saved.covers.includes(4), true, 'deliberate correction keeps automatic artwork')
    } finally {
      await fixture.close()
    }
  })

test('Album and reaction drafts cross views safely, recheck scope and clear on save, cancel and sign-out',
  {skip: skipWithoutChrome}, async () => {
    for (const width of [375, 1280]) {
      const fixture = await openFixture(width)
      const {app, campaign, evaluate, waitFor, browser} = fixture
      const startSimple = width === 375
      try {
        await app.call('A', 'pick', {week: 1, title: 'First Signal', artist: 'Lantern Room', link: 'https://example.org/legacy-listen'})
        await app.call('A', 'pick', {week: 2, title: 'Draft Night', artist: 'The Quiet Hours'})
        const startPath = startSimple ? '/simple' : '/'
        const otherPath = startSimple ? '/' : '/simple'
        await browser.send('Page.navigate', {url: app.origin + startPath + '?club=' + campaign.id + '&week=2'})
        await waitFor("Boolean(document.querySelector('#review, #write-review'))", width + ' reaction trigger')
        await evaluate(`(()=>{
          window.__confirms=[]
          sessionStorage.removeItem('testConfirm')
          window.confirm=message=>{window.__confirms.push(message);sessionStorage.setItem('testConfirm',JSON.stringify(window.__confirms));return true}
          document.querySelector(${JSON.stringify(startSimple ? '#review' : '#write-review')}).click()
        })()`)
        const field = 'dialog[open] [name=reaction]'
        const track = 'dialog[open] [name=track]'
        await waitFor(`Boolean(document.querySelector(${JSON.stringify(field)}))`, width + ' reaction form')
        const originalDraft = 'First fictional line <b>quiet</b>\n\nSecond paragraph stays intact.'
        await evaluate(`(()=>{
          document.querySelector(${JSON.stringify(field)}).value=${JSON.stringify(originalDraft)}
          document.querySelector(${JSON.stringify(track)}).value='First Light'
          document.querySelector('dialog[open] [data-switch]').click()
        })()`)
        // The click starts navigation synchronously, so this loop tolerates old-context errors.
        await waitFor(`location.pathname===${JSON.stringify(otherPath)} && Boolean(document.querySelector(${JSON.stringify(field)}))`, width + ' restored reaction')
        assert.equal(await evaluate(`document.querySelector(${JSON.stringify(field)}).value`), originalDraft)
        assert.equal(await evaluate(`document.querySelector(${JSON.stringify(track)}).value`), 'First Light')
        assert.equal(await evaluate("sessionStorage.getItem('testConfirm')"), null, 'text-only reaction draft switches without a warning')
        const scopeKey = `albumClub.draft.v1:${campaign.id}:0:2:reaction`
        const stored = await evaluate(`JSON.parse(sessionStorage.getItem(${JSON.stringify(scopeKey)}))`)
        assert.equal(stored.to, startSimple ? 'bar' : 'simple')
        assert.equal(stored.values.reaction, originalDraft)
        assert.equal('clubKey' in stored || 'Authorization' in stored, false)
        assert.equal((await evaluate('location.href')).includes('First fictional'), false)
        assert.equal(await evaluate("localStorage.getItem('clubKey')"), 'A')

        const revisedDraft = originalDraft + '\nRevised in the other view.'
        await evaluate(`(()=>{
          document.querySelector(${JSON.stringify(field)}).value=${JSON.stringify(revisedDraft)}
          document.querySelector('dialog[open] [data-switch]').click()
        })()`)
        await waitFor(`location.pathname===${JSON.stringify(startPath)} && Boolean(document.querySelector(${JSON.stringify(field)}))`, width + ' restored revised reaction')
        assert.equal(await evaluate(`document.querySelector(${JSON.stringify(field)}).value`), revisedDraft)
        assert.equal(await evaluate("JSON.parse(sessionStorage.getItem('testConfirm')||'[]').length"), 0)
        if (width === 375) {
          await evaluate("document.querySelector('dialog[open] form').requestSubmit()")
          await waitFor("!document.querySelector('dialog[open]')", 'restored reaction saved')
        } else {
          await evaluate("document.querySelector('dialog[open] #form-cancel, dialog[open] #cancel').click()")
          await waitFor("!document.querySelector('dialog[open]')", 'restored reaction cancelled')
        }
        assert.equal(await evaluate("[...Array(sessionStorage.length)].map((_,index)=>sessionStorage.key(index)).filter(key=>key.startsWith('albumClub.draft.')).length"), 0,
          width + ' reaction draft clears on save or cancel')

        await browser.send('Page.navigate', {url: app.origin + '/simple?club=' + campaign.id + '&week=1'})
        await waitFor("Boolean(document.querySelector('#pick'))", 'Simple album edit action')
        await evaluate("document.querySelector('#pick').click()")
        await waitFor("Boolean(document.querySelector('dialog[open] [data-album-image-input]'))", 'Simple album edit')
        await pasteBytes(evaluate, GREEN, 'unsupported-draft-image.png')
        await waitFor("document.querySelector('[data-image-preview]')?.hidden===false", 'draft image preview')
        const albumDraft = 'Fictional album note line one.\nLine two stays in the draft.'
        const pendingLink = 'https://example.org/pending-listen'
        await evaluate(`(()=>{
          window.__confirms=[]
          window.confirm=message=>{window.__confirms.push(message);return ${'false'}}
          document.querySelector('[name=link]').value=${JSON.stringify(pendingLink)}
          document.querySelector('[name=note]').value=${JSON.stringify(albumDraft)}
          document.querySelector('dialog[open] [data-switch]').click()
        })()`)
        assert.equal(await evaluate('location.pathname'), '/simple', 'declining the image warning stays in Simple')
        assert.equal(await evaluate('document.querySelector(\'dialog[open]\')?.open'), true)
        assert.equal((await previewState(evaluate)).previewHidden, false, 'image stays attached when the switch is cancelled')
        const warning = await evaluate('window.__confirms[0]')
        assert.match(warning, /attached cover image/i)
        assert.match(warning, /won.t transfer|can.t be carried|cannot/i)
        assert.match(warning, /Cancel to stay/i)
        assert.equal(await evaluate("[...Array(sessionStorage.length)].map((_,index)=>sessionStorage.key(index)).filter(key=>key.startsWith('albumClub.draft.')).length"), 0)

        await evaluate(`(()=>{
          window.confirm=()=>true
          document.querySelector('dialog[open] [data-switch]').click()
        })()`)
        await waitFor("location.pathname==='/' && document.querySelector('#form-card')?.open === true && Boolean(document.querySelector('#album-note-field'))", width + ' Bar restored album draft')
        assert.equal(await evaluate("document.querySelector('#album-note-field').value"), albumDraft)
        assert.equal(await evaluate("document.querySelector('#album-link-field').value"), pendingLink)
        assert.equal(await evaluate("document.querySelector('[data-image-preview]')?.hidden === true && document.querySelector('[data-album-image-input] input[type=file]')?.files.length === 0"), true, 'image was not transferred into HTML')
        assert.match(await evaluate("document.querySelector('.draft-restored-note')?.textContent || ''"), /cover image wasn.t carried|attach it again/i)
        const restoredAlbum = await evaluate(`JSON.parse(sessionStorage.getItem('albumClub.draft.v1:${campaign.id}:0:1:album'))`)
        assert.deepEqual(restoredAlbum.values.title, 'First Signal')
        assert.deepEqual(restoredAlbum.values.note, albumDraft)
        assert.deepEqual(restoredAlbum.values.link, pendingLink)
        assert.deepEqual(restoredAlbum.omitted, ['image'])
        assert.equal(JSON.stringify(restoredAlbum).includes('unsupported-draft-image'), false)
        assert.equal(JSON.stringify(restoredAlbum).includes('blob:'), false)
        assert.equal('clubKey' in restoredAlbum || 'Authorization' in restoredAlbum, false)
        assert.equal((await evaluate('location.href')).includes('Fictional%20album'), false)
        await evaluate("document.querySelector('#form-cancel').click()")
        await waitFor("!document.querySelector('#form-card').open", 'restored album cancelled')
        assert.equal(await evaluate("[...Array(sessionStorage.length)].map((_,index)=>sessionStorage.key(index)).filter(key=>key.startsWith('albumClub.draft.')).length"), 0,
          width + ' album draft clears on cancel')

        await evaluate(`globalThis.AlbumDrafts.write(
          {campaign:${campaign.id},user:0,week:1},
          'reaction',
          {reaction:'Fictional sign-out draft',track:''},
          {to:'bar'}
        )`)
        assert.equal(await evaluate("[...Array(sessionStorage.length)].map((_,index)=>sessionStorage.key(index)).filter(key=>key.startsWith('albumClub.draft.')).length"), 1)
        await browser.send('Page.removeScriptToEvaluateOnNewDocument', {identifier: fixture.authScriptId})
        await evaluate("localStorage.clubKey='B'")
        await browser.send('Page.navigate', {url: app.origin + '/?club=' + campaign.id + '&week=1'})
        await waitFor("Boolean(document.querySelector('#bar-menu')) && document.querySelector('.greeting')?.textContent.includes('Listener B')", width + ' different member loaded')
        await new Promise(resolve => setTimeout(resolve, 150))
        assert.equal(await evaluate("Boolean(document.querySelector('dialog[open]'))"), false, width + ' another member never restores this user’s draft')
        assert.equal(await evaluate("[...Array(sessionStorage.length)].map((_,index)=>sessionStorage.key(index)).filter(key=>key.startsWith('albumClub.draft.')).length"), 1)
        await evaluate("document.querySelector('#bar-menu').click()")
        await waitFor("document.querySelector('#account')?.open", 'bar menu open')
        await evaluate("document.querySelector('#exit').click()")
        await waitFor("Boolean(document.querySelector('#knock'))", 'signed out')
        assert.equal(await evaluate("[...Array(sessionStorage.length)].map((_,index)=>sessionStorage.key(index)).filter(key=>key.startsWith('albumClub.draft.')).length"), 0,
          width + ' sign-out clears every scoped draft')
      } finally {
        await fixture.close()
      }
    }
  })

test('Blocked draft storage warns before a switch can discard typed reaction text',
  {skip: skipWithoutChrome}, async () => {
    const fixture = await openFixture(375)
    const {app, campaign, evaluate, waitFor, browser} = fixture
    try {
      await app.call('A', 'pick', {week: 2, title: 'Storage Night', artist: 'The Draft Hours'})
      await browser.send('Page.navigate', {url: app.origin + '/simple?club=' + campaign.id + '&week=2'})
      await waitFor("Boolean(document.querySelector('#review'))", 'reaction action')
      await evaluate(`(()=>{
        document.querySelector('#review').click()
        document.querySelector('[name=reaction]').value='Fictional text that must not vanish silently.'
        window.__originalSetItem=Storage.prototype.setItem
        Storage.prototype.setItem=function(key,value){
          if(String(key).startsWith('albumClub.draft.'))throw new DOMException('Storage is full','QuotaExceededError')
          return window.__originalSetItem.call(this,key,value)
        }
        window.__confirms=[]
        window.confirm=message=>{window.__confirms.push(message);return false}
        document.querySelector('dialog[open] [data-switch]').click()
      })()`)
      await waitFor('window.__confirms.length>0', 'storage failure warning')
      assert.equal(await evaluate('location.pathname'), '/simple')
      assert.equal(await evaluate("document.querySelector('dialog[open]').open"), true)
      assert.equal(await evaluate("document.querySelector('[name=reaction]').value"), 'Fictional text that must not vanish silently.')
      assert.match(await evaluate('window.__confirms[0]'), /couldn.t save|couldn.t carry/i)
      assert.match(await evaluate('window.__confirms[0]'), /Switch anyway|discard/i)
      assert.equal(await evaluate("localStorage.getItem('clubView')"), null, 'failed storage never commits a half-switch')
      assert.equal(await evaluate("[...Array(sessionStorage.length)].map((_,index)=>sessionStorage.key(index)).filter(key=>key.startsWith('albumClub.draft.')).length"), 0)
    } finally {
      await fixture.close()
    }
  })

test('An unchanged album with saved manual streaming links creates no draft in either view',
  {skip: skipWithoutChrome}, async () => {
    for (const [view, width] of [['simple', 375], ['bar', 1280]]) {
      const fixture = await openFixture(width)
      const {app, campaign, evaluate, waitFor, browser} = fixture
      try {
        await app.call('A', 'pick', {
          week: 2,
          title: 'Manual Link Night',
          artist: 'The Saved Editions',
          manualSpotify: 'https://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv'
        })
        const start = view === 'simple' ? '/simple' : '/'
        const target = view === 'simple' ? '/' : '/simple'
        await browser.send('Page.navigate', {url: app.origin + start + '?club=' + campaign.id + '&week=2'})
        const trigger = view === 'simple' ? '#pick' : '#edit-album'
        await waitFor(`Boolean(document.querySelector(${JSON.stringify(trigger)}))`, view + ' edit action')
        await evaluate(`(()=>{
          sessionStorage.removeItem('testConfirm')
          window.confirm=message=>{
            sessionStorage.setItem('testConfirm',JSON.stringify([...(JSON.parse(sessionStorage.getItem('testConfirm')||'[]')),message]))
            return true
          }
          document.querySelector(${JSON.stringify(trigger)}).click()
        })()`)
        await waitFor("document.querySelector('dialog[open]') && document.querySelector('[name=manualSpotify]')?.value === 'https://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv'", view + ' seeded manual link')
        await evaluate("document.querySelector('dialog[open] [data-switch]').click()")
        await waitFor(`location.pathname===${JSON.stringify(target)} && (document.querySelector('#bar-menu') || document.querySelector('#review'))`, view + ' switched without draft')
        assert.equal(await evaluate("sessionStorage.getItem('testConfirm')"), null, view + ' unchanged album switches without warning')
        assert.equal(await evaluate("[...Array(sessionStorage.length)].map((_,index)=>sessionStorage.key(index)).filter(key=>key.startsWith('albumClub.draft.')).length"), 0,
          view + ' unchanged saved manual links create no draft')
        assert.equal(await evaluate("Boolean(document.querySelector('dialog[open]'))"), false)
      } finally {
        await fixture.close()
      }
    }
  })

test('Pending clipboard reads warn on switch and stale image work never reaches another editor',
  {skip: skipWithoutChrome}, async () => {
    const fixture = await openFixture(375)
    const {app, campaign, evaluate, waitFor, browser} = fixture
    try {
      await app.call('A', 'pick', {week: 2, title: 'Clipboard Race', artist: 'The Pending Hours'})
      await browser.send('Page.navigate', {url: app.origin + '/simple?club=' + campaign.id + '&week=2'})
      await waitFor("Boolean(document.querySelector('#pick'))", 'album edit action')
      await evaluate(`(()=>{
        document.querySelector('#pick').click()
        const binary=atob(${JSON.stringify(GREEN.toString('base64'))})
        const bytes=Uint8Array.from(binary,char=>char.charCodeAt(0))
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{read:()=>new Promise(resolve=>{
          window.__releaseClipboard=()=>resolve([{types:['image/png'],getType:async()=>new Blob([bytes],{type:'image/png'})}])
        })}})
      })()`)
      await waitFor("Boolean(document.querySelector('[data-image-paste]'))", 'paste input')
      await evaluate(`(()=>{
        window.__confirms=[]
        window.confirm=message=>{window.__confirms.push(message);return false}
        document.querySelector('[data-image-paste]').click()
        document.querySelector('dialog[open] [data-switch]').click()
      })()`)
      await waitFor('window.__confirms.length>0', 'pending clipboard switch warning')
      assert.equal(await evaluate('location.pathname'), '/simple', 'pending clipboard image keeps the editor open until confirmed')
      assert.match(await evaluate('window.__confirms[0]'), /attached cover image/i)
      await evaluate('window.__releaseClipboard()')
      await waitFor("document.querySelector('[data-image-preview]')?.hidden===false", 'pending clipboard image arrives after cancel')
      assert.equal(await evaluate("document.querySelector('[data-image-paste]').disabled"), false)

      await evaluate("document.querySelector('#cancel').click()")
      await waitFor("!document.querySelector('dialog[open]')", 'clipboard image cancelled')
      const beforeRevision = (await app.call('A', 'club')).revision
      await evaluate(`(()=>{
        document.querySelector('#pick').click()
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{read:()=>new Promise(resolve=>{
          window.__releaseOldClipboard=()=>resolve([{types:['image/png'],getType:async()=>new Blob([Uint8Array.from(atob(${JSON.stringify(GREEN.toString('base64'))}),char=>char.charCodeAt(0))],{type:'image/png'})}])
        })}})
        document.querySelector('[data-image-paste]').click()
        document.querySelector('#cancel').click()
        document.querySelector('#review').click()
      })()`)
      await waitFor("document.querySelector('[name=reaction]') && !document.querySelector('[data-album-image-input]')", 'reaction editor after stale clipboard')
      await evaluate('window.__releaseOldClipboard()')
      await new Promise(resolve => setTimeout(resolve, 180))
      assert.equal(await evaluate("Boolean(document.querySelector('[data-album-image-input]'))"), false, 'stale clipboard image never enters reaction editor')
      assert.equal(await evaluate("Boolean(document.querySelector('[data-image-preview]'))"), false)
      assert.equal((await app.call('A', 'club')).revision, beforeRevision, 'stale clipboard image never auto-saves')

      await evaluate(`(()=>{
        window.__realBitmap=window.createImageBitmap
        window.createImageBitmap=()=>new Promise(resolve=>{window.__releaseBitmap=()=>resolve({width:320,height:320,close(){}})})
        document.querySelector('#cancel').click()
        document.querySelector('#pick').click()
        const binary=atob(${JSON.stringify(GREEN.toString('base64'))})
        const transfer=new DataTransfer()
        transfer.items.add(new File([Uint8Array.from(binary,char=>char.charCodeAt(0))],'slow.png',{type:'image/png'}))
        const event=new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true})
        ;(document.activeElement||document.body).dispatchEvent(event)
        document.querySelector('#cancel').click()
        document.querySelector('#review').click()
      })()`)
      await waitFor("Boolean(document.querySelector('[name=reaction]'))", 'reaction editor after slow paste')
      await evaluate('window.__releaseBitmap()')
      await new Promise(resolve => setTimeout(resolve, 180))
      assert.equal(await evaluate("Boolean(document.querySelector('[data-album-image-input]'))"), false, 'slow validation from a closed editor stays out of reaction editor')
      assert.equal(await evaluate("Boolean(document.querySelector('[data-image-preview]'))"), false)
      assert.equal((await app.call('A', 'club')).revision, beforeRevision, 'slow validation never triggers a save automatically')
    } finally {
      await fixture.close()
    }
  })

test('META-04 transferred album drafts recheck pending enrichment and keep manual overrides',
  {skip: skipWithoutChrome}, async () => {
    const spotify = 'https://open.spotify.com/album/NewFictionalCatalog'
    const manualSpotify = 'https://open.spotify.com/album/ManualFictionalAlbum'
    const apple = 'https://music.apple.com/us/album/blue-hour/777'
    for (const width of [375, 1280]) {
      const catalog = fictionalCatalog()
      const seen = []
      let complete = false
      const primary = {...await catalog.release(RELEASE_ID), trackCount: 2, hasFrontArt: true}
      primary.streaming = {spotify: '', appleMusic: ''}
      const enriched = {...primary, streaming: {spotify, appleMusic: apple},
        enrichment: {missing: [], unavailable: []},
        provenance: {release: 'musicbrainz', tracks: 'musicbrainz',
          streaming: {spotify: 'musicbrainz', appleMusic: 'itunes'}, artwork: null}}
      catalog.primaryRelease = id => {assert.equal(id, RELEASE_ID); return primary}
      catalog.enrichRelease = id => {
        assert.equal(id, RELEASE_ID)
        if (complete) return enriched
        return new Promise(resolve => seen.push(resolve))
      }
      const fixture = await openFixture(width, {catalog})
      const {app, campaign, evaluate, waitFor, browser} = fixture
      try {
        const startSimple = width === 375
        const start = startSimple ? '/simple' : '/'
        const target = startSimple ? '/' : '/simple'
        const button = startSimple ? '#pick' : '#add-album'
        await browser.send('Page.navigate', {url: app.origin + start + '?club=' + campaign.id + '&week=2'})
        await waitFor(`Boolean(document.querySelector('${button}'))`, 'album add button')
        await evaluate(`document.querySelector('${button}').click()`)
        await waitFor("Boolean(document.querySelector('#album-search-button'))", 'album draft editor')
        await evaluate(`(() => {
          const artist = document.querySelector('#album-artist-field')
          artist.value = 'The Dusk Ensemble'
          artist.dispatchEvent(new Event('input', {bubbles:true}))
          document.querySelector('#album-search-button').click()
        })()`)
        await waitFor("Boolean(document.querySelector('.album-result'))", 'fictional edition')
        await evaluate("document.querySelector('.album-result').click()")
        const checking = "document.querySelector('.release-preview:not([hidden])')?.dataset.state === 'enriching'"
        await waitFor(checking, 'first view checks the selected edition')
        for (let attempt = 0; seen.length < 1 && attempt < 80; attempt++) await browser.wait(50)
        assert.equal(seen.length, 1, 'the old view started its pending provider request before switching')
        await evaluate(`(() => {
          document.querySelector('[name=manualSpotify]').value = ${JSON.stringify(manualSpotify)}
          document.querySelector('[name=note]').value = 'Keep this draft note.'
          document.querySelector('dialog[open] [data-switch]').click()
        })()`)
        await waitFor(`location.pathname === '${target}' && ${checking}`, 'transferred edition restarts enrichment')
        assert.equal(await evaluate("document.querySelector('[name=manualSpotify]').value"), manualSpotify)
        assert.equal(await evaluate("document.querySelector('[name=note]').value"), 'Keep this draft note.')
        for (let attempt = 0; seen.length < 2 && attempt < 100; attempt++) await browser.wait()
        assert.equal(seen.length, 2, 'the destination view started its own pending provider request')
        seen[0]({...enriched, streaming: {spotify: '', appleMusic: ''}})
        complete = true
        seen[1](enriched)
        await waitFor("Boolean(document.querySelector('.release-preview [data-streaming-provider=appleMusic][data-state=linked]'))", 'new view shows verified Apple result')
        await evaluate("document.querySelector('dialog[open] form').requestSubmit()")
        await waitFor("!document.querySelector('dialog[open]')", 'restored selection saves')
        const {releaseDetails} = await app.call('A', 'club')
        const saved = releaseDetails.find(detail => detail.week === 2)
        assert.equal(saved.releaseId, RELEASE_ID)
        assert.equal(saved.streaming.spotify.url, manualSpotify)
        assert.equal(saved.streaming.appleMusic.url, apple)
      } finally {
        for (const resolve of seen) resolve(enriched)
        await fixture.close()
      }
    }
  })

test('VIS-23 shared device exit and key changes lock other views without replacing the new key',
  {skip: skipWithoutChrome}, async () => {
    for (const view of ['bar', 'simple']) for (const action of ['exit', 'replace']) {
      const fixture = await openFixture(375)
      const {app, campaign, browser, evaluate, waitFor, authScriptId} = fixture
      try {
        await app.call('A', 'pick', {week: 2, title: 'Blue Hour', artist: 'The Dusk Ensemble'})
        await browser.send('Page.navigate', {url: app.origin + (view === 'bar' ? '/' : '/simple') + '?club=' + campaign.id + '&week=2'})
        const opener = view === 'bar' ? '#write-review' : '#review'
        await waitFor(`Boolean(document.querySelector(${JSON.stringify(opener)}))`, view + ' reaction action')
        await browser.send('Page.removeScriptToEvaluateOnNewDocument', {identifier: authScriptId})
        await evaluate(`document.querySelector(${JSON.stringify(opener)}).click()`)
        await waitFor("Boolean(document.querySelector('dialog[open] [name=reaction]'))", view + ' reaction editor')
        await evaluate(`AlbumDrafts.write({campaign:${campaign.id},user:0,week:2},'reaction',{reaction:'Fictional draft'},{to:'bar'})`)
        const opened = await browser.send('Runtime.evaluate', {
          expression: `window.__other=window.open('/simple?club=${campaign.id}&week=2','_blank');Boolean(window.__other)`,
          userGesture: true,
          returnByValue: true
        })
        assert.equal(opened.result.value, true, 'a separate tab opened')
        await waitFor("Boolean(window.__other?.document.querySelector('#review'))", view + ' other tab signed in')
        if (action === 'exit') {
          await evaluate("window.__other.document.querySelector('#account').click()")
        } else {
          await evaluate(`window.__other.eval(${JSON.stringify("localStorage.setItem('clubKey', 'B')")})`)
        }
        await waitFor("Boolean(document.querySelector('[data-session-locked][open]'))", view + ' other view locked')
        assert.equal(await evaluate("localStorage.getItem('clubKey')"), action === 'exit' ? null : 'B', 'the new key remains intact')
        assert.equal(await evaluate("[...Array(sessionStorage.length)].map((_,i)=>sessionStorage.key(i)).filter(k=>k.startsWith('albumClub.draft.')).length"), 0)
        await evaluate('window.__other.close()')
      } finally {
        await fixture.close()
      }
    }
  })

test('VIS-23 explicit sign-in clears old drafts before adopting a key',
  {skip: skipWithoutChrome}, async () => {
    for (const view of ['bar', 'simple']) {
      const fixture = await openFixture(375)
      const {app, campaign, browser, evaluate, waitFor, authScriptId} = fixture
      try {
        await browser.send('Page.navigate', {url: app.origin + '/simple?club=' + campaign.id})
        await waitFor("document.querySelector('#account')?.textContent.includes('Exit') && localStorage.getItem('clubKey')==='A'", 'initial fictional session')
        await browser.send('Page.removeScriptToEvaluateOnNewDocument', {identifier: authScriptId})
        await evaluate("window.__priorSession = true; localStorage.removeItem('clubKey')")
        await browser.send('Page.navigate', {url: app.origin + (view === 'bar' ? '/' : '/simple')})
        if (view === 'bar') {
          await waitFor("Boolean(document.querySelector('#knock'))", 'bar entry')
          await evaluate("document.querySelector('#knock').click()")
          await waitFor("Boolean(document.querySelector('#has-key'))", 'bar key question')
          await evaluate("document.querySelector('#has-key').click()")
          await waitFor("Boolean(document.querySelector('#key-input'))", 'bar key input')
        } else {
          // Both documents contain #account. Wait for the new document to bind its handler.
          await waitFor("!window.__priorSession && typeof document.querySelector('#account')?.onclick === 'function' && !localStorage.getItem('clubKey')", 'signed-out Simple account')
          await evaluate("document.querySelector('#account').click()")
          await waitFor("Boolean(document.querySelector('dialog[open] [name=key]'))", 'Simple key input')
        }
        await evaluate(`AlbumDrafts.write({campaign:${campaign.id},user:0,week:2},'reaction',{reaction:'Old fictional draft'},{to:'bar'})`)
        if (view === 'bar') {
          await evaluate("document.querySelector('#key-input').value='A';document.querySelector('#enter-bar').click()")
        } else {
          await evaluate("document.querySelector('dialog[open] [name=key]').value='A';document.querySelector('dialog[open] form').requestSubmit()")
        }
        await waitFor("localStorage.getItem('clubKey')==='A'", view + ' signed in')
        assert.equal(await evaluate("[...Array(sessionStorage.length)].map((_,i)=>sessionStorage.key(i)).filter(k=>k.startsWith('albumClub.draft.')).length"), 0)
      } finally {
        await fixture.close()
      }
    }
  })
