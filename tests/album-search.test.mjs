import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {deflateSync} from 'node:zlib'
import {
  MUSICBRAINZ_USER_AGENT,
  createAlbumCatalog
} from '../album-catalog.mjs'
import {local} from '../local.mjs'
import worker from '../worker.mjs'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

const RELEASE_STANDARD = '11111111-1111-4111-8111-111111111111'
const RELEASE_DELUXE = '22222222-2222-4222-8222-222222222222'
const RELEASE_NO_ART = '33333333-3333-4333-8333-333333333333'
const RELEASE_MISSING = '44444444-4444-4444-8444-444444444444'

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

function musicBrainzPayload() {
  return {
    releases: [{
      id: RELEASE_STANDARD,
      title: 'Blue Hour',
      date: '2025-01-10',
      country: 'GB',
      status: 'Official',
      disambiguation: 'Standard digital edition',
      'artist-credit': [{ name: 'The Dusk Ensemble', joinphrase: '' }],
      media: [{ format: 'Digital Media', 'track-count': 9 }],
      'label-info': [{ 'catalog-number': 'LT-01', label: { name: 'Lantern Test Records' } }],
      'cover-art-archive': { front: true, artwork: true }
    }, {
      id: RELEASE_DELUXE,
      title: 'Blue Hour',
      date: '2025-04-18',
      country: 'US',
      status: 'Official',
      disambiguation: 'Deluxe edition',
      'artist-credit': [{ name: 'The Dusk Ensemble', joinphrase: '' }],
      media: [{ format: 'CD', 'track-count': 12 }],
      'label-info': [{ 'catalog-number': 'LT-02', label: { name: 'Lantern Test Records' } }],
      'cover-art-archive': { front: false, artwork: true }
    }, {
      id: RELEASE_NO_ART,
      title: 'Blue Hour',
      date: '2025-08-22',
      country: 'CA',
      status: 'Official',
      disambiguation: 'Archive cassette',
      'artist-credit': [{ name: 'The Dusk Ensemble', joinphrase: '' }],
      media: [{ format: 'Cassette', 'track-count': 9 }],
      'label-info': [{ 'catalog-number': 'LT-03', label: { name: 'Lantern Test Records' } }],
      'cover-art-archive': { front: false, artwork: true }
    }]
  }
}

