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
  await new Promise(resolve => setTimeout(resolve, 500))
  mkdirSync(dir, {recursive: true})
  const shot = await browser.send('Page.captureScreenshot', {format: 'png'})
  writeFileSync(join(dir, name + '.png'), Buffer.from(shot.data, 'base64'))
}

const parsedPair = value => {
  const match = String(value).match(/-?\d+(?:\.\d+)?/g)
  return match ? match.slice(0, 2).map(Number) : [NaN, NaN]
}

test('VIS-19 exterior waves individual noren panels, masks stylized rain and flickers lanterns',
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
    await send('Page.navigate', {url: app.origin + '/'})
    await waitFor(`Boolean(document.querySelector('#knock'))
      && [...document.querySelectorAll('.noren-piece')].length === 3
      && [...document.querySelectorAll('.noren-piece')].every(img => img.complete && img.naturalWidth > 0)
      && document.querySelectorAll('.rain-drop').length === 56`, 'layered exterior scene')

    const exterior = await evaluate(`(async()=>{
      const art = document.querySelector('.art-view')
      const scene = document.querySelector('#scene-art')
      const rig = document.querySelector('#noren-cloth')
      const pieces = [...document.querySelectorAll('.noren-piece')]
      const tabs = document.querySelector('.noren-tabs')
      const rain = document.querySelector('.scene-fx')
      const drop = document.querySelector('.rain-drop')
      const lamp = document.querySelector('.exterior-lamp-fx')
      const readMatrix = value => {
        const match = value.match(/matrix\\(([^)]+)\\)/)
        if (!match) return {c: 0}
        const values = match[1].split(',').map(Number)
        return {a: values[0], c: values[2], e: values[4]}
      }
      const panelAnimation = pieces[0].getAnimations()[0]
      panelAnimation.pause()
      const panelSamples = [0, 900, 1300, 2700].map(time => {
        panelAnimation.currentTime = time + panelAnimation.effect.getTiming().delay + panelAnimation.effect.getTiming().duration
        return readMatrix(getComputedStyle(pieces[0]).transform)
      })
      panelAnimation.play()
      const rainAnimation = drop.getAnimations()[0]
      rainAnimation.pause()
      rainAnimation.currentTime = rainAnimation.effect.getTiming().delay + rainAnimation.effect.getTiming().duration
      const rainStart = getComputedStyle(drop).transform
      rainAnimation.currentTime += rainAnimation.effect.getTiming().duration * .35
      const rainLater = getComputedStyle(drop).transform
      rainAnimation.play()
      const lampAnimation = lamp.getAnimations()[0]
      lampAnimation.pause()
      const lampSamples = [0, 870, 2700].map(time => {
        lampAnimation.currentTime = time + lampAnimation.effect.getTiming().delay + lampAnimation.effect.getTiming().duration
        return Number(getComputedStyle(lamp).opacity)
      })
      lampAnimation.play()
      const artBox = art.getBoundingClientRect()
      const inside = [...pieces, tabs].every(img => {
        const rect = img.getBoundingClientRect()
        return rect.left >= artBox.left - 8 && rect.right <= artBox.right + 8
          && rect.top >= artBox.top - 8 && rect.bottom <= artBox.bottom + 8
      })
      return {
        viewport: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        panelCount: pieces.length,
        panelSrcs: pieces.map(img => img.getAttribute('src')),
        tabSrc: tabs.getAttribute('src'),
        tabLoaded: tabs.complete && tabs.naturalWidth > 0,
        panelAnimations: pieces.map(img => getComputedStyle(img).animationName),
        panelDurations: pieces.map(img => parseFloat(getComputedStyle(img).animationDuration)),
        panelDelays: pieces.map(img => parseFloat(getComputedStyle(img).animationDelay)),
        panelOrigins: pieces.map(img => parseFloat(getComputedStyle(img).transformOrigin.split(' ')[1])),
        panelSamples,
        rainCount: document.querySelectorAll('.rain-drop').length,
        ringCount: document.querySelectorAll('.puddle-ring').length,
        rainMask: getComputedStyle(rain).webkitMaskImage || getComputedStyle(rain).maskImage,
        rainInArt: rain.parentElement === art,
        railInsideArt: rig.parentElement === art,
        rainZ: Number(getComputedStyle(rain).zIndex),
        norenZ: Number(getComputedStyle(rig).zIndex),
        rainStart,
        rainLater,
        raining: document.getAnimations().some(animation => animation.animationName === 'rain-fall' && animation.playState === 'running'),
        lampSrc: lamp.getAttribute('src'),
        sceneSrc: scene.getAttribute('src'),
        lampLoaded: lamp.complete && lamp.naturalWidth > 0,
        lampMask: getComputedStyle(lamp).webkitMaskImage || getComputedStyle(lamp).maskImage,
        lampAnimation: getComputedStyle(lamp).animationName,
        lampSamples,
        inside
      }
    })()`)

    assert.equal(exterior.viewport, 375)
    assert.equal(exterior.scrollWidth, exterior.viewport, 'exterior has no horizontal overflow')
    assert.deepEqual(exterior.panelSrcs, ['/noren-left.png', '/noren-center.png', '/noren-right.png'],
      'noren cloth is three independently aligned panels')
    assert.equal(exterior.tabSrc, '/noren-tabs.png')
    assert.equal(exterior.tabLoaded, true, 'static rod tabs load')
    assert.ok(exterior.panelAnimations.every(name => name === 'noren-wave'), 'each cloth panel uses the panel wave')
    assert.ok(exterior.panelDurations.some((value, index) => index > 0 && value !== exterior.panelDurations[0]),
      'panels do not move as one rigid rectangle')
    assert.ok(exterior.panelDelays.some(value => value < 0), 'panels carry staggered phases')
    assert.ok(exterior.panelOrigins.every(value => Number.isFinite(value) && Math.abs(value) < 1.5),
      'each panel is pinned at its top edge')
    assert.ok(exterior.panelSamples.some(sample => Math.abs(sample.c) > .003), 'cloth visibly waves')
    assert.ok(exterior.panelSamples.every(sample => Math.abs(sample.c) < .06), 'cloth motion stays gentle')
    assert.equal(exterior.rainCount, 56, 'rain is distributed across the sky, alley and pavement')
    assert.ok(exterior.ringCount >= 6, 'wet street has expanding rain rings')
    assert.match(exterior.rainMask, /exterior-rain-mask\.svg/)
    assert.equal(exterior.rainInArt, true, 'rain transforms inside the scene artwork stack')
    assert.equal(exterior.railInsideArt, true, 'noren panels transform inside the scene artwork stack')
    assert.ok(exterior.norenZ > exterior.rainZ, 'cloth renders above rain')
    assert.notEqual(exterior.rainStart, exterior.rainLater, 'rain moves between frames')
    assert.equal(exterior.raining, true)
    assert.equal(exterior.sceneSrc, '/prototype-exterior-base.png')
    assert.equal(exterior.lampSrc, exterior.sceneSrc, 'lamp glow is registered to the scene plate')
    assert.equal(exterior.lampLoaded, true)
    assert.match(exterior.lampMask, /exterior-lamp-mask\.png/)
    assert.equal(exterior.lampAnimation, 'lamp-flicker')
    assert.ok(Math.max(...exterior.lampSamples) - Math.min(...exterior.lampSamples) >= .08, 'lantern light visibly breathes')
    assert.ok(Math.max(...exterior.lampSamples) <= 1, 'lantern glow stays restrained')
    assert.equal(exterior.inside, true, 'all cloth pieces stay registered to the artwork')
    await capture(browser, 'life-exterior-375')

    await setViewport(browser, 1280, 800)
    const desktop = await evaluate(`(()=>{
      const art = document.querySelector('.art-view').getBoundingClientRect()
      const pieces = [...document.querySelectorAll('#noren-cloth img')].map(img => img.getBoundingClientRect())
      return {
        viewport: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        fits: pieces.every(rect => rect.left >= art.left - 10 && rect.right <= art.right + 10
          && rect.top >= art.top - 10 && rect.bottom <= art.bottom + 10)
      }
    })()`)
    assert.equal(desktop.scrollWidth, desktop.viewport, 'desktop exterior has no horizontal overflow')
    assert.equal(desktop.fits, true, 'desktop noren panels stay registered while the scene covers the viewport')
    await capture(browser, 'life-exterior-1280')
  })

