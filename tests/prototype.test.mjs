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
  await new Promise(resolve => setTimeout(resolve, 850))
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
      || el.closest('.visually-hidden') || el.closest('.art-view') || el.closest('.scene-fx')
      || el.id === 'announcer' || el.tagName === 'NOSCRIPT') return false
    const rect = el.getBoundingClientRect()
    return rect.width > 0 && (rect.right > vw + 0.5 || rect.left < -0.5)
  }).map(el => el.tagName + '#' + el.id + '.' + el.className)
  const frames = [...document.querySelectorAll('.card, article.bar-frame, dialog[open].bar-frame')].map(el => {
    const rect = el.getBoundingClientRect()
    return {left: rect.left, right: rect.right, width: rect.width, clientWidth: el.clientWidth, scrollWidth: el.scrollWidth}
  })
  const art = document.querySelector('#scene-art')
  return {
    clientWidth: vw,
    scrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    outside,
    frames,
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
  for (const card of metrics.frames) {
    assert.ok(card.left >= -0.5 && card.right <= width + 0.5, label + ' card stays inside viewport')
    assert.ok(card.scrollWidth <= card.clientWidth + 1, label + ' card content does not scroll horizontally')
  }
}

test('VIS-01 exterior dialogue asks for a key and supports yes, no, mistakes and exit',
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
    await waitFor("document.querySelector('#scene-art')?.complete && [...document.querySelectorAll('.noren-piece')].every(img => img.complete)", "artwork finished loading for exterior landing")
    await waitFor("document.querySelector('.dialogue-box')?.getAnimations().every(a => a.playState === 'finished')",
      'landing entrance animation finished')
    await waitFor(`getComputedStyle(document.querySelector('.overlay-column')).position === 'fixed'
      && (()=>{
        const box = document.querySelector('.dialogue-box').getBoundingClientRect()
        return box.top > 600 && box.bottom <= innerHeight + .5
      })()`, 'landing dialogue settles above the bottom edge')

    const landing = await evaluate(`(()=>{
      const img = document.querySelector('#scene-art')
      const noren = [...document.querySelectorAll('.noren-piece')]
      const norenTabs = document.querySelector('.noren-tabs')
      const box = document.querySelector('.dialogue-box').getBoundingClientRect()
      return {
        screen: document.querySelector('#app').dataset.screen,
        scene: document.querySelector('#app').dataset.scene,
        src: img.getAttribute('src'),
        loaded: img.complete && img.naturalWidth > 0,
        norenSrcs: noren.map(img => img.getAttribute('src')),
        norenLoaded: noren.every(img => img.complete && img.naturalWidth > 0),
        norenTabsLoaded: norenTabs.complete && norenTabs.naturalWidth > 0,
        cards: document.querySelectorAll('.card').length,
        button: document.querySelector('#knock').textContent.replace(/[▶▸]/g, '').trim(),
        text: document.querySelector('.dialogue-box').innerText.replace(/\\s+/g, ' ').trim(),
        box: {left: box.left, right: box.right, top: box.top, bottom: box.bottom}
      }
    })()`)
    assert.equal(landing.screen, 'landing')
    assert.equal(landing.scene, 'exterior')
    assert.equal(landing.src, '/prototype-exterior-base.png')
    assert.equal(landing.loaded, true, 'exterior artwork loads')
    assert.deepEqual(landing.norenSrcs, ['/noren-left.png', '/noren-center.png', '/noren-right.png'])
    assert.equal(landing.norenLoaded, true, 'separate noren cloth panels load')
    assert.equal(landing.norenTabsLoaded, true, 'static noren rod tabs load')
    assert.equal(landing.cards, 0, 'immersive landing has no paper cards')
    assert.equal(landing.button, 'Enter')
    assert.match(landing.text, /Enter/i)
    assert.ok(landing.box.left >= 0 && landing.box.right <= 375.5, 'dialogue box fits on the phone screen')
    assert.ok(landing.box.bottom <= 812.5 && landing.box.top > 600, 'dialogue box floats low over the exterior artwork')
    await capture(browser, 'landing-375')

    await evaluate("document.querySelector('#knock').click()")
    await waitFor("Boolean(document.querySelector('#has-key'))", 'bartender question')
    await waitFor("document.querySelector('#has-key').getBoundingClientRect().height >= 44 && document.querySelector('#no-key').getBoundingClientRect().height >= 44", 'bartender choices visible')
    // A choice can briefly measure 44px before the stepped reveal finishes.
    await waitFor(`['#has-key', '#no-key'].every(id =>
      document.querySelector(id).getAnimations().every(animation => animation.playState === 'finished'))`,
      'both bartender choices have finished unfolding')
    await capture(browser, 'question-375')
    const question = await evaluate("document.querySelector('.dialogue-box').innerText.replace(/\\s+/g, ' ').trim()")
    assert.match(question, /Bartender/i)
    assert.match(question, /Members only/i)
    assert.match(question, /Do you have a key\?/i)
    assert.equal(await evaluate("document.querySelectorAll('.card').length"), 0)
    assert.ok(await evaluate("document.querySelector('#has-key').getBoundingClientRect().height >= 44"))
    assert.ok(await evaluate("document.querySelector('#no-key').getBoundingClientRect().height >= 44"))

    await evaluate("document.querySelector('#no-key').click()")
    await waitFor("Boolean(document.querySelector('#knock')) && document.querySelector('.dialogue-text')?.textContent.includes('No key')", 'no returns outside')
    assert.equal(await evaluate("document.querySelector('#app').dataset.scene"), 'exterior')
    assert.equal(await evaluate("localStorage.getItem('clubKey')"), null)
    assert.match(await evaluate("document.querySelector('.dialogue-text').textContent"), /No key, no entry/i)
    assert.equal(await evaluate("document.querySelector('.dialogue-speaker').textContent"), 'Bartender')

    await evaluate("document.querySelector('#knock').click()")
    await waitFor("Boolean(document.querySelector('#has-key'))", 'second bartender question')
    await evaluate("document.querySelector('#has-key').click()")
    await waitFor("Boolean(document.querySelector('#key-input'))", 'member key dialogue')
    assert.equal(await evaluate("Boolean(document.querySelector('#key-input').closest('.dialogue-box'))"), true, 'key input lives inside the dialogue box')
    assert.equal(await evaluate("document.querySelectorAll('.card').length"), 0)
    await capture(browser, 'key-375')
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
    await waitFor("document.querySelector('#scene-art')?.complete", "artwork finished loading for valid key enters bar")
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

    await evaluate("document.querySelector('#bar-menu').click(); document.querySelector('#exit').click()")
    await waitFor("Boolean(document.querySelector('#knock')) && document.querySelector('#app')?.dataset.scene === 'exterior'", 'exit returns outside')
    assert.equal(await evaluate("localStorage.getItem('clubKey')"), null)
    assert.equal(await evaluate("document.querySelector('.dialogue-speaker')?.textContent"), 'Outside')
    assert.match(await evaluate("document.querySelector('.dialogue-text')?.textContent || ''"), /back outside/i)
  })