function browserCatalog(mode = 'ok') {
  const clock = { now: 0 }
  const calls = []
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input))
    calls.push({ url: url.href, init })
    if (url.hostname === 'musicbrainz.org') {
      if (mode === 'down') return new Response('<html>down</html>', { status: 503 })
      return Response.json(musicBrainzPayload())
    }
    if (url.hostname === 'coverartarchive.org') {
      if (mode === 'artDown' || mode === 'noArt' || url.pathname.includes(RELEASE_NO_ART) || url.pathname.includes(RELEASE_MISSING)) {
        return new Response('<html>missing</html>', { status: mode === 'artDown' ? 503 : 404 })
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
  return { catalog, calls, clock }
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
        return Response.json(musicBrainzPayload())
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

  const first = await catalog.search('  Blue   Hour ')
  assert.equal(first.releases.length, 3)
  assert.deepEqual(first.releases[1], {
    id: RELEASE_DELUXE,
    title: 'Blue Hour',
    artist: 'The Dusk Ensemble',
    date: '2025-04-18',
    country: 'US',
    status: 'Official',
    disambiguation: 'Deluxe edition',
    formats: ['CD'],
    label: 'Lantern Test Records',
    catalogNumber: 'LT-02',
    hasFrontArt: false
  })
  const searchCall = calls[0]
  assert.equal(searchCall.url.origin + searchCall.url.pathname, 'https://musicbrainz.org/ws/2/release/')
  assert.equal(searchCall.url.searchParams.get('query'), 'Blue Hour')
  assert.equal(searchCall.url.searchParams.get('fmt'), 'json')
  assert.equal(searchCall.init.headers['User-Agent'], MUSICBRAINZ_USER_AGENT)
  assert.match(MUSICBRAINZ_USER_AGENT, /^AlbumClub\/0\.1 \(\+https:\/\/github\.com\/Spencer-Norwick\/Album_Club\)$/)
  assert.equal(searchCall.init.headers.Accept, 'application/json')

  const cached = await catalog.search('blue hour')
  assert.equal(cached.releases.length, 3)
  assert.equal(calls.length, 1, 'normalized repeat query comes from cache')

  const otherArtist = await catalog.search('Mara Vale High Country')
  const otherTitle = await catalog.search('Night Bus')
  assert.equal(otherArtist.releases.length, 3)
  assert.equal(otherTitle.releases.length, 3)
  assert.deepEqual(starts, [0, 1000, 2000], 'uncached MusicBrainz starts are one second apart')
  assert.deepEqual(waits, [1000, 1000])

  const artBefore = calls.length
  const artwork = await catalog.art(RELEASE_DELUXE)
  assert.equal(artwork.type, 'image/png')
  assert.deepEqual(Buffer.from(artwork.bytes), COVER_PNG)
  const artCall = calls[artBefore]
  assert.equal(artCall.url.href, `https://coverartarchive.org/release/${RELEASE_DELUXE}/front-500`)
  assert.equal(artCall.init.headers['User-Agent'], MUSICBRAINZ_USER_AGENT)
  await catalog.art(RELEASE_DELUXE.toUpperCase())
  assert.equal(calls.length, artBefore + 1, 'artwork is cached by normalized release ID')

  await assert.rejects(() => catalog.search('x'), /at least 2/i)
  await assert.rejects(() => catalog.art('../../arbitrary-host'), /release ID/i)
  await assert.rejects(() => catalog.search('x'.repeat(161)), /up to 160/i)

  let retryTime = 0
  let attempts = 0
  const retryWaits = []
  const retryStarts = []
  const retrying = createAlbumCatalog({
    fetchImpl: async () => {
      attempts += 1
      retryStarts.push(retryTime)
      if (attempts === 1) return new Response('busy', { status: 503, headers: { 'Retry-After': '2' } })
      return Response.json(musicBrainzPayload())
    },
    now: () => retryTime,
    sleep: async milliseconds => {
      retryWaits.push(milliseconds)
      retryTime += milliseconds
    }
  })
  const retried = await retrying.search('Busy Provider')
  assert.equal(retried.releases.length, 3)
  assert.equal(attempts, 2, 'one busy response is retried once')
  assert.deepEqual(retryWaits, [2200], 'Retry-After is respected with a small jitter cushion')
  assert.deepEqual(retryStarts, [0, 2200])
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

  assert.equal((await ask('/api/album-search?q=Blue', { key: '' })).status, 401)
  assert.equal((await ask('/api/album-search?q=Blue', { key: 'wrong' })).status, 401)
  assert.equal((await ask('/api/album-search?q=')).status, 400)
  assert.equal((await ask('/api/album-search?q=a')).status, 400)
  assert.equal((await ask('/api/album-search?q=' + 'x'.repeat(161))).status, 400)
  assert.equal(fixture.calls.length, 0, 'invalid searches never reach a provider')

  const found = await ask('/api/album-search?q=' + encodeURIComponent('https://evil.example/ Blue Hour'))
  assert.equal(found.status, 200)
  assert.equal(found.headers.get('cache-control'), 'private, no-store')
  const body = await found.json()
  assert.equal(body.releases.length, 3)
  assert.equal(fixture.calls.length, 1)
  assert.equal(new URL(fixture.calls[0].url).hostname, 'musicbrainz.org')
  assert.equal(new URL(fixture.calls[0].url).searchParams.get('query'), 'https://evil.example/ Blue Hour')

  const created = await worker.fetch(new Request('https://club.test/api/keys', {
    method: 'POST',
    headers: { Authorization: 'Bearer A', 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Unjoined Listener' })
  }), env)
  const outsider = await created.json()
  assert.equal((await ask('/api/album-search?q=Blue', { key: outsider.key })).status, 403, 'unjoined listener cannot use the campaign catalog')

  const beforeBadArt = fixture.calls.length
  assert.equal((await ask('/api/album-art/not-a-release')).status, 404)
  assert.equal((await ask('/api/album-art/' + encodeURIComponent('../../evil.example/x'))).status, 404)
  assert.equal(fixture.calls.length, beforeBadArt, 'invalid release IDs never fetch')

  const art = await ask('/api/album-art/' + RELEASE_DELUXE)
  assert.equal(art.status, 200)
  assert.equal(art.headers.get('content-type'), 'image/png')
  assert.equal(art.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(art.headers.get('cache-control'), 'private, no-store')
  assert.deepEqual(Buffer.from(await art.arrayBuffer()), COVER_PNG)
  assert.equal(new URL(fixture.calls.at(-1).url).hostname, 'coverartarchive.org')

  const missing = await ask('/api/album-art/' + RELEASE_MISSING)
  assert.equal(missing.status, 404)
  assert.match((await missing.json()).error, /artwork|cover/i)

  const failing = browserCatalog('down')
  env.ALBUM_CATALOG = failing.catalog
  const unavailable = await ask('/api/album-search?q=Other%20Failure')
  assert.equal(unavailable.status, 502)
  assert.match((await unavailable.json()).error, /manually/i)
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
    await browser.waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#album-search-query'))", 'Bar album form')
  } else {
    await browser.waitFor("document.querySelector('#pick')?.textContent.includes('Add album') && document.querySelector('.info h2')?.textContent === 'Your next listen'", 'empty Simple as selector')
    await browser.evaluate("document.querySelector('#pick').click()")
    await browser.waitFor("document.querySelector('dialog[open] #album-search-query')", 'Simple album form')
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

async function search(browser, query) {
  await browser.evaluate(`(() => {
    const input = document.querySelector('#album-search-query')
    input.value = ${JSON.stringify(query)}
    input.dispatchEvent(new Event('input', { bubbles: true }))
    document.querySelector('#album-search-button').click()
  })()`)
  await browser.waitFor("!document.querySelector('#album-search-button').disabled && document.querySelector('#album-search-status').textContent.trim().length > 0", 'search response')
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
      assert.equal(await evaluate("document.activeElement?.id"), 'album-title-field', 'album title keeps stable initial focus')
      assert.equal(await evaluate("Boolean(document.querySelector('#pick:not([hidden]), #edit-album'))"), false, 'non-authorized controls stay in the bar behind the dialog')

      await search(browser, 'Blue Hour The Dusk Ensemble')
      await waitFor("document.querySelectorAll('.album-result').length === 3", 'three fictional releases')
      const results = await evaluate("[...document.querySelectorAll('.album-result')].map(button => button.innerText.replace(/\\\\s+/g, ' ').trim())")
      assert.match(results[1], /Blue Hour/)
      assert.match(results[1], /The Dusk Ensemble/)
      assert.match(results[1], /2025-04-18/)
      assert.match(results[1], /US/)
      assert.match(results[1], /CD/)
      assert.match(results[1], /Lantern Test Records/)
      assert.match(results[1], /LT-02/)
      assert.match(results[1], /Deluxe edition/)
      assert.match(results[1], /Artwork checked when selected/i, 'unreliable MusicBrainz front flag is informational only')
      assert.match(results[2], /Artwork checked when selected/i)
      const fits = await evaluate(`(() => {
        const dialog = document.querySelector('#form-card')
        return { client: dialog.clientWidth, scroll: dialog.scrollWidth, page: document.documentElement.scrollWidth, viewport: innerWidth }
      })()`)
      assert.ok(fits.scroll <= fits.client + 1 && fits.page <= width + 1, width + ' px result list has no horizontal overflow')
      await capture(browser, `meta-bar-results-${width}`)

      await evaluate("document.querySelectorAll('.album-result')[1].click()")
      await waitFor("document.querySelector('[name=title]').value === 'Blue Hour' && document.querySelector('[name=artist]').value === 'The Dusk Ensemble'", 'edition autofill')
      assert.deepEqual(await evaluate(`(() => {
        const title = document.querySelector('[name=title]')
        const artist = document.querySelector('[name=artist]')
        return { titleReadOnly: title.readOnly, artistReadOnly: artist.readOnly, titleDisabled: title.disabled, artistDisabled: artist.disabled }
      })()`), { titleReadOnly: false, artistReadOnly: false, titleDisabled: false, artistDisabled: false })
      await evaluate(`(() => {
        const title = document.querySelector('[name=title]')
        title.value = 'Blue Hour · Fictional Deluxe'
        title.dispatchEvent(new Event('input', { bubbles: true }))
        document.querySelector('[name=link]').value = 'https://example.org/blue-hour-deluxe'
        document.querySelector('[name=note]').value = 'Chosen from a fictional release search.'
      })()`)
      await capture(browser, `meta-bar-selected-${width}`)
      await evaluate("document.querySelector('#card-form').requestSubmit()")
      await waitFor("!document.querySelector('#form-card').open && document.querySelector('#album-title')?.textContent === 'Blue Hour · Fictional Deluxe'", 'Bar album saved')
      await waitFor("document.querySelector('#album-cover')?.naturalWidth === 800", 'automatic Bar cover displayed')
      assert.equal(await evaluate("document.querySelector('.notice')?.textContent"), 'Album and cover saved.')
      const saved = await app.call('B', 'club')
      const pick = saved.picks.find(entry => entry.week === 2)
      assert.equal(pick.title, 'Blue Hour · Fictional Deluxe')
      assert.equal(pick.artist, 'The Dusk Ensemble')
      assert.deepEqual(saved.covers, [2])
      const stored = await coverInfo(browser, campaign)
      assert.equal(stored.type, 'image/jpeg')
      assert.deepEqual([stored.width, stored.height], [800, 800])
      assert.ok(stored.size > 0 && stored.size <= 409600)
      assert.ok(stored.pixel[0] > stored.pixel[2] + 40, 'automatic artwork keeps the provider fixture color')
      assert.ok(fixture.calls.some(call => call.url === `https://coverartarchive.org/release/${RELEASE_DELUXE}/front-500`))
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
      await search(browser, 'Blue Hour The Dusk Ensemble')
      await waitFor("document.querySelectorAll('.album-result').length === 3", 'three fictional Simple results')
      const results = await evaluate("[...document.querySelectorAll('.album-result')].map(button => button.innerText.replace(/\\\\s+/g, ' ').trim())")
      assert.match(results[1], /2025-04-18.*US.*CD.*Lantern Test Records.*LT-02.*Deluxe edition/i)
      const fits = await evaluate(`(() => {
        const dialog = document.querySelector('dialog[open]')
        return { client: dialog.clientWidth, scroll: dialog.scrollWidth }
      })()`)
      assert.ok(fits.scroll <= fits.client + 1, width + ' px Simple results have no horizontal overflow')
      await capture(browser, `meta-simple-results-${width}`)
      await evaluate("document.querySelectorAll('.album-result')[1].click()")
      await waitFor("document.querySelector('[name=title]').value === 'Blue Hour' && document.querySelector('[name=artist]').value === 'The Dusk Ensemble'", 'Simple edition autofill')
      assert.equal(await evaluate("document.querySelector('[name=title]').readOnly || document.querySelector('[name=title]').disabled"), false)
      await evaluate(`(() => {
        const title = document.querySelector('[name=title]')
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
      assert.ok(stored.size > 0 && stored.size <= 409600)
      assert.ok(stored.pixel[0] > stored.pixel[2] + 40, 'Simple automatic artwork keeps the provider fixture color')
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
      { view: 'bar', width: 1280, height: 800, mode: 'ok', label: 'Bar no front art', action: 'no-art-save' },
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
        await search(browser, 'Blue Hour')
        assert.match(await evaluate("document.querySelector('#album-search-status').textContent"), /manually|unavailable/i)
        await evaluate(`(() => {
          document.querySelector('[name=title]').value = 'Manual Blue Hour'
          document.querySelector('[name=artist]').value = 'Manual Dusk Ensemble'
        })()`)
      } else {
        await search(browser, 'Blue Hour')
        await waitFor("document.querySelectorAll('.album-result').length === 3", scenario.label + ' results')
        await evaluate(`document.querySelectorAll('.album-result')[${scenario.action === 'no-art-save' ? 2 : 1}].click()`)
        await waitFor("document.querySelector('[name=title]').value === 'Blue Hour' && document.querySelector('[name=artist]').value === 'The Dusk Ensemble'", scenario.label + ' autofill')
        if (scenario.action === 'art-down') {
          await waitFor("/unavailable|upload|cover/i.test(document.querySelector('#album-search-status').textContent)", 'artwork failure status')
          assert.match(await evaluate("document.querySelector('#album-search-status').textContent"), /unavailable|upload|cover/i)
        } else if (scenario.action === 'no-art-save') {
          await waitFor("/No front artwork was found/i.test(document.querySelector('#album-search-status').textContent)", 'missing front artwork')
          assert.match(await evaluate("document.querySelector('#album-search-status').textContent"), /No front artwork was found/i)
        } else {
          await waitFor("/Front artwork is ready/i.test(document.querySelector('#album-search-status').textContent)", 'automatic artwork ready')
        }
      }
      if (scenario.action === 'down-upload' || scenario.action === 'manual-wins') {
        const artInput = await send('Runtime.evaluate', { expression: "document.querySelector('dialog[open] [name=art]') || document.querySelector('#card-form [name=art]')" })
        assert.ok(artInput.result.objectId, scenario.label + ' manual file input')
        await send('DOM.setFileInputFiles', { files: [manualArt], objectId: artInput.result.objectId })
        await evaluate(`(() => {
          const input = document.querySelector('[name=art]')
          input.dispatchEvent(new Event('change', { bubbles: true }))
        })()`)
      }
      await capture(browser, `meta-fallback-${scenario.view}-${scenario.width}`)
      if (scenario.view === 'bar') await evaluate("document.querySelector('#card-form').requestSubmit()")
      else await evaluate("document.querySelector('dialog[open] form').requestSubmit()")
      await waitFor("!document.querySelector('dialog[open]')", scenario.label + ' saved')
      const saved = await app.call('B', 'club')
      const pick = saved.picks.find(entry => entry.week === 2)
      assert.ok(pick, scenario.label + ' saves album')
      assert.equal(pick.title, scenario.action === 'down-upload' ? 'Manual Blue Hour' : 'Blue Hour')
      assert.equal(pick.artist, scenario.action === 'down-upload' ? 'Manual Dusk Ensemble' : 'The Dusk Ensemble')
      const expectsCover = ['down-upload', 'manual-wins'].includes(scenario.action)
      if (expectsCover) {
        assert.deepEqual(saved.covers, [2], scenario.label + ' uploads explicit artwork')
        const stored = await coverInfo(browser, campaign)
        assert.equal(stored.type, 'image/jpeg')
        assert.deepEqual([stored.width, stored.height], [800, 800])
        if (scenario.action === 'manual-wins') {
          assert.ok(stored.pixel[2] > stored.pixel[0] + 40, 'explicit blue cover wins over automatic red fixture artwork')
        }
      } else {
        assert.deepEqual(saved.covers, [], scenario.label + ' saves without blocking on artwork')
      }
    }
  })
