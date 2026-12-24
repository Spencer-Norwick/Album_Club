import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync, mkdirSync, readFileSync, statSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import worker from '../worker.mjs'
import {recap} from '../public/wrapped-data.mjs'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
const screenshotDir = process.env.WRAPPED_SCREENSHOT_DIR

async function setViewport(browser, width, height) {
  if (width <= 820) await browser.resize(width, height, 1, width, height)
  else await browser.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false, screenWidth: width, screenHeight: height
  })
}

async function capture(browser, name) {
  if (!screenshotDir) return
  mkdirSync(screenshotDir, {recursive: true})
  const shot = await browser.send('Page.captureScreenshot', {format: 'png'})
  writeFileSync(join(screenshotDir, name + '.png'), Buffer.from(shot.data, 'base64'))
}

async function scrollToSection(browser, selector) {
  await browser.evaluate(`(()=>{
    const element = document.querySelector(${JSON.stringify(selector)})
    const y = element.getBoundingClientRect().top + scrollY - (innerWidth <= 620 ? 56 : 62)
    window.scrollTo(0, y)
  })()`)
  await pause(950)
}

async function scrollFlipTo(browser, fraction) {
  await browser.evaluate(`(()=>{
    const section = document.querySelector('#sleeves')
    const top = section.getBoundingClientRect().top + scrollY
    const travel = section.offsetHeight - innerHeight
    window.scrollTo(0, top + travel * ${fraction})
  })()`)
  await pause(650)
}

async function layoutMetrics(browser) {
  return browser.evaluate(`(()=>{
    const root = document.documentElement
    const sections = [...document.querySelectorAll('.chapter, .hero, .finale')].map(el => {
      const rect = el.getBoundingClientRect()
      return {id: el.id, left: rect.left, right: rect.right}
    })
    return {
      width: innerWidth,
      clientWidth: root.clientWidth,
      scrollWidth: root.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      sections
    }
  })()`)
}

test('WRAP-02 demo data fills twelve real albums with four fictional listeners and honest metrics', () => {
  assert.equal(recap.albumCount, 12)
  assert.equal(recap.memberCount, 4)
  assert.equal(recap.reactionCount, 48)
  assert.equal(recap.themeCount, 3)
  assert.equal(new Set(recap.members.map(member => member.id)).size, 4)
  assert.deepEqual(recap.members.map(member => member.picks.length), [3, 3, 3, 3])
  assert.deepEqual(recap.themes.map(theme => theme.weeks.length), [4, 4, 4])

  const expectedAlbums = [
    'Illmatic', 'Blue', 'Master of Puppets', 'In Rainbows',
    'To Pimp a Butterfly', 'Unknown Pleasures', 'Homogenic', 'Loveless',
    'Pink Moon', 'The Miseducation of Lauryn Hill', 'Carrie & Lowell', 'Lateralus'
  ]
  assert.deepEqual(recap.weeks.map(album => album.title), expectedAlbums)

  for (const album of recap.weeks) {
    assert.ok(album.artist && album.note && album.tracks.length >= 8, `metadata for week ${album.week}`)
    assert.equal(new Set(album.tracks).size, album.tracks.length, `unique tracks for week ${album.week}`)
    assert.match(album.cover, /^\/wrapped\/covers\/.+\.jpg$/)
    const cover = join('public', album.cover)
    assert.ok(existsSync(cover), cover + ' exists')
    assert.ok(statSync(cover).size > 20_000, cover + ' has artwork bytes')
    const bytes = readFileSync(cover)
    assert.equal(bytes[0], 0xff)
    assert.equal(bytes[1], 0xd8)
    assert.equal(album.reactions.length, 4)
    assert.deepEqual(
      album.reactions.map(reaction => reaction.member).sort(),
      recap.members.map(member => member.id).sort()
    )
    for (const reaction of album.reactions) {
      assert.ok(reaction.text.split(/\s+/).length >= 25, `week ${album.week} ${reaction.member} has a full reaction`)
      assert.ok(album.tracks.includes(reaction.track), `favorite track is real for week ${album.week}`)
    }
  }

  assert.deepEqual(recap.unanimous.map(album => album.week), [12])
  assert.equal(recap.unanimous[0].topFavorite, 'Lateralus')
  assert.deepEqual(recap.split.map(album => album.week), [4, 5, 6, 11])
  assert.equal(recap.trackOfTheYear.track, 'Lateralus')
  assert.equal(recap.trackOfTheYear.count, 4)
  assert.equal(recap.topTracks[1].track, 'The World Is Yours')
  assert.equal(recap.topTracks[1].count, 2)
  assert.equal(recap.peakWeek.week, 2)
  assert.equal(recap.peakWeek.words, 163)
  assert.equal(recap.quietWeek.week, 7)
  assert.equal(recap.quietWeek.words, 132)
  assert.equal(recap.longestReaction.memberName, 'Alex')
  assert.equal(recap.longestReaction.track, 'Ex-Factor')
  assert.equal(recap.longestReaction.week, 10)
})

