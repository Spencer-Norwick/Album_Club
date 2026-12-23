import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

async function setViewport(browser, width, height) {
  if (width <= 820) await browser.resize(width, height, 1, width, height)
  else await browser.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false, screenWidth: width, screenHeight: height
  })
}

async function capture(browser, name) {
  const dir = process.env.BAR_PREVIOUS_SCREENSHOT_DIR
  if (!dir) return
  await new Promise(resolve => setTimeout(resolve, 250))
  mkdirSync(dir, {recursive: true})
  const shot = await browser.send('Page.captureScreenshot', {format: 'png'})
  writeFileSync(join(dir, name + '.png'), Buffer.from(shot.data, 'base64'))
}

function mondayStart(weeksBack = 0) {
  const today = new Date()
  const mondayOffset = (today.getUTCDay() + 6) % 7
  return new Date(Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate() - mondayOffset - weeksBack * 7
  )).toISOString().slice(0, 10)
}

async function putCover(app, key, campaignId, week, file = 'docs/art/blue.jpg') {
  const response = await fetch(app.origin + '/api/cover/' + week, {
    method: 'PUT',
    headers: {
      Authorization: 'Bearer ' + key,
      'X-Campaign': String(campaignId),
      'Content-Type': 'image/jpeg'
    },
    body: readFileSync(join(process.cwd(), file))
  })
  assert.equal(response.status, 200, 'cover PUT for week ' + week + ': ' + await response.text())
}

async function trackCoverRequests(browser) {
  await browser.send('Page.addScriptToEvaluateOnNewDocument', {source: `
    (() => {
      const nativeFetch = window.fetch.bind(window)
      window.__coverRequests = []
      window.__coverGate = null
      window.fetch = async (input, init) => {
        const raw = typeof input === 'string' ? input : input?.url || ''
        let path = ''
        try { path = new URL(raw, location.href).pathname } catch {}
        if (path.startsWith('/api/cover/')) {
          window.__coverRequests.push(path)
          const gate = window.__coverGate
          if (gate && gate.path === path) {
            window.__coverGate = null
            await gate.wait
          }
        }
        return nativeFetch(input, init)
      }
    })()
  `})
}