test('VIS-01 bar controls add albums and save reactions through the existing member API',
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
    assert.match(await evaluate("document.querySelector('.waiting').textContent"), /your turn/)
    await capture(browser, 'bar-empty-returning-375')
    await setViewport(browser, 1280, 800)
    await capture(browser, 'bar-empty-1280')
    await setViewport(browser, 375, 812)

    await evaluate("document.querySelector('#add-album').click()")
    await waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#album-title-field'))", 'album card form')
    const input = await send('Runtime.evaluate', {expression: "document.querySelector('#album-art-field')"})
    assert.ok(input.result.objectId, 'album cover file input is available')
    await send('DOM.setFileInputFiles', {files: [join(process.cwd(), 'docs/art/blue.jpg')], objectId: input.result.objectId})
    await evaluate(`(()=>{
      const set = (selector, value) => { const el = document.querySelector(selector); el.value = value; el.dispatchEvent(new Event('input', {bubbles: true})) }
      set('#album-title-field', 'Blue Hour')
      set('#album-artist-field', 'The Kiso Trio')
      set('#album-note-field', 'For the blue side of evening.')
      if (document.querySelector('#album-link-field')) throw Error('New albums should not offer the redundant listening-link field.')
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
        theme: document.querySelector('.theme').textContent,
        link: link?.getAttribute('href') ?? null,
        edit: Boolean(document.querySelector('#edit-album')),
        review: Boolean(document.querySelector('#write-review')),
        coverSrc: document.querySelector('#album-cover').getAttribute('src')?.slice(0, 5)
      }
    })()`)
    assert.equal(added.artist, 'The Kiso Trio')
    assert.equal(added.note, 'For the blue side of evening.')
    assert.match(added.selector, /Selected by Listener B/)
    assert.match(added.theme, /Blue evening/)
    assert.equal(added.link, null, 'new albums have no generic listening link')
    assert.equal(added.edit, true)
    assert.equal(added.review, true)
    assert.equal(added.coverSrc, 'blob:')
    const clubAfterAlbum = await app.call('B', 'club')
    assert.equal(clubAfterAlbum.picks.find(pick => pick.week === 2).title, 'Blue Hour')
    assert.deepEqual(clubAfterAlbum.covers, [2])
    await assertRoom(browser, 375, '#write-review')
    assert.match(await evaluate("document.querySelector('#club-notes').textContent"), /Reactions 0 reactions/)
    assert.equal(await evaluate("document.querySelectorAll('.album-art-block .album-service[data-state=\"missing\"]').length"), 2)
    await capture(browser, 'bar-album-375')
    await setViewport(browser, 1280, 800)
    await assertRoom(browser, 1280, '#write-review')
    await capture(browser, 'bar-populated-1280')
    await evaluate("document.querySelector('#edit-album').click()")
    await waitFor("document.querySelector('#album-title-field')?.value === 'Blue Hour'", 'editable album prefilled')
    await evaluate("document.querySelector('#card-form').requestSubmit()")
    await waitFor("!document.querySelector('#form-card').open && document.querySelector('.notice')?.textContent === 'Album updated.' && document.querySelector('#album-cover').naturalWidth === 800", 'album edit retains cover')
    await setViewport(browser, 375, 812)

    await evaluate("document.querySelector('#write-review').click()")
    await waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#reaction-field'))", 'reaction card form')
    await evaluate(`document.querySelector('#reaction-field').value = 'A slow blue glow that stayed after the last track.'
      document.querySelector('#track-field').value = 'Midnight Ferry'
      document.querySelector('#card-form').requestSubmit()`)
    await waitFor("!document.querySelector('#form-card').open && document.querySelector('.note-count')?.textContent === '1 reaction'", 'first reaction saved')
    await waitFor("document.querySelector('#album-cover')?.naturalWidth === 800", 'saved record cover')
    await assertRoom(browser, 375, '#edit-review')
    assert.equal(await evaluate("Boolean(document.querySelector('#change-cover')) && !document.querySelector('#edit-album')"), true)
    await capture(browser, 'bar-review-375')
    await setViewport(browser, 375, 667)
    const shortReach = await evaluate(`(() => {
      const actions = ['#edit-review', '#club-notes'].map(selector => {
        const element = document.querySelector(selector)
        element.scrollIntoView({block:'center'})
        const rect = element.getBoundingClientRect()
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
        return {visible: rect.top >= 0 && rect.bottom <= innerHeight && element.contains(hit), height: rect.height}
      })
      scrollTo(0, 0)
      return actions
    })()`)
    assert.ok(shortReach.every(action => action.visible && action.height >= 44), 'short viewport keeps Change cover layout scroll-reachable')
    await capture(browser, 'bar-short-375')
    await setViewport(browser, 1280, 800)
    await assertRoom(browser, 1280, '#edit-review')
    await capture(browser, 'bar-review-1280')
    await setViewport(browser, 375, 812)

    await evaluate("document.querySelector('#club-notes').click()")
    assert.equal(await evaluate("document.querySelector('.note-text').textContent"), 'A slow blue glow that stayed after the last track.')
    assert.match(await evaluate("document.querySelector('.note-track').textContent"), /Favorite track · Midnight Ferry/)
    assert.equal(await evaluate("Boolean(document.querySelector('#edit-review'))"), true)
    assert.match(await evaluate("document.querySelector('.note-item').innerText"), /Listener B/)
    assert.match(await evaluate("document.querySelector('.note-item').innerText"), /You/i)
    await capture(browser, 'bar-note-375')
    await evaluate("document.querySelector('#back-to-bar').click()")
    await evaluate("document.querySelector('#edit-review').click()")
    await waitFor("document.querySelector('#form-card')?.open && document.querySelector('#reaction-field')?.value.includes('slow blue glow')", 'existing reaction prefilled')
    await evaluate(`document.querySelector('#reaction-field').value = 'The closing track stayed longest.'
      document.querySelector('#track-field').value = ''
      document.querySelector('#card-form').requestSubmit()`)
    await waitFor("!document.querySelector('#form-card').open && document.querySelector('.note-text')?.textContent === 'The closing track stayed longest.'", 'reaction edited')
    assert.equal(await evaluate("document.querySelector('.note-count').textContent"), '1 reaction')
    const reviewsAfterEdit = (await app.call('B', 'club')).reviews.filter(review => review.week === 2)
    assert.equal(reviewsAfterEdit.length, 1)
    assert.equal(reviewsAfterEdit[0].reaction, 'The closing track stayed longest.')
    assert.equal(reviewsAfterEdit[0].track, '')

    await send('Page.reload')
    await waitFor("document.querySelector('#app')?.dataset.screen === 'bar' && document.querySelector('#album-title')?.textContent === 'Blue Hour'", 'saved card survives reload')
    assert.equal(await evaluate("document.querySelector('.note-text').textContent"), 'The closing track stayed longest.')
    assert.equal(await evaluate("localStorage.getItem('clubKey')"), 'B')
    await waitFor("document.querySelector('#album-cover')?.naturalWidth === 800", 'reloaded sleeve')
    await capture(browser, 'bar-reload-375')
    await setViewport(browser, 1280, 800)
    await capture(browser, 'bar-album-1280')
    await evaluate("document.querySelector('#change-cover').click()")
    await waitFor("document.querySelector('#form-card').open && document.querySelector('#cover-art-field')", 'locked album cover')
    const cover = await send('Runtime.evaluate', {expression: "document.querySelector('#cover-art-field')"})
    await send('DOM.setFileInputFiles', {files: [join(process.cwd(), 'docs/art/blue.jpg')], objectId: cover.result.objectId})
    await evaluate("document.querySelector('#card-form').requestSubmit()")
    await waitFor("!document.querySelector('#form-card').open && document.querySelector('.notice')?.textContent === 'Cover updated.' && document.querySelector('#album-cover').naturalWidth === 800", 'cover replaced')
    assert.equal(await evaluate("document.querySelector('.note-text').textContent"), 'The closing track stayed longest.')
    await setViewport(browser, 375, 812)

    await evaluate("document.querySelector('#bar-menu').click(); document.querySelector('#exit').click()")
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
    await waitFor("!document.querySelector('#form-card').open && document.querySelector('.note-count')?.textContent === '2 reactions'", 'second reaction saved')
    await evaluate("document.querySelector('#club-notes').click()")
    const notes = await evaluate("[...document.querySelectorAll('.note-item')].map(item => item.innerText)")
    assert.equal(notes.length, 2)
    assert.ok(notes.some(note => note.includes('Listener B') && note.includes('closing track stayed longest')))
    assert.ok(notes.some(note => note.includes('Listener C') && note.includes('closer again')))
    assert.equal((await app.call('C', 'club')).reviews.filter(review => review.week === 2).length, 2)
    assert.match(await evaluate("document.querySelector('.note-count').textContent"), /2 reactions/)
  })

