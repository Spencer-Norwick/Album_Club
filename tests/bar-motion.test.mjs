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

async function capture(browser, name, delay = 320) {
  const dir = process.env.PROTOTYPE_SCREENSHOT_DIR
  if (!dir) return
  await new Promise(resolve => setTimeout(resolve, delay))
  mkdirSync(dir, {recursive: true})
  const shot = await browser.send('Page.captureScreenshot', {format: 'png'})
  writeFileSync(join(dir, name + '.png'), Buffer.from(shot.data, 'base64'))
}

const layoutMetrics = browser => browser.evaluate(`(()=>{
  const vw = document.documentElement.clientWidth
  const setting = document.querySelector('.motion-setting')
  const rect = setting?.getBoundingClientRect()
  return {
    viewport: vw,
    documentWidth: document.documentElement.scrollWidth,
    bodyWidth: document.body.scrollWidth,
    setting: rect ? {left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height} : null
  }
})()`)

function assertFits(metrics, width, label) {
  assert.ok(metrics.viewport <= width && metrics.viewport >= width - 20, label + ' uses the viewport width')
  assert.equal(metrics.documentWidth, metrics.viewport, label + ' has no horizontal document overflow')
  assert.ok(metrics.bodyWidth <= metrics.viewport, label + ' body fits the viewport')
  assert.ok(metrics.setting, label + ' shows the motion setting')
  assert.ok(metrics.setting.left >= -0.5 && metrics.setting.right <= metrics.viewport + 0.5, label + ' motion setting stays on screen')
  assert.ok(metrics.setting.top >= -0.5 && metrics.setting.height >= 44, label + ' motion setting has a 44 px target')
}

const motionSnapshot = browser => browser.evaluate(`(()=>{
  const input = document.querySelector('#motion-toggle')
  const setting = input?.closest('.motion-setting')
  const rect = setting?.getBoundingClientRect()
  const root = document.documentElement
  const noren = document.querySelector('.noren-piece')
  const norenRig = document.querySelector('#noren-cloth')
  const drop = document.querySelector('.rain-drop')
  const overlay = document.querySelector('.overlay-column')
  const box = document.querySelector('.dialogue-box')
  return {
    state: root.dataset.motion,
    preference: root.dataset.motionPreference,
    system: root.dataset.motionSystem,
    stored: localStorage.getItem('barMotion'),
    input: input ? {
      type: input.type,
      checked: input.checked,
      disabled: input.disabled,
      label: input.getAttribute('aria-label') || setting?.innerText.replace(/\\s+/g, ' ').trim(),
      visibleText: setting?.innerText.replace(/\\s+/g, ' ').trim(),
      rect: {left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height}
    } : null,
    noren: noren ? {
      hidden: norenRig?.hidden,
      display: getComputedStyle(noren).display,
      animation: getComputedStyle(noren).animationName,
      count: noren.getAnimations().length
    } : null,
    rain: drop ? {
      display: getComputedStyle(drop).display,
      animation: getComputedStyle(drop).animationName
    } : null,
    overlayAnimation: overlay ? getComputedStyle(overlay).animationName : null,
    boxAnimation: box ? getComputedStyle(box).animationName : null,
    running: [...new Set(document.getAnimations().filter(animation => animation.playState === 'running').map(animation => animation.animationName))],
    screen: document.querySelector('#app')?.dataset.screen,
    scene: document.querySelector('#app')?.dataset.scene
  }
})()`)