async function openBar(browser, app, campaignId, key) {
  const {identifier} = await browser.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `localStorage.setItem('clubKey', ${JSON.stringify(key)})`
  })
  await browser.send('Page.navigate', {url: app.origin + '/prototype.html?club=' + campaignId})
  await browser.waitFor(
    "document.querySelector('#app')?.dataset.screen === 'bar' && document.querySelector('#album-title')?.textContent.trim() && document.querySelector('#scene-art')?.naturalWidth > 0 && document.querySelector('.greeting')?.textContent.includes('Listener " + key + "')",
    key + ' at the bar'
  )
  await browser.send('Page.removeScriptToEvaluateOnNewDocument', {identifier})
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
  const frames = [...document.querySelectorAll('article.bar-frame, dialog[open].bar-frame')].map(el => {
    const rect = el.getBoundingClientRect()
    return {
      id: el.id,
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      clientWidth: el.clientWidth,
      scrollWidth: el.scrollWidth,
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight
    }
  })
  return {
    clientWidth: vw,
    scrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    outside,
    frames
  }
})()`)

function assertFits(metrics, width, label) {
  assert.ok(metrics.clientWidth <= width && metrics.clientWidth >= width - 20, label + ' client width fits')
  assert.equal(metrics.scrollWidth, metrics.clientWidth, label + ' document has no horizontal overflow')
  assert.ok(metrics.bodyScrollWidth <= metrics.clientWidth, label + ' body has no horizontal overflow')
  assert.deepEqual(metrics.outside, [], label + ' visible elements stay inside the viewport')
  for (const frame of metrics.frames) {
    assert.ok(frame.left >= -0.5 && frame.right <= width + 0.5, label + ' frame stays inside the viewport')
    assert.ok(frame.scrollWidth <= frame.clientWidth + 1, label + ' frame content has no horizontal overflow')
  }
}

async function assertRestingRoom(browser, width) {
  const scene = await browser.evaluate(`(()=>{
    const img = document.querySelector('#scene-art')
    const r = img.getBoundingClientRect()
    const clear = (x, y) => document.elementFromPoint(r.left + r.width * x / 1024, r.top + r.height * y / 1536) === img
    const visible = selectorText => {
      const el = document.querySelector(selectorText)
      if (!el) return false
      const box = el.getBoundingClientRect()
      return box.top >= 0 && box.bottom <= innerHeight && box.width > 0 && box.height > 0
        && el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))
    }
    const actions = ['#listen', '#write-review', '#club-notes']
    const previous = document.querySelector('#previous-pick')
    return {
      ratio: r.width / r.height,
      face: [650, 735, 810].every(x => [430, 520, 605].every(y => clear(x, y))),
      counter: [520, 640, 760, 880].every(x => [1040, 1100, 1150].every(y => clear(x, y))),
      hidden: ['#album-title', '.artist', '.selector-line', '.theme', '#album-cover', ...actions].filter(selectorText => !visible(selectorText)),
      targets: actions.every(selectorText => document.querySelector(selectorText)?.getBoundingClientRect().height >= 44),
      previousTarget: previous ? previous.getBoundingClientRect().height >= 44 : null,
      previousInView: previous ? visible('#previous-pick') : null,
      scroll: scrollY
    }
  })()`)
  assert.equal(scene.face, true, width + ' bartender face remains unobstructed at rest')
  assert.equal(scene.counter, true, width + ' counter remains unobstructed at rest')
  assert.ok(Math.abs(scene.ratio - 2 / 3) < .001, 'room painting keeps its proportions')
  assert.equal(scene.scroll, 0, width + ' resting bar stays scrolled to the top')
  assert.deepEqual(scene.hidden, [], width + ' current record and actions remain visible')
  assert.ok(scene.targets, width + ' current actions keep 44 px targets')
  if (scene.previousTarget !== null) {
    assert.equal(scene.previousTarget, true, width + ' previous-pick trigger has a 44 px target')
    assert.equal(scene.previousInView, true, width + ' previous-pick trigger is visible')
  }
  assertFits(await pageMetrics(browser), width, width + ' px resting bar')
}

test('VIS-14 previous pick opens locally with album details and attributed notes',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    const campaign = await app.call('A', 'campaigns', {
      name: 'Previous Pick Club', start: mondayStart(2), weeks: 6, members: [1, 2]
    })
    app.setCampaign(campaign.id)
    await app.call('A', 'theme', {week: 2, theme: 'After dark'})
    await app.call('A', 'pick', {week: 1, title: 'Opening Night', artist: 'The First Band'})
    await app.call('A', 'pick', {
      week: 2,
      title: 'High Country',
      artist: 'Mara Vale',
      link: 'https://example.org/high-country',
      note: 'A quiet start to the season.'
    })
    await putCover(app, 'A', campaign.id, 2)
    await app.call('B', 'review', {week: 2, reaction: 'Warm strings for a cold evening.', track: 'First Light'})
    await app.call('C', 'review', {week: 2, reaction: 'The title track stayed with me.', track: 'High Country'})
    await app.call('A', 'pick', {
      week: 3,
      title: 'Blue Hour',
      artist: 'The Dusk Ensemble',
      link: 'https://example.org/blue-hour'
    })

    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    await trackCoverRequests(browser)
    await setViewport(browser, 375, 812)
    await openBar(browser, app, campaign.id, 'A')
    const urlBefore = await evaluate('location.href')
    assert.equal(await evaluate("document.querySelector('article.bar-frame').dataset.week"), '3')
    assert.equal(await evaluate("document.querySelector('#app').dataset.viewedWeek"), '3')
    assert.equal(await evaluate("document.querySelector('#album-title').textContent"), 'Blue Hour')
    assert.equal(await evaluate("document.querySelector('#previous-pick').getAttribute('aria-label')"), 'View previous pick from week 02: High Country')

    await evaluate("document.querySelector('#previous-pick').focus()")
    assert.equal(await evaluate('document.activeElement.id'), 'previous-pick')
    await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13})
    await send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13})
    await waitFor("document.querySelector('#previous-record')?.open && document.activeElement.id === 'back-to-current'", 'keyboard opens previous record')
    await waitFor("document.querySelector('#previous-cover')?.naturalWidth === 800 && document.querySelector('#previous-cover')?.getAttribute('src').startsWith('blob:')", 'previous cover loads')

    const details = await evaluate(`(()=>{
      const dialog = document.querySelector('#previous-record')
      const text = selectorText => dialog.querySelector(selectorText)?.textContent.replace(/\\s+/g, ' ').trim() ?? ''
      const link = dialog.querySelector('#previous-listen')
      return {
        open: dialog.open,
        modal: dialog.matches(':modal'),
        labelledby: dialog.getAttribute('aria-labelledby'),
        week: dialog.dataset.week,
        heading: text('#previous-title'),
        weekText: text('#previous-week'),
        title: text('#previous-album-title'),
        artist: text('.previous-record .artist'),
        selector: text('.previous-record .selector-line'),
        theme: text('.previous-record .theme'),
        note: text('.album-note'),
        link: {
          href: link?.getAttribute('href'),
          target: link?.getAttribute('target'),
          rel: link?.getAttribute('rel'),
          label: link?.getAttribute('aria-label'),
          text: link?.textContent.trim()
        },
        notes: [...dialog.querySelectorAll('.note-item')].map(item => item.innerText.replace(/\\s+/g, ' ').trim()),
        editControls: dialog.querySelectorAll('#edit-album, #change-cover, #edit-review, #write-review, #add-album').length,
        cover: {
          src: dialog.querySelector('#previous-cover').getAttribute('src'),
          alt: dialog.querySelector('#previous-cover').getAttribute('alt')
        },
        current: {
          week: document.querySelector('article.bar-frame').dataset.week,
          viewedWeek: document.querySelector('#app').dataset.viewedWeek,
          title: document.querySelector('#album-title').textContent,
          editWeek: document.querySelector('article.bar-frame').contains(document.querySelector('#edit-album'))
        }
      }
    })()`)
    assert.equal(details.open, true)
    assert.equal(details.modal, true, 'previous record opens as a native modal dialog')
    assert.equal(details.labelledby, 'previous-title')
    assert.equal(details.week, '2')
    assert.equal(details.heading, 'Previous pick')
    assert.match(details.weekText, /Week 02/)
    assert.equal(details.title, 'High Country')
    assert.equal(details.artist, 'Mara Vale')
    assert.match(details.selector, /Selected by Listener B/)
    assert.match(details.theme, /After dark/)
    assert.equal(details.note, 'A quiet start to the season.')
    assert.deepEqual(details.link, {
      href: 'https://example.org/high-country',
      target: '_blank',
      rel: 'noreferrer',
      label: 'Listen to High Country ↗',
      text: 'Listen ↗'
    })
    assert.equal(details.notes.length, 2)
    assert.ok(details.notes.some(note => note.includes('Listener B') && note.includes('Warm strings for a cold evening.') && note.includes('First Light')))
    assert.ok(details.notes.some(note => note.includes('Listener C') && note.includes('The title track stayed with me.') && note.includes('High Country')))
    assert.equal(details.editControls, 0, 'previous record offers no editing actions')
    assert.equal(details.cover.src.slice(0, 5), 'blob:')
    assert.equal(details.cover.alt, 'Album cover for the previous pick')
    assert.deepEqual(details.current, {week: '3', viewedWeek: '3', title: 'Blue Hour', editWeek: true})
    assert.deepEqual(await evaluate('window.__coverRequests'), ['/api/cover/2'])
    assert.equal(await evaluate('location.href'), urlBefore, 'opening the previous pick changes no URL or route')
    await capture(browser, 'bar-previous-normal-375')

    await evaluate("document.querySelector('#back-to-current').click()")
    await waitFor("!document.querySelector('#previous-record').open && document.activeElement.id === 'previous-pick'", 'return focuses current trigger')
    assert.equal(await evaluate("document.querySelector('#album-title').textContent"), 'Blue Hour')

    await evaluate(`(() => {
      const trigger = document.querySelector('#previous-pick')
      trigger.click()
      document.querySelector('#previous-record').addEventListener('close', () => { window.previousClosed = true }, {once:true})
      document.querySelector('#back-to-current').click()
      trigger.click()
    })()`)
    await waitFor("window.previousClosed && document.querySelector('#previous-record').open && document.querySelector('#previous-cover').src.startsWith('blob:')", 'reopening immediately keeps the new cover')
    await evaluate("document.querySelector('#back-to-current').click()")
    await setViewport(browser, 1280, 800)
    await new Promise(resolve => setTimeout(resolve, 150))
    await evaluate("document.querySelector('#previous-pick').click()")
    await waitFor("document.querySelector('#previous-record')?.open", 'previous record opens at desktop width')
    await waitFor("document.querySelector('#previous-cover')?.getAttribute('src').startsWith('blob:')", 'previous cover loads at desktop width')
    assertFits(await pageMetrics(browser), 1280, '1280 px normal previous record')
    await capture(browser, 'bar-previous-normal-1280')
    await evaluate("document.querySelector('#back-to-current').click()")
    await waitFor("!document.querySelector('#previous-record').open && document.activeElement.id === 'previous-pick'", 'desktop return focuses trigger')
    await setViewport(browser, 375, 812)
    await new Promise(resolve => setTimeout(resolve, 150))

    await evaluate("document.querySelector('#previous-pick').click()")
    await waitFor("document.querySelector('#previous-record')?.open && document.activeElement.id === 'back-to-current'", 'reopen previous record')
    await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9})
    await waitFor("document.activeElement.id === 'previous-listen'", 'Tab reaches previous listening link')
    await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27})
    await waitFor("!document.querySelector('#previous-record').open && document.activeElement.id === 'previous-pick'", 'Escape returns to current record trigger')
    await send('Page.bringToFront')
    assert.equal(await evaluate(`(async () => {
      document.querySelector('#previous-pick').click()
      document.querySelector('#previous-listen').focus()
      await new Promise(requestAnimationFrame)
      return document.activeElement.id
    })()`), 'previous-listen', 'opening does not pull focus back from Listen')
    await evaluate("document.querySelector('#back-to-current').click()")

    await evaluate("document.querySelector('#edit-album').click()")
    await waitFor("document.querySelector('#form-card')?.open && document.querySelector('#form-eyebrow')?.textContent.includes('Week 03')", 'editing remains on current week')
    assert.equal(await evaluate("document.querySelector('#album-title-field').value"), 'Blue Hour')
    await evaluate("document.querySelector('#form-cancel').click()")
    await waitFor("!document.querySelector('#form-card').open", 'cancel current edit')
    assert.deepEqual(await evaluate('window.__coverRequests'), Array(6).fill('/api/cover/2'), 'only the previous cover is requested across reopen')
  })

test('VIS-14 previous pick respects visibility, missing data and club switches',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    const directory = (await app.call('A', 'campaigns')).directory
    const listenerC = directory.find(person => person.name === 'Listener C').id

    const gapClub = await app.call('A', 'campaigns', {
      name: 'Gap Club', start: mondayStart(3), weeks: 6, members: [1, 2]
    })
    app.setCampaign(gapClub.id)
    await app.call('A', 'membership', {listener: listenerC, action: 'remove', week: 2, history: 'joined'})
    await app.call('A', 'membership', {listener: listenerC, action: 'add', week: 4, history: 'joined'})
    await app.call('A', 'pick', {week: 1, title: 'Opening Act', artist: 'The First Ensemble'})
    await app.call('A', 'pick', {
      week: 2, title: 'Visible Previous', artist: 'The Earlier Ensemble', link: 'https://example.org/visible-previous'
    })
    await app.call('A', 'pick', {week: 3, title: 'Hidden Week Album', artist: 'Secret Artist'})
    await app.call('A', 'pick', {week: 4, title: 'This Week’s Spin', artist: 'The Current Ensemble'})
    await putCover(app, 'A', gapClub.id, 2)
    await putCover(app, 'A', gapClub.id, 3)
    await app.call('B', 'review', {week: 2, reaction: 'Visible attributed note.', track: 'Open Road'})
    await app.call('A', 'review', {week: 3, reaction: 'Hidden attributed note.'})

    const missingPick = await app.call('A', 'campaigns', {
      name: 'Missing Pick Club', start: mondayStart(1), weeks: 4, members: [1, 2]
    })
    app.setCampaign(missingPick.id)
    await app.call('A', 'pick', {week: 2, title: 'Fresh Only', artist: 'The New Ensemble'})

    const firstWeek = await app.call('A', 'campaigns', {
      name: 'First Week Club', start: mondayStart(0), weeks: 4, members: [1, 2]
    })
    app.setCampaign(firstWeek.id)
    await app.call('A', 'pick', {week: 1, title: 'Very First Record', artist: 'The Opening Ensemble'})

    const lateJoin = await app.call('A', 'campaigns', {
      name: 'Late Join', start: mondayStart(5), weeks: 6, members: [1]
    })
    app.setCampaign(lateJoin.id)
    await app.call('A', 'membership', {listener: listenerC, action: 'add', week: 6, history: 'joined'})
    await app.call('A', 'pick', {week: 6, title: 'Only Record', artist: 'New Ensemble'})

    const noCover = await app.call('A', 'campaigns', {
      name: 'No Cover Club', start: mondayStart(1), weeks: 4, members: [1, 2]
    })
    app.setCampaign(noCover.id)
    await app.call('A', 'pick', {week: 1, title: 'Soft Landing', artist: 'Quiet Trio', note: 'No cover or listening link.'})
    await app.call('A', 'pick', {week: 2, title: 'Present Spin', artist: 'The Current Ensemble'})

    const alpha = await app.call('A', 'campaigns', {
      name: 'Alpha Club', start: mondayStart(1), weeks: 4, members: [1, 2]
    })
    app.setCampaign(alpha.id)
    await app.call('A', 'pick', {week: 1, title: 'Alpha Memory', artist: 'The Alpha Band'})
    await app.call('A', 'pick', {week: 2, title: 'Alpha Now', artist: 'The Alpha Ensemble'})
    await putCover(app, 'A', alpha.id, 1)

    const beta = await app.call('A', 'campaigns', {
      name: 'Beta Club', start: mondayStart(1), weeks: 4, members: [1, 2]
    })
    app.setCampaign(beta.id)
    await app.call('A', 'pick', {week: 1, title: 'Beta Memory', artist: 'The Beta Band'})
    await app.call('A', 'pick', {week: 2, title: 'Beta Now', artist: 'The Beta Ensemble'})

    browser = await launchChrome()
    const {send, evaluate, waitFor, wait} = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    await trackCoverRequests(browser)
    await setViewport(browser, 375, 812)

    await openBar(browser, app, gapClub.id, 'C')
    assert.equal(await evaluate("document.querySelector('article.bar-frame').dataset.week"), '4')
    assert.equal(await evaluate("document.querySelector('#album-title').textContent"), 'This Week’s Spin')
    await evaluate('window.__coverRequests = []')
    assert.equal(await evaluate("document.querySelector('#previous-pick').getAttribute('aria-label')"), 'View previous pick from week 02: Visible Previous')
    await evaluate("document.querySelector('#previous-pick').click()")
    await waitFor("document.querySelector('#previous-record')?.open && document.querySelector('#previous-cover')?.naturalWidth === 800 && document.querySelector('#previous-cover')?.getAttribute('src').startsWith('blob:')", 'visible previous record loads')
    const gap = await evaluate(`(()=>{
      const dialog = document.querySelector('#previous-record')
      return {
        week: dialog.dataset.week,
        title: dialog.querySelector('#previous-album-title').textContent,
        notes: [...dialog.querySelectorAll('.note-item')].map(item => item.innerText.replace(/\\s+/g, ' ').trim()),
        appText: document.querySelector('#app').innerText,
        cover: dialog.querySelector('#previous-cover').getAttribute('src').slice(0, 5),
        requests: window.__coverRequests
      }
    })()`)
    assert.equal(gap.week, '2', 'gap resolves to the last visible week before the current week')
    assert.equal(gap.title, 'Visible Previous')
    assert.ok(gap.notes.length === 1 && gap.notes[0].includes('Listener B') && gap.notes[0].includes('Visible attributed note.'))
    assert.equal(gap.appText.includes('Hidden Week Album'), false, 'hidden week pick is never rendered')
    assert.equal(gap.appText.includes('Secret Artist'), false, 'hidden week artist is never rendered')
    assert.equal(gap.appText.includes('Hidden attributed note'), false, 'hidden week note is never rendered')
    assert.equal(gap.cover, 'blob:')
    assert.deepEqual(gap.requests, ['/api/cover/2'], 'only the visible previous cover is requested')
    await evaluate("document.querySelector('#back-to-current').click()")

    await openBar(browser, app, missingPick.id, 'C')
    assert.equal(await evaluate("document.querySelector('article.bar-frame').dataset.week"), '2')
    assert.equal(await evaluate("Boolean(document.querySelector('#previous-pick, #previous-record'))"), false, 'missing previous pick has no trigger')

    await openBar(browser, app, firstWeek.id, 'C')
    assert.equal(await evaluate("document.querySelector('article.bar-frame').dataset.week"), '1')
    assert.equal(await evaluate("Boolean(document.querySelector('#previous-pick, #previous-record, #last'))"), false, 'first week has no previous pick')

    await openBar(browser, app, lateJoin.id, 'C')
    assert.equal(await evaluate("document.querySelector('#album-title').textContent"), 'Only Record')
    assert.equal(await evaluate("Boolean(document.querySelector('#previous-pick, #previous-record'))"), false,
      'the first authorized week cannot be its own previous pick')

    await openBar(browser, app, noCover.id, 'C')
    await evaluate('window.__coverRequests = []')
    await evaluate("document.querySelector('#previous-pick').click()")
    await waitFor("document.querySelector('#previous-record')?.open && document.querySelector('#previous-cover')?.naturalWidth === 800", 'fallback previous cover appears')
    assert.equal(await evaluate("document.querySelector('#previous-album-title').textContent"), 'Soft Landing')
    assert.equal(await evaluate("document.querySelector('#previous-cover').getAttribute('src')"), '/club.jpg')
    assert.equal(await evaluate("document.querySelector('#previous-cover').alt"), 'Club artwork for the previous pick')
    assert.equal(await evaluate("Boolean(document.querySelector('#previous-listen'))"), false, 'no link means no previous Listen action')
    assert.deepEqual(await evaluate('window.__coverRequests'), [], 'missing cover triggers no cover request')

    await openBar(browser, app, alpha.id, 'A')
    assert.equal(await evaluate("document.querySelector('#album-title').textContent"), 'Alpha Now')
    await evaluate(`(()=>{
      window.__coverRequests = []
      window.__coverGate = {path: '/api/cover/1', wait: new Promise(resolve => { window.__releaseDelayedCover = resolve })}
      document.querySelector('#previous-pick').click()
    })()`)
    await waitFor("document.querySelector('#previous-record')?.open && window.__coverRequests.includes('/api/cover/1')", 'alpha previous cover request starts')
    await evaluate(`(()=>{
      const picker = document.querySelector('#club-select')
      picker.value = '${beta.id}'
      picker.dispatchEvent(new Event('change', {bubbles: true}))
    })()`)
    await waitFor("location.search === '?club=" + beta.id + "' && document.querySelector('#album-title')?.textContent === 'Beta Now' && document.querySelector('#previous-record')?.open === false", 'switches to beta while alpha cover is delayed')
    assert.equal(await evaluate("document.querySelector('#app').innerText.includes('Alpha Memory')"), false, 'old club album text is gone after switch')
    assert.equal(await evaluate("document.querySelector('#previous-cover').getAttribute('src')"), '/club.jpg', 'new club previous dialog starts with its own fallback')
    await evaluate('window.__releaseDelayedCover()')
    await wait(250)
    assert.equal(await evaluate("document.querySelector('#previous-record').open"), false, 'stale response does not reopen the old dialog')
    assert.equal(await evaluate("document.querySelector('#previous-cover').getAttribute('src')"), '/club.jpg', 'stale alpha cover does not replace beta artwork')
    await evaluate('window.__coverRequests = []')
    await evaluate("document.querySelector('#previous-pick').click()")
    await waitFor("document.querySelector('#previous-record')?.open && document.querySelector('#previous-album-title')?.textContent === 'Beta Memory'", 'beta previous pick opens')
    assert.equal(await evaluate("document.querySelector('#previous-record').dataset.week"), '1')
    assert.equal(await evaluate("document.querySelector('#previous-album-title').textContent"), 'Beta Memory')
    assert.equal(await evaluate("document.querySelector('#app').innerText.includes('Alpha Memory')"), false)
    assert.deepEqual(await evaluate('window.__coverRequests'), [], 'beta missing cover requests nothing')
  })

test('VIS-14 previous pick fits normal and long titles at 375 and 1280 px',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    const longTitle = 'TheUninterruptedSymphonyForAnExtraordinarilyLongAlbumTitleThatRefusesToFitOnOneLineEvenWhenItHasManyWordsAndNoSpacesAvailable'
    const longArtist = 'TheExtraordinarilyLongNamedOrchestraOfTheNorthernValleyAndItsFriends'
    const longTheme = 'TheLongestMidnightThemeNameThatStillFitsTheLedgerLimitAndWraps'
    const longTrack = 'TheLongClosingTrackNameThatMustWrapWithoutPushingTheDialogWider'
    const campaign = await app.call('A', 'campaigns', {
      name: 'The Unusually Long Previous Record Club', start: mondayStart(1), weeks: 4, members: [1, 2]
    })
    app.setCampaign(campaign.id)
    await app.call('A', 'pick', {
      week: 1,
      title: longTitle,
      artist: longArtist,
      link: 'https://example.org/previous-with-a-long-but-valid-listening-link',
      note: 'A long selector memory for the previous record. ' + 'UnbrokenObservationWithoutSpacesToStressThePreviousDialog'.repeat(4)
    })
    await app.call('A', 'theme', {week: 1, theme: longTheme})
    await putCover(app, 'A', campaign.id, 1)
    await app.call('B', 'review', {week: 1, reaction: 'Short and warm.', track: 'Last Warm Track'})
    await app.call('A', 'review', {
      week: 1,
      reaction: 'The previous record stayed with me for the whole walk home. ' + 'ReflectionWithoutSpacesThatNeedsToWrapSafely'.repeat(28),
      track: longTrack
    })
    await app.call('A', 'pick', {
      week: 2,
      title: 'Blue Hour',
      artist: 'The Dusk Ensemble',
      link: 'https://example.org/blue-hour'
    })

    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    await setViewport(browser, 375, 812)
    await openBar(browser, app, campaign.id, 'B')
    for (const [width, height] of [[375, 812], [1280, 800]]) {
      await setViewport(browser, width, height)
      await evaluate('scrollTo(0, 0)')
      await assertRestingRoom(browser, width)
      assert.equal(await evaluate("document.querySelector('#previous-pick').getAttribute('aria-label')"), 'View previous pick from week 01: ' + longTitle)
      await capture(browser, 'bar-previous-rest-' + width)
      await evaluate("document.querySelector('#previous-pick').click()")
      await waitFor("document.querySelector('#previous-record')?.open && document.querySelector('#previous-cover')?.naturalWidth === 800 && document.querySelector('#previous-cover')?.getAttribute('src').startsWith('blob:')", 'long previous record at ' + width)
      const layout = await evaluate(`(()=>{
        const dialog = document.querySelector('#previous-record')
        const back = document.querySelector('#back-to-current')
        const link = document.querySelector('#previous-listen')
        const title = document.querySelector('#previous-album-title')
        const rect = el => {
          const box = el.getBoundingClientRect()
          return {left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height}
        }
        return {
          dialog: rect(dialog),
          back: rect(back),
          link: rect(link),
          title: {text: title.textContent, scrollWidth: title.scrollWidth, clientWidth: title.clientWidth},
          noteItems: [...dialog.querySelectorAll('.note-item')].map(item => ({scrollWidth: item.scrollWidth, clientWidth: item.clientWidth})),
          clientWidth: dialog.clientWidth,
          scrollWidth: dialog.scrollWidth,
          scrollHeight: dialog.scrollHeight,
          clientHeight: dialog.clientHeight,
          active: document.activeElement.id
        }
      })()`)
      assert.ok(layout.dialog.left >= -0.5 && layout.dialog.right <= width + 0.5, width + ' previous dialog stays inside viewport horizontally')
      assert.ok(layout.dialog.top >= -0.5 && layout.dialog.bottom <= height + 0.5, width + ' previous dialog stays inside viewport vertically')
      assert.ok(layout.clientWidth > 0 && layout.scrollWidth <= layout.clientWidth + 1, width + ' previous dialog has no horizontal overflow')
      assert.ok(layout.back.height >= 44 && layout.back.top >= layout.dialog.top - 0.5 && layout.back.bottom <= layout.dialog.bottom + 0.5, width + ' return action is reachable')
      assert.ok(layout.link.height >= 44, width + ' previous Listening link has a 44 px target')
      assert.equal(layout.title.text, longTitle)
      assert.ok(layout.title.scrollWidth <= layout.title.clientWidth + 1, width + ' long previous title wraps inside dialog')
      assert.ok(layout.noteItems.every(item => item.scrollWidth <= item.clientWidth + 1), width + ' long previous notes wrap inside dialog')
      assert.equal(layout.active, 'back-to-current')
      assertFits(await pageMetrics(browser), width, width + ' px open previous record')
      await capture(browser, 'bar-previous-dialog-' + width)
      await evaluate("document.querySelector('#previous-record').scrollTop = document.querySelector('#previous-record').scrollHeight")
      const end = await evaluate(`(()=>{
        const dialog = document.querySelector('#previous-record')
        const back = document.querySelector('#back-to-current')
        const track = dialog.querySelector('.note-item:last-child .note-track')
        const visible = el => {
          const box = el.getBoundingClientRect()
          return box.top >= dialog.getBoundingClientRect().top - 0.5 && box.bottom <= dialog.getBoundingClientRect().bottom + 0.5
            && el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))
        }
        return {back: visible(back), track: visible(track), scrollTop: dialog.scrollTop}
      })()`)
      assert.equal(end.back, true, width + ' sticky return stays visible at end of notes')
      assert.equal(end.track, true, width + ' last attributed track is reachable at end of notes')
      await capture(browser, 'bar-previous-end-' + width)
      await evaluate("document.querySelector('#back-to-current').click()")
      await waitFor("!document.querySelector('#previous-record').open && document.activeElement.id === 'previous-pick'", 'back returns focus at ' + width)
    }
  })