test('VIS-01 exterior dialogue and bar panels fit at 375 and 1280 px with long content',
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
    await app.call('A', 'review', {week: 2, reaction: 'The final movement stayed with me for the entire walk home. ' + 'ReflectionWithoutSpacesThatNeedsToWrapSafely'.repeat(28), track: 'A Favorite Track With A Very Long Name That Should Wrap'})
    await app.call('B', 'review', {week: 2, reaction: 'Short and warm.', track: ''})
    await app.call('C', 'review', {week: 2, reaction: 'I would play this again on Sunday morning. ' + 'AnotherLongWordWithoutBreaksForTheReviewPanel'.repeat(2), track: 'Closing Track'})

    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    await setViewport(browser, 375, 812)
    await send('Page.navigate', {url: app.origin + '/prototype.html'})
    await waitFor("Boolean(document.querySelector('#knock')) && document.querySelector('#app')?.dataset.screen === 'landing'", 'landing for phone')
    await waitFor("document.querySelector('#scene-art')?.complete", "artwork finished loading for landing for phone")
    await waitFor("document.querySelector('.dialogue-box')?.getAnimations().every(a => a.playState === 'finished')",
      'landing entrance animation finished')
    let metrics = await pageMetrics(browser)
    assert.equal(metrics.scene, 'exterior')
    assert.equal(metrics.sceneSrc, '/prototype-exterior-base.png')
    assert.equal(metrics.sceneLoaded, true)
    assert.equal(metrics.frames.length, 0, 'phone landing uses the immersive dialogue, not cards')
    assertFits(metrics, 375, '375px landing')
    const phoneLanding = await evaluate(`(()=>{
      const art = document.querySelector('#scene-art').getBoundingClientRect()
      const box = document.querySelector('.dialogue-box').getBoundingClientRect()
      return {
        art: {left: art.left, right: art.right, top: art.top, bottom: art.bottom},
        box: {left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width}
      }
    })()`)
    assert.ok(phoneLanding.art.left <= .5 && phoneLanding.art.right >= 374.5 && phoneLanding.art.top <= .5 && phoneLanding.art.bottom >= 811.5,
      'phone exterior artwork fills the whole viewport behind the dialogue')
    assert.ok(phoneLanding.box.left >= 0 && phoneLanding.box.right <= 375.5 && phoneLanding.box.bottom <= 812.5,
      'phone dialogue box stays inside the viewport')
    await capture(browser, 'landing-375')

    await evaluate("document.querySelector('#knock').click()")
    await waitFor("Boolean(document.querySelector('#has-key'))", 'entry question for phone')
    await capture(browser, 'question-375')
    metrics = await pageMetrics(browser)
    assert.equal(metrics.frames.length, 0, 'question stays in the immersive dialogue')
    assertFits(metrics, 375, '375px entry question')

    await evaluate("localStorage.setItem('clubKey','A')")
    await send('Page.navigate', {url: app.origin + '/prototype.html?club=' + campaign.id})
    await waitFor("document.querySelector('#app')?.dataset.screen === 'bar' && document.querySelector('#album-title')?.textContent.includes('UninterruptedSymphony')", 'long-titled bar for phone')
    await waitFor("document.querySelector('#scene-art')?.complete", "artwork finished loading for long-titled bar for phone")
    metrics = await pageMetrics(browser)
    assert.equal(metrics.scene, 'interior')
    assert.equal(metrics.sceneSrc, '/prototype-interior.png')
    assert.equal(metrics.sceneLoaded, true)
    assert.equal(metrics.albumTitle, longTitle)
    assert.equal(metrics.noteCount, '3 reactions')
    for (const width of [375, 1280]) {
      await setViewport(browser, width, width === 375 ? 812 : 800)
      await evaluate('scrollTo(0,0)')
      metrics = await pageMetrics(browser)
      assertFits(metrics, width, width + 'px bar')
      assert.equal(metrics.frames.length, 1, 'one record dialogue in the scene')
      const overlap = await evaluate(`(()=>{
        const art = document.querySelector('#scene-art').getBoundingClientRect()
        const box = document.querySelector('article').getBoundingClientRect()
        return Math.min(art.right,box.right)-Math.max(art.left,box.left)
      })()`)
      if (width === 1280) assert.ok(overlap <= 0, 'desktop dialogue leaves the right-side bar scene clear')
      else assert.ok(overlap > 100, 'phone dialogue sits over the lower painting')
      assert.equal(await evaluate("document.querySelector('.artist').textContent"), longArtist)
      await capture(browser, 'bar-long-' + width)
      await evaluate("document.querySelector('summary').click()")
      assert.match(await evaluate("document.querySelector('article').innerText"), /UnbrokenObservationWithoutSpacesToStressTheLayout/)
      assertFits(await pageMetrics(browser), width, 'expanded selector note')
      await evaluate("document.querySelector('#club-notes').scrollIntoView({block:'center'})")
      assert.equal(await evaluate(`['#listen','#edit-review','#club-notes'].every(s=>{
        const b = document.querySelector(s).getBoundingClientRect()
        return b.top >= 0 && b.bottom <= innerHeight
      })`), true, 'long record actions are reachable')
      await capture(browser, 'bar-long-end-' + width)
      await evaluate("document.querySelector('#club-notes').click()")
      assertFits(await pageMetrics(browser), width, width + 'px club notes')
      assert.equal(await evaluate("document.querySelectorAll('dialog[open] .note-item').length"), 3)
      await evaluate("document.querySelector('#notes').scrollTop = document.querySelector('#notes').scrollHeight")
      assert.equal(await evaluate(`['#back-to-bar','.note-item:last-child .note-track'].every(s=>{
        const el = document.querySelector(s), b = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(b.left + b.width/2, b.top + b.height/2))
      })`), true, 'last track and return action accessible together')
      await capture(browser, 'bar-notes-' + width)
      assert.ok(await evaluate("document.querySelector('#notes').scrollTop > 0"))
      await send('Input.dispatchKeyEvent', {type:'keyDown', key:'Escape', windowsVirtualKeyCode:27})
      await waitFor("document.activeElement.id === 'club-notes' && !document.querySelector('dialog[open]')", 'Escape restores focus')
      await evaluate("document.querySelector('summary').click(); document.querySelector('#bar-menu').click()")
      assertFits(await pageMetrics(browser), width, 'bar menu')
      assert.match(await evaluate("document.querySelector('#account').innerText"), /Narrow Screens And Selectors/)
      await capture(browser, 'bar-menu-' + width)
      await evaluate("document.querySelector('#close-menu').click()")
    }
    await evaluate("localStorage.removeItem('clubKey')")
    await send('Page.navigate', {url: app.origin + '/prototype.html'})
    await waitFor("Boolean(document.querySelector('#knock')) && document.querySelector('#app')?.dataset.screen === 'landing'", 'landing for desktop')
    await waitFor("document.querySelector('.dialogue-box')?.getAnimations().every(a => a.playState === 'finished')",
      'landing entrance animation finished')
    metrics = await pageMetrics(browser)
    assertFits(metrics, 1280, '1280px landing')
    assert.equal(metrics.scene, 'exterior')
    assert.equal(metrics.frames.length, 0, 'desktop landing has no overlaid cards')
    const desktopLanding = await evaluate(`(()=>{
      const box = document.querySelector('.dialogue-box').getBoundingClientRect()
      const art = document.querySelector('#scene-art').getBoundingClientRect()
      return {
        box: {left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width},
        art: {left: art.left, right: art.right, top: art.top, bottom: art.bottom},
        viewport: document.documentElement.clientWidth
      }
    })()`)
    assert.ok(desktopLanding.art.left <= .5 && desktopLanding.art.right >= desktopLanding.viewport - .5 && desktopLanding.art.top <= .5 && desktopLanding.art.bottom >= 799.5,
      'desktop exterior artwork fills the whole viewport behind the dialogue')
    assert.ok(desktopLanding.box.left >= 0 && desktopLanding.box.right <= desktopLanding.viewport, 'desktop dialogue box stays on screen')
    assert.ok(desktopLanding.box.width <= 764, 'desktop dialogue box keeps a readable game-box measure')
    assert.ok(Math.abs((desktopLanding.box.left + desktopLanding.box.right) / 2 - desktopLanding.viewport / 2) <= 2, 'desktop dialogue box is centered')
    assert.ok(desktopLanding.box.bottom <= 800.5, 'desktop dialogue box floats above the bottom edge')
    await capture(browser, 'landing-1280')
  })