test('VIS-17 motion setting follows system changes and reveals choices immediately',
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
    await waitFor("Boolean(document.querySelector('#knock')) && [...document.querySelectorAll('.noren-piece')].every(img => img.complete) && Boolean(document.querySelector('#motion-toggle'))", 'motion-ready landing')

    const normal = await motionSnapshot(browser)
    assert.equal(normal.state, 'full')
    assert.equal(normal.preference, 'auto')
    assert.equal(normal.system, 'full')
    assert.equal(normal.input.type, 'checkbox')
    assert.match(normal.input.label, /reduce motion/i)
    assert.equal(normal.input.checked, false)
    assert.equal(normal.input.disabled, false)
    assert.ok(normal.input.rect.height >= 44, 'motion setting has a 44 px target on the exterior')
    assert.ok(normal.input.rect.left >= 0 && normal.input.rect.right <= 375.5, 'exterior motion setting stays on screen')
    for (const name of ['noren-wave', 'rain-fall', 'dialogue-float']) {
      assert.ok(normal.running.includes(name), name + ' runs when motion is allowed')
    }
    assertFits(await layoutMetrics(browser), 375, '375 px normal exterior')
    await capture(browser, 'motion-normal-landing-375')

    await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]})
    await waitFor("document.documentElement.dataset.motion === 'reduced'", 'live OS reduced motion')
    const reduced = await motionSnapshot(browser)
    assert.equal(reduced.state, 'reduced')
    assert.equal(reduced.system, 'reduced')
    assert.equal(reduced.input.checked, true)
    assert.equal(reduced.input.disabled, true, 'device-requested reduction is reflected as checked and disabled')
    assert.match(reduced.input.label, /reduce motion/i)
    assert.equal(reduced.noren.animation, 'none')
    assert.equal(reduced.noren.count, 0)
    assert.equal(reduced.rain.display, 'none')
    assert.equal(reduced.overlayAnimation, 'none')
    assert.equal(reduced.boxAnimation, 'none')
    assert.deepEqual(reduced.running, [])
    assertFits(await layoutMetrics(browser), 375, '375 px OS-reduced exterior')

    const immediate = await evaluate(`(()=>{
      document.querySelector('#knock').click()
      const box = document.querySelector('.dialogue-box')
      const yes = document.querySelector('#has-key')
      const no = document.querySelector('#no-key')
      return {
        leaving: box.classList.contains('dialogue-leaving'),
        boxAnimation: getComputedStyle(box).animationName,
        hasYes: Boolean(yes),
        hasNo: Boolean(no),
        yesAnimation: yes ? getComputedStyle(yes).animationName : null,
        noAnimation: no ? getComputedStyle(no).animationName : null,
        yesHeight: yes?.getBoundingClientRect().height,
        noHeight: no?.getBoundingClientRect().height
      }
    })()`)
    assert.equal(immediate.leaving, false, 'old dialogue does not animate away under reduced motion')
    assert.equal(immediate.boxAnimation, 'none')
    assert.equal(immediate.hasYes, true, 'choices are inserted immediately')
    assert.equal(immediate.hasNo, true)
    assert.equal(immediate.yesAnimation, 'none')
    assert.equal(immediate.noAnimation, 'none')
    assert.ok(immediate.yesHeight >= 44 && immediate.noHeight >= 44, 'choices remain full-sized actions')
    await capture(browser, 'motion-os-reduced-question-375')
    await evaluate("document.querySelector('#has-key').click()")
    await waitFor("Boolean(document.querySelector('#key-input'))", 'key prompt under OS reduced motion')
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.dialogue-field-row')).animationName"), 'none')

    await send('Emulation.setEmulatedMedia', {features: []})
    await waitFor("document.documentElement.dataset.motion === 'full'", 'live return to allowed motion')
    const resumed = await motionSnapshot(browser)
    assert.equal(resumed.state, 'full')
    assert.equal(resumed.system, 'full')
    assert.equal(resumed.input.checked, false)
    assert.equal(resumed.input.disabled, false)
    assert.equal(resumed.noren.animation, 'noren-wave')
    assert.ok(resumed.running.includes('noren-wave'), 'ambient motion resumes after the OS preference clears')
  })

