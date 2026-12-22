import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {local} from '../local.mjs'
import worker from '../worker.mjs'

const browsers = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/opt/google/chrome/chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser'
].filter(Boolean)
const chromePath = browsers.find(path=>existsSync(path))

test('HOME-01 current pick, theme and previous pick render at 375 and 1280 px',
  {skip:chromePath ? false : 'Chrome not found; set CHROME_PATH to run the home layout check'}, async t=>{
  const root = fileURLToPath(new URL('../', import.meta.url))
  const types = {html:'text/html', css:'text/css', mjs:'text/javascript', png:'image/png', webmanifest:'application/manifest+json', jpg:'image/jpeg'}
  const env = local(':memory:')
  const server = createServer(async (req, res)=>{
    try {
      const url = new URL(req.url, 'http://localhost')
      if (url.pathname.startsWith('/api/')) {
        const parts = []
        for await (const part of req) parts.push(part)
        const body = parts.length ? Buffer.concat(parts) : undefined
        const response = await worker.fetch(new Request(url, {method:req.method, headers:req.headers, body:body || undefined}), env)
        res.writeHead(response.status, Object.fromEntries(response.headers))
        res.end(Buffer.from(await response.arrayBuffer()))
        return
      }
      const file = url.pathname==='/' ? 'index.html' : url.pathname.slice(1)
      if (!/^[\w.-]+$/.test(file)) throw Error('Invalid asset path')
      res.writeHead(200, {'Content-Type':types[file.split('.').pop()] || 'text/plain'})
      res.end(readFileSync(root+'public/'+file))
    } catch (error) {
      res.writeHead(404)
      res.end(String(error))
    }
  })
  await new Promise(resolve=>server.listen(0, '127.0.0.1', resolve))
  const origin = 'http://127.0.0.1:'+server.address().port
  let activeCampaign = 1
  const call = async (key, path, body)=>{
    const response = await fetch(origin+'/api/'+path, {
      method:body ? 'POST' : 'GET',
      headers:{Authorization:'Bearer '+key, 'X-Campaign':String(activeCampaign)},
      body:body ? JSON.stringify(body) : undefined
    })
    if (response.status!==200) assert.fail(path+' returned '+response.status+' '+await response.text())
    return response.json()
  }
  const today = new Date()
  const mondayOffset = (today.getUTCDay()+6)%7
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()-mondayOffset-7)).toISOString().slice(0,10)
  const currentWeek = 2
  const previous = {title:'High Country', artist:'The First Ensemble', link:'https://example.org/previous', note:'A quiet start to the season.'}
  const currentPick = {title:'Blue Hour', artist:'The Dusk Ensemble', link:'https://example.org/current', note:'This week we are listening after sunset.'}
  const theme = 'Night drive'
  const campaign = await call('A', 'campaigns', {name:'Home Layout Club', start, weeks:8, members:[1,2]})
  activeCampaign = campaign.id
  await call('A', 'pick', {week:1, ...previous})
  await call('A', 'pick', {week:currentWeek, ...currentPick})
  await call('A', 'theme', {week:currentWeek, theme})
  const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December']
  const month = MONTHS[new Date(Date.parse(start)+(currentWeek-1)*604800000).getUTCMonth()]

  const profile = mkdtempSync(join(tmpdir(), 'album-club-home-'))
  const screenshots = process.env.HOME_SCREENSHOT_DIR
  if (screenshots) mkdirSync(screenshots, {recursive:true})
  const chrome = spawn(chromePath, [
    '--headless=new', '--remote-debugging-port=0', '--user-data-dir='+profile, '--no-first-run',
    '--no-default-browser-check', '--disable-background-networking', '--disable-gpu',
    ...(process.platform==='linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : []), 'about:blank'
  ], {stdio:['ignore', 'ignore', 'pipe']})
  let stderr = ''
  chrome.stderr.on('data', chunk=>{stderr += chunk})
  let ws
  t.after(async ()=>{
    ws?.close()
    if (chrome.exitCode===null) {
      await new Promise(resolve=>{
        const timer = setTimeout(()=>{chrome.kill('SIGKILL'); resolve()}, 3000)
        timer.unref()
        chrome.once('exit', ()=>{clearTimeout(timer); resolve()})
        chrome.kill()
      })
    }
    await new Promise(resolve=>server.close(resolve))
    try { rmSync(profile, {recursive:true, force:true, maxRetries:3, retryDelay:100}) } catch {}
  })
  let devtools
  for (let i=0; i<200 && !devtools; i++) {
    if (chrome.exitCode!==null) throw Error('Chrome exited before DevTools was ready: '+stderr)
    devtools = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1]
    if (!devtools) await new Promise(resolve=>setTimeout(resolve, 100))
  }
  assert.ok(devtools, 'Chrome did not expose DevTools: '+stderr)
  ws = new WebSocket(devtools)
  await new Promise((resolve, reject)=>{
    ws.addEventListener('open', resolve, {once:true})
    ws.addEventListener('error', ()=>reject(Error('Chrome DevTools connection failed')), {once:true})
  })
  let seq = 0
  const pending = new Map()
  ws.addEventListener('message', event=>{
    const message = JSON.parse(event.data)
    if (!message.id || !pending.has(message.id)) return
    const {resolve, reject} = pending.get(message.id)
    pending.delete(message.id)
    message.error ? reject(Error(JSON.stringify(message.error))) : resolve(message.result)
  })
  const sendRaw = (method, params={}, sessionId)=>new Promise((resolve, reject)=>{
    const id = ++seq
    pending.set(id, {resolve, reject})
    ws.send(JSON.stringify({id, method, params, ...(sessionId ? {sessionId} : {})}))
  })
  const {targetId} = await sendRaw('Target.createTarget', {url:'about:blank'})
  const {sessionId} = await sendRaw('Target.attachToTarget', {targetId, flatten:true})
  const send = (method, params={})=>sendRaw(method, params, sessionId)
  const evaluate = async expression=>{
    const result = await send('Runtime.evaluate', {expression, awaitPromise:true, returnByValue:true})
    if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails))
    return result.result.value
  }
  const waitFor = async (expression, label)=>{
    for (let i=0; i<100; i++) {
      if (await evaluate(expression)) return
      await new Promise(resolve=>setTimeout(resolve, 100))
    }
    throw Error('Timed out waiting for '+label)
  }
  const wait = ()=>new Promise(resolve=>setTimeout(resolve, 100))
  const resize = (width, height, mobile)=>send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor:1, mobile, screenWidth:width, screenHeight:height
  })
  const inspect = ()=>evaluate(`(()=>{
    const q = selector=>document.querySelector(selector)
    const text = el=>el?.textContent.replace(/\\s+/g,' ').trim() ?? ''
    const rect = el=>{
      const r = el.getBoundingClientRect()
      return {left:r.left, right:r.right, top:r.top, bottom:r.bottom, width:r.width, height:r.height}
    }
    const sleeve = q('.sleeve'), tiles = q('.tiles'), themeTile = q('#theme'), last = q('#last')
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
      lastEnabled:last ? !last.disabled : false,
      lastInsideSleeve:Boolean(sleeve && last && sleeve.contains(last)),
      themeInTiles:Boolean(tiles && themeTile && tiles.contains(themeTile)),
      lastInTiles:Boolean(tiles && last && tiles.contains(last)),
      nowCurrent:q('#now')?.getAttribute('aria-current'),
      rects:sleeve && themeTile && last ? {sleeve:rect(sleeve), tiles:rect(tiles), theme:rect(themeTile), last:rect(last)} : null,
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
    assert.equal(state.lastLabel, 'Last week ↗', label+' previous label')
    assert.ok(state.lastText.includes(previous.artist), label+' previous artist')
    assert.equal(state.lastImage, true, label+' previous artwork')
    assert.equal(state.lastEnabled, true, label+' previous tile is interactive')
    assert.equal(state.lastInsideSleeve, false, label+' previous pick is secondary, outside the current sleeve')
    assert.equal(state.themeInTiles, true, label+' theme tile')
    assert.equal(state.lastInTiles, true, label+' previous tile')
    assert.equal(state.nowCurrent, 'true', label+' current week navigation')
  }
  const assertNoOverflow = (state, label, width)=>{
    assert.equal(state.clientWidth, width, label+' viewport width')
    assert.equal(state.scrollWidth, width, label+' document scroll width')
    assert.ok(state.bodyScrollWidth <= width, label+' body content fits the viewport')
    assert.deepEqual(state.outside, [], label+' elements extending outside viewport')
    assert.deepEqual(state.clipped, [], label+' clipped content')
  }
  const capture = async name=>{
    if (!screenshots) return
    const shot = await send('Page.captureScreenshot', {format:'png', captureBeyondViewport:true})
    writeFileSync(join(screenshots, name), Buffer.from(shot.data, 'base64'))
  }

  await send('Page.enable')
  await send('Emulation.setTimezoneOverride', {timezoneId:'UTC'})
  await send('Page.addScriptToEvaluateOnNewDocument', {source:"localStorage.setItem('clubKey','A')"})
  await resize(375, 812, true)
  await send('Page.navigate', {url:origin+'/?club='+campaign.id})
  await waitFor("document.querySelector('h2')?.textContent==='Blue Hour' && Boolean(document.querySelector('#last'))", 'home content')

  const phone = await inspect()
  await capture('home-375.png')
  assertContent(phone, '375px')
  assertNoOverflow(phone, '375px', 375)
  assert.ok(phone.rects.last.top >= phone.rects.theme.bottom-0.5, '375px previous tile stacks below the theme tile')
  assert.ok(phone.rects.last.top >= phone.rects.sleeve.bottom-0.5, '375px previous tile follows the current sleeve')
  assert.ok(phone.rects.last.width <= phone.rects.sleeve.width+0.5, '375px previous tile is not wider than the current sleeve')
  assert.ok(phone.rects.last.height < phone.rects.sleeve.height, '375px previous tile is visually secondary to the current sleeve')

  await resize(1280, 800, false)
  await wait()
  const desktop = await inspect()
  await capture('home-1280.png')
  assertContent(desktop, '1280px')
  assertNoOverflow(desktop, '1280px', 1280)
  assert.ok(Math.abs(desktop.rects.theme.top-desktop.rects.last.top)<=1, '1280px tiles sit on the same row')
  assert.ok(desktop.rects.last.left >= desktop.rects.theme.right-0.5, '1280px previous tile sits beside the theme tile')
  assert.ok(desktop.rects.last.top >= desktop.rects.sleeve.bottom-0.5, '1280px tiles follow the current sleeve')
  assert.ok(desktop.rects.last.width < desktop.rects.sleeve.width*0.6, '1280px previous tile shares the secondary row and is narrower than the current sleeve')
  assert.ok(desktop.rects.last.height < desktop.rects.sleeve.height, '1280px previous tile is visually secondary to the current sleeve')
})
