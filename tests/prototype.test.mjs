import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

async function setViewport(browser, width, height) {
  if (width <= 820) await browser.resize(width, height, 1, width, height)
  else await browser.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false, screenWidth: width, screenHeight: height
  })
}

async function capture(browser, name) {
  const dir = process.env.PROTOTYPE_SCREENSHOT_DIR
  if (!dir) return
  await new Promise(resolve => setTimeout(resolve, 420))
  mkdirSync(dir, {recursive: true})
  const shot = await browser.send('Page.captureScreenshot', {format: 'png'})
  writeFileSync(join(dir, name + '.png'), Buffer.from(shot.data, 'base64'))
}

const pageMetrics = browser => browser.evaluate(`(()=>{
  const vw = document.documentElement.clientWidth
  const outside = [...document.querySelectorAll('body *')].filter(el => {
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden' || el.closest('dialog:not([open])')
      || el.classList.contains('ambient') || el.classList.contains('visually-hidden')
      || el.id === 'announcer' || el.tagName === 'NOSCRIPT') return false
    const rect = el.getBoundingClientRect()
    return rect.width > 0 && (rect.right > vw + 0.5 || rect.left < -0.5)
  }).map(el => el.tagName + '#' + el.id + '.' + el.className)
  const cards = [...document.querySelectorAll('.card')].map(el => {
    const rect = el.getBoundingClientRect()
    return {left: rect.left, right: rect.right, width: rect.width, clientWidth: el.clientWidth, scrollWidth: el.scrollWidth}
  })
  const art = document.querySelector('#scene-art')
  return {
    clientWidth: vw,
    scrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    outside,
    cards,
    screen: document.querySelector('#app')?.dataset.screen,
    scene: document.querySelector('#app')?.dataset.scene,
    sceneSrc: art?.getAttribute('src'),
    sceneLoaded: Boolean(art?.complete && art.naturalWidth > 0),
    albumTitle: document.querySelector('#album-title')?.textContent,
    noteCount: document.querySelector('.note-count')?.textContent
  }
})()`)

function assertFits(metrics, width, label) {
  assert.ok(metrics.clientWidth <= width && metrics.clientWidth >= width - 20, label + ' client width fits the viewport')
  assert.equal(metrics.scrollWidth, metrics.clientWidth, label + ' document has no horizontal overflow')
  assert.ok(metrics.bodyScrollWidth <= metrics.clientWidth, label + ' body content fits the viewport')
  assert.deepEqual(metrics.outside, [], label + ' visible elements extending beyond the viewport')
  for (const card of metrics.cards) {
    assert.ok(card.left >= -0.5 && card.right <= width + 0.5, label + ' card stays inside viewport')
    assert.ok(card.scrollWidth <= card.clientWidth + 1, label + ' card content does not scroll horizontally')
  }
}