test('VIS-17 manual reduced motion persists across reloads and works inside the bar',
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
    const campaign = await app.call('A', 'campaigns', {name: 'Quiet Hours Club', start, weeks: 8, members: [1, 2]})
    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    await setViewport(browser, 375, 812)
    await send('Page.navigate', {url: app.origin + '/prototype.html?club=' + campaign.id})
    await waitFor("Boolean(document.querySelector('#knock')) && [...document.querySelectorAll('.noren-piece')].every(img => img.complete) && Boolean(document.querySelector('#motion-toggle'))", 'landing with manual setting')

    assert.equal((await motionSnapshot(browser)).state, 'full')
    await evaluate("document.querySelector('#motion-toggle').click()")
    await waitFor("document.documentElement.dataset.motion === 'reduced'", 'manual reduced motion')
    const manual = await motionSnapshot(browser)
    assert.equal(manual.stored, 'reduced')
    assert.equal(manual.preference, 'reduced')
    assert.equal(manual.input.checked, true)
    assert.equal(manual.input.disabled, false)
    assert.equal(manual.noren.animation, 'none')
    assert.equal(manual.rain.display, 'none')
    assert.equal(manual.overlayAnimation, 'none')
    assert.deepEqual(manual.running, [])
    await capture(browser, 'motion-manual-reduced-landing-375')

    await setViewport(browser, 1280, 800)
    assertFits(await layoutMetrics(browser), 1280, '1280 px manually reduced exterior')
    await capture(browser, 'motion-manual-reduced-landing-1280')
    await setViewport(browser, 375, 812)

    const immediate = await evaluate(`(()=>{
      document.querySelector('#knock').click()
      const box = document.querySelector('.dialogue-box')
      const yes = document.querySelector('#has-key')
      const no = document.querySelector('#no-key')
      return {
        leaving: box.classList.contains('dialogue-leaving'),
        hasChoices: Boolean(yes && no),
        yesAnimation: yes ? getComputedStyle(yes).animationName : null,
        noAnimation: no ? getComputedStyle(no).animationName : null,
        yesHeight: yes?.getBoundingClientRect().height,
        noHeight: no?.getBoundingClientRect().height
      }
    })()`)
    assert.equal(immediate.leaving, false)
    assert.equal(immediate.hasChoices, true)
    assert.equal(immediate.yesAnimation, 'none')
    assert.equal(immediate.noAnimation, 'none')
    assert.ok(immediate.yesHeight >= 44 && immediate.noHeight >= 44)

    await send('Page.reload')
    await waitFor("Boolean(document.querySelector('#knock')) && document.documentElement.dataset.motion === 'reduced' && Boolean(document.querySelector('#motion-toggle'))", 'manual preference survives reload')
    const reloaded = await motionSnapshot(browser)
    assert.equal(reloaded.stored, 'reduced')
    assert.equal(reloaded.input.checked, true)
    assert.equal(reloaded.input.disabled, false)
    assert.equal(reloaded.noren.animation, 'none')
    assert.equal(reloaded.rain.display, 'none')
    assert.deepEqual(reloaded.running, [])

    await send('Network.enable')
    await send('Network.setCacheDisabled', {cacheDisabled: true})
    await send('Network.setBlockedURLs', {urls: ['*prototype.mjs']})
    // Distinguish the new document from the previous, already reduced landing.
    await send('Page.navigate', {url: app.origin + '/prototype.html?club=' + campaign.id + '&firstPaint=1'})
    await waitFor(`location.search.endsWith('&firstPaint=1') &&
      document.documentElement?.dataset.motion === 'reduced' &&
      document.querySelector('#scene-art')?.complete &&
      document.querySelector('.noren-piece') &&
      getComputedStyle(document.querySelector('.noren-piece')).animationName === 'none'`,
      'synchronous manual reduced first paint')
    const firstPaint = await evaluate(`(()=>{
      const box = document.querySelector('.dialogue-box')
      const noren = document.querySelector('.noren-piece')
      const input = document.querySelector('#motion-toggle')
      return {
        booted: Boolean(document.querySelector('#knock')),
        runtimeReady: Boolean(window.prototypeRuntime),
        state: document.documentElement.dataset.motion,
        checked: input.checked,
        boxAnimation: getComputedStyle(box).animationName,
        norenAnimation: getComputedStyle(noren).animationName,
        norenAnimations: noren.getAnimations().length,
        running: document.getAnimations().filter(animation => animation.playState === 'running').length
      }
    })()`)
    assert.equal(firstPaint.booted, false, 'module boot has not run yet during first-paint check')
    assert.equal(firstPaint.runtimeReady, true)
    assert.equal(firstPaint.state, 'reduced')
    assert.equal(firstPaint.checked, true)
    assert.equal(firstPaint.boxAnimation, 'none')
    assert.equal(firstPaint.norenAnimation, 'none')
    assert.equal(firstPaint.norenAnimations, 0)
    assert.equal(firstPaint.running, 0, 'no animation runs during reduced-motion initialization')
    await send('Network.setBlockedURLs', {urls: []})
    await send('Network.setCacheDisabled', {cacheDisabled: false})
    await send('Page.navigate', {url: app.origin + '/prototype.html?club=' + campaign.id})
    await waitFor("Boolean(document.querySelector('#knock')) && document.documentElement.dataset.motion === 'reduced'", 'reduced landing after first-paint check')

    await evaluate("localStorage.setItem('clubKey','A')")
    await send('Page.reload')
    await waitFor("document.querySelector('#app')?.dataset.screen === 'bar' && Boolean(document.querySelector('#motion-toggle')) && Boolean(document.querySelector('#bar-menu'))", 'bar with manual preference')
    const barReduced = await motionSnapshot(browser)
    assert.equal(barReduced.state, 'reduced')
    assert.equal(barReduced.stored, 'reduced')
    assert.equal(barReduced.input.checked, true)
    assert.equal(barReduced.input.disabled, false)
    assert.ok(barReduced.input.rect.top < 80, 'motion setting sits in the bar header')
    assertFits(await layoutMetrics(browser), 375, '375 px reduced bar')
    await capture(browser, 'motion-manual-reduced-bar-375')
    await evaluate("document.querySelector('#bar-menu').click()")
    assert.equal(await evaluate("document.querySelector('#account').open && Boolean(document.querySelector('#full-controls'))"), true, 'Full controls remain reachable in reduced motion')
    await evaluate("document.querySelector('#close-menu').click()")

    await setViewport(browser, 1280, 800)
    assertFits(await layoutMetrics(browser), 1280, '1280 px reduced bar')
    await capture(browser, 'motion-manual-reduced-bar-1280')
    await evaluate("document.querySelector('#motion-toggle').click()")
    await waitFor("document.documentElement.dataset.motion === 'full'", 'motion restored from the bar')
    const restored = await motionSnapshot(browser)
    assert.equal(restored.stored, 'full')
    assert.equal(restored.input.checked, false)

    await evaluate("localStorage.removeItem('clubKey')")
    await send('Page.navigate', {url: app.origin + '/prototype.html?club=' + campaign.id})
    await waitFor("Boolean(document.querySelector('#knock')) && document.documentElement.dataset.motion === 'full' && [...document.querySelectorAll('.noren-piece')].every(img => img.complete)", 'exterior after restoring motion')
    const full = await motionSnapshot(browser)
    assert.equal(full.input.checked, false)
    assert.equal(full.noren.animation, 'noren-wave')
    assert.ok(full.running.includes('noren-wave'))
    assert.ok(full.running.includes('rain-fall'))
    await send('Page.reload')
    await waitFor("Boolean(document.querySelector('#knock')) && [...document.querySelectorAll('.noren-piece')].every(img => img.complete)", 'full preference survives reload')
    assert.equal((await motionSnapshot(browser)).state, 'full')
  })