test('VIS-02 immersive landing animates rain and noren, reveals choices sequentially and respects reduced motion',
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
    await send('Page.navigate', {url: app.origin + '/prototype.html'})
    await waitFor("Boolean(document.querySelector('#knock')) && [...document.querySelectorAll('.noren-piece')].every(img => img.complete) && document.querySelectorAll('.rain-drop').length === 56", 'immersive landing ready')
    await waitFor("document.querySelector('#scene-art')?.complete", "artwork finished loading for immersive landing ready")

    const motion = await evaluate(`(async()=>{
      const noren = document.querySelector('.noren-piece')
      const drop = document.querySelector('.rain-drop')
      const overlay = document.querySelector('.overlay-column')
      const box = document.querySelector('.dialogue-box')
      const norenAnimation = noren.getAnimations()[0]
      const rainAnimation = drop.getAnimations()[0]
      const running = document.getAnimations().filter(animation => animation.playState === 'running').map(animation => animation.animationName)
      const read = value => {
        const match = value.match(/matrix\\(([^)]+)\\)/)
        if (!match) return {a: 1, c: 0, e: 0}
        const values = match[1].split(',').map(Number)
        return {a: values[0], c: values[2], e: values[4]}
      }
      norenAnimation.pause()
      const norenSamples = [0, 900, 1400, 2800, 4200].map(time => {
        norenAnimation.currentTime = time + norenAnimation.effect.getTiming().delay + norenAnimation.effect.getTiming().duration
        return read(getComputedStyle(noren).transform)
      })
      norenAnimation.play()
      rainAnimation.pause()
      rainAnimation.currentTime = rainAnimation.effect.getTiming().delay + rainAnimation.effect.getTiming().duration
      const rainStart = getComputedStyle(drop).transform
      rainAnimation.currentTime += rainAnimation.effect.getTiming().duration * .35
      const rainLater = getComputedStyle(drop).transform
      rainAnimation.play()
      return {
        cards: document.querySelectorAll('.card').length,
        rainCount: document.querySelectorAll('.rain-drop').length,
        ringCount: document.querySelectorAll('.puddle-ring').length,
        norenName: norenAnimation.animationName,
        rainName: rainAnimation.animationName,
        overlayFloat: getComputedStyle(overlay).animationName,
        boxEnter: getComputedStyle(box).animationName,
        running,
        norenSamples,
        rainStart,
        rainLater,
        norenLoaded: noren.complete && noren.naturalWidth > 0,
        sceneLoaded: document.querySelector('#scene-art').complete && document.querySelector('#scene-art').naturalWidth > 0
      }
    })()`)
    assert.equal(motion.cards, 0, 'immersive landing has no cards')
    assert.equal(motion.norenLoaded, true, 'noren cloth layer loads')
    assert.equal(motion.sceneLoaded, true, 'exterior base artwork loads')
    assert.equal(motion.rainCount, 56, 'layered rain drops are present')
    assert.ok(motion.ringCount >= 3, 'puddle rings are present')
    assert.equal(motion.norenName, 'noren-wave')
    assert.equal(motion.rainName, 'rain-fall')
    assert.equal(motion.overlayFloat, 'dialogue-float')
    assert.equal(motion.boxEnter, 'dialogue-enter')
    for (const name of ['noren-wave', 'rain-fall', 'dialogue-float']) {
      assert.ok(motion.running.includes(name), name + ' is running')
    }
    assert.notEqual(motion.rainStart, motion.rainLater, 'rain moves between animation frames')
    assert.ok(motion.norenSamples.some(sample => Math.abs(sample.c) > .002), 'noren cloth visibly sways')
    assert.ok(motion.norenSamples.every(sample => Math.abs(sample.c) <= .03), 'noren skew stays gentle')
    assert.ok(motion.norenSamples.every(sample => sample.a > .99 && sample.a < 1.01), 'noren scale stays gentle')
    assert.ok(motion.norenSamples.every(sample => Math.abs(sample.e) <= 2), 'noren horizontal drift stays small')

    const leaving = await evaluate(`(()=>{
      document.querySelector('#knock').click()
      const box = document.querySelector('.dialogue-box')
      return {
        leaving: box.classList.contains('dialogue-leaving'),
        animation: getComputedStyle(box).animationName,
        nextBoxAlreadyHere: Boolean(document.querySelector('#has-key'))
      }
    })()`)
    assert.equal(leaving.leaving, true, 'old dialogue box enters its leave transition')
    assert.equal(leaving.animation, 'dialogue-leave')
    assert.equal(leaving.nextBoxAlreadyHere, false, 'next box waits for the previous box to leave')
    await waitFor("Boolean(document.querySelector('#has-key')) && Boolean(document.querySelector('#no-key'))", 'bartender choices appear')
    const choices = await evaluate(`(()=>{
      const yes = document.querySelector('#has-key')
      const no = document.querySelector('#no-key')
      const yesStyle = getComputedStyle(yes)
      const noStyle = getComputedStyle(no)
      return {
        cards: document.querySelectorAll('.card').length,
        speaker: document.querySelector('.dialogue-speaker').textContent,
        text: document.querySelector('.dialogue-text').textContent,
        yesAnimation: yesStyle.animationName,
        noAnimation: noStyle.animationName,
        yesDelay: parseFloat(yesStyle.animationDelay),
        noDelay: parseFloat(noStyle.animationDelay),
        yesTiming: yesStyle.animationTimingFunction,
        boxAnimation: yesStyle.animationDuration
      }
    })()`)
    assert.equal(choices.cards, 0)
    assert.equal(choices.speaker, 'Bartender')
    assert.match(choices.text, /Do you have a key\?/)
    assert.equal(choices.yesAnimation, 'choice-unroll')
    assert.equal(choices.noAnimation, 'choice-unroll')
    assert.ok(choices.noDelay > choices.yesDelay, 'No unfurls after Yes')
    assert.ok(choices.noDelay - choices.yesDelay >= .15, 'choices reveal one after another')
    assert.match(choices.yesTiming, /^steps\(/)
    assert.notEqual(choices.yesTiming, 'linear')
    await capture(browser, 'question-375')
    await waitFor("document.querySelector('#has-key').getBoundingClientRect().height >= 44 && document.querySelector('#no-key').getBoundingClientRect().height >= 44", 'sequential choices fully revealed')
    assert.ok(await evaluate("document.querySelector('#has-key').getBoundingClientRect().height >= 44"))
    assert.ok(await evaluate("document.querySelector('#no-key').getBoundingClientRect().height >= 44"))

    await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]})
    await send('Page.reload')
    await waitFor("Boolean(document.querySelector('#knock')) && [...document.querySelectorAll('.noren-piece')].every(img => img.complete)", 'reduced-motion landing')
    const reduced = await evaluate(`(()=>{
      const noren = document.querySelector('.noren-piece')
      const drop = document.querySelector('.rain-drop')
      const box = document.querySelector('.dialogue-box')
      return {
        norenAnimations: noren.getAnimations().length,
        norenAnimation: getComputedStyle(noren).animationName,
        norenTransform: getComputedStyle(noren).transform,
        rainDisplay: getComputedStyle(drop).display,
        overlayAnimation: getComputedStyle(document.querySelector('.overlay-column')).animationName,
        boxAnimation: getComputedStyle(box).animationName
      }
    })()`)
    assert.equal(reduced.norenAnimations, 0, 'reduced motion stops the noren animation')
    assert.equal(reduced.norenAnimation, 'none')
    assert.equal(reduced.norenTransform, 'none')
    assert.equal(reduced.rainDisplay, 'none', 'animated rain overlay is hidden under reduced motion')
    assert.equal(reduced.overlayAnimation, 'none')
    assert.equal(reduced.boxAnimation, 'none')
    await evaluate("document.querySelector('#knock').click()")
    await waitFor("Boolean(document.querySelector('#has-key')) && Boolean(document.querySelector('#no-key'))", 'reduced-motion choices')
    assert.ok(await evaluate("document.querySelector('#has-key').getBoundingClientRect().height >= 44"))
    assert.ok(await evaluate("document.querySelector('#no-key').getBoundingClientRect().height >= 44"))
    assert.equal(await evaluate("getComputedStyle(document.querySelector('#has-key')).animationName"), 'none')
    await send('Emulation.setEmulatedMedia', {features: []})
  })