test('VIS-01 exterior entry card asks for a key and supports yes, no, mistakes and exit',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    await setViewport(browser, 375, 812)
    await send('Page.addScriptToEvaluateOnNewDocument', {source: `
      window.__clubClipboard = '  A\\n'
      Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {
        readText: async () => window.__clubClipboard,
        writeText: async () => {}
      }})
    `})
    await send('Page.navigate', {url: app.origin + '/prototype.html'})
    await waitFor("document.querySelector('#knock') && document.querySelector('#app')?.dataset.screen === 'landing'", 'exterior landing')

    const landing = await evaluate(`(()=>{
      const img = document.querySelector('#scene-art')
      const card = document.querySelector('.entry-card').getBoundingClientRect()
      return {
        screen: document.querySelector('#app').dataset.screen,
        scene: document.querySelector('#app').dataset.scene,
        src: img.getAttribute('src'),
        loaded: img.complete && img.naturalWidth > 0,
        title: document.querySelector('#entry-title').textContent,
        button: document.querySelector('#knock').textContent,
        card: {left: card.left, right: card.right, top: card.top, bottom: card.bottom}
      }
    })()`)
    assert.equal(landing.screen, 'landing')
    assert.equal(landing.scene, 'exterior')
    assert.equal(landing.src, '/prototype-exterior.png')
    assert.equal(landing.loaded, true, 'exterior artwork loads')
    assert.equal(landing.title, 'Album Club')
    assert.equal(landing.button, 'Knock on the door')
    assert.ok(landing.card.left >= 0 && landing.card.right <= 375.5, 'landing card fits on the phone screen')
    assert.ok(landing.card.bottom <= 812.5 && landing.card.top > 300, 'landing card sits low over the exterior artwork')
    await capture(browser, 'landing-375')

    await evaluate("document.querySelector('#knock').click()")
    await waitFor("Boolean(document.querySelector('#has-key'))", 'bartender question')
    const question = await evaluate("document.querySelector('.entry-card').innerText")
    assert.match(question, /Members only/i)
    assert.match(question, /Do you have a key\?/i)
    assert.ok(await evaluate("document.querySelector('#has-key').getBoundingClientRect().height >= 44"))
    assert.ok(await evaluate("document.querySelector('#no-key').getBoundingClientRect().height >= 44"))
    await capture(browser, 'question-375')

    await evaluate("document.querySelector('#no-key').click()")
    await waitFor("Boolean(document.querySelector('#knock')) && document.querySelector('.entry-message')?.textContent.includes('No key')", 'no returns outside')
    assert.equal(await evaluate("document.querySelector('#app').dataset.scene"), 'exterior')
    assert.equal(await evaluate("localStorage.getItem('clubKey')"), null)
    assert.match(await evaluate("document.querySelector('.entry-message').textContent"), /No key, no entry/i)

    await evaluate("document.querySelector('#knock').click()")
    await waitFor("Boolean(document.querySelector('#has-key'))", 'second bartender question')
    await evaluate("document.querySelector('#has-key').click()")
    await waitFor("Boolean(document.querySelector('#key-input'))", 'member key card')
    assert.deepEqual(await evaluate(`(()=>{
      const input = document.querySelector('#key-input')
      return {
        type: input.type,
        autocomplete: input.getAttribute('autocomplete'),
        autocapitalize: input.getAttribute('autocapitalize'),
        autocorrect: input.getAttribute('autocorrect'),
        spellcheck: input.getAttribute('spellcheck')
      }
    })()`), {type: 'password', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false'})

    await evaluate("document.querySelector('#paste-key').click()")
    await waitFor("document.querySelector('#key-input').value === 'A'", 'trimmed pasted key')
    assert.equal(await evaluate("document.querySelector('#key-status').textContent"), 'Key pasted.')

    await evaluate(`document.querySelector('#key-input').value = 'wrong'
      document.querySelector('#key-form').requestSubmit()`)
    await waitFor("document.querySelector('#key-status')?.textContent.includes('fit')", 'invalid key error')
    assert.equal(await evaluate("localStorage.getItem('clubKey')"), null)
    assert.equal(await evaluate("document.querySelector('#app').dataset.screen"), 'landing')

    await evaluate(`document.querySelector('#key-input').value = ' A '
      document.querySelector('#key-form').requestSubmit()`)
    await waitFor("document.querySelector('#app')?.dataset.screen === 'bar' && Boolean(document.querySelector('#exit'))", 'valid key enters bar')
    assert.equal(await evaluate("localStorage.getItem('clubKey')"), 'A')
    const bar = await evaluate(`(()=>{
      const img = document.querySelector('#scene-art')
      return {
        src: img.getAttribute('src'),
        loaded: img.complete && img.naturalWidth > 0,
        greeting: document.querySelector('.greeting').textContent.replace(/\\s+/g, ' ').trim(),
        albumTitle: document.querySelector('#album-title').textContent,
        toolbar: document.querySelector('.bar-toolbar').innerText
      }
    })()`)
    assert.equal(bar.src, '/prototype-interior.png')
    assert.equal(bar.loaded, true, 'interior artwork loads after entry')
    assert.match(bar.greeting, /Welcome back, Listener A\./)
    assert.match(bar.greeting, /What can I do for you\?/)
    assert.equal(bar.albumTitle, 'No record on the turntable yet')
    assert.match(bar.toolbar, /Album Club/)
    await capture(browser, 'bar-empty-375')

    await evaluate("document.querySelector('#exit').click()")
    await waitFor("Boolean(document.querySelector('#knock')) && document.querySelector('#app')?.dataset.scene === 'exterior'", 'exit returns outside')
    assert.equal(await evaluate("localStorage.getItem('clubKey')"), null)
    assert.match(await evaluate("document.querySelector('.entry-message')?.textContent || ''"), /back outside/i)
  })

test('VIS-01 bar cards add albums and save reactions through the existing member API',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    const today = new Date()
    const mondayOffset = (today.getUTCDay() + 6) % 7
    const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - mondayOffset - 7)).toISOString().slice(0, 10)
    const campaign = await app.call('A', 'campaigns', {name: 'Listening Room Club', start, weeks: 8, members: [1, 2]})
    app.setCampaign(campaign.id)
    await app.call('A', 'theme', {week: 2, theme: 'Blue evening'})

    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('DOM.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    await setViewport(browser, 375, 812)
    await send('Page.addScriptToEvaluateOnNewDocument', {source: "localStorage.setItem('clubKey','B')"})
    await send('Page.navigate', {url: app.origin + '/prototype.html?club=' + campaign.id})
    await waitFor("document.querySelector('#app')?.dataset.screen === 'bar' && document.querySelector('.greeting')?.textContent.includes('Listener B')", 'B enters the bar')

    assert.equal(await evaluate("document.querySelector('#album-title').textContent"), 'No record on the turntable yet')
    assert.equal(await evaluate("Boolean(document.querySelector('#add-album'))"), true, 'scheduled selector can add an album')
    assert.equal(await evaluate("Boolean(document.querySelector('#write-review'))"), false, 'reaction waits for an album')
    assert.equal(await evaluate("document.querySelector('#club-select')?.value"), String(campaign.id))
    await capture(browser, 'bar-empty-returning-375')

    await evaluate("document.querySelector('#add-album').click()")
    await waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#album-title-field'))", 'album card form')
    const input = await send('Runtime.evaluate', {expression: "document.querySelector('#album-art-field')"})
    assert.ok(input.result.objectId, 'album cover file input is available')
    await send('DOM.setFileInputFiles', {files: [join(process.cwd(), 'docs/art/blue.jpg')], objectId: input.result.objectId})
    await evaluate(`(()=>{
      const set = (selector, value) => { const el = document.querySelector(selector); el.value = value; el.dispatchEvent(new Event('input', {bubbles: true})) }
      set('#album-title-field', 'Blue Hour')
      set('#album-artist-field', 'The Kiso Trio')
      set('#album-link-field', 'https://example.org/blue-hour')
      set('#album-note-field', 'For the blue side of evening.')
      document.querySelector('#card-form').requestSubmit()
    })()`)
    await waitFor("!document.querySelector('#form-card').open && document.querySelector('#album-title')?.textContent === 'Blue Hour'", 'album card saved')
    await waitFor("document.querySelector('#album-cover')?.alt === 'Album cover' && document.querySelector('#album-cover')?.naturalWidth === 800", 'uploaded cover appears in album card')
    const added = await evaluate(`(()=>{
      const link = document.querySelector('#listen')
      return {
        artist: document.querySelector('.artist').textContent,
        note: document.querySelector('.album-note').textContent,
        selector: document.querySelector('.selector-line').textContent,
        theme: document.querySelector('.pill').textContent,
        link: link?.getAttribute('href'),
        edit: Boolean(document.querySelector('#edit-album')),
        review: Boolean(document.querySelector('#write-review')),
        coverSrc: document.querySelector('#album-cover').getAttribute('src')?.slice(0, 5)
      }
    })()`)
    assert.equal(added.artist, 'The Kiso Trio')
    assert.equal(added.note, 'For the blue side of evening.')
    assert.match(added.selector, /Selected by Listener B/)
    assert.match(added.theme, /Blue evening/)
    assert.equal(added.link, 'https://example.org/blue-hour')
    assert.equal(added.edit, true)
    assert.equal(added.review, true)
    assert.equal(added.coverSrc, 'blob:')
    const clubAfterAlbum = await app.call('B', 'club')
    assert.equal(clubAfterAlbum.picks.find(pick => pick.week === 2).title, 'Blue Hour')
    assert.deepEqual(clubAfterAlbum.covers, [2])
    await capture(browser, 'bar-album-375')

    await evaluate("document.querySelector('#write-review').click()")
    await waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#reaction-field'))", 'reaction card form')
    await evaluate(`document.querySelector('#reaction-field').value = 'A slow blue glow that stayed after the last track.'
      document.querySelector('#track-field').value = 'Midnight Ferry'
      document.querySelector('#card-form').requestSubmit()`)
    await waitFor("!document.querySelector('#form-card').open && document.querySelector('.note-count')?.textContent === '1 note'", 'first reaction saved')
    assert.equal(await evaluate("document.querySelector('.note-text').textContent"), 'A slow blue glow that stayed after the last track.')
    assert.match(await evaluate("document.querySelector('.note-track').textContent"), /Favorite track · Midnight Ferry/)
    assert.equal(await evaluate("Boolean(document.querySelector('#edit-review'))"), true)
    assert.match(await evaluate("document.querySelector('.note-item').innerText"), /Listener B/)
    assert.match(await evaluate("document.querySelector('.note-item').innerText"), /You/i)
    await capture(browser, 'bar-review-375')

    await evaluate("document.querySelector('#edit-review').click()")
    await waitFor("document.querySelector('#form-card')?.open && document.querySelector('#reaction-field')?.value.includes('slow blue glow')", 'existing reaction prefilled')
    await evaluate(`document.querySelector('#reaction-field').value = 'The closing track stayed longest.'
      document.querySelector('#track-field').value = ''
      document.querySelector('#card-form').requestSubmit()`)
    await waitFor("!document.querySelector('#form-card').open && document.querySelector('.note-text')?.textContent === 'The closing track stayed longest.'", 'reaction edited')
    assert.equal(await evaluate("document.querySelector('.note-count').textContent"), '1 note')
    const reviewsAfterEdit = (await app.call('B', 'club')).reviews.filter(review => review.week === 2)
    assert.equal(reviewsAfterEdit.length, 1)
    assert.equal(reviewsAfterEdit[0].reaction, 'The closing track stayed longest.')
    assert.equal(reviewsAfterEdit[0].track, '')

    await send('Page.reload')
    await waitFor("document.querySelector('#app')?.dataset.screen === 'bar' && document.querySelector('#album-title')?.textContent === 'Blue Hour'", 'saved card survives reload')
    assert.equal(await evaluate("document.querySelector('.note-text').textContent"), 'The closing track stayed longest.')
    assert.equal(await evaluate("localStorage.getItem('clubKey')"), 'B')
    await setViewport(browser, 1280, 800)
    await capture(browser, 'bar-album-1280')
    await setViewport(browser, 375, 812)

    await evaluate("document.querySelector('#exit').click()")
    await waitFor("Boolean(document.querySelector('#knock'))", 'B exits')
    await evaluate("document.querySelector('#knock').click()")
    await waitFor("Boolean(document.querySelector('#has-key'))", 'C is asked for a key')
    await evaluate("document.querySelector('#has-key').click()")
    await waitFor("Boolean(document.querySelector('#key-input'))", 'C key card')
    await evaluate(`document.querySelector('#key-input').value = 'C'
      document.querySelector('#key-form').requestSubmit()`)
    await waitFor("document.querySelector('#app')?.dataset.screen === 'bar' && document.querySelector('.greeting')?.textContent.includes('Listener C')", 'C enters the same bar')
    assert.equal(await evaluate("Boolean(document.querySelector('#edit-album,#add-album,#change-cover'))"), false, 'ordinary member sees no album editing controls')
    assert.equal(await evaluate("Boolean(document.querySelector('#write-review'))"), true, 'ordinary member can add a reaction')
    await evaluate("document.querySelector('#write-review').click()")
    await waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#reaction-field'))", 'C reaction card')
    await evaluate(`document.querySelector('#reaction-field').value = 'I would play the closer again.'
      document.querySelector('#card-form').requestSubmit()`)
    await waitFor("!document.querySelector('#form-card').open && document.querySelector('.note-count')?.textContent === '2 notes'", 'second reaction saved')
    const notes = await evaluate("[...document.querySelectorAll('.note-item')].map(item => item.innerText)")
    assert.equal(notes.length, 2)
    assert.ok(notes.some(note => note.includes('Listener B') && note.includes('closing track stayed longest')))
    assert.ok(notes.some(note => note.includes('Listener C') && note.includes('closer again')))
    assert.equal((await app.call('C', 'club')).reviews.filter(review => review.week === 2).length, 2)
    assert.match(await evaluate("document.querySelector('.note-count').textContent"), /2 notes/)
  })