test('VIS-19 bar interior animates the cat, bartender duties, window rain and lantern light',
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
    await send('Page.navigate', {url: app.origin + '/'})
    await waitFor("Boolean(document.querySelector('#knock'))", 'landing before sign-in')
    await evaluate("localStorage.setItem('clubKey','A')")
    await send('Page.reload')
    await waitFor(`document.querySelector('#app')?.dataset.screen === 'bar'
      && document.querySelector('#scene-art')?.complete
      && document.querySelector('#sleeve-clear')?.complete
      && document.querySelector('#bar-empty-stage')?.complete
      && document.querySelector('#album-sleeve')?.complete
      && document.querySelector('#bartender-sheet-probe')?.complete
      && document.querySelector('#cat-sheet-probe')?.complete
      && document.querySelectorAll('.window-drop').length === 24`, 'living bar ready')

    const interior = await evaluate(`(async()=>{
      const room = document.querySelector('.room')
      const scene = document.querySelector('#scene-art')
      const sleeveClear = document.querySelector('#sleeve-clear')
      const empty = document.querySelector('#bar-empty-stage')
      const bartenderStage = document.querySelector('.bartender-stage')
      const bartender = document.querySelector('.bartender-sprite')
      const albumSleeve = document.querySelector('#album-sleeve')
      const catStage = document.querySelector('.cat-stage')
      const cat = document.querySelector('.cat-sprite')
      const windowRain = document.querySelector('.window-rain')
      const windowDrop = document.querySelector('.window-drop')
      const lamp = document.querySelector('.interior-lamp-fx')
      const roomIndex = node => [...room.children].indexOf(node)

      // Seek each actual CSS gesture, then let animationend queue its successor.
      const sampleBackground = async sprite => {
        const samples = []
        for (let i = 0; i < 4; i++) {
          const animation = sprite.getAnimations()[0]
          const {delay, duration} = animation.effect.getTiming()
          animation.pause()
          for (const time of [0, 750, 1200, 1750, 2350, 2700]) {
            animation.currentTime = delay + time
            const style = getComputedStyle(sprite)
            samples.push({x: style.backgroundPositionX, y: style.backgroundPositionY,
              name: animation.animationName, delay, duration})
          }
          animation.finish()
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        }
        return samples
      }
      const [catSamples, bartenderSamples] = await Promise.all([cat, bartender].map(sampleBackground))
      const lampAnimation = lamp.getAnimations()[0]
      lampAnimation.pause()
      const lampSamples = [0, 870, 2700].map(time => {
        lampAnimation.currentTime = time + lampAnimation.effect.getTiming().delay + lampAnimation.effect.getTiming().duration
        return Number(getComputedStyle(lamp).opacity)
      })
      lampAnimation.play()
      const rainAnimation = windowDrop.getAnimations()[0]
      rainAnimation.pause()
      rainAnimation.currentTime = rainAnimation.effect.getTiming().delay + rainAnimation.effect.getTiming().duration
      const rainStart = getComputedStyle(windowDrop).transform
      rainAnimation.currentTime += rainAnimation.effect.getTiming().duration * .35
      const rainLater = getComputedStyle(windowDrop).transform
      rainAnimation.play()

      const roomRect = room.getBoundingClientRect()
      const contained = [empty, bartenderStage, catStage, windowRain, lamp].every(el => {
        const rect = el.getBoundingClientRect()
        return rect.left >= roomRect.left - 1 && rect.right <= roomRect.right + 1
          && rect.top >= roomRect.top - 1 && rect.bottom <= roomRect.bottom + 1
      })
      const uiRects = [...document.querySelectorAll('.bar-toolbar, .bar-frame, .motion-setting, #bar-menu, .simple-link')]
        .filter(el => getComputedStyle(el).display !== 'none')
        .map(el => el.getBoundingClientRect())
      const clearOfUi = rect => uiRects.every(other => rect.right <= other.left || rect.left >= other.right
        || rect.bottom <= other.top || rect.top >= other.bottom)
      const catRect = catStage.getBoundingClientRect()
      const sleeveRect = albumSleeve.getBoundingClientRect()
      return {
        viewport: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        sceneSrc: scene.getAttribute('src'),
        emptySrc: empty.getAttribute('src'),
        order: {
          scene: roomIndex(scene),
          sleeveClear: roomIndex(sleeveClear),
          empty: roomIndex(empty),
          window: roomIndex(windowRain),
          lamp: roomIndex(lamp),
          bartender: roomIndex(bartenderStage),
          albumSleeve: roomIndex(albumSleeve),
          cat: roomIndex(catStage)
        },
        clearSrc: sleeveClear.getAttribute('src'),
        clearLoaded: sleeveClear.complete && sleeveClear.naturalWidth > 0,
        clearDisplay: getComputedStyle(sleeveClear).display,
        emptyLoaded: empty.complete && empty.naturalWidth > 0,
        emptyZ: Number(getComputedStyle(empty).zIndex),
        sceneZ: Number(getComputedStyle(scene).zIndex),
        bartenderZ: Number(getComputedStyle(bartenderStage).zIndex),
        sleeveSrc: albumSleeve.getAttribute('src'),
        sleeveLoaded: albumSleeve.complete && albumSleeve.naturalWidth > 0,
        sleeveZ: Number(getComputedStyle(albumSleeve).zIndex),
        sleeveRect: sleeveRect.toJSON(),
        catZ: Number(getComputedStyle(catStage).zIndex),
        catRect: catRect.toJSON(),
        clip: getComputedStyle(bartenderStage).clipPath,
        catImage: getComputedStyle(cat).backgroundImage,
        catSize: getComputedStyle(cat).backgroundSize,
        catAnimation: getComputedStyle(cat).animationName,
        catSamples,
        bartenderImage: getComputedStyle(bartender).backgroundImage,
        bartenderSize: getComputedStyle(bartender).backgroundSize,
        bartenderAnimation: getComputedStyle(bartender).animationName,
        bartenderSamples,
        windowMask: getComputedStyle(windowRain).webkitMaskImage || getComputedStyle(windowRain).maskImage,
        windowCount: document.querySelectorAll('.window-drop').length,
        windowAnimation: getComputedStyle(windowDrop).animationName,
        windowStart: rainStart,
        windowLater: rainLater,
        lampMask: getComputedStyle(lamp).webkitMaskImage || getComputedStyle(lamp).maskImage,
        lampSrc: lamp.getAttribute('src'),
        lampAnimation: getComputedStyle(lamp).animationName,
        lampSamples,
        contained,
        catUiClear: clearOfUi(catRect),
        sleeveUiClear: clearOfUi(sleeveRect),
        catInViewport: catRect.left >= -.5 && catRect.right <= innerWidth + .5
          && catRect.top >= -.5 && catRect.bottom <= innerHeight + .5,
        sleeveInViewport: sleeveRect.left >= -.5 && sleeveRect.right <= innerWidth + .5
          && sleeveRect.top >= -.5 && sleeveRect.bottom <= innerHeight + .5,
        room: roomRect.toJSON()
      }
    })()`)

    assert.equal(interior.viewport, 375)
    assert.equal(interior.scrollWidth, interior.viewport, 'phone bar has no horizontal overflow')
    assert.equal(interior.sceneSrc, '/prototype-interior.png')
    assert.equal(interior.clearSrc, '/bar-sleeve-clear.png')
    assert.equal(interior.clearLoaded, true, 'left-sleeve clearing patch loads')
    assert.notEqual(interior.clearDisplay, 'none')
    assert.equal(interior.emptySrc, '/bar-stage-empty.png')
    assert.equal(interior.emptyLoaded, true, 'empty character stage loads')
    assert.ok(interior.order.scene < interior.order.empty, 'empty stage sits above the approved plate')
    assert.ok(interior.order.scene < interior.order.sleeveClear, 'left-sleeve patch sits above the approved plate')
    assert.ok(interior.order.sleeveClear < interior.order.empty, 'empty stage covers the clearing patch when active')
    assert.ok(interior.order.empty < interior.order.bartender, 'bartender renders above the empty stage')
    assert.ok(interior.order.bartender < interior.order.albumSleeve, 'foreground album sleeve sits in front of bartender')
    assert.ok(interior.order.albumSleeve < interior.order.cat, 'cat renders above the foreground props')
    assert.ok(interior.bartenderZ > interior.emptyZ, 'bartender stage sits above the empty room plate')
    assert.ok(interior.sleeveZ > interior.bartenderZ, 'album sleeve sits above the bartender layer')
    assert.ok(interior.catZ > interior.sleeveZ, 'cat sits above the sleeve and bartender layers')
    assert.equal(interior.sleeveSrc, '/bar-album-sleeve.png')
    assert.equal(interior.sleeveLoaded, true, 'right-side album sleeve loads')
    assert.notEqual(interior.clip, 'none', 'bartender torso is cleanly clipped by the foreground counter')
    assert.ok(interior.contained, 'all animated interior layers stay inside the 2:3 room frame')
    assert.ok(interior.catRect.left + interior.catRect.width / 2 < interior.room.left + interior.room.width * .45,
      'cat belongs on the left side of the room')
    assert.ok(interior.catRect.top + interior.catRect.height / 2 > interior.room.top + interior.room.height * .6,
      'cat sits low on the bar counter rather than on the bookshelf')
    assert.ok(interior.sleeveRect.left > interior.room.left + interior.room.width * .65,
      'album sleeve sits on the right side of the bar')
    assert.equal(interior.catInViewport, true, 'phone cat stays inside the viewport')
    assert.equal(interior.sleeveInViewport, true, 'phone album sleeve stays inside the viewport')
    assert.equal(interior.catUiClear, true, 'phone cat is clear of every UI panel')
    assert.equal(interior.sleeveUiClear, true, 'phone album sleeve is clear of every UI panel')
    assert.match(interior.catImage, /bar-cat-sheet\.png/)
    assert.equal(interior.catSize, '400% 300%')
    assert.equal(interior.catAnimation, 'cat-tail')
    for (const samples of [interior.catSamples, interior.bartenderSamples]) {
      assert.equal(new Set(samples.map(s => s.name)).size, 4)
      assert.ok(samples.every(s => s.duration === 3000))
      assert.ok(samples.slice(6).every(s => s.delay >= 7000 && s.delay <= 12000))
    }
    assert.ok(Math.abs(interior.catSamples[0].delay - interior.bartenderSamples[0].delay) >= 3750)
    const catY = interior.catSamples.map(sample => sample.y)
    assert.notEqual(`${interior.catSamples[0].x} ${catY[0]}`, `${interior.catSamples[1].x} ${catY[1]}`,
      'cat tail and blink advance through sitting frames')
    assert.ok(catY.includes('50%'), 'cat reaches the raised-back stretch row')
    assert.ok(catY.includes('100%'), 'cat reaches the lying-down row')
    assert.ok(new Set(interior.catSamples.map(sample => `${sample.x} ${sample.y}`)).size >= 4,
      'cat cycles through sitting, stretching and lying frames')
    assert.match(interior.bartenderImage, /bar-bartender-sheet\.png/)
    assert.equal(interior.bartenderSize, '400% 200%')
    assert.equal(interior.bartenderAnimation, 'bar-polish')
    const bartenderPositions = interior.bartenderSamples.map(sample => `${sample.x} ${sample.y}`)
    assert.ok(new Set(bartenderPositions).size >= 5, 'bartender animation changes pose')
    assert.ok(bartenderPositions.some(position => position.startsWith('33.333%')), 'waiting pose is present')
    assert.ok(bartenderPositions.some(position => position.startsWith('66.667%')), 'turned-away record pose is present')
    assert.ok(bartenderPositions.some(position => position.startsWith('100%')), 'drink-making pose is present')
    assert.match(interior.windowMask, /interior-window-mask\.svg/)
    assert.equal(interior.windowCount, 24, 'window carries its own rain streak layer')
    assert.equal(interior.windowAnimation, 'window-rain-fall')
    assert.notEqual(interior.windowStart, interior.windowLater, 'window rain moves between frames')
    assert.match(interior.lampMask, /interior-lamp-mask\.png/)
    assert.equal(interior.lampSrc, '/prototype-interior.png', 'interior lamp glow tracks the approved plate')
    assert.equal(interior.lampAnimation, 'lamp-flicker')
    assert.ok(Math.max(...interior.lampSamples) - Math.min(...interior.lampSamples) >= .08, 'interior lamps breathe visibly')
    assert.ok(Math.max(...interior.lampSamples) <= 1)
    await capture(browser, 'life-interior-375')

    await setViewport(browser, 1280, 800)
    const desktop = await evaluate(`(()=>{
      const room = document.querySelector('.room').getBoundingClientRect()
      const layers = ['.bar-empty-stage', '.window-rain', '.interior-lamp-fx', '.bartender-stage', '.cat-stage'].map(selector => {
        const rect = document.querySelector(selector).getBoundingClientRect()
        return rect.left >= room.left - 1 && rect.right <= room.right + 1
          && rect.top >= room.top - 1 && rect.bottom <= room.bottom + 1
      })
      return {
        viewport: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        layers,
        catalog: (()=>{
          const ui = [...document.querySelectorAll('.bar-toolbar, .bar-frame, .motion-setting, #bar-menu, .simple-link')]
            .filter(el => getComputedStyle(el).display !== 'none')
            .map(el => ({name: el.id || el.className, rect: el.getBoundingClientRect()}))
          const props = [
            ['cat', document.querySelector('.cat-stage')],
            ['sleeve', document.querySelector('#album-sleeve')]
          ].map(([name, el]) => {
            const r = el.getBoundingClientRect()
            return {
              name, rect: r,
              inViewport: r.left >= -.5 && r.right <= innerWidth + .5 && r.top >= -.5 && r.bottom <= innerHeight + .5,
              clear: ui.every(item => r.right <= item.rect.left || r.left >= item.rect.right
                || r.bottom <= item.rect.top || r.top >= item.rect.bottom)
            }
          })
          return props
        })(),
        room: room.toJSON(),
        cat: document.querySelector('.cat-stage').getBoundingClientRect().toJSON(),
        sleeve: document.querySelector('#album-sleeve').getBoundingClientRect().toJSON()
      }
    })()`)
    assert.equal(desktop.scrollWidth, desktop.viewport, 'desktop bar has no horizontal overflow')
    assert.ok(desktop.layers.every(Boolean), 'all interior layers stay registered on desktop')
    for (const prop of desktop.catalog) {
      assert.equal(prop.inViewport, true, 'desktop ' + prop.name + ' stays inside the viewport')
      assert.equal(prop.clear, true, 'desktop ' + prop.name + ' is clear of every UI panel')
    }
    assert.ok(desktop.cat.left + desktop.cat.width / 2 < desktop.room.left + desktop.room.width * .5,
      'desktop cat stays on the left bar counter')
    assert.ok(desktop.sleeve.left > desktop.cat.left + desktop.cat.width,
      'desktop album sleeve sits apart on the right')
    await capture(browser, 'life-interior-1280')
  })

