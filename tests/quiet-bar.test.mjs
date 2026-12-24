import test from 'node:test'
import assert from 'node:assert/strict'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

test('VIS-20 gestures are separated and recur at randomized 10–15 second intervals', async () => {
  const {gestureTrack} = await import('../public/gestures.mjs')
  // Exercise both extremes, including two actors moving towards the same boundary.
  const early = gestureTrack(0)
  const late = gestureTrack(1)
  let last = 0
  const starts = [0, 0]
  const gaps = new Set()
  for (let turn = 0; turn < 80; turn++) {
    const lane = turn % 2
    const {delay, duration} = (lane ? late : early)([0, 1, .5, .25, 1, 0][turn % 6])
    assert.equal(duration, 3000)
    const interval = delay + (turn < 2 ? 0 : duration)
    if (turn >= 2) {
      assert.ok(interval >= 10000 && interval <= 15000)
      gaps.add(interval)
    }
    starts[lane] += interval
    assert.ok(starts[lane] >= last, 'no simultaneous character actions')
    last = starts[lane] + duration
  }
  assert.ok(gaps.size >= 4)
})

test('VIS-20 cloth edges, fine rain and counter contact stay registered at both widths',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    t.after(() => app.close())
    const browser = await launchChrome()
    t.after(() => browser.close())
    const {send, waitFor, evaluate} = browser
    await send('Page.enable')
    for (const [width, height] of [[375, 812], [1280, 800]]) {
      await send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: width === 375})
      await send('Page.navigate', {url: app.origin + '/'})
      await waitFor("document.querySelector('.rain-drop') && document.querySelector('#knock')", 'rainy entry')
      const outside = await evaluate(`({
        clips: [...document.querySelectorAll('.noren-piece')].map(el => getComputedStyle(el).clipPath),
        lengths: [...document.querySelectorAll('.rain-drop')].map(el => el.offsetHeight),
        periods: [...document.querySelectorAll('.noren-piece, .lamp-fx, .puddle-ring, .overlay-column')]
          .map(el => parseFloat(getComputedStyle(el).animationDuration))
      })`)
      assert.equal(outside.clips.length, 3)
      assert.ok(outside.clips.every(clip => clip.startsWith('polygon(')))
      assert.ok(outside.lengths.every(n => n > 0 && n <= 22))
      assert.ok(outside.periods.every(n => n >= 10 && n <= 15))
      await evaluate("localStorage.setItem('clubKey','A')")
      await send('Page.reload')
      await waitFor("document.querySelector('#album-sleeve')?.naturalWidth > 0", 'counter')
      const inside = await evaluate(`(()=>{
        const rect = selector => document.querySelector(selector).getBoundingClientRect()
        const room = rect('.room')
        const y = value => (value - room.top) * 1536 / room.height
        const cat = rect('.cat-stage')
        const sleeve = rect('#album-sleeve')
        const man = rect('.bartender-sprite')
        return {
          paws: [198, 236].map(row => y(cat.top + cat.height * row / 256)),
          jacket: y(man.top + man.height * 374 / 384),
          edge: getComputedStyle(document.querySelector('.bartender-stage')).clipPath,
          cover: [y(sleeve.top), y(sleeve.bottom)],
          drops: [...document.querySelectorAll('.window-drop')].map(el => el.offsetHeight)
        }
      })()`)
      assert.ok(inside.paws.every(y => y > 1074 && y < 1222), 'paws in front of the whisky')
      assert.ok(inside.jacket >= 1032 && inside.jacket <= 1052)
      assert.match(inside.edge, /32\.8%/, 'apron ends behind the back lip at y=1032')
      assert.ok(inside.cover.every(y => y > 1052 && y < 1222))
      assert.ok(inside.drops.every(n => n > 0 && n <= 12))
      // Interrupt the stagger after one actor has advanced to another gesture.
      await evaluate("document.querySelector('.cat-sprite').getAnimations()[0].finish()")
      await waitFor("document.querySelector('.cat-sprite').style.animationName === 'cat-stretch'", 'stretch queued')
      await evaluate("document.querySelector('#motion-toggle').click()")
      await waitFor("document.querySelector('.cat-sprite').style.animationName === 'cat-tail'", 'gestures reset')
      await evaluate("document.querySelector('#motion-toggle').click()")
      const waits = await evaluate(`[...document.querySelectorAll('.cat-sprite,.bartender-sprite')]
        .map(el => el.getAnimations()[0].effect.getTiming().delay)`)
      assert.ok(Math.abs(waits[0] - waits[1]) >= 3750, 'resumed gestures stay staggered')
      // Simulate returning from a hidden tab after the second duty was queued.
      await evaluate("document.querySelector('.bartender-sprite').getAnimations()[0].finish()")
      await waitFor("document.querySelector('.bartender-sprite').style.animationName === 'bar-blink'", 'blink queued')
      await evaluate("document.dispatchEvent(new Event('visibilitychange'))")
      await waitFor("document.querySelector('.bartender-sprite').style.animationName === 'bar-polish'", 'schedule restarted')
      await evaluate("localStorage.removeItem('clubKey')")
    }
  })