test('WRAP-02 alpha app routes to the wrapped showcase', async () => {
  const requested = []
  const env = {
    ASSETS: {
      fetch: async request => {
        requested.push(new URL(request.url).pathname)
        return new Response('asset', {status: 200})
      }
    }
  }
  const response = await worker.fetch(new Request('https://example.org/wrapped'), env)
  assert.equal(response.status, 200)
  assert.deepEqual(requested, ['/wrapped.html'])

  const html = readFileSync('public/wrapped.html', 'utf8')
  assert.match(html, /href="\/wrapped\.css"/)
  assert.match(html, /src="\/wrapped\.mjs"/)
  assert.match(html, /<main id="recap-story"/)
  const app = readFileSync('public/wrapped.mjs', 'utf8')
  assert.match(app, /href="\/"/)
  assert.match(app, /href="\/\?view=simple"/)
  assert.match(readFileSync('local.mjs', 'utf8'), /url\.pathname==='\/wrapped'/)
})

test('WRAP-02 wrapped story animates its data, sleeve wall and album dialog at 375 and 1280 px',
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

    for (const [width, height, label] of [[375, 812, '375'], [1280, 800, '1280']]) {
      await setViewport(browser, width, height)
      await send('Page.navigate', {url: app.origin + '/wrapped'})
      await waitFor("document.documentElement?.dataset.wrappedReady === 'true' && document.querySelectorAll('.flip-card').length === 12", 'wrapped ready at ' + label)
      await waitFor("[...document.querySelectorAll('.hero-sheet-item img')].every(img => img.complete && img.naturalWidth > 0)", 'hero contact sheet at ' + label)
      await pause(1300)

      const initial = await evaluate(`(()=>({
        albums: document.querySelectorAll('.hero-sheet-item').length,
        wheel: document.querySelectorAll('.groove-node').length,
        moods: document.querySelectorAll('.mood-point').length,
        sleeves: document.querySelectorAll('.flip-card').length,
        weeks: document.querySelectorAll('.chorus-week').length,
        profiles: document.querySelectorAll('.profile-card').length,
        notes: document.querySelectorAll('.note-card').length,
        reactions: document.querySelectorAll('.ledger-reaction').length,
        counters: [...document.querySelectorAll('.hero-stat strong')].map(el => el.textContent),
        title: document.querySelector('.hero-title')?.textContent
      }))()`)
      assert.deepEqual(initial, {
        albums: 12,
        wheel: 12,
        moods: 12,
        sleeves: 12,
        weeks: 12,
        profiles: 4,
        notes: 6,
        reactions: 48,
        counters: ['12', '48', '4', '3'],
        title: 'Wrapped'
      })
      let metrics = await layoutMetrics(browser)
      assert.equal(metrics.scrollWidth, metrics.clientWidth, label + ' hero has no horizontal overflow')
      assert.equal(metrics.bodyScrollWidth, metrics.clientWidth, label + ' body fits viewport')
      assert.ok(metrics.clientWidth <= width && metrics.clientWidth >= width - 20, label + ' client width fits')
      await capture(browser, label + '-hero')

      await scrollToSection(browser, '.groove-card')
      await waitFor("document.querySelector('.groove-card').classList.contains('is-visible')", 'groove reveal at ' + label)
      await pause(2200)
      const groove = await evaluate(`(()=>({
        nodes: [...document.querySelectorAll('.groove-node')].map(node => Number(getComputedStyle(node).opacity)),
        arcs: [...document.querySelectorAll('.groove-arc')].map(arc => Number(getComputedStyle(arc).strokeDashoffset)),
        dots: [...document.querySelectorAll('.groove-dot')].map(dot => Number(getComputedStyle(dot).opacity))
      }))()`)
      assert.equal(groove.nodes.length, 12)
      assert.equal(groove.nodes.filter(value => value > .95).length, 12)
      assert.equal(groove.arcs.filter(value => Math.abs(value) < .1).length, 3)
      assert.equal(groove.dots.filter(value => value > .95).length, 48)
      await capture(browser, label + '-groove')

      await scrollToSection(browser, '.mood-card')
      await waitFor("document.querySelector('.mood-card').classList.contains('is-visible')", 'mood map reveal at ' + label)
      await pause(1400)
      const mood = await evaluate(`(()=>({
        points: [...document.querySelectorAll('.mood-point')].map(point => Number(getComputedStyle(point).opacity)),
        active: document.querySelector('.mood-spotlight strong')?.textContent,
        plot: (() => { const r = document.querySelector('.mood-plot').getBoundingClientRect(); return {left: r.left, right: r.right} })()
      }))()`)
      assert.equal(mood.points.filter(value => value > .95).length, 12)
      assert.equal(mood.active, 'Lateralus')
      assert.ok(mood.plot.left >= -1 && mood.plot.right <= width + 1, label + ' mood plot stays in card')
      await capture(browser, label + '-map')

      await scrollFlipTo(browser, .3055)
      await waitFor("document.querySelector('#flip-stage').dataset.phase === 'stream'", 'flipbook stream at ' + label)
      await pause(450)
      const stream = await evaluate(`(()=>{
        const card = document.querySelectorAll('.flip-card')[5].getBoundingClientRect()
        const caption = document.querySelector('#flip-caption')
        return {
          caption: caption.textContent.replace(/\\s+/g, ' ').trim(),
          opacity: Number(getComputedStyle(caption).opacity),
          card: {left: card.left, right: card.right, top: card.top, bottom: card.bottom},
          title: document.querySelector('.flip-title-stream').textContent.replace(/\\s+/g, ' ').trim()
        }
      })()`)
      assert.match(stream.caption, /Week 06.*Unknown Pleasures.*Joy Division.*Maya/i)
      assert.ok(stream.opacity > .9, label + ' stream caption is visible')
      assert.ok(stream.card.left >= -1 && stream.card.right <= width + 1, label + ' centered stream sleeve fits')
      assert.match(stream.title, /One record at a time/i)
      await capture(browser, label + '-flip-stream')

      await scrollFlipTo(browser, .97)
      await waitFor("document.querySelector('#flip-stage').dataset.phase === 'settled'", 'flipbook settled at ' + label)
      await waitFor("[...document.querySelectorAll('.flip-card img')].every(img => img.complete && img.naturalWidth > 0)", 'all sleeves loaded at ' + label)
      await pause(550)
      const settled = await evaluate(`(()=>{
        const cards = [...document.querySelectorAll('.flip-card')].map(card => {
          const rect = card.getBoundingClientRect()
          return {left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2}
        })
        const rows = [...new Set(cards.map(card => Math.round(card.cy)))]
        const cols = [...new Set(cards.map(card => Math.round(card.cx)))]
        return {
          cards, rows: rows.length, cols: cols.length,
          captionOpacity: Number(getComputedStyle(document.querySelector('#flip-caption')).opacity),
          infoOpacity: Number(getComputedStyle(document.querySelector('.flip-settled-info')).opacity),
          title: document.querySelector('.flip-title-settled').textContent.replace(/\\s+/g, ' ').trim(),
          phase: document.querySelector('#flip-stage').dataset.phase
        }
      })()`)
      assert.equal(settled.cards.length, 12)
      assert.deepEqual([settled.rows, settled.cols], width < 680 ? [4, 3] : [3, 4])
      assert.ok(settled.cards.every(card => card.left >= -1 && card.right <= width + 1 && card.top >= 0 && card.bottom <= height + 1), label + ' all twelve sleeves are in the overhead view')
      assert.ok(settled.captionOpacity < .1, label + ' stream caption hides when settled')
      assert.ok(settled.infoOpacity > .9, label + ' settled hint appears')
      assert.match(settled.title, /All twelve, laid flat/i)
      metrics = await layoutMetrics(browser)
      assert.equal(metrics.scrollWidth, metrics.clientWidth, label + ' settled sleeves have no horizontal overflow')
      await capture(browser, label + '-flip-grid')

      await evaluate("document.querySelector('.flip-card').click()")
      await waitFor("document.querySelector('#album-dialog')?.open && document.querySelectorAll('.dialog-reaction').length === 4", 'album dialog opens at ' + label)
      const dialog = await evaluate(`(()=>({
        title: document.querySelector('#album-dialog-title')?.textContent,
        reactions: document.querySelectorAll('.dialog-reaction').length,
        cover: document.querySelector('.dialog-cover')?.getAttribute('src'),
        dialogScroll: document.querySelector('#album-dialog').scrollHeight,
        dialogClient: document.querySelector('#album-dialog').clientHeight
      }))()`)
      assert.equal(dialog.title, 'Illmatic')
      assert.equal(dialog.reactions, 4)
      assert.equal(dialog.cover, '/wrapped/covers/01-illmatic.jpg')
      assert.ok(dialog.dialogScroll >= dialog.dialogClient)
      await evaluate("document.querySelector('#album-dialog-close').click()")
      await waitFor("!document.querySelector('#album-dialog').open", 'album dialog closes at ' + label)
      await waitFor("document.activeElement?.classList.contains('flip-card')", 'album dialog restores focus at ' + label)

      await scrollToSection(browser, '.volume-card')
      await waitFor("document.querySelector('.volume-card').classList.contains('is-visible')", 'volume chart reveal at ' + label)
      await pause(2300)
      const room = await evaluate(`(()=>({
        lines: document.querySelectorAll('.volume-line').length,
        offset: [...document.querySelectorAll('.volume-line')].map(line => Number(getComputedStyle(line).strokeDashoffset)),
        dots: [...document.querySelectorAll('.volume-dot')].map(dot => Number(getComputedStyle(dot).opacity)),
        tracks: document.querySelectorAll('.track-row').length,
        svgText: document.querySelector('.volume-svg')?.textContent || ''
      }))()`)
      assert.equal(room.lines, 4)
      assert.equal(room.offset.filter(value => Math.abs(value) < .1).length, 4)
      assert.equal(room.dots.filter(value => value > .95).length, 48)
      assert.equal(room.tracks, 6)
      assert.doesNotMatch(room.svgText, /NaN/)
      await capture(browser, label + '-room')
      await scrollToSection(browser, '.chorus-card')
      await waitFor("document.querySelector('.chorus-card').classList.contains('is-visible')", 'chorus chart reveal at ' + label)
      await pause(1700)
      const chorus = await evaluate(`(()=>({
        dots: document.querySelectorAll('.chorus-dot').length,
        opacity: [...document.querySelectorAll('.chorus-dot')].map(dot => Number(getComputedStyle(dot).opacity)),
        trackBars: [...document.querySelectorAll('.track-bar i')].map(bar => Number(getComputedStyle(bar).transform) || bar.getBoundingClientRect().width)
      }))()`)
      assert.equal(chorus.dots, 48)
      assert.equal(chorus.opacity.filter(value => value > .95).length, 48)
      assert.ok(chorus.trackBars.every(value => value > 0), label + ' favorite-track bars render')

      await scrollToSection(browser, '.profile-grid')
      await waitFor("document.querySelector('#voices .profile-card')?.classList.contains('is-visible')", 'voices reveal at ' + label)
      await pause(500)
      await capture(browser, label + '-voices')
      await scrollToSection(browser, '.notes-grid')
      await waitFor("document.querySelector('#notes .note-card')?.classList.contains('is-visible')", 'field notes reveal at ' + label)
      await pause(500)
      await capture(browser, label + '-notes')
      await scrollToSection(browser, '.finale-card')
      await waitFor("document.querySelector('.finale-card').classList.contains('is-visible')", 'finale reveal at ' + label)
      await pause(500)
      const finale = await evaluate(`(()=>({
        title: document.querySelector('#finale-title').textContent.replace(/\\s+/g, ' ').trim(),
        track: document.querySelector('.finale-top-track strong')?.textContent,
        mosaic: document.querySelectorAll('.finale-mosaic img').length,
        ledger: document.querySelectorAll('.ledger-reaction').length
      }))()`)
      assert.match(finale.title, /Same time next Monday\.?/i)
      assert.equal(finale.track, 'Lateralus')
      assert.equal(finale.mosaic, 12)
      assert.equal(finale.ledger, 48)
      await capture(browser, label + '-finale')
      metrics = await layoutMetrics(browser)
      assert.equal(metrics.scrollWidth, metrics.clientWidth, label + ' final page has no horizontal overflow')
      assert.equal(metrics.bodyScrollWidth, metrics.clientWidth, label + ' final body fits viewport')
      assert.ok(metrics.sections.every(section => section.left >= -1 && section.right <= width + 1), label + ' chapter bounds fit')
    }
  })

