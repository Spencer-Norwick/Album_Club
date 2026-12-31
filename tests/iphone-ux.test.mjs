import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

const screenshotDir = process.env.IPHONE_UX_SCREENSHOT_DIR

async function setViewport(browser, width, height = width === 1280 ? 800 : 812) {
  if (width <= 820) await browser.resize(width, height, 1, width, height)
  else await browser.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false, screenWidth: width, screenHeight: height
  })
}

async function capture(browser, name) {
  if (!screenshotDir) return
  await new Promise(resolve => setTimeout(resolve, 160))
  mkdirSync(screenshotDir, {recursive: true})
  const shot = await browser.send('Page.captureScreenshot', {format: 'png'})
  writeFileSync(join(screenshotDir, name + '.png'), Buffer.from(shot.data, 'base64'))
}

async function browserFixture(t) {
  const app = await startAlbumClub()
  const browser = await launchChrome()
  t.after(async () => {
    await browser.close()
    await app.close()
  })
  const {send} = browser
  await send('Page.enable')
  await send('Network.enable')
  await send('Network.setCacheDisabled', {cacheDisabled: true})
  return {app, browser, send, evaluate: browser.evaluate, waitFor: browser.waitFor}
}

async function signIn(browser, app, key, path) {
  const {identifier} = await browser.send('Page.addScriptToEvaluateOnNewDocument', {
    source: 'localStorage.setItem("clubKey",' + JSON.stringify(key) + ')'
  })
  await browser.send('Page.navigate', {url: app.origin + path})
  await browser.send('Page.removeScriptToEvaluateOnNewDocument', {identifier})
}

function mondayStart({weeksBack = 0, upcoming = false} = {}) {
  const today = new Date()
  const offset = (today.getUTCDay() + 6) % 7
  const days = upcoming ? 7 - offset || 7 : -offset - weeksBack * 7
  return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + days))
    .toISOString().slice(0, 10)
}

