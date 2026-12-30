import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

test('HOME-01 current pick, theme and previous pick render at 375 and 1280 px',
  {skip:skipWithoutChrome}, async t=>{
  const app = await startAlbumClub()
  let browser
  t.after(async ()=>{
    await browser?.close()
    await app.close()
  })
  const {call, origin, setCampaign} = app
  const today = new Date()
  const mondayOffset = (today.getUTCDay()+6)%7
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()-mondayOffset-7)).toISOString().slice(0,10)
  const currentWeek = 2
  const previous = {title:'High Country', artist:'The First Ensemble', link:'https://example.org/previous', note:'A quiet start to the season.'}
  const currentPick = {title:'Blue Hour', artist:'The Dusk Ensemble', link:'https://example.org/current', note:'This week we are listening after sunset.'}
  const theme = 'Night drive'
  const campaign = await call('A', 'campaigns', {name:'Home Layout Club', start, weeks:8, members:[1,2]})
  setCampaign(campaign.id)
  await call('A', 'pick', {week:1, ...previous})
  await call('A', 'pick', {week:currentWeek, ...currentPick})
  await call('A', 'theme', {week:currentWeek, theme})
  const months = ['January','February','March','April','May','June','July','August','September','October','November','December']
  const month = months[new Date(Date.parse(start)+(currentWeek-1)*604800000).getUTCMonth()]

  const screenshots = process.env.HOME_SCREENSHOT_DIR
  if (screenshots) mkdirSync(screenshots, {recursive:true})
  browser = await launchChrome()
  const {send, evaluate, wait, waitFor, resize} = browser
  const waitForHome = "document.querySelector('h2')?.textContent==='Blue Hour' && Boolean(document.querySelector('#last')) && document.querySelector('.week-navigation-current')?.textContent.includes('Week 02')"
  const inspect = ()=>evaluate(`(()=>{
    const q = selector=>document.querySelector(selector)
    const text = el=>el?.textContent.replace(/\\s+/g,' ').trim() ?? ''
    const rect = el=>{
      const r = el.getBoundingClientRect()
      return {left:r.left, right:r.right, top:r.top, bottom:r.bottom, width:r.width, height:r.height}
    }
    const sleeve = q('.sleeve'), tiles = q('.tiles'), themeTile = q('#theme'), last = q('#last'), weekNav = q('.week-navigation')
    const vw = document.documentElement.clientWidth
    const outside = [...document.querySelectorAll('body *')].filter(el=>{
      const style = getComputedStyle(el)
      if (style.display==='none' || style.visibility==='hidden' || el.closest('dialog:not([open])')) return false
      const r = el.getBoundingClientRect()
      return r.width>0 && (r.right>vw+0.5 || r.left<-0.5)
    }).map(el=>el.tagName+'#'+el.id+'.'+el.className)
    const clipped = [themeTile, last].filter(Boolean).flatMap(el=>{
      const parent = el.getBoundingClientRect()
      return [...el.querySelectorAll('*')].filter(child=>{
        const style = getComputedStyle(child)
        if (style.display==='none' || style.visibility==='hidden') return false
        const r = child.getBoundingClientRect()
        return r.right>parent.right+2 || r.left<parent.left-2 || child.scrollWidth>child.clientWidth+2
      }).map(child=>(el.id || el.className)+' '+child.tagName)
    })
    return {
      innerWidth:window.innerWidth,
      clientWidth:vw,
      scrollWidth:document.documentElement.scrollWidth,
      bodyScrollWidth:document.body.scrollWidth,
      currentTitle:text(q('h2')),
      currentArtist:text(q('h3')),
      themeLabel:text(q('#theme small')),
      themeValue:text(q('#theme strong')),
      themeDisabled:themeTile?.disabled ?? null,
      lastLabel:text(q('#last small')),
      lastTitle:text(q('#last strong')),
      lastText:text(q('#last')),
      lastImage:Boolean(q('#last img[data-week="1"]')),
      lastTag:last?.tagName ?? '',
      lastRole:last?.getAttribute('role') ?? '',
      lastAria:last?.getAttribute('aria-label') ?? '',
      lastHasArrow:last ? /[↗›‹]/.test(last.textContent) : null,
      lastInsideSleeve:Boolean(sleeve && last && sleeve.contains(last)),
      weekNavFirst:Boolean(sleeve && weekNav && sleeve.firstElementChild === weekNav),
      weekNavText:text(weekNav),
      themeInTiles:Boolean(tiles && themeTile && tiles.contains(themeTile)),
      lastInTiles:Boolean(tiles && last && tiles.contains(last)),
      nowCurrent:q('#now')?.getAttribute('aria-current'),
      rects:sleeve && themeTile && last ? {sleeve:rect(sleeve), tiles:rect(tiles), theme:rect(themeTile), last:rect(last), weekNav:rect(weekNav)} : null,
      outside,
      clipped
    }
  })()`)
  const assertContent = (state, label)=>{
    assert.equal(state.currentTitle, currentPick.title, label+' current title')
    assert.equal(state.currentArtist, currentPick.artist, label+' current artist')
    assert.equal(state.themeValue, theme, label+' theme value')
    assert.equal(state.themeLabel, month+' theme ↗', label+' theme label')
    assert.equal(state.themeDisabled, false, label+' owner can edit theme')
    assert.equal(state.lastTitle, previous.title, label+' previous title')
    assert.equal(state.lastLabel, 'Previous pick', label+' previous label')
    assert.ok(state.lastText.includes(previous.artist), label+' previous artist')
    assert.equal(state.lastImage, true, label+' previous artwork')
    assert.equal(state.lastTag, 'ASIDE', label+' previous card is informational instead of a duplicate navigation control')
    assert.equal(state.lastRole, 'note', label+' previous card exposes a note role')
    assert.match(state.lastAria, /^Previous pick from Week 01:/, label+' previous card labels its source week and title')
    assert.equal(state.lastHasArrow, false, label+' previous card has no duplicate arrow')
    assert.equal(state.lastInsideSleeve, false, label+' previous pick is secondary, outside the current sleeve')
    assert.equal(state.weekNavFirst, true, label+' matched week controls sit at the top of the sleeve')
    assert.match(state.weekNavText, /Previous.*Week 01.*Week 02.*Next.*Week 03/, label+' top row exposes Previous, current and Next weeks')
    assert.equal(state.themeInTiles, true, label+' theme tile')
    assert.equal(state.lastInTiles, true, label+' previous tile')
    assert.equal(state.nowCurrent, 'true', label+' current week navigation')
  }
  const assertNoOverflow = (state, label, width)=>{
    assert.equal(state.innerWidth, width, label+' emulated viewport width')
    assert.ok(state.clientWidth<=width && state.clientWidth>=width-20, label+' client width fits the viewport')
    assert.equal(state.scrollWidth, state.clientWidth, label+' document has no horizontal overflow')
    assert.ok(state.bodyScrollWidth<=state.clientWidth, label+' body content fits the viewport')
    assert.deepEqual(state.outside, [], label+' elements extending outside viewport')
    assert.deepEqual(state.clipped, [], label+' clipped tile content')
  }
  const capture = async name=>{
    if (!screenshots) return
    const shot = await send('Page.captureScreenshot', {format:'png', captureBeyondViewport:true})
    writeFileSync(join(screenshots, name), Buffer.from(shot.data, 'base64'))
  }

  await send('Page.enable')
  await send('Emulation.setTimezoneOverride', {timezoneId:'UTC'})
  await send('Page.addScriptToEvaluateOnNewDocument', {source:"localStorage.setItem('clubKey','A')"})
  await resize(375, 812, 1)
  await send('Page.navigate', {url:origin+'/simple?club='+campaign.id})
  await waitFor(waitForHome, 'home content')
  const phone = await inspect()
  await capture('home-375.png')
  assertContent(phone, '375px')
  assertNoOverflow(phone, '375px', 375)
  assert.ok(phone.rects.last.top>=phone.rects.theme.bottom-0.5, '375px previous tile stacks below the theme tile')
  assert.ok(phone.rects.last.top>=phone.rects.sleeve.bottom-0.5, '375px previous tile follows the current sleeve')
  assert.ok(phone.rects.last.width<=phone.rects.sleeve.width+0.5, '375px previous tile is not wider than the current sleeve')
  assert.ok(phone.rects.last.height<phone.rects.sleeve.height, '375px previous tile is visually secondary to the current sleeve')
  assert.ok(phone.rects.weekNav.top>=phone.rects.sleeve.top-0.5 && phone.rects.weekNav.top-phone.rects.sleeve.top<=28, '375px week controls sit at the top of the card')

  await send('Emulation.setDeviceMetricsOverride', {width:1280, height:800, deviceScaleFactor:1, mobile:false, screenWidth:1280, screenHeight:800})
  await wait()
  const desktop = await inspect()
  await capture('home-1280.png')
  assertContent(desktop, '1280px')
  assertNoOverflow(desktop, '1280px', 1280)
  assert.ok(Math.abs(desktop.rects.theme.top-desktop.rects.last.top)<=1, '1280px tiles sit on the same row')
  assert.ok(desktop.rects.last.left>=desktop.rects.theme.right-0.5, '1280px previous tile sits beside the theme tile')
  assert.ok(desktop.rects.last.top>=desktop.rects.sleeve.bottom-0.5, '1280px tiles follow the current sleeve')
  assert.ok(desktop.rects.last.width<desktop.rects.sleeve.width*0.6, '1280px previous tile shares the secondary row and is narrower than the current sleeve')
  assert.ok(desktop.rects.last.height<desktop.rects.sleeve.height, '1280px previous tile is visually secondary to the current sleeve')
})