test('WRAP-02 reduced motion reveals a complete static sleeve grid and all content',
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
    await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]})

    for (const [width, height, label] of [[375, 812, '375'], [1280, 800, '1280']]) {
      await setViewport(browser, width, height)
      await send('Page.navigate', {url: app.origin + '/wrapped'})
      await waitFor("document.documentElement?.dataset.wrappedReady === 'true'", 'reduced wrapped ready at ' + label)
      await pause(250)
      const reduced = await evaluate(`(()=>{
        const section = document.querySelector('#sleeves')
        const stage = document.querySelector('#flip-stage')
        const cards = [...document.querySelectorAll('.flip-card')].map(card => {
          const rect = card.getBoundingClientRect()
          return {left: rect.left, right: rect.right, width: rect.width, height: rect.height, transform: card.style.transform, inlineWidth: card.style.width}
        })
        return {
          motion: document.documentElement.dataset.motion,
          phase: stage.dataset.phase,
          sectionHeight: section.getBoundingClientRect().height,
          display: getComputedStyle(document.querySelector('#flip-deck')).display,
          reveals: [...document.querySelectorAll('[data-reveal]')].map(el => Number(getComputedStyle(el).opacity)),
          cards,
          toggleDisabled: document.querySelector('[data-motion-toggle]').disabled,
          captionOpacity: Number(getComputedStyle(document.querySelector('#flip-caption')).opacity),
          infoOpacity: Number(getComputedStyle(document.querySelector('.flip-settled-info')).opacity)
        }
      })()`)
      assert.equal(reduced.motion, 'reduced')
      assert.equal(reduced.phase, 'static')
      assert.ok(reduced.sectionHeight < 1400, label + ' static sleeve section is not scroll-pinned')
      assert.equal(reduced.display, 'grid')
      assert.equal(reduced.toggleDisabled, true)
      assert.ok(reduced.reveals.every(value => value > .95), label + ' all content is immediately visible')
      assert.equal(reduced.cards.length, 12)
      assert.ok(reduced.cards.every(card => card.left >= -1 && card.right <= width + 1 && card.width > 30 && card.height > 30), label + ' static sleeves fit viewport')
      assert.ok(reduced.cards.every(card => !card.transform && !card.inlineWidth), label + ' reduced sleeves have no scroll transforms')
      assert.ok(reduced.captionOpacity < .1, label + ' stream caption stays hidden')
      assert.ok(reduced.infoOpacity > .9, label + ' grid hint is visible')
      await capture(browser, label + '-reduced-sleeves')
    }
  })