test('VIS-17 failed preference writes still reduce motion for the visit without breaking actions',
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
    await send('Page.addScriptToEvaluateOnNewDocument', {source: `
      window.__motionErrors = []
      window.addEventListener('error', event => window.__motionErrors.push(event.message))
      const originalSetItem = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (key === 'barMotion') throw new DOMException('Blocked for test', 'QuotaExceededError')
        return originalSetItem.call(this, key, value)
      }
    `})
    await setViewport(browser, 375, 812)
    await send('Page.navigate', {url: app.origin + '/prototype.html'})
    await waitFor("Boolean(document.querySelector('#knock')) && [...document.querySelectorAll('.noren-piece')].every(img => img.complete) && Boolean(document.querySelector('#motion-toggle'))", 'landing before failed write')
    assert.equal((await motionSnapshot(browser)).state, 'full')

    await evaluate("document.querySelector('#motion-toggle').click()")
    await waitFor("document.documentElement.dataset.motion === 'reduced'", 'in-memory reduced motion after failed write')
    await waitFor("document.querySelector('#motion-status')?.textContent.includes('could not save')", 'honest write-failure status')
    const failed = await motionSnapshot(browser)
    assert.equal(failed.stored, null)
    assert.equal(failed.preference, 'reduced')
    assert.equal(failed.input.checked, true)
    assert.equal(failed.noren.animation, 'none')
    assert.equal(failed.rain.display, 'none')
    assert.deepEqual(failed.running, [])
    await capture(browser, 'motion-write-failure-375')

    await evaluate("document.querySelector('#knock').click()")
    assert.equal(await evaluate("Boolean(document.querySelector('#has-key')) && !document.querySelector('.dialogue-box').classList.contains('dialogue-leaving')"), true, 'reduced choices still work when persistence fails')
    await evaluate("document.querySelector('#has-key').click()")
    await waitFor("Boolean(document.querySelector('#key-input'))", 'key field still works after failed preference write')
    assert.deepEqual(await evaluate('window.__motionErrors'), [], 'preference write failure throws no page error')

    await send('Page.reload')
    await waitFor("Boolean(document.querySelector('#knock')) && [...document.querySelectorAll('.noren-piece')].every(img => img.complete)", 'reload after failed write')
    const reloaded = await motionSnapshot(browser)
    assert.equal(reloaded.state, 'full', 'failed write cannot persist across reload')
    assert.equal(reloaded.stored, null)
    assert.equal(reloaded.input.checked, false)
    assert.ok(reloaded.running.includes('noren-wave'))
  })