// Sample the approved 1024 × 1536 painting in rendered coordinates. A fitting
// image alone cannot tell us whether a toolbar or a save notice covers it.
async function assertRoom(browser, width, reaction) {
  const scene = await browser.evaluate(`(()=>{
    const img = document.querySelector('#scene-art')
    const r = img.getBoundingClientRect()
    const clear = (x,y) => document.elementFromPoint(r.left + r.width*x/1024, r.top + r.height*y/1536) === img
    const visible = selector => {
      const el = document.querySelector(selector)
      if (!el) return false
      const b = el.getBoundingClientRect()
      return b.top >= 0 && b.bottom <= innerHeight && b.width > 0 && b.height > 0
        && el.contains(document.elementFromPoint(b.left+b.width/2, b.top+b.height/2))
    }
    const actions = ['#listen', '${reaction}', '#club-notes'].filter(selector => document.querySelector(selector))
    return {
      ratio:r.width/r.height,
      face:[650,735,810].every(x => [430,520,605].every(y => clear(x,y))),
      counter:[520,640,760,880].every(x => [1040,1100,1150].every(y => clear(x,y))),
      hidden:['#album-title','.artist','.selector-line','.theme','#album-cover', ...actions].filter(s => !visible(s)),
      sleeve:document.querySelector('#album-cover').getBoundingClientRect().width,
      targets:actions.every(s => document.querySelector(s)?.getBoundingClientRect().height >= 44),
      scroll:scrollY
    }
  })()`)
  assert.equal(scene.face, true, width + ' bartender face unobstructed')
  assert.equal(scene.counter, true, width + ' reflected light visible across the counter')
  assert.ok(Math.abs(scene.ratio - 2/3) < .001, 'painting retains original proportions')
  assert.equal(scene.scroll, 0)
  assert.ok(scene.sleeve >= 108)
  assert.deepEqual(scene.hidden, [], 'record and actions visible together')
  assert.ok(scene.targets, 'actions have 44 px touch targets')
  assertFits(await pageMetrics(browser), width, 'resting bar')
}