test('VIS-21 selected week and club survive view switches, saves and reloads at 375, 414 and 1280 px',
  {skip: skipWithoutChrome}, async t => {
    const {app, browser, send, evaluate, waitFor} = await browserFixture(t)
    const campaign = await app.call('A', 'campaigns', {
      name: 'Fictional Winter Listening Room',
      start: mondayStart({upcoming: true}),
      weeks: 6,
      members: [1, 2]
    })
    app.setCampaign(campaign.id)
    await app.call('A', 'pick', {week: 1, title: 'Paper Moons', artist: 'The Quiet Tides'})
    await app.call('A', 'pick', {week: 2, title: 'Heavy Metal Morning', artist: 'Cameron Vale'})
    await app.call('A', 'pick', {week: 3, title: 'Lantern Static', artist: 'The Dusk Ensemble'})

    const loader = async () => (await send('Page.getFrameTree')).frameTree.frame.loaderId
    async function switchView(selector) {
      const before = await loader()
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`)
      for (let attempt = 0; attempt < 100; attempt++) {
        if (await loader() !== before) return
        await browser.wait()
      }
      assert.fail(selector + ' did not load a new view')
    }

    for (const width of [375, 414, 1280]) {
      await setViewport(browser, width)
      await signIn(browser, app, 'A', `/simple?club=${campaign.id}&week=2`)
      await waitFor("document.querySelector('.info h2')?.textContent==='Heavy Metal Morning' && document.querySelector('.week-navigation-current')?.textContent.includes('Week 02')", 'Simple selected Week 2')

      await evaluate("document.querySelector('#review').click()")
      await waitFor("document.querySelector('dialog[open] [name=reaction]')", 'reaction editor')
      await evaluate(`(() => {
        document.querySelector('[name=reaction]').value='A fictional note saved on the selected week.'
        document.querySelector('dialog[open] form').requestSubmit()
      })()`)
      await waitFor("!document.querySelector('dialog[open]') && document.querySelector('aside p')?.textContent==='A fictional note saved on the selected week.'", 'saved Simple reaction')
      assert.match(await evaluate('location.search'), new RegExp('(?:^|[?&])club=' + campaign.id + '(?:&|$)'))
      assert.match(await evaluate('location.search'), /(?:^|[?&])week=2(?:&|$)/)
      assert.equal(await evaluate("document.querySelector('#switch').value"), String(campaign.id))

      await switchView('#switch-bar')
      await waitFor("document.querySelector('#app')?.dataset.screen==='bar' && document.querySelector('#album-title')?.textContent==='Heavy Metal Morning'", 'Bar keeps selected week')
      assert.equal(await evaluate("document.querySelector('article.bar-frame').dataset.week"), '2')
      assert.equal(await evaluate("new URL(location.href).searchParams.get('club')"), String(campaign.id))
      assert.equal(await evaluate("new URL(location.href).searchParams.get('week')"), '2')

      await evaluate("document.querySelector('#edit-review').click()")
      await waitFor("document.querySelector('#form-card')?.open && document.querySelector('#reaction-field')?.value==='A fictional note saved on the selected week.'", 'Bar edit on selected week')
      await evaluate(`(() => {
        document.querySelector('#reaction-field').value='A fictional Bar edit keeps the selected week.'
        document.querySelector('#card-form').requestSubmit()
      })()`)
      await waitFor("!document.querySelector('#form-card')?.open && document.querySelector('.note-text')?.textContent==='A fictional Bar edit keeps the selected week.'", 'saved Bar edit')
      assert.equal(await evaluate("document.querySelector('article.bar-frame').dataset.week"), '2')
      assert.equal(await evaluate("new URL(location.href).searchParams.get('week')"), '2')

      await send('Page.reload')
      await waitFor("document.querySelector('#app')?.dataset.screen==='bar' && document.querySelector('#album-title')?.textContent==='Heavy Metal Morning' && document.querySelector('article.bar-frame')?.dataset.week==='2'", 'reloaded Bar selected week')
      await capture(browser, 'selected-week-bar-' + width)

      await switchView('#switch-simple')
      await waitFor("document.querySelector('.info h2')?.textContent==='Heavy Metal Morning' && document.querySelector('.week-navigation-current')?.textContent.includes('Week 02')", 'Simple keeps selected week from Bar')
      assert.equal(await evaluate('location.pathname'), '/simple')
      assert.equal(await evaluate("new URL(location.href).searchParams.get('club')"), String(campaign.id))
      assert.equal(await evaluate("new URL(location.href).searchParams.get('week')"), '2')
      await send('Page.reload')
      await waitFor("document.querySelector('.info h2')?.textContent==='Heavy Metal Morning' && document.querySelector('.week-navigation-current')?.textContent.includes('Week 02')", 'reloaded Simple selected week')
      await capture(browser, 'selected-week-simple-' + width)

      await evaluate("document.querySelector('#week-next').click()")
      await waitFor("document.querySelector('.info h2')?.textContent==='Lantern Static' && document.querySelector('.week-navigation-current')?.textContent.includes('Week 03') && document.activeElement?.id==='week-next'", 'Simple top Next control')
      assert.equal(await evaluate("new URL(location.href).searchParams.get('week')"), '3')
      await send('Page.reload')
      await waitFor("document.querySelector('.info h2')?.textContent==='Lantern Static' && document.querySelector('.week-navigation-current')?.textContent.includes('Week 03')", 'Simple top navigation survives reload')
      await evaluate("document.querySelector('#week-previous').click()")
      await waitFor("document.querySelector('.info h2')?.textContent==='Heavy Metal Morning' && document.querySelector('.week-navigation-current')?.textContent.includes('Week 02') && document.activeElement?.id==='week-previous'", 'Simple top Previous control')

      await evaluate("document.querySelector('#archive').click()")
      await waitFor("document.querySelectorAll('.entry').length===6", 'Simple archive entries')
      await evaluate("[...document.querySelectorAll('.entry')].find(button=>button.textContent.includes('Paper Moons')).click()")
      await waitFor("document.querySelector('.info h2')?.textContent==='Paper Moons' && document.querySelector('.week-navigation-current')?.textContent.includes('Week 01')", 'Simple archive selection')
      assert.equal(await evaluate("new URL(location.href).searchParams.get('week')"), '1')
      await send('Page.reload')
      await waitFor("document.querySelector('.info h2')?.textContent==='Paper Moons' && document.querySelector('.week-navigation-current')?.textContent.includes('Week 01')", 'reloaded Simple archive selection')
      await switchView('#switch-bar')
      await waitFor("document.querySelector('#app')?.dataset.screen==='bar' && document.querySelector('#album-title')?.textContent==='Paper Moons' && document.querySelector('article.bar-frame')?.dataset.week==='1'", 'Bar keeps Simple archive week')
      assert.equal(await evaluate("new URL(location.href).searchParams.get('club')"), String(campaign.id))
      assert.equal(await evaluate("new URL(location.href).searchParams.get('week')"), '1')
    }
  })

test('VIS-21 top-of-card Previous and Next controls work in Bar and Simple across empty, upcoming and gapped weeks',
  {skip: skipWithoutChrome}, async t => {
    const {app, browser, send, evaluate, waitFor} = await browserFixture(t)
    const directory = (await app.call('A', 'campaigns')).directory
    const listenerC = directory.find(person => person.name === 'Listener C').id
    const gapped = await app.call('A', 'campaigns', {
      name: 'Fictional Gapped Bar',
      start: mondayStart({upcoming: true}),
      weeks: 8,
      members: [1, 2]
    })
    app.setCampaign(gapped.id)
    await app.call('A', 'membership', {listener: listenerC, action: 'remove', week: 2, history: 'joined'})
    await app.call('A', 'membership', {listener: listenerC, action: 'add', week: 4, history: 'joined'})
    await app.call('A', 'pick', {week: 1, title: 'First Visible', artist: 'The Opening Ensemble'})
    await app.call('A', 'pick', {week: 3, title: 'Hidden Bloom', artist: 'Secret Artist'})
    await app.call('A', 'pick', {week: 4, title: 'Second Visible', artist: 'The Middle Ensemble'})
    await app.call('A', 'pick', {week: 8, title: 'Final Visible', artist: 'The Closing Ensemble'})

    const draft = await app.call('A', 'campaigns', {
      name: 'Fictional Draft Window',
      start: mondayStart({upcoming: true}),
      weeks: 4,
      members: [1]
    })

    for (const width of [375, 414, 1280]) {
      await setViewport(browser, width)
      await signIn(browser, app, 'C', `/?club=${gapped.id}&week=1`)
      await waitFor("document.querySelector('#app')?.dataset.screen==='bar' && document.querySelector('#album-title')?.textContent==='First Visible'", 'first visible week')
      const navLayout = view => evaluate(`(() => {
        const card = document.querySelector(${JSON.stringify(view === 'bar' ? 'main article.bar-frame' : 'main article.sleeve')})
        const nav = card.querySelector(':scope > .week-navigation')
        const previous = nav.querySelector('#week-previous')
        const next = nav.querySelector('#week-next')
        const directionStyle = getComputedStyle(previous.querySelector('.week-navigation-direction'))
        const box = element => {
          const rect = element.getBoundingClientRect()
          return {left:rect.left, right:rect.right, top:rect.top, bottom:rect.bottom, width:rect.width, height:rect.height}
        }
        const art = card.querySelector(${JSON.stringify(view === 'bar' ? '#album-cover, #album-title' : '.print')})
        return {
          first: card.firstElementChild === nav,
          nav: box(nav),
          card: box(card),
          previous: box(previous),
          next: box(next),
          artTop: art ? box(art).top : null,
          current: nav.querySelector('.week-navigation-current')?.textContent.replace(/\\s+/g, ' ').trim(),
          arrows: nav.querySelectorAll('[aria-hidden="true"]').length,
          oldArrows: card.querySelectorAll('.previous-arrow').length,
          directionWhiteSpace: directionStyle.whiteSpace,
          directionOverflowWrap: directionStyle.overflowWrap,
          previousDialogParts: card.querySelectorAll('#previous-pick, #previous-record, .previous-pick-dialog').length,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
        }
      })()`)
      const assertTopNavigation = async (view, label) => {
        const layout = await navLayout(view)
        assert.equal(layout.first, true, label + ' navigation is the first card content')
        assert.ok(layout.nav.top >= layout.card.top - 0.5 && layout.nav.top - layout.card.top <= 56, label + ' navigation sits at the top of the card')
        assert.ok(layout.nav.bottom <= layout.artTop + 0.5, label + ' navigation stays above the artwork')
        assert.ok(layout.previous.height >= 44 && layout.next.height >= 44, label + ' week controls meet the touch target')
        assert.ok(Math.abs(layout.previous.top - layout.next.top) <= .75 && Math.abs(layout.previous.height - layout.next.height) <= .75, label + ' Previous and Next form one matched row')
        assert.ok(layout.previous.left >= layout.nav.left - .5 && layout.next.right <= layout.nav.right + .5, label + ' controls stay inside the row')
        assert.ok(layout.nav.top >= 0 && layout.nav.bottom <= 812, label + ' navigation is visible at rest')
        assert.equal(layout.arrows, 2, label + ' row contains only the Previous and Next chevrons')
        assert.equal(layout.oldArrows, 0, label + ' older duplicate arrows are removed')
        assert.equal(layout.directionWhiteSpace, 'normal', label + ' direction labels can wrap under enlarged text')
        assert.equal(layout.directionOverflowWrap, 'anywhere', label + ' long labels stay inside their control')
        assert.ok(layout.overflow <= 1, label + ' has no horizontal overflow')
        return layout
      }
      let layout = await assertTopNavigation('bar', 'Bar ' + width + 'px')
      assert.match(layout.current, /Week 01/)
      assert.equal(await evaluate("document.querySelector('#week-previous').disabled"), true)
      assert.equal(await evaluate("document.querySelector('#week-previous').getAttribute('aria-label')"), 'No earlier accessible week')
      assert.equal(await evaluate("document.querySelector('#week-next').dataset.weekTarget"), '2')

      await evaluate("document.querySelector('#week-next').click()")
      await waitFor("document.querySelector('article.bar-frame')?.dataset.week==='2' && document.querySelector('#album-title')?.textContent==='No record on the turntable yet'", 'empty upcoming week 2')
      await waitFor("document.activeElement?.id==='week-next'", 'focus stays on next week')
      assert.equal(await evaluate("new URL(location.href).searchParams.get('week')"), '2')
      assert.equal(await evaluate("document.querySelector('#week-next').dataset.weekTarget"), '4')
      assert.equal(await evaluate("document.querySelector('#week-previous').dataset.weekTarget"), '1')
      assert.equal(await evaluate("document.querySelector('#app').innerText.includes('Hidden Bloom') || document.querySelector('#app').innerText.includes('Secret Artist')"), false, 'hidden week text is never rendered')
      assert.equal(await evaluate("Boolean(document.querySelector('#previous-pick, #previous-record, .previous-pick-dialog'))"), false, 'empty weeks use only the matched top Previous control')
      layout = await assertTopNavigation('bar', 'Bar empty ' + width + 'px')
      assert.equal(layout.previousDialogParts, 0)

      await evaluate("document.querySelector('#week-next').click()")
      await waitFor("document.querySelector('article.bar-frame')?.dataset.week==='4' && document.querySelector('#album-title')?.textContent==='Second Visible'", 'visible week after gap')
      await waitFor("document.activeElement?.id==='week-next'", 'focus advances after gap')
      assert.equal(await evaluate("document.querySelector('#week-next').dataset.weekTarget"), '5')
      assert.equal(await evaluate("document.querySelector('#week-previous').dataset.weekTarget"), '2')
      assert.equal(await evaluate("new URL(location.href).searchParams.get('week')"), '4')

      await evaluate("document.querySelector('#week-next').click()")
      await waitFor("document.querySelector('article.bar-frame')?.dataset.week==='5' && document.querySelector('#album-title')?.textContent==='No record on the turntable yet'", 'empty upcoming week 5')
      await waitFor("document.activeElement?.id==='week-next' && !document.querySelector('#previous-pick, #previous-record')", 'week 5 with earlier pick reachable through top navigation')

      await evaluate("document.querySelector('#week-previous').click()")
      await waitFor("document.querySelector('article.bar-frame')?.dataset.week==='4' && document.querySelector('#album-title')?.textContent==='Second Visible' && document.activeElement?.id==='week-previous'", 'previous week navigation and focus')
      for (const target of [5, 6, 7, 8]) {
        await evaluate("document.querySelector('#week-next').click()")
        await waitFor(`document.querySelector('article.bar-frame')?.dataset.week==='${target}'`, 'upcoming week ' + target)
      }
      await waitFor("document.activeElement?.id==='album-title'", 'focus settles on heading at final week')
      assert.equal(await evaluate("document.querySelector('#week-next').disabled"), true)
      assert.equal(await evaluate("document.querySelector('#week-next').getAttribute('aria-label')"), 'No later accessible week')
      assert.equal(await evaluate("document.querySelector('#week-previous').dataset.weekTarget"), '7')
      assert.equal(await evaluate("new URL(location.href).searchParams.get('week')"), '8')
      assert.equal(await evaluate("document.querySelector('#app').innerText.includes('Hidden Bloom') || document.querySelector('#app').innerText.includes('Secret Artist')"), false, 'hidden week never leaks while browsing')
      await capture(browser, 'week-navigation-bar-' + width)
      await evaluate("document.querySelector('#week-previous').click()")
      await waitFor("document.querySelector('article.bar-frame')?.dataset.week==='7' && document.activeElement?.id==='week-previous'", 'previous focus at final boundary')

      await signIn(browser, app, 'A', `/?club=${draft.id}&week=1`)
      await waitFor("document.querySelector('#app')?.dataset.screen==='bar' && Boolean(document.querySelector('#add-album'))", 'draft window')
      await evaluate("document.querySelector('#add-album').click()")
      await waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#album-title-field'))", 'open album draft')
      await evaluate("document.querySelector('#album-title-field').value='Unsaved Fictional Draft'; document.querySelector('#week-next').click()")
      await waitFor("Boolean(document.querySelector('#form-card')?.open)", 'draft dialog remains open')
      assert.equal(await evaluate("document.querySelector('#album-title-field').value"), 'Unsaved Fictional Draft')
      assert.equal(await evaluate("document.querySelector('article.bar-frame').dataset.week"), '1')
      assert.equal(await evaluate("new URL(location.href).searchParams.get('week')"), '1')
      await evaluate("document.querySelector('#form-cancel').click()")
      await waitFor("!document.querySelector('#form-card')?.open", 'close preserved draft')

      await signIn(browser, app, 'C', `/simple?club=${gapped.id}&week=1`)
      await waitFor("document.querySelector('.info h2')?.textContent==='First Visible' && document.querySelector('.week-navigation-current')?.textContent.includes('Week 01')", 'Simple first visible week')
      await assertTopNavigation('simple', 'Simple ' + width + 'px')
      assert.equal(await evaluate("document.querySelector('#week-previous').disabled"), true)
      assert.equal(await evaluate("document.querySelector('#week-next').dataset.weekTarget"), '2')
      await evaluate("document.querySelector('#week-next').click()")
      await waitFor("document.querySelector('.info h2')?.textContent==='Your next listen' && document.querySelector('.week-navigation-current')?.textContent.includes('Week 02') && document.activeElement?.id==='week-next'", 'Simple empty upcoming week')
      await assertTopNavigation('simple', 'Simple empty ' + width + 'px')
      assert.equal(await evaluate("new URL(location.href).searchParams.get('week')"), '2')
      assert.equal(await evaluate("document.querySelector('#app')?.innerText.includes('Hidden Bloom') || document.body.innerText.includes('Secret Artist')"), false, 'Simple never renders hidden week text')
      for (const target of [4, 5, 6, 7, 8]) {
        await evaluate("document.querySelector('#week-next').click()")
        await waitFor(`new URL(location.href).searchParams.get('week')==='${target}'`, 'Simple upcoming week ' + target)
      }
      await waitFor("document.activeElement?.id==='album-title'", 'Simple focus settles on heading at final week')
      assert.equal(await evaluate("document.querySelector('#week-next').disabled"), true)
      assert.equal(await evaluate("document.querySelector('#week-next').getAttribute('aria-label')"), 'No later accessible week')
      await capture(browser, 'week-navigation-simple-' + width)
      assert.equal(await evaluate("document.body.innerText.includes('Hidden Bloom') || document.body.innerText.includes('Secret Artist')"), false, 'Simple hidden week stays unavailable')

      await signIn(browser, app, 'A', `/simple?club=${draft.id}&week=1`)
      await waitFor("document.querySelector('.sleeve') && Boolean(document.querySelector('#pick'))", 'Simple draft window')
      await evaluate("document.querySelector('#pick').click()")
      await waitFor("document.querySelector('dialog[open] [name=title]')", 'open Simple album draft')
      await evaluate("document.querySelector('[name=title]').value='Unsaved Simple Draft'; document.querySelector('#week-next').click()")
      await waitFor("Boolean(document.querySelector('dialog[open] [name=title]'))", 'Simple draft dialog remains open')
      assert.equal(await evaluate("document.querySelector('[name=title]').value"), 'Unsaved Simple Draft')
      assert.equal(await evaluate("document.querySelector('.week-navigation-current').textContent.includes('Week 01')"), true)
      assert.equal(await evaluate("new URL(location.href).searchParams.get('week')"), '1')
      await evaluate("document.querySelector('#cancel').click()")
      await waitFor("!document.querySelector('dialog[open]')", 'close preserved Simple draft')
    }
  })

test('ART-03 tilted album artwork keeps square corners and automatic image rendering at 375, 414 and 1280 px',
  {skip: skipWithoutChrome}, async t => {
    const {app, browser, evaluate, waitFor} = await browserFixture(t)
    const campaign = await app.call('A', 'campaigns', {
      name: 'Fictional Artwork Study',
      start: mondayStart({weeksBack: 1}),
      weeks: 4,
      members: [1]
    })
    app.setCampaign(campaign.id)
    await app.call('A', 'pick', {week: 1, title: 'Earlier Cover', artist: 'The First Ensemble'})
    await app.call('A', 'pick', {week: 2, title: 'Current Cover', artist: 'The Second Ensemble'})

    for (const width of [375, 414, 1280]) {
      await setViewport(browser, width)
      await signIn(browser, app, 'A', `/simple?club=${campaign.id}&week=2`)
      await waitFor("document.querySelector('.print img') && document.querySelector('#last img')", 'Simple artwork')
      const simple = await evaluate(`(() => {
        document.documentElement.style.imageRendering = 'pixelated'
        const print = document.querySelector('.print')
        const art = print.querySelector('img')
        const last = document.querySelector('#last img')
        const style = getComputedStyle(art), lastStyle = getComputedStyle(last)
        const angle = element => {
          const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform)
          return Math.atan2(matrix.b, matrix.a) * 180 / Math.PI
        }
        return {
          artRendering: style.imageRendering,
          lastRendering: lastStyle.imageRendering,
          artRadius: style.borderRadius,
          lastRadius: lastStyle.borderRadius,
          artFit: style.objectFit,
          printAngle: angle(print),
          lastAngle: angle(last),
          artBackface: style.backfaceVisibility,
          lastBackface: lastStyle.backfaceVisibility
        }
      })()`)
      assert.equal(simple.artRendering, 'auto', width + 'px main art resists inherited pixel rendering')
      assert.equal(simple.lastRendering, 'auto', width + 'px previous-week art resists inherited pixel rendering')
      assert.equal(simple.artRadius, '0px', width + 'px main art keeps square corners')
      assert.equal(simple.lastRadius, '0px', width + 'px previous-week art keeps square corners')
      assert.equal(simple.artFit, 'cover')
      assert.ok(Math.abs(simple.printAngle + 3) < .1, width + 'px main artwork keeps its tilt')
      assert.ok(Math.abs(simple.lastAngle - 4) < .1, width + 'px previous-week artwork keeps its tilt')
      assert.equal(simple.artBackface, 'hidden', width + 'px main art uses its smoothing layer')
      assert.equal(simple.lastBackface, 'hidden', width + 'px previous-week art uses its smoothing layer')
      await capture(browser, 'artwork-simple-' + width)

      await signIn(browser, app, 'A', `/?club=${campaign.id}&week=2`)
      await waitFor("document.querySelector('#app')?.dataset.screen==='bar' && document.querySelector('#album-title')?.textContent==='Current Cover' && Boolean(document.querySelector('#week-previous'))", 'Bar artwork')
      const bar = await evaluate(`(() => {
        document.documentElement.style.imageRendering = 'pixelated'
        const cover = document.querySelector('#album-cover')
        const style = getComputedStyle(cover)
        return {
          coverRendering: style.imageRendering,
          coverRadius: style.borderRadius,
          coverBackface: style.backfaceVisibility,
          duplicatePrevious: Boolean(document.querySelector('#previous-pick, #previous-record, #previous-cover'))
        }
      })()`)
      assert.equal(bar.coverRendering, 'auto', width + 'px Bar main cover is not pixelated')
      assert.equal(bar.coverRadius, '0px')
      assert.equal(bar.coverBackface, 'hidden')
      assert.equal(bar.duplicatePrevious, false, width + 'px Bar uses top Previous instead of a duplicate previous-cover dialog')
      await evaluate("document.querySelector('#week-previous').click()")
      await waitFor("document.querySelector('#album-title')?.textContent==='Earlier Cover' && document.querySelector('#album-cover')?.naturalWidth===800", 'Bar earlier cover through top Previous')
      const earlierBar = await evaluate(`(() => {
        const style = getComputedStyle(document.querySelector('#album-cover'))
        return {rendering:style.imageRendering, radius:style.borderRadius, backface:style.backfaceVisibility}
      })()`)
      assert.equal(earlierBar.rendering, 'auto', width + 'px Bar earlier cover is not pixelated')
      assert.equal(earlierBar.radius, '0px')
      assert.equal(earlierBar.backface, 'hidden')
      await capture(browser, 'artwork-bar-' + width)
    }
  })

test('UX-04 provider icons stay accessible in the album art block for every state in both views at 375, 414 and 1280 px',
  {skip: skipWithoutChrome}, async t => {
    const {app, browser, send, evaluate, waitFor} = await browserFixture(t)
    const campaign = await app.call('A', 'campaigns', {
      name: 'Fictional Streaming Icon Lab',
      start: mondayStart({upcoming: true}),
      weeks: 4,
      members: [1]
    })
    app.setCampaign(campaign.id)
    const spotify = 'https://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv'
    const apple = 'https://music.apple.com/us/album/quiet-fields/555000111'
    const weeks = [
      {week: 1, title: 'Both Missing', artist: 'Fictional Four', spotify: '', apple: ''},
      {week: 2, title: 'Spotify Only', artist: 'Fictional Four', spotify, apple: ''},
      {week: 3, title: 'Apple Only', artist: 'Fictional Four', spotify: '', apple},
      {week: 4, title: 'Both Linked', artist: 'Fictional Four', spotify, apple}
    ]
    for (const scenario of weeks) {
      await app.call('A', 'pick', {
        week: scenario.week,
        title: scenario.title,
        artist: scenario.artist,
        manualSpotify: scenario.spotify,
        manualAppleMusic: scenario.apple
      })
    }

    for (const width of [375, 414, 1280]) {
      await setViewport(browser, width)
      await browser.send('Page.addScriptToEvaluateOnNewDocument', {source: "localStorage.setItem('clubKey','A')"})
      for (const scenario of weeks) {
        for (const view of ['simple', 'bar']) {
          const path = (view === 'bar' ? '/?' : '/simple?') + 'club=' + campaign.id + '&week=' + scenario.week
          await send('Page.navigate', {url: app.origin + path})
          const titleReady = view === 'bar'
            ? `document.querySelector('#album-title')?.textContent===${JSON.stringify(scenario.title)}`
            : `document.querySelector('.sleeve h2')?.textContent===${JSON.stringify(scenario.title)}`
          await waitFor(`${titleReady} && document.querySelectorAll('.album-art-block .album-service[data-streaming-provider]').length===2 && [...document.querySelectorAll('.album-art-block .album-service-icon')].every(image => image.complete && image.naturalWidth > 0)`, view + ' week ' + scenario.week + ' icon layout')
          const layout = await evaluate(`(() => {
            const art = document.querySelector('.album-art-block')
            const wrap = art.querySelector('.album-service-wrap')
            const wrapRect = wrap.getBoundingClientRect()
            const artRect = art.getBoundingClientRect()
            const icons = [...wrap.querySelectorAll('.album-service[data-streaming-provider]')].map(icon => {
              const rect = icon.getBoundingClientRect()
              const image = icon.querySelector('.album-service-icon')
              return {
                provider: icon.dataset.streamingProvider,
                tag: icon.tagName,
                state: icon.dataset.state,
                href: icon.getAttribute('href'),
                target: icon.getAttribute('target'),
                rel: icon.getAttribute('rel'),
                label: icon.getAttribute('aria-label'),
                title: icon.getAttribute('title'),
                mark: icon.querySelector('.album-service-mark')?.textContent || '',
                filter: image ? getComputedStyle(image).filter : '',
                opacity: image ? Number(getComputedStyle(image).opacity) : 0,
                imageWidth: image?.naturalWidth || 0,
                width: rect.width,
                height: rect.height,
                left: rect.left,
                right: rect.right,
                top: rect.top,
                bottom: rect.bottom
              }
            })
            return {
              icons,
              art: {left:artRect.left, right:artRect.right, top:artRect.top, bottom:artRect.bottom},
              wrap: {left:wrapRect.left, right:wrapRect.right, top:wrapRect.top, bottom:wrapRect.bottom, width:wrapRect.width, height:wrapRect.height},
              largePanels: document.querySelectorAll('main .release-extras .streaming-links, main .release-extras .streaming-provider-status').length,
              wrapOverflow: wrap.scrollWidth - wrap.clientWidth,
              documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
            }
          })()`)
          const label = view + ' ' + width + 'px ' + scenario.title
          assert.equal(layout.icons.length, 2, label + ' shows both provider icons')
          assert.deepEqual(layout.icons.map(icon => icon.provider), ['spotify', 'appleMusic'], label + ' keeps provider order')
          assert.equal(layout.largePanels, 0, label + ' has no legacy streaming status section')
          assert.ok(layout.wrap.left >= layout.art.left - 1 && layout.wrap.right <= layout.art.right + 1, label + ' keeps the icon dock in the album art block')
          assert.ok(layout.wrap.top >= layout.art.top - 1 && layout.wrap.bottom <= layout.art.bottom + 1, label + ' keeps the icon dock inside the artwork block height')
          assert.ok(layout.wrapOverflow <= 1, label + ' icon dock does not overflow')
          assert.ok(layout.documentOverflow <= 1, label + ' document does not overflow')
          for (const [provider, icon, filled, expectedHref] of [
            ['spotify', layout.icons[0], Boolean(scenario.spotify), spotify],
            ['appleMusic', layout.icons[1], Boolean(scenario.apple), apple]
          ]) {
            const providerLabel = provider === 'spotify' ? 'Spotify' : 'Apple Music'
            assert.ok(icon.width >= 44 && icon.height >= 44, label + ' ' + provider + ' icon is a 44px target')
            assert.ok(icon.left >= layout.wrap.left - 1 && icon.right <= layout.wrap.right + 1, label + ' ' + provider + ' stays in the dock')
            assert.ok(icon.imageWidth > 0, label + ' ' + provider + ' official icon loads')
            if (filled) {
              assert.deepEqual([icon.tag, icon.state, icon.href, icon.target, icon.rel, icon.mark], ['A', 'linked', expectedHref, '_blank', 'noreferrer', '↗'], label + ' ' + provider + ' is the only linked/open state')
              assert.equal(icon.filter, 'none', label + ' ' + provider + ' linked icon keeps normal brand color')
              assert.equal(icon.opacity, 1)
              assert.equal(icon.label, 'Open ' + providerLabel + ' album in a new tab')
              assert.match(icon.title, new RegExp('Open album in ' + providerLabel))
            } else {
              assert.deepEqual([icon.tag, icon.state, icon.href, icon.mark], ['BUTTON', 'missing', null, '+'], label + ' ' + provider + ' is the gray Add link action')
              assert.match(icon.filter, /grayscale\(1\)/, label + ' ' + provider + ' missing icon is gray')
              assert.ok(icon.opacity < .8, label + ' ' + provider + ' missing icon is subdued')
              assert.equal(icon.label, 'Add ' + providerLabel + ' link')
              assert.match(icon.title, new RegExp(providerLabel + ' not linked'))
            }
          }
          if (scenario.week === 2) {
            await evaluate("document.querySelector('.album-art-block').scrollIntoView({block:'center'})")
            await capture(browser, 'provider-icons-' + view + '-' + width)
          }
        }
      }
    }
  })