test('VIS-17 failed scene artwork uses a dark fallback and keeps all actions usable',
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
    const campaign = await app.call('A', 'campaigns', {name: 'Rainproof Room Club', start, weeks: 8, members: [1, 2]})
    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('Network.enable')
    await send('Network.setCacheDisabled', {cacheDisabled: true})
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    await setViewport(browser, 375, 812)

    await send('Network.setBlockedURLs', {urls: ['*noren-left.png*']})
    await send('Page.navigate', {url: app.origin + '/prototype.html?club=' + campaign.id})
    await waitFor("Boolean(document.querySelector('#knock')) && document.querySelector('#noren-cloth')?.hidden === true && document.querySelector('#scene-art')?.naturalWidth > 0", 'noren failure fallback')
    const norenOnly = await evaluate(`(()=>{
      const scene = document.querySelector('#scene-art')
      const noren = document.querySelector('#noren-cloth')
      const app = document.querySelector('#app')
      return {
        sceneLoaded: scene.naturalWidth > 0,
        sceneHidden: scene.hidden,
        norenHidden: noren.hidden,
        norenWidth: noren.getBoundingClientRect().width,
        artFallback: app.dataset.artFallback,
        norenMissing: app.dataset.norenMissing,
        setting: Boolean(document.querySelector('#motion-toggle'))
      }
    })()`)
    assert.equal(norenOnly.sceneLoaded, true)
    assert.equal(norenOnly.sceneHidden, false)
    assert.equal(norenOnly.norenHidden, true)
    assert.equal(norenOnly.norenWidth, 0)
    assert.equal(norenOnly.artFallback, undefined, 'a failed overlay does not replace a working base painting')
    assert.equal(norenOnly.norenMissing, 'true')
    assert.equal(norenOnly.setting, true)
    assertFits(await layoutMetrics(browser), 375, '375 px noren fallback')

    const blocked = ['*prototype-exterior-base.png*', '*noren-left.png*', '*noren-center.png*', '*noren-right.png*', '*prototype-interior.png*']
    await send('Network.setBlockedURLs', {urls: blocked})
    await send('Page.navigate', {url: app.origin + '/prototype.html?club=' + campaign.id})
    await waitFor("Boolean(document.querySelector('#knock')) && document.querySelector('#scene-art')?.hidden === true && document.querySelector('#app')?.dataset.artFallback === 'true'", 'exterior artwork failure fallback')
    const exterior = await evaluate(`(()=>{
      const scene = document.querySelector('#scene-art')
      const art = document.querySelector('.art-view')
      const noren = document.querySelector('#noren-cloth')
      const bodyText = document.body.innerText
      return {
        hidden: scene.hidden,
        width: scene.getBoundingClientRect().width,
        naturalWidth: scene.naturalWidth,
        norenDisplay: getComputedStyle(noren).display,
        backgroundImage: getComputedStyle(art).backgroundImage,
        backgroundColor: getComputedStyle(art).backgroundColor,
        altLeaked: bodyText.includes('Rainy night outside the timber front door'),
        knock: Boolean(document.querySelector('#knock')),
        motion: Boolean(document.querySelector('#motion-toggle')),
        dialogueBox: Boolean(document.querySelector('.dialogue-box'))
      }
    })()`)
    assert.equal(exterior.hidden, true)
    assert.equal(exterior.width, 0, 'failed exterior image occupies no broken-image area')
    assert.equal(exterior.naturalWidth, 0)
    assert.equal(exterior.norenDisplay, 'none')
    assert.match(exterior.backgroundImage, /gradient/i, 'dark CSS scene fallback is present')
    assert.ok(exterior.backgroundColor && exterior.backgroundColor !== 'rgba(0, 0, 0, 0)')
    assert.equal(exterior.altLeaked, false, 'long scene alt text is not exposed as visible fallback text')
    assert.equal(exterior.knock, true)
    assert.equal(exterior.motion, true)
    assert.equal(exterior.dialogueBox, true)
    assertFits(await layoutMetrics(browser), 375, '375 px failed exterior artwork')
    await capture(browser, 'fallback-exterior-375')

    await setViewport(browser, 1280, 800)
    assertFits(await layoutMetrics(browser), 1280, '1280 px failed exterior artwork')
    await capture(browser, 'fallback-exterior-1280')
    await setViewport(browser, 375, 812)

    await evaluate("document.querySelector('#knock').click()")
    await waitFor("Boolean(document.querySelector('#has-key'))", 'entry question with exterior artwork missing')
    await evaluate("document.querySelector('#has-key').click()")
    await waitFor("Boolean(document.querySelector('#key-input'))", 'key prompt with exterior artwork missing')
    await evaluate(`document.querySelector('#key-input').value = 'A'
      document.querySelector('#key-form').requestSubmit()`)
    await waitFor("document.querySelector('#app')?.dataset.screen === 'bar' && document.querySelector('#scene-art')?.hidden === true && document.querySelector('#app')?.dataset.artFallback === 'true' && Boolean(document.querySelector('#add-album'))", 'interior artwork failure fallback')
    const interior = await evaluate(`(()=>{
      const scene = document.querySelector('#scene-art')
      const art = document.querySelector('.art-view')
      const bodyText = document.body.innerText
      const setting = document.querySelector('.motion-setting')?.getBoundingClientRect()
      return {
        hidden: scene.hidden,
        width: scene.getBoundingClientRect().width,
        backgroundImage: getComputedStyle(art).backgroundImage,
        altLeaked: bodyText.includes('Inside Album Club: a warm wooden listening bar'),
        addAlbum: Boolean(document.querySelector('#add-album')),
        menu: Boolean(document.querySelector('#bar-menu')),
        motion: Boolean(document.querySelector('#motion-toggle')),
        settingHeight: setting?.height,
        screen: document.querySelector('#app').dataset.screen,
        scene: document.querySelector('#app').dataset.scene
      }
    })()`)
    assert.equal(interior.screen, 'bar')
    assert.equal(interior.scene, 'interior')
    assert.equal(interior.hidden, true)
    assert.equal(interior.width, 0, 'failed interior image occupies no broken-image area')
    assert.match(interior.backgroundImage, /gradient/i, 'dark interior fallback is present')
    assert.equal(interior.altLeaked, false, 'long interior alt text is not visible over controls')
    assert.equal(interior.addAlbum, true)
    assert.equal(interior.menu, true)
    assert.equal(interior.motion, true)
    assert.ok(interior.settingHeight >= 44)
    assertFits(await layoutMetrics(browser), 375, '375 px failed interior artwork')
    await capture(browser, 'fallback-bar-375')

    await evaluate("document.querySelector('#add-album').click()")
    await waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#album-title-field'))", 'album form with interior artwork missing')
    await evaluate("document.querySelector('#form-cancel').click()")
    await evaluate("document.querySelector('#bar-menu').click()")
    await waitFor("document.querySelector('#account')?.open", 'menu with interior artwork missing')
    const controls = await evaluate(`(()=>{
      const link = document.querySelector('#full-controls')
      const rect = link.getBoundingClientRect()
      return {href: link.getAttribute('href'), text: link.textContent.trim(), width: rect.width, height: rect.height}
    })()`)
    assert.equal(controls.href, '/?view=simple&club=' + campaign.id + '&week=2')
    assert.match(controls.text, /Full controls/)
    assert.ok(controls.height >= 44)
    await evaluate("document.querySelector('#close-menu').click()")

    await setViewport(browser, 1280, 800)
    assertFits(await layoutMetrics(browser), 1280, '1280 px failed interior artwork')
    await capture(browser, 'fallback-bar-1280')
    await evaluate("document.querySelector('#motion-toggle').click()")
    await waitFor("document.documentElement.dataset.motion === 'reduced'", 'motion setting usable over fallback')
    assert.equal((await motionSnapshot(browser)).input.checked, true)
    await capture(browser, 'fallback-bar-reduced-1280')
  })