test('VIS-19 reduced motion freezes the living extras and failed sprite layers fall back safely',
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
    await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]})
    await send('Page.navigate', {url: app.origin + '/'})
    await waitFor("Boolean(document.querySelector('#knock'))", 'reduced landing')
    const landing = await evaluate(`(()=>{
      const piece = document.querySelector('.noren-piece')
      const drop = document.querySelector('.rain-drop')
      return {
        pieceAnimation: getComputedStyle(piece).animationName,
        pieceTransform: getComputedStyle(piece).transform,
        rainDisplay: getComputedStyle(drop).display,
        rainAnimation: getComputedStyle(document.querySelector('.scene-fx')).animationName,
        lampDisplay: getComputedStyle(document.querySelector('.exterior-lamp-fx')).display
      }
    })()`)
    assert.equal(landing.pieceAnimation, 'none', 'noren panels freeze under reduced motion')
    assert.equal(landing.pieceTransform, 'none')
    assert.equal(landing.rainDisplay, 'none', 'rain overlay is hidden under reduced motion')
    assert.equal(landing.lampDisplay, 'none', 'lamp flicker is hidden under reduced motion')

    await send('Emulation.setEmulatedMedia', {features: []})
    await evaluate("localStorage.setItem('clubKey','A')")
    await send('Page.reload')
    await waitFor(`document.querySelector('#app')?.dataset.screen === 'bar'
      && document.querySelector('#bar-empty-stage')?.complete`, 'full-motion bar')
    const bar = await evaluate(`(()=>{
      const cat = document.querySelector('.cat-sprite')
      const state = animation => animation ? animation.playState : 'none'
      return {
        emptyDisplay: getComputedStyle(document.querySelector('#bar-empty-stage')).display,
        bartenderDisplay: getComputedStyle(document.querySelector('.bartender-stage')).display,
        windowDisplay: getComputedStyle(document.querySelector('.window-rain')).display,
        lampDisplay: getComputedStyle(document.querySelector('.interior-lamp-fx')).display,
        catAnimation: getComputedStyle(cat).animationName,
        catState: state(cat.getAnimations()[0]),
        catBackground: getComputedStyle(cat).backgroundPosition
      }
    })()`)
    assert.equal(bar.emptyDisplay, 'block')
    assert.equal(bar.bartenderDisplay, 'block')
    assert.equal(bar.windowDisplay, 'block')
    assert.equal(bar.lampDisplay, 'block')
    assert.equal(bar.catAnimation, 'cat-tail')
    assert.equal(bar.catState, 'running')

    await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]})
    await waitFor("document.documentElement.dataset.motion === 'reduced'", 'reduced bar view')
    const reducedBar = await evaluate(`(()=>{
      const bartender = document.querySelector('.bartender-sprite')
      const cat = document.querySelector('.cat-sprite')
      return {
        emptyDisplay: getComputedStyle(document.querySelector('#bar-empty-stage')).display,
        bartenderDisplay: getComputedStyle(document.querySelector('.bartender-stage')).display,
        windowDisplay: getComputedStyle(document.querySelector('.window-rain')).display,
        lampDisplay: getComputedStyle(document.querySelector('.interior-lamp-fx')).display,
        bartenderAnimation: getComputedStyle(bartender).animationName,
        bartenderFrame: getComputedStyle(bartender).backgroundPosition,
        catAnimation: getComputedStyle(cat).animationName,
        catFrame: getComputedStyle(cat).backgroundPosition,
        clearDisplay: getComputedStyle(document.querySelector('#sleeve-clear')).display,
        sleeveDisplay: getComputedStyle(document.querySelector('#album-sleeve')).display
      }
    })()`)
    assert.equal(reducedBar.emptyDisplay, 'block', 'static room stage remains under reduced motion')
    assert.equal(reducedBar.bartenderDisplay, 'block', 'bartender remains as a frozen pose')
    assert.equal(reducedBar.bartenderAnimation, 'none', 'bartender stops under reduced motion')
    assert.match(reducedBar.bartenderFrame, /^0% 0%$/, 'static bartender holds the cleaning pose')
    assert.equal(reducedBar.windowDisplay, 'none')
    assert.equal(reducedBar.lampDisplay, 'none')
    assert.equal(reducedBar.catAnimation, 'none', 'cat freezes under reduced motion')
    assert.match(reducedBar.catFrame, /100%/, 'resting cat holds the lying pose')
    assert.notEqual(reducedBar.clearDisplay, 'none', 'left-sleeve clearing patch remains')
    assert.notEqual(reducedBar.sleeveDisplay, 'none', 'right-side sleeve remains under reduced motion')
    await send('Emulation.setEmulatedMedia', {features: []})
    await waitFor("document.documentElement.dataset.motion === 'full'", 'full motion restored')

    // A failed character sheet hides that actor without blanking the room.
    await send('Network.enable')
    await send('Network.setCacheDisabled', {cacheDisabled: true})
    await send('Network.setBlockedURLs', {urls: ['*bar-bartender-sheet.png*']})
    await send('Page.reload', {ignoreCache: true})
    await waitFor(`document.querySelector('#app')?.dataset.screen === 'bar'
      && document.querySelector('#app')?.dataset.bartenderMissing === 'true'
      && document.querySelector('#scene-art')?.complete
      && document.querySelector('#scene-art')?.naturalWidth > 0`, 'bartender sheet fallback')
    const fallback = await evaluate(`(()=>{
      const bartender = document.querySelector('.bartender-stage')
      const empty = document.querySelector('#bar-empty-stage')
      const scene = document.querySelector('#scene-art')
      return {
        bartenderDisplay: getComputedStyle(bartender).display,
        emptyDisplay: getComputedStyle(empty).display,
        sceneLoaded: scene.complete && scene.naturalWidth > 0,
        menu: Boolean(document.querySelector('#bar-menu')),
        overflow: document.documentElement.scrollWidth === document.documentElement.clientWidth
      }
    })()`)
    assert.equal(fallback.bartenderDisplay, 'none', 'missing bartender sprite hides its stage')
    assert.equal(fallback.emptyDisplay, 'none', 'empty stage hides so the baked bartender is not duplicated')
    assert.equal(fallback.sceneLoaded, true, 'bar room remains visible')
    assert.equal(fallback.menu, true, 'bar controls stay usable')
    assert.equal(fallback.overflow, true, 'fallback causes no horizontal overflow')

    await send('Network.setBlockedURLs', {urls: ['*bar-stage-empty.png*']})
    await send('Page.reload', {ignoreCache: true})
    await waitFor(`document.querySelector('#app')?.dataset.screen === 'bar'
      && document.querySelector('#app')?.dataset.stageMissing === 'true'
      && document.querySelector('#scene-art')?.complete
      && document.querySelector('#scene-art')?.naturalWidth > 0`, 'empty stage fallback')
    const stageFallback = await evaluate(`(()=>{
      const empty = document.querySelector('#bar-empty-stage')
      const bartender = document.querySelector('.bartender-stage')
      const scene = document.querySelector('#scene-art')
      return {
        emptyDisplay: getComputedStyle(empty).display,
        bartenderDisplay: getComputedStyle(bartender).display,
        sceneDisplay: getComputedStyle(scene).display,
        sceneLoaded: scene.complete && scene.naturalWidth > 0
      }
    })()`)
    assert.equal(stageFallback.emptyDisplay, 'none', 'failed empty stage is removed')
    assert.equal(stageFallback.bartenderDisplay, 'none', 'animated bartender does not duplicate the baked bartender')
    assert.equal(stageFallback.sceneDisplay, 'block', 'approved static bar art remains as the fallback')
    assert.equal(stageFallback.sceneLoaded, true)
  })