test('VIS-01 exterior and bar cards fit at 375 and 1280 px with long content',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    const today = new Date()
    const mondayOffset = (today.getUTCDay() + 6) % 7
    const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - mondayOffset - 7)).toISOString().slice(0, 10)
    const longTitle = 'TheUninterruptedSymphonyForAnExtraordinarilyLongAlbumTitleThatRefusesToFitOnOneLineEvenWhenItHasManyWordsAndNoSpacesAvailable'
    const longArtist = 'TheExtraordinarilyLongNamedOrchestraOfTheNorthernValleyAndItsFriends'
    const campaign = await app.call('A', 'campaigns', {name: 'The Unusually Long Album Club Name For Testing Narrow Screens And Selectors', start, weeks: 8, members: [1, 2]})
    app.setCampaign(campaign.id)
    await app.call('A', 'pick', {week: 2, title: longTitle, artist: longArtist, link: 'https://example.org/current', note: 'A long listening note for the second week. ' + 'UnbrokenObservationWithoutSpacesToStressTheLayout'.repeat(3)})
    await app.call('A', 'theme', {week: 2, theme: 'A VeryLongThematicTitleWithoutSpacesThatStillNeedsWrapping'})
    await app.call('A', 'review', {week: 2, reaction: 'The final movement stayed with me for the entire walk home. ' + 'ReflectionWithoutSpacesThatNeedsToWrapSafely'.repeat(2), track: 'A Favorite Track With A Very Long Name That Should Wrap'})
    await app.call('B', 'review', {week: 2, reaction: 'Short and warm.', track: ''})
    await app.call('C', 'review', {week: 2, reaction: 'I would play this again on Sunday morning. ' + 'AnotherLongWordWithoutBreaksForTheReviewPanel'.repeat(2), track: 'Closing Track'})

    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    await setViewport(browser, 375, 812)
    await send('Page.navigate', {url: app.origin + '/prototype.html'})
    await waitFor("Boolean(document.querySelector('#knock')) && document.querySelector('#app')?.dataset.screen === 'landing'", 'landing for phone')
    let metrics = await pageMetrics(browser)
    assert.equal(metrics.scene, 'exterior')
    assert.equal(metrics.sceneSrc, '/prototype-exterior.png')
    assert.equal(metrics.sceneLoaded, true)
    assertFits(metrics, 375, '375px landing')
    await capture(browser, 'landing-375')

    await evaluate("document.querySelector('#knock').click()")
    await waitFor("Boolean(document.querySelector('#has-key'))", 'entry question for phone')
    metrics = await pageMetrics(browser)
    assertFits(metrics, 375, '375px entry question')

    await evaluate("localStorage.setItem('clubKey','A')")
    await send('Page.navigate', {url: app.origin + '/prototype.html?club=' + campaign.id})
    await waitFor("document.querySelector('#app')?.dataset.screen === 'bar' && document.querySelector('#album-title')?.textContent.includes('UninterruptedSymphony')", 'long-titled bar for phone')
    metrics = await pageMetrics(browser)
    assert.equal(metrics.scene, 'interior')
    assert.equal(metrics.sceneSrc, '/prototype-interior.png')
    assert.equal(metrics.sceneLoaded, true)
    assert.equal(metrics.albumTitle, longTitle)
    assert.equal(metrics.noteCount, '3 notes')
    assertFits(metrics, 375, '375px bar')
    assert.ok(metrics.cards.length >= 2, 'album and notes cards are rendered')
    for (const card of metrics.cards) assert.ok(card.width <= 375, '375px card fits the phone')
    await capture(browser, 'bar-long-375')

    await setViewport(browser, 1280, 800)
    metrics = await pageMetrics(browser)
    assertFits(metrics, 1280, '1280px bar')
    assert.ok(metrics.cards.every(card => card.width < 1280), 'desktop cards sit as an overlay column')
    const desktopLayout = await evaluate(`(()=>{
      const art = document.querySelector('.art-frame').getBoundingClientRect()
      const cards = document.querySelector('.overlay-column').getBoundingClientRect()
      const img = document.querySelector('#scene-art').getBoundingClientRect()
      return {art: {left: art.left, right: art.right, width: art.width}, cards: {left: cards.left, right: cards.right}, img: {left: img.left, right: img.right}}
    })()`)
    assert.ok(desktopLayout.cards.left >= desktopLayout.img.right - 2, 'desktop cards sit beside the sharp artwork')
    assert.ok(desktopLayout.cards.right <= 1280.5 && desktopLayout.cards.left >= 0, 'desktop overlay column stays on screen')
    await capture(browser, 'bar-long-1280')

    await evaluate("localStorage.removeItem('clubKey')")
    await send('Page.navigate', {url: app.origin + '/prototype.html'})
    await waitFor("Boolean(document.querySelector('#knock')) && document.querySelector('#app')?.dataset.screen === 'landing'", 'landing for desktop')
    metrics = await pageMetrics(browser)
    assertFits(metrics, 1280, '1280px landing')
    assert.equal(metrics.scene, 'exterior')
    const desktopLanding = await evaluate(`(()=>{
      const card = document.querySelector('.entry-card').getBoundingClientRect()
      const img = document.querySelector('#scene-art').getBoundingClientRect()
      return {card: {left: card.left, right: card.right, width: card.width}, img: {left: img.left, right: img.right}}
    })()`)
    assert.ok(desktopLanding.card.left >= desktopLanding.img.right - 2, 'desktop entry card sits beside the sharp exterior artwork')
    assert.ok(desktopLanding.card.width <= 460, 'desktop entry card keeps a calm narrow measure')
    await capture(browser, 'landing-1280')
  })