test('VIS-03 the room, record and notes stay usable before and after saving at both widths',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    t.after(() => app.close())
    const browser = await launchChrome()
    t.after(() => browser.close())
    const {send, evaluate, waitFor} = browser
    const club = await app.call('A', 'campaigns', {
      name: 'Night Owls', start: '2027-01-04', weeks: 1, members: [1,2]
    })
    app.setCampaign(club.id)
    await app.call('A', 'theme', {week: 1, theme: 'After dark'})
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    const open = async key => {
      const {identifier} = await send('Page.addScriptToEvaluateOnNewDocument', {source: `localStorage.setItem('clubKey','${key}')`})
      await send('Page.navigate', {url: app.origin + '/prototype.html?club=' + club.id})
      await waitFor("document.querySelector('.greeting')?.textContent.includes('Listener " + key + "') && document.querySelector('#scene-art')?.naturalWidth", 'listener at bar')
      await send('Page.removeScriptToEvaluateOnNewDocument', {identifier})
    }
    await setViewport(browser, 375, 812)
    await open('B')
    for (const width of [375,1280]) {
      await setViewport(browser, width, width === 375 ? 812 : 800)
      assert.equal(await evaluate("Boolean(document.querySelector('#add-album,#write-review,#listen'))"), false)
      assert.match(await evaluate("document.querySelector('main').innerText"), /Listener A.*(pick|choose)/i)
      assert.match(await evaluate("document.querySelector('main').innerText"), /After dark/)
      assertFits(await pageMetrics(browser), width, 'waiting listener')
      await capture(browser, 'bar-waiting-' + width)
    }
    await app.call('A', 'pick', {week: 1, title:'Blue Hour', artist:'The Kiso Trio'})
    await open('C')
    assert.equal(await evaluate("Boolean(document.querySelector('#listen'))"), false, 'no link means no Listen')
    assert.equal(await evaluate("document.querySelector('#album-cover').getAttribute('src')"), '/club.jpg')
    await evaluate("document.querySelector('#club-notes').click()")
    assert.match(await evaluate("document.querySelector('dialog[open]').innerText"), /No reactions yet/)
    await app.call('A', 'pick', {week: 1, title:'Blue Hour', artist:'The Kiso Trio', note:'For the blue side of evening.', link:'https://example.org/blue-hour'})
    for (const [width, key] of [[375,'B'],[1280,'C']]) {
      await setViewport(browser, width, width === 375 ? 812 : 800)
      await open(key)
      await waitFor("document.querySelector('#write-review')", 'record ready')
      await assertRoom(browser, width, '#write-review')
      await evaluate("document.querySelector('#write-review').click()")
      await evaluate("document.querySelector('#reaction-field').value='Warm brass.'; document.querySelector('#card-form').requestSubmit()")
      await waitFor("!document.querySelector('#form-card').open && document.querySelector('#edit-review')", 'reaction saved')
      await assertRoom(browser, width, '#edit-review')
      assert.match(await evaluate("document.querySelector('#club-notes').innerText"), key === 'B' ? /1 reaction/i : /2 reactions/i)
      await evaluate("document.querySelector('#club-notes').click()")
      assert.match(await evaluate("document.querySelector('dialog[open]').innerText"), /Warm brass/)
      await evaluate("document.querySelector('#back-to-bar').click()")
      assert.equal(await evaluate("document.activeElement.id"), 'club-notes')
      await evaluate("document.querySelector('#bar-menu').click()")
      assert.equal(await evaluate("document.querySelector('dialog[open] #full-controls').getAttribute('href')"), '/?view=simple&club=' + club.id + '&week=1')
      await evaluate("document.querySelector('#club-select').value='1'; document.querySelector('#club-select').dispatchEvent(new Event('change'))")
      await waitFor("location.search === '?club=1' && document.querySelector('#album-title')?.textContent.includes('No record')", 'switched club')
      assert.equal(await evaluate("Boolean(document.querySelector('#listen,#edit-review,.note-item'))"), false)
    }
  })
