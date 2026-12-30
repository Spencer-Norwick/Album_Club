import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {deflateSync} from 'node:zlib'
import {
  MUSICBRAINZ_USER_AGENT,
  buildStructuredQuery,
  createAlbumCatalog
} from '../album-catalog.mjs'
import {local} from '../local.mjs'
import worker from '../worker.mjs'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

const IDS = {
  standard: '11111111-1111-4111-8111-111111111111',
  deluxe: '22222222-2222-4222-8222-222222222222',
  noArt: '33333333-3333-4333-8333-333333333333',
  missing: '44444444-4444-4444-8444-444444444444',
  revolverOriginal: '10000000-0000-4000-8000-000000000001',
  revolverRemaster: '10000000-0000-4000-8000-000000000002',
  revolverBootleg: '10000000-0000-4000-8000-000000000003',
  howard: '20000000-0000-4000-8000-000000000001',
  alter: '30000000-0000-4000-8000-000000000001',
  radioheadTribute: '40000000-0000-4000-8000-000000000001',
  radioheadRainbows: '40000000-0000-4000-8000-000000000002',
  radioheadComputer: '40000000-0000-4000-8000-000000000003',
  joniBlue: '50000000-0000-4000-8000-000000000001',
  otherBlue: '50000000-0000-4000-8000-000000000002',
  kindBlue: '60000000-0000-4000-8000-000000000001',
  kindSessions: '60000000-0000-4000-8000-000000000002',
  smallGreen: '70000000-0000-4000-8000-000000000001',
  smallTribute: '70000000-0000-4000-8000-000000000002',
  groupBlue: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  groupRevolver: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
  groupHoward: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
  groupAlter: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
  groupTribute: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
  groupRainbows: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6',
  groupComputer: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7',
  groupJoni: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8',
  groupOtherBlue: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',
  groupKind: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab',
  groupSessions: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaac',
  groupSmall: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaad',
  groupSmallTribute: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaae'
}

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const name = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])))
  return Buffer.concat([length, name, data, crc])
}