test('WRAP-03 wrapped demo link appears in the bar menu of the flagged club alone',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })

    const today = new Date()
    const mondayOffset = (today.getUTCDay() + 6) % 7
    const start = new Date(Date.UTC(
      today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - mondayOffset
    )).toISOString().slice(0, 10)
    const flagged = await app.call('A', 'campaigns', {
      name: 'EOY 2026 Album Club', start, weeks: 4, members: [1, 2]
    })
    await app.env.DB.prepare('INSERT INTO campaign_tools(campaign,tool) VALUES(?,?)')
      .bind(flagged.id, 'wrapped').run()

    app.setCampaign(flagged.id)
    assert.deepEqual((await app.call('A', 'club')).tools, ['wrapped'])
    assert.deepEqual((await app.call('B', 'club')).tools, ['wrapped'])
    app.setCampaign(1)
    assert.deepEqual((await app.call('A', 'club')).tools, [])

    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    const {identifier: authScript} = await send('Page.addScriptToEvaluateOnNewDocument', {source: "localStorage.setItem('clubKey','A')"})

    const openMenu = async () => {
      await waitFor("document.querySelector('#bar-menu') && document.querySelector('#app')?.dataset.screen === 'bar'", 'bar ready')
      await evaluate("document.querySelector('#bar-menu').click()")
      await waitFor("document.querySelector('#account')?.open", 'bar menu open')
    }

    for (const [width, height, label] of [[375, 812, '375'], [1280, 800, '1280']]) {
      await setViewport(browser, width, height)

      await send('Page.navigate', {url: app.origin + '/?club=' + flagged.id})
      await openMenu()
      const flaggedLink = await evaluate(`(()=>{
        const link = document.querySelector('#wrapped-demo')
        return {
          exists: Boolean(link),
          text: link?.textContent.trim(),
          href: link?.getAttribute('href'),
          inMenu: Boolean(link?.closest('#account')),
          club: document.querySelector('#account p:nth-of-type(2) strong')?.textContent
        }
      })()`)
      assert.deepEqual(flaggedLink, {
        exists: true,
        text: 'Wrapped Demo ↗',
        href: '/wrapped',
        inMenu: true,
        club: 'EOY 2026 Album Club'
      }, label + ' flagged EOY club menu has the Wrapped Demo link')
      await evaluate("document.querySelector('#close-menu').click()")

      await send('Page.navigate', {url: app.origin + '/?club=1'})
      await openMenu()
      const otherClub = await evaluate(`(()=>({
        club: document.querySelector('#account p:nth-of-type(2) strong')?.textContent,
        link: Boolean(document.querySelector('#wrapped-demo'))
      }))()`)
      assert.deepEqual(otherClub, {club: 'Album Club 2027', link: false}, label + ' other club menu has no Wrapped Demo link')
      await evaluate("document.querySelector('#close-menu').click()")

      await send('Page.navigate', {url: app.origin + '/simple?club=' + flagged.id})
      await waitFor("Boolean(document.querySelector('#now'))", 'simple ready')
      assert.equal(await evaluate("Boolean(document.querySelector('#wrapped-demo'))"), false, label + ' Simple has no Wrapped Demo menu link')
    }

    await setViewport(browser, 375, 812)
    await send('Page.removeScriptToEvaluateOnNewDocument', {identifier: authScript})
    await evaluate("localStorage.setItem('clubKey','B')")
    await send('Page.navigate', {url: app.origin + '/?club=' + flagged.id})
    await openMenu()
    assert.equal(await evaluate("document.querySelector('#wrapped-demo')?.getAttribute('href')"), '/wrapped', 'listener B also sees the scoped Wrapped Demo link')
  })