function png(width, height, colorAt) {
  const raw = Buffer.alloc((width * 3 + 1) * height)
  let offset = 0
  for (let y = 0; y < height; y++) {
    raw[offset++] = 0
    for (let x = 0; x < width; x++) {
      const [r, g, b] = colorAt(x, y)
      raw[offset++] = r
      raw[offset++] = g
      raw[offset++] = b
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

const COVER_PNG = png(3, 3, (x, y) => y < 1 ? [220, 55, 70] : [20, 150, 170])

function raw({
  id, title, artist, date = '', country = '', status = 'Official', groupId = '', groupTitle = title,
  primaryType = 'Album', secondaryTypes = [], trackCount = 0, formats = ['Digital Media'], label = '',
  catalogNumber = '', disambiguation = '', front = undefined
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

function bluePayload() {
  return {
    releases: [
      raw({ id: IDS.standard, title: 'Blue Hour', artist: 'The Dusk Ensemble', date: '2025-01-10', country: 'GB', groupId: IDS.groupBlue, groupTitle: 'Blue Hour', trackCount: 9, label: 'Lantern Test Records', catalogNumber: 'LT-01', disambiguation: 'Standard digital edition', front: true }),
      raw({ id: IDS.deluxe, title: 'Blue Hour', artist: 'The Dusk Ensemble', date: '2025-04-18', country: 'US', groupId: IDS.groupBlue, groupTitle: 'Blue Hour', trackCount: 12, formats: ['CD'], label: 'Lantern Test Records', catalogNumber: 'LT-02', disambiguation: 'Deluxe edition', front: false }),
      raw({ id: IDS.noArt, title: 'Blue Hour', artist: 'The Dusk Ensemble', date: '2025-08-22', country: 'CA', groupId: IDS.groupBlue, groupTitle: 'Blue Hour', trackCount: 9, formats: ['Cassette'], label: 'Lantern Test Records', catalogNumber: 'LT-03', disambiguation: 'Archive cassette' })
    ]
  }
}

function revolverPayload() {
  return {
    releases: [
      raw({ id: IDS.howard, title: "Howard Stern Presents: The Beatles' Revolver", artist: 'Various Artists', groupId: IDS.groupHoward, groupTitle: "Howard Stern Presents: The Beatles' Revolver", date: '2016-10-07', trackCount: 20 }),
      raw({ id: IDS.alter, title: 'Revolver Revolver', artist: 'Alter.', groupId: IDS.groupAlter, groupTitle: 'Revolver Revolver', status: 'Bootleg', date: '2021-11-18', trackCount: 8 }),
      raw({ id: IDS.revolverBootleg, title: 'Revolver', artist: 'The Beatles', groupId: IDS.groupRevolver, groupTitle: 'Revolver', status: 'Bootleg', date: '1966', country: 'GB', formats: ['CD'], trackCount: 14 }),
      raw({ id: IDS.revolverRemaster, title: 'Revolver (Remastered)', artist: 'The Beatles', groupId: IDS.groupRevolver, groupTitle: 'Revolver', date: '2009-09-09', country: 'GB', formats: ['CD'], label: 'Parlophone', catalogNumber: '0946 3 82468 2 4', trackCount: 14, disambiguation: '2009 remaster', front: false }),
      raw({ id: IDS.revolverOriginal, title: 'Revolver', artist: 'The Beatles', groupId: IDS.groupRevolver, groupTitle: 'Revolver', date: '1966-08-05', country: 'GB', formats: ['12" Vinyl'], label: 'Parlophone', catalogNumber: 'PMC 7009', trackCount: 14, front: true })
    ]
  }
}

function radioheadPayload() {
  return {
    releases: [
      raw({ id: IDS.radioheadTribute, title: "Radiohead's In Rainbows", artist: 'Vitamin String Quartet', groupId: IDS.groupTribute, groupTitle: "Radiohead's In Rainbows", date: '2013-11-29', country: 'US', formats: ['12" Vinyl'], label: 'Vitamin Records', catalogNumber: 'LP 9557', trackCount: 10, front: true }),
      raw({ id: IDS.radioheadComputer, title: 'OK Computer', artist: 'Radiohead', groupId: IDS.groupComputer, groupTitle: 'OK Computer', date: '1997-05-21', country: 'GB', formats: ['CD'], label: 'Parlophone', trackCount: 12, front: true }),
      raw({ id: IDS.radioheadRainbows, title: 'In Rainbows', artist: 'Radiohead', groupId: IDS.groupRainbows, groupTitle: 'In Rainbows', date: '2007-10-10', country: 'GB', formats: ['Digital Media'], label: 'XL Recordings', catalogNumber: 'XLDA324', trackCount: 10, front: true })
    ]
  }
}

function joniPayload() {
  return {
    releases: [
      raw({ id: IDS.otherBlue, title: 'Blue', artist: 'Other Artist', groupId: IDS.groupOtherBlue, groupTitle: 'Blue', date: '1999', trackCount: 8, front: true }),
      raw({ id: IDS.joniBlue, title: 'Blue', artist: 'Joni Mitchell', groupId: IDS.groupJoni, groupTitle: 'Blue', date: '1971-06-22', country: 'US', formats: ['12" Vinyl'], label: 'Reprise Records', trackCount: 10, front: true })
    ]
  }
}

function kindPayload() {
  return {
    releases: [
      raw({ id: IDS.kindSessions, title: 'Kind of Blue Sessions', artist: 'Miles Davis', groupId: IDS.groupSessions, groupTitle: 'Kind of Blue Sessions', date: '1998', trackCount: 8, front: true }),
      raw({ id: IDS.kindBlue, title: 'Kind of Blue', artist: 'Miles Davis', groupId: IDS.groupKind, groupTitle: 'Kind of Blue', date: '1959-08-17', country: 'US', formats: ['12" Vinyl'], label: 'Columbia', trackCount: 5, front: true })
    ]
  }
}

function smallPayload() {
  return {
    releases: [
      raw({ id: IDS.smallTribute, title: 'Colour Green Tribute', artist: 'Various Artists', groupId: IDS.groupSmallTribute, groupTitle: 'Colour Green Tribute', date: '2020', trackCount: 10, front: true }),
      raw({ id: IDS.smallGreen, title: 'Colour Green', artist: 'Sibylle Baier', groupId: IDS.groupSmall, groupTitle: 'Colour Green', date: '2006', country: 'DE', formats: ['CD'], label: 'Orange Twin Records', trackCount: 14, front: true })
    ]
  }
}

function browserCatalog(mode = 'ok') {
  const clock = { now: 0 }
  const calls = []
  const controls = { releaseSlow: null }
  let musicBrainzCalls = 0
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input))
    calls.push({ url: url.href, init })
    if (url.hostname === 'musicbrainz.org') {
      musicBrainzCalls += 1
      if (mode === 'down' || (mode === 'flaky' && musicBrainzCalls <= 2)) {
        return new Response('<html>busy</html>', { status: 503, headers: { 'Retry-After': '1' } })
      }
      const query = url.searchParams.get('query') || ''
      if (mode === 'delayed' && query.includes('Slow Album')) {
        return new Promise(resolve => {
          controls.releaseSlow = () => resolve(Response.json(bluePayload()))
        })
      }
      if (query.includes('The Beatles') || query.includes('"Revolver"')) return Response.json(revolverPayload())
      if (query.includes('Radiohead') || query.includes('"In Rainbows"')) return Response.json(radioheadPayload())
      if (query.includes('Joni Mitchell') || query === 'release:"Blue"') return Response.json(joniPayload())
      if (query.includes('Miles Davis') || query.includes('"Kind of Blue"')) return Response.json(kindPayload())
      if (query.includes('Sibylle Baier') || query.includes('"Colour Green"')) return Response.json(smallPayload())
      return Response.json(bluePayload())
    }
    if (url.hostname === 'coverartarchive.org') {
      if (mode === 'artDown') return new Response('<html>busy</html>', { status: 503 })
      if (mode === 'noArt') return new Response('<html>missing</html>', { status: 404 })
      if (url.pathname.includes(IDS.noArt) || url.pathname.includes(IDS.missing)) {
        return new Response('<html>missing</html>', { status: 404 })
      }
      return new Response(COVER_PNG, { headers: { 'Content-Type': 'image/png' } })
    }
    throw Error('Unexpected provider ' + url.href)
  }
  const catalog = createAlbumCatalog({
    fetchImpl,
    now: () => clock.now,
    sleep: async milliseconds => { clock.now += milliseconds }
  })
  return { catalog, calls, clock, controls }
}

test('META-01 catalog throttles MusicBrainz, caches results and fetches only fixed front art', async () => {
  let time = 0
  const calls = []
  const starts = []
  const waits = []
  const catalog = createAlbumCatalog({
    fetchImpl: async (input, init = {}) => {
      const url = new URL(String(input))
      calls.push({ url, init })
      if (url.hostname === 'musicbrainz.org') {
        starts.push(time)
        return Response.json(bluePayload())
      }
      if (url.hostname === 'coverartarchive.org') {
        return new Response(COVER_PNG, { headers: { 'Content-Type': 'image/png' } })
      }
      throw Error('Unexpected URL ' + url.href)
    },
    now: () => time,
    sleep: async milliseconds => {
      waits.push(milliseconds)
      time += milliseconds
    }
  })

  const first = await catalog.search({ artist: '  The   Dusk Ensemble ', title: ' Blue Hour ' })
  assert.equal(first.releases.length, 3)
  assert.equal(first.groups.length, 1)
  assert.deepEqual(first.groups[0].editions.map(edition => edition.id), [IDS.standard, IDS.deluxe, IDS.noArt])
  assert.equal(first.groups[0].year, '2025')
  assert.equal(first.groups[0].trackCount, 9)
  assert.equal(first.groups[0].primaryType, 'Album')
  assert.equal(first.releases[0].releaseGroupId, IDS.groupBlue)
  assert.equal(first.releases[0].releaseGroupTitle, 'Blue Hour')
  assert.equal(first.releases[0].trackCount, 9)
  assert.equal(first.releases[0].hasFrontArt, true)
  assert.equal(first.releases[1].date, '2025-04-18')
  assert.deepEqual(first.releases[1].formats, ['CD'])
  const searchCall = calls[0]
  assert.equal(searchCall.url.origin + searchCall.url.pathname, 'https://musicbrainz.org/ws/2/release/')
  assert.equal(searchCall.url.searchParams.get('query'), 'release:"Blue Hour" AND artist:"The Dusk Ensemble"')
  assert.equal(searchCall.url.searchParams.get('fmt'), 'json')
  assert.equal(searchCall.url.searchParams.get('limit'), '25')
  assert.equal(searchCall.init.headers['User-Agent'], MUSICBRAINZ_USER_AGENT)
  assert.equal(searchCall.init.headers.Accept, 'application/json')

  const cached = await catalog.search({ artist: 'the dusk ensemble', title: 'BLUE HOUR' })
  assert.equal(cached.groups.length, 1)
  assert.equal(calls.length, 1, 'normalized structured repeat query comes from cache')
  await catalog.search({ artist: 'Mara Vale', title: 'High Country' })
  await catalog.search({ artist: '', title: 'Night Bus' })
  assert.deepEqual(starts, [0, 1200, 2400, 3600])
  assert.deepEqual(waits, [1200, 1200, 1200])

  const artBefore = calls.length
  const artwork = await catalog.art(IDS.deluxe)
  assert.equal(artwork.type, 'image/png')
  assert.deepEqual(Buffer.from(artwork.bytes), COVER_PNG)
  assert.equal(calls[artBefore].url.href, `https://coverartarchive.org/release/${IDS.deluxe}/front-500`)
  await catalog.art(IDS.deluxe.toUpperCase())
  assert.equal(calls.length, artBefore + 1)
  const group = await catalog.groupArt(IDS.groupBlue)
  assert.equal(group.type, 'image/png')
  assert.equal(calls.at(-1).url.href, `https://coverartarchive.org/release-group/${IDS.groupBlue}/front-500`)
  await catalog.groupArt(IDS.groupBlue)
  assert.equal(calls.length, artBefore + 2, 'group artwork is cached')

  assert.equal(buildStructuredQuery({ artist: 'The Beatles', title: 'Revolver' }).query, 'release:"Revolver" AND artist:"The Beatles"')
  assert.equal(buildStructuredQuery({ artist: 'Radiohead', title: '' }).query, 'artist:"Radiohead"')
  assert.equal(buildStructuredQuery({ artist: '', title: 'Blue' }).query, 'release:"Blue"')
  await assert.rejects(() => catalog.search({ artist: '', title: '' }), /Enter an artist, an album, or both/i)
  await assert.rejects(() => catalog.art('../../arbitrary-host'), /valid MusicBrainz ID/i)
})

test('META-01 album API authenticates, validates input and proxies only fixed providers', async () => {
  const env = local(':memory:')
  const fixture = browserCatalog()
  env.ALBUM_CATALOG = fixture.catalog
  const ask = (path, { key = 'A', campaign = '1', method = 'GET' } = {}) => worker.fetch(new Request('https://club.test' + path, {
    method,
    headers: {
      ...(key ? { Authorization: 'Bearer ' + key } : {}),
      'X-Campaign': campaign
    }
  }), env)

  assert.equal((await ask('/api/album-search?artist=Blue', { key: '' })).status, 401)
  assert.equal((await ask('/api/album-search?artist=Blue', { key: 'wrong' })).status, 401)
  assert.equal((await ask('/api/album-search?artist=&title=')).status, 400)
  assert.equal((await ask('/api/album-search?q=a')).status, 400)
  assert.equal((await ask('/api/album-search?artist=' + 'x'.repeat(181))).status, 400)
  assert.equal(fixture.calls.length, 0)

  const found = await ask('/api/album-search?artist=' + encodeURIComponent('The Dusk Ensemble') + '&title=' + encodeURIComponent('Blue Hour'))
  assert.equal(found.status, 200)
  assert.equal(found.headers.get('cache-control'), 'private, no-store')
  const body = await found.json()
  assert.equal(body.releases.length, 3)
  assert.equal(body.groups.length, 1)
  assert.equal(fixture.calls.length, 1)
  const upstream = new URL(fixture.calls[0].url)
  assert.equal(upstream.hostname, 'musicbrainz.org')
  assert.equal(upstream.searchParams.get('query'), 'release:"Blue Hour" AND artist:"The Dusk Ensemble"')
  assert.equal(upstream.searchParams.get('limit'), '25')

  const created = await worker.fetch(new Request('https://club.test/api/keys', {
    method: 'POST',
    headers: { Authorization: 'Bearer A', 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Unjoined Listener' })
  }), env)
  const outsider = await created.json()
  assert.equal((await ask('/api/album-search?title=Blue', { key: outsider.key })).status, 403)

  const beforeBadArt = fixture.calls.length
  assert.equal((await ask('/api/album-art/not-a-release')).status, 404)
  assert.equal((await ask('/api/album-group-art/not-a-group')).status, 404)
  assert.equal((await ask('/api/album-art/' + encodeURIComponent('../../evil.example/x'))).status, 404)
  assert.equal(fixture.calls.length, beforeBadArt)

  const art = await ask('/api/album-art/' + IDS.deluxe)
  assert.equal(art.status, 200)
  assert.equal(art.headers.get('content-type'), 'image/png')
  assert.equal(art.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(art.headers.get('cache-control'), 'private, no-store')
  assert.deepEqual(Buffer.from(await art.arrayBuffer()), COVER_PNG)
  assert.equal(new URL(fixture.calls.at(-1).url).pathname, `/release/${IDS.deluxe}/front-500`)

  const groupArt = await ask('/api/album-group-art/' + IDS.groupBlue)
  assert.equal(groupArt.status, 200)
  assert.deepEqual(Buffer.from(await groupArt.arrayBuffer()), COVER_PNG)
  assert.equal(new URL(fixture.calls.at(-1).url).pathname, `/release-group/${IDS.groupBlue}/front-500`)

  const missing = await ask('/api/album-art/' + IDS.missing)
  assert.equal(missing.status, 404)
  assert.match((await missing.json()).error, /artwork|cover/i)

  env.ALBUM_CATALOG = browserCatalog('down').catalog
  const unavailable = await ask('/api/album-search?artist=Joni%20Mitchell&title=Blue')
  assert.equal(unavailable.status, 502)
  assert.match((await unavailable.json()).error, /still here|manually|busy/i)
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
  const campaign = await app.call('A', 'campaigns', { name: label, start, weeks: 8, members: [1, 2] })
  app.setCampaign(campaign.id)
  return campaign
}

async function openView(browser, app, { view, width, height, campaign }) {
  await setViewport(browser, width, height)
  await browser.send('Page.navigate', {
    url: app.origin + (view === 'bar' ? '/prototype.html' : '/simple') + '?club=' + campaign.id
  })
  if (view === 'bar') {
    await browser.waitFor("document.querySelector('#add-album') && document.querySelector('.greeting')?.textContent.includes('Listener B')", 'empty Bar as selector')
    await browser.evaluate("document.querySelector('#add-album').click()")
    await browser.waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#album-search-button'))", 'Bar album form')
  } else {
    await browser.waitFor("document.querySelector('#pick')?.textContent.includes('Add album') && document.querySelector('.info h2')?.textContent === 'Your next listen'", 'empty Simple as selector')
    await browser.evaluate("document.querySelector('#pick').click()")
    await browser.waitFor("document.querySelector('dialog[open] #album-search-button')", 'Simple album form')
  }
}

async function capture(browser, name) {
  const dir = process.env.ALBUM_SEARCH_SCREENSHOT_DIR
  if (!dir) return
  await browser.wait(150)
  mkdirSync(dir, { recursive: true })
  const shot = await browser.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(dir, name + '.png'), Buffer.from(shot.data, 'base64'))
}

async function fillSearch(browser, { artist = '', title = '' }) {
  await browser.evaluate(`(() => {
    const set = (selector, value) => {
      const input = document.querySelector(selector)
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    set('#album-artist-field', ${JSON.stringify(artist)})
    set('#album-title-field', ${JSON.stringify(title)})
  })()`)
}

async function runSearch(browser) {
  await browser.evaluate("document.querySelector('#album-search-button').click()")
  await browser.waitFor("!document.querySelector('[data-album-search]')?.hasAttribute('aria-busy') && document.querySelector('#album-search-button')?.textContent === 'Search'", 'search settle')
}

async function waitForGroups(browser, count = null) {
  await browser.waitFor(`document.querySelectorAll('.album-group').length > 0${count === null ? '' : ` && document.querySelectorAll('.album-group').length === ${count}`}`, 'album groups')
}

async function resultCopy(browser, groupIndex = 0) {
  return browser.evaluate(`(() => {
    const group = document.querySelectorAll('.album-group')[${groupIndex}]
    if (!group) return ''
    return [...group.querySelectorAll('.album-result-title, .album-result-artist, .album-result-meta, .album-result-edition')]
      .map(node => node.textContent.trim())
      .filter(Boolean)
      .join(' ')
  })()`)
}

async function chooseEdition(browser, groupIndex, editionIndex) {
  await browser.evaluate(`(() => {
    const picker = document.querySelector('[data-edition-select="${groupIndex}"]')
    picker.value = '${editionIndex}'
    picker.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
}

async function waitForArtworkStatus(browser, pattern) {
  const source = pattern instanceof RegExp ? pattern.source : String(pattern)
  await browser.waitFor(`new RegExp(${JSON.stringify(source)}, 'i').test(document.querySelector('#album-search-status')?.textContent || '')`, 'artwork status ' + source)
}

async function coverInfo(browser, campaign, week = 2) {
  return browser.evaluate(`(async () => {
    const response = await fetch('/api/cover/${week}', {
      headers: { Authorization: 'Bearer B', 'X-Campaign': '${campaign.id}' }
    })
    if (!response.ok) return { status: response.status }
    const blob = await response.blob()
    const image = await createImageBitmap(blob)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 40
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0, 40, 40)
    const pixel = [...context.getImageData(1, 1, 1, 1).data].slice(0, 3)
    return { status: response.status, type: blob.type, size: blob.size, width: image.width, height: image.height, pixel }
  })()`)
}

test('META-01 Bar album search autofills editable metadata and saves automatic artwork at both widths',
  { skip: skipWithoutChrome }, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    browser = await launchChrome()
    const { send, evaluate, waitFor } = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' })
    await send('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('clubKey','B')" })

    for (const [width, height] of [[375, 812], [1280, 800]]) {
      const fixture = browserCatalog()
      app.env.ALBUM_CATALOG = fixture.catalog
      const campaign = await currentCampaign(app, `Bar Search ${width}`)
      await openView(browser, app, { view: 'bar', width, height, campaign })
      assert.equal(await evaluate("document.activeElement?.id"), 'album-title-field')
      assert.equal(await evaluate("Boolean(document.querySelector('#album-search-query'))"), false, 'loose single search box is gone')
      assert.equal(await evaluate("Boolean(document.querySelector('#album-title-field') && document.querySelector('#album-artist-field'))"), true, 'Album and Artist are shared fields')
      await fillSearch(browser, { artist: 'The Dusk Ensemble', title: 'Blue Hour' })
      await runSearch(browser)
      await waitForGroups(browser, 1)
      const card = await evaluate(`(() => {
        const group = document.querySelector('.album-group')
        return {
          text: [...group.querySelectorAll('.album-result-title, .album-result-artist, .album-result-meta, .album-result-edition')].map(node => node.textContent.trim()).filter(Boolean).join(' '),
          options: [...group.querySelectorAll('.album-edition-select option')].map(option => option.textContent),
          artist: document.querySelector('#album-artist-field').value,
          title: document.querySelector('#album-title-field').value
        }
      })()`)
      assert.match(card.text, /Blue Hour/)
      assert.match(card.text, /The Dusk Ensemble/)
      assert.match(card.text, /2025 · Album · 9 tracks/)
      assert.equal(card.options.length, 3)
      assert.equal(card.artist, 'The Dusk Ensemble')
      assert.equal(card.title, 'Blue Hour')
      await evaluate("document.querySelector('.album-result').click()")
      await waitFor("document.querySelector('#album-title-field').value === 'Blue Hour' && document.querySelector('#album-artist-field').value === 'The Dusk Ensemble'", 'edition autofill')
      assert.deepEqual(await evaluate(`(() => {
        const title = document.querySelector('#album-title-field')
        const artist = document.querySelector('#album-artist-field')
        return { titleReadOnly: title.readOnly, artistReadOnly: artist.readOnly, titleDisabled: title.disabled, artistDisabled: artist.disabled }
      })()`), { titleReadOnly: false, artistReadOnly: false, titleDisabled: false, artistDisabled: false })
      await evaluate(`(() => {
        const title = document.querySelector('#album-title-field')
        title.value = 'Blue Hour · Fictional Standard'
        title.dispatchEvent(new Event('input', { bubbles: true }))
        if (document.querySelector('[name=link]')) throw Error('New album forms no longer show the redundant listening-link field')
        document.querySelector('[name=note]').value = 'Chosen from a fictional two-field release search.'
      })()`)
      await capture(browser, `meta-bar-selected-${width}`)
      await evaluate("document.querySelector('#card-form').requestSubmit()")
      await waitFor("!document.querySelector('#form-card').open && document.querySelector('#album-title')?.textContent === 'Blue Hour · Fictional Standard'", 'Bar album saved')
      await waitFor("document.querySelector('#album-cover')?.naturalWidth === 800", 'automatic Bar cover displayed')
      assert.equal(await evaluate("document.querySelector('.notice')?.textContent"), 'Album and cover saved.')
      const saved = await app.call('B', 'club')
      assert.equal(saved.picks.find(entry => entry.week === 2).artist, 'The Dusk Ensemble')
      assert.equal(saved.picks.find(entry => entry.week === 2).link, '')
      assert.deepEqual(saved.covers, [2])
      const stored = await coverInfo(browser, campaign)
      assert.equal(stored.type, 'image/jpeg')
      assert.deepEqual([stored.width, stored.height], [800, 800])
      assert.ok(stored.size > 0 && stored.size <= 409600)
      assert.ok(fixture.calls.some(call => call.url === `https://coverartarchive.org/release/${IDS.standard}/front-500`))
      await capture(browser, `meta-bar-saved-${width}`)
    }
  })

test('META-01 Simple album search autofills editable metadata and saves automatic artwork at both widths',
  { skip: skipWithoutChrome }, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    browser = await launchChrome()
    const { send, evaluate, waitFor } = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' })
    await send('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('clubKey','B')" })

    for (const [width, height] of [[375, 812], [1280, 800]]) {
      const fixture = browserCatalog()
      app.env.ALBUM_CATALOG = fixture.catalog
      const campaign = await currentCampaign(app, `Simple Search ${width}`)
      await openView(browser, app, { view: 'simple', width, height, campaign })
      await fillSearch(browser, { artist: 'The Dusk Ensemble', title: 'Blue Hour' })
      await runSearch(browser)
      await waitForGroups(browser, 1)
      const fits = await evaluate(`(() => {
        const dialog = document.querySelector('dialog[open]')
        return { client: dialog.clientWidth, scroll: dialog.scrollWidth }
      })()`)
      assert.ok(fits.scroll <= fits.client + 1, width + ' px Simple results have no horizontal overflow')
      await evaluate("document.querySelector('.album-result').click()")
      await waitFor("document.querySelector('#album-title-field').value === 'Blue Hour' && document.querySelector('#album-artist-field').value === 'The Dusk Ensemble'", 'Simple edition autofill')
      assert.equal(await evaluate("document.querySelector('#album-title-field').readOnly || document.querySelector('#album-title-field').disabled"), false)
      await evaluate(`(() => {
        const title = document.querySelector('#album-title-field')
        title.value = 'Blue Hour · Simple Edition'
        title.dispatchEvent(new Event('input', { bubbles: true }))
        document.querySelector('[name=note]').value = 'Simple view fictional search.'
      })()`)
      await capture(browser, `meta-simple-selected-${width}`)
      await evaluate("document.querySelector('dialog[open] form').requestSubmit()")
      await waitFor("!document.querySelector('dialog[open]') && document.querySelector('.sleeve h2')?.textContent === 'Blue Hour · Simple Edition'", 'Simple album saved')
      await waitFor("document.querySelector('.sleeve img[data-week=\"2\"]')?.alt === 'Album cover'", 'automatic Simple cover displayed')
      const saved = await app.call('B', 'club')
      assert.equal(saved.picks.find(entry => entry.week === 2).artist, 'The Dusk Ensemble')
      assert.deepEqual(saved.covers, [2])
      const stored = await coverInfo(browser, campaign)
      assert.equal(stored.type, 'image/jpeg')
      assert.deepEqual([stored.width, stored.height], [800, 800])
      await capture(browser, `meta-simple-saved-${width}`)
    }
  })

test('META-01 missing or unavailable artwork keeps manual entry and uploads working in both views',
  { skip: skipWithoutChrome }, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    browser = await launchChrome()
    const { send, evaluate, waitFor } = browser
    await send('Page.enable')
    await send('DOM.enable')
    await send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' })
    await send('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('clubKey','B')" })
    const manualArt = join(process.cwd(), 'docs/art/blue.jpg')
    const scenarios = [
      { view: 'bar', width: 375, height: 812, mode: 'down', label: 'Bar search down', action: 'down-upload' },
      { view: 'bar', width: 1280, height: 800, mode: 'noArt', label: 'Bar no front art', action: 'no-art-save' },
      { view: 'simple', width: 375, height: 812, mode: 'ok', label: 'Simple manual artwork wins', action: 'manual-wins' },
      { view: 'simple', width: 1280, height: 800, mode: 'down', label: 'Simple search down', action: 'down-upload' },
      { view: 'simple', width: 1280, height: 800, mode: 'artDown', label: 'Simple art down', action: 'art-down' }
    ]

    for (const scenario of scenarios) {
      const fixture = browserCatalog(scenario.mode)
      app.env.ALBUM_CATALOG = fixture.catalog
      const campaign = await currentCampaign(app, scenario.label)
      await openView(browser, app, { ...scenario, campaign })
      if (scenario.mode === 'down') {
        await fillSearch(browser, { artist: 'Manual Dusk Ensemble', title: 'Manual Blue Hour' })
        await runSearch(browser)
        assert.match(await evaluate("document.querySelector('#album-search-status').textContent"), /still here|temporarily unavailable|try search again/i)
        assert.deepEqual(await evaluate("[document.querySelector('#album-artist-field').value, document.querySelector('#album-title-field').value]"), ['Manual Dusk Ensemble', 'Manual Blue Hour'])
      } else {
        await fillSearch(browser, { artist: 'The Dusk Ensemble', title: 'Blue Hour' })
        await runSearch(browser)
        await waitForGroups(browser, 1)
        if (scenario.action === 'manual-wins') {
          await chooseEdition(browser, 0, 1)
          await waitForArtworkStatus(browser, /Front artwork|ready/i)
          assert.match(await evaluate("document.querySelector('#album-search-status').textContent"), /Front artwork|ready/i)
        } else if (scenario.action === 'no-art-save') {
          await chooseEdition(browser, 0, 2)
          await waitForArtworkStatus(browser, /No front artwork/i)
          assert.match(await evaluate("document.querySelector('#album-search-status').textContent"), /No front artwork was found/i)
        } else {
          await chooseEdition(browser, 0, 1)
          await waitForArtworkStatus(browser, /unavailable|upload|cover/i)
        }
      }
      if (scenario.action === 'down-upload' || scenario.action === 'manual-wins') {
        const artInput = await send('Runtime.evaluate', { expression: "document.querySelector('dialog[open] [name=art]') || document.querySelector('#card-form [name=art]')" })
        assert.ok(artInput.result.objectId)
        await send('DOM.setFileInputFiles', { files: [manualArt], objectId: artInput.result.objectId })
        await evaluate("document.querySelector('[name=art]').dispatchEvent(new Event('change', { bubbles: true }))")
      }
      await capture(browser, `meta-fallback-${scenario.view}-${scenario.width}`)
      if (scenario.view === 'bar') await evaluate("document.querySelector('#card-form').requestSubmit()")
      else await evaluate("document.querySelector('dialog[open] form').requestSubmit()")
      await waitFor("!document.querySelector('dialog[open]')", scenario.label + ' saved')
      const saved = await app.call('B', 'club')
      const pick = saved.picks.find(entry => entry.week === 2)
      assert.ok(pick, scenario.label + ' saves album')
      assert.equal(pick.title, scenario.action === 'down-upload' ? 'Manual Blue Hour' : scenario.action === 'no-art-save' ? 'Blue Hour' : 'Blue Hour')
      assert.equal(pick.artist, scenario.action === 'down-upload' ? 'Manual Dusk Ensemble' : 'The Dusk Ensemble')
      const expectsCover = ['down-upload', 'manual-wins'].includes(scenario.action)
      if (expectsCover) {
        assert.deepEqual(saved.covers, [2], scenario.label + ' uploads explicit artwork')
        const stored = await coverInfo(browser, campaign)
        assert.equal(stored.type, 'image/jpeg')
        assert.deepEqual([stored.width, stored.height], [800, 800])
        if (scenario.action === 'manual-wins') assert.ok(stored.pixel[2] > stored.pixel[0] + 40)
      } else {
        assert.deepEqual(saved.covers, [], scenario.label + ' saves without blocking on artwork')
      }
    }
  })

test('META-02 album API returns ranked groups and fixed release-group artwork', async () => {
  const env = local(':memory:')
  const fixture = browserCatalog()
  env.ALBUM_CATALOG = fixture.catalog
  const response = await worker.fetch(new Request('https://club.test/api/album-search?artist=The%20Beatles&title=Revolver', {
    headers: { Authorization: 'Bearer A', 'X-Campaign': '1' }
  }), env)
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.query, 'release:"Revolver" AND artist:"The Beatles"')
  assert.equal(body.groups[0].title, 'Revolver')
  assert.equal(body.groups[0].artist, 'The Beatles')
  assert.deepEqual(body.groups[0].editions.map(edition => edition.id), [IDS.revolverOriginal, IDS.revolverRemaster, IDS.revolverBootleg])
  assert.equal(body.groups[0].year, '1966')
  assert.equal(body.groups[0].trackCount, 14)
  assert.equal(new URL(fixture.calls[0].url).searchParams.get('query'), 'release:"Revolver" AND artist:"The Beatles"')
  assert.equal(new URL(fixture.calls[0].url).searchParams.get('limit'), '25')
})

test('META-02 Bar groups editions, displays thumbnails and shares Artist and Album fields at both widths',
  { skip: skipWithoutChrome }, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    browser = await launchChrome()
    const { send, evaluate, waitFor } = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' })
    await send('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('clubKey','B')" })

    for (const [width, height] of [[375, 812], [1280, 800]]) {
      const fixture = browserCatalog()
      app.env.ALBUM_CATALOG = fixture.catalog
      const campaign = await currentCampaign(app, `Quality Bar ${width}`)
      await openView(browser, app, { view: 'bar', width, height, campaign })
      await fillSearch(browser, { artist: 'The Beatles', title: 'Revolver' })
      await runSearch(browser)
      await waitForGroups(browser, 3)
      await waitFor("document.querySelector('.album-thumbnail')?.dataset.cover === 'ready' && document.querySelector('.album-thumbnail-image')?.naturalWidth > 0", 'group thumbnail')
      const top = await evaluate(`(() => {
        const group = document.querySelector('.album-group')
        return {
          text: [...group.querySelectorAll('.album-result-title, .album-result-artist, .album-result-meta, .album-result-edition')].map(node => node.textContent.trim()).filter(Boolean).join(' '),
          options: [...group.querySelectorAll('.album-edition-select option')].map(option => option.textContent),
          hasOtherEditions: Boolean(group.querySelector('.album-edition-picker')),
          pressed: group.querySelector('.album-result').getAttribute('aria-pressed'),
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
        }
      })()`)
      assert.match(top.text, /^Revolver The Beatles 1966 · Album · 14 tracks/)
      assert.equal(top.hasOtherEditions, true)
      assert.equal(top.options.length, 3)
      assert.match(top.options[0], /^1966 · GB · 12" Vinyl · 14 tracks · Parlophone PMC 7009$/)
      assert.equal(top.overflow, 0)
      await capture(browser, `meta-quality-bar-${width}`)
      await evaluate("document.querySelector('.album-result').click()")
      await waitForArtworkStatus(browser, /ready/i)
      await chooseEdition(browser, 0, 1)
      await waitFor("document.querySelector('#album-title-field').value === 'Revolver (Remastered)' && document.querySelector('.album-result')?.getAttribute('aria-pressed') === 'true'", 'other edition fills shared fields')
      assert.equal(await evaluate("document.querySelector('#album-artist-field').value"), 'The Beatles')
      assert.equal(await evaluate("document.querySelector('#album-title-field').readOnly"), false)
      await fillSearch(browser, { artist: 'Radiohead', title: '' })
      await runSearch(browser)
      await waitForGroups(browser)
      const radioheadFirst = await resultCopy(browser)
      assert.match(radioheadFirst, /Radiohead/)
      assert.doesNotMatch(radioheadFirst, /Vitamin String Quartet/)
      await fillSearch(browser, { artist: '', title: 'Blue' })
      await runSearch(browser)
      await waitForGroups(browser)
      const titleOnlyFirst = await resultCopy(browser)
      assert.match(titleOnlyFirst, /^Blue Joni Mitchell 1971/)
      await capture(browser, `meta-quality-bar-title-only-${width}`)
    }
  })

test('META-02 Simple groups editions and supports either field at both widths',
  { skip: skipWithoutChrome }, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    browser = await launchChrome()
    const { send, evaluate, waitFor } = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' })
    await send('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('clubKey','B')" })

    for (const [width, height] of [[375, 812], [1280, 800]]) {
      const fixture = browserCatalog()
      app.env.ALBUM_CATALOG = fixture.catalog
      const campaign = await currentCampaign(app, `Quality Simple ${width}`)
      await openView(browser, app, { view: 'simple', width, height, campaign })
      assert.equal(await evaluate("Boolean(document.querySelector('#album-search-query'))"), false)
      await fillSearch(browser, { artist: 'Sibylle Baier', title: 'Colour Green' })
      await runSearch(browser)
      await waitForGroups(browser, 2)
      const top = await resultCopy(browser)
      assert.match(top, /^Colour Green Sibylle Baier 2006 · Album · 14 tracks/)
      const overflow = await evaluate("document.querySelector('dialog[open]').scrollWidth - document.querySelector('dialog[open]').clientWidth")
      assert.equal(overflow, 0)
      await evaluate("document.querySelector('.album-result').click()")
      await waitForArtworkStatus(browser, /ready/i)
      assert.equal(await evaluate("document.querySelector('#album-title-field').value"), 'Colour Green')
      assert.equal(await evaluate("document.querySelector('#album-artist-field').value"), 'Sibylle Baier')
      await fillSearch(browser, { artist: 'Miles Davis', title: '' })
      await runSearch(browser)
      await waitForGroups(browser)
      assert.match(await resultCopy(browser), /^Kind of Blue Miles Davis 1959/)
      await capture(browser, `meta-quality-simple-${width}`)
    }
  })

test('META-02 stale searches and manual edits cannot replace newer input, artwork or selections',
  { skip: skipWithoutChrome }, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    browser = await launchChrome()
    const { send, evaluate, waitFor } = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' })
    await send('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('clubKey','B')" })
    const fixture = browserCatalog('delayed')
    app.env.ALBUM_CATALOG = fixture.catalog
    const campaign = await currentCampaign(app, 'Stale Search Club')
    await openView(browser, app, { view: 'bar', width: 375, height: 812, campaign })
    await fillSearch(browser, { artist: 'Slow Artist', title: 'Slow Album' })
    await evaluate("document.querySelector('#album-search-button').click()")
    for (let i = 0; i < 50 && typeof fixture.controls.releaseSlow !== 'function'; i++) await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal(typeof fixture.controls.releaseSlow, 'function', 'first search is in flight')
    await fillSearch(browser, { artist: 'The Beatles', title: 'Revolver' })
    await evaluate("document.querySelector('#album-search-button').click()")
    await new Promise(resolve => setTimeout(resolve, 50))
    fixture.controls.releaseSlow()
    await waitFor("!document.querySelector('[data-album-search]')?.hasAttribute('aria-busy') && document.querySelector('#album-search-button')?.textContent === 'Search'", 'newer search settle')
    await waitForGroups(browser, 3)
    await new Promise(resolve => setTimeout(resolve, 100))
    assert.match(await resultCopy(browser), /^Revolver The Beatles/)
    assert.equal(await evaluate("document.querySelectorAll('.album-group').length"), 3, 'late response did not replace newer results')
    assert.deepEqual(await evaluate("[document.querySelector('#album-artist-field').value, document.querySelector('#album-title-field').value]"), ['The Beatles', 'Revolver'])
    const mbCalls = fixture.calls.filter(call => new URL(call.url).hostname === 'musicbrainz.org').length
    assert.equal(mbCalls, 2, 'one provider call per distinct explicit search')

    await evaluate("document.querySelector('.album-result').click()")
    await waitForArtworkStatus(browser, /ready/i)
    await evaluate(`(() => {
      const title = document.querySelector('#album-title-field')
      title.value = 'Revolver · My Manual Edit'
      title.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    assert.equal(await evaluate("document.querySelector('.album-result').getAttribute('aria-pressed')"), 'true')
    assert.match(await evaluate("document.querySelector('#album-search-status').textContent"), /edits are kept/i)
    await evaluate("document.querySelector('#card-form').requestSubmit()")
    await waitFor("!document.querySelector('#form-card').open && document.querySelector('#album-title')?.textContent === 'Revolver · My Manual Edit'", 'manual edit saved')
    const saved = await app.call('B', 'club')
    assert.equal(saved.picks.find(entry => entry.week === 2).title, 'Revolver · My Manual Edit')
    assert.deepEqual(saved.covers, [2], 'editing selected metadata keeps the chosen release artwork')
    assert.ok(fixture.calls.some(call => call.url.includes(`/release-group/${IDS.groupRevolver}/front-500`)))

    const healthy = browserCatalog()
    app.env.ALBUM_CATALOG = healthy.catalog
    const priorCampaign = await currentCampaign(app, 'Prior Selection Club')
    await openView(browser, app, { view: 'bar', width: 375, height: 812, campaign: priorCampaign })
    await fillSearch(browser, { artist: 'The Dusk Ensemble', title: 'Blue Hour' })
    await runSearch(browser)
    await waitForGroups(browser, 1)
    await evaluate("document.querySelector('.album-result').click()")
    await waitForArtworkStatus(browser, /ready/i)
    app.env.ALBUM_CATALOG = browserCatalog('down').catalog
    await fillSearch(browser, { artist: 'Joni Mitchell', title: 'Blue' })
    await runSearch(browser)
    assert.match(await evaluate("document.querySelector('#album-search-status').textContent"), /still here|temporarily unavailable|try search again/i)
    assert.deepEqual(await evaluate("[document.querySelector('#album-artist-field').value, document.querySelector('#album-title-field').value]"), ['Joni Mitchell', 'Blue'])
    await evaluate("document.querySelector('#card-form').requestSubmit()")
    await waitFor("!document.querySelector('#form-card').open && document.querySelector('#album-title')?.textContent === 'Blue'", 'manual entry after failed refresh saved')
    const priorSaved = await app.call('B', 'club')
    assert.equal(priorSaved.picks.find(entry => entry.week === 2).artist, 'Joni Mitchell')
    assert.deepEqual(priorSaved.covers, [], 'a failed replacement search clears the prior artwork selection')

    const flaky = browserCatalog('flaky')
    app.env.ALBUM_CATALOG = flaky.catalog
    const recovery = await currentCampaign(app, 'Transient Recovery Club')
    await openView(browser, app, { view: 'bar', width: 1280, height: 800, campaign: recovery })
    await fillSearch(browser, { artist: 'Joni Mitchell', title: 'Blue' })
    await runSearch(browser)
    await waitForGroups(browser, 2)
    assert.match(await resultCopy(browser), /^Blue Joni Mitchell 1971/)
    assert.equal(flaky.calls.filter(call => new URL(call.url).hostname === 'musicbrainz.org').length, 3, 'two busy responses recover on the bounded third attempt')
  })
