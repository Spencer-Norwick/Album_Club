import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {local} from '../local.mjs'
import worker from '../worker.mjs'

const browsers=[
 process.env.CHROME_PATH,
 '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
 '/usr/bin/google-chrome',
 '/usr/bin/google-chrome-stable',
 '/opt/google/chrome/chrome',
 '/usr/bin/chromium',
 '/usr/bin/chromium-browser'
].filter(Boolean)
const chromePath=browsers.find(path=>existsSync(path))

test('UX-02 long titles and 200% zoom fit a 375px viewport without horizontal scrolling',
 {skip:chromePath?false:'Chrome not found; set CHROME_PATH to run the layout check'},async t=>{
 const root=fileURLToPath(new URL('../',import.meta.url))
 const types={html:'text/html',css:'text/css',mjs:'text/javascript',png:'image/png',webmanifest:'application/manifest+json',jpg:'image/jpeg'}
 const env=local(':memory:')
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'http://localhost')
   if(url.pathname.startsWith('/api/')){
    const parts=[]
    for await(const part of req)parts.push(part)
    const body=parts.length?Buffer.concat(parts):undefined
    const response=await worker.fetch(new Request(url,{method:req.method,headers:req.headers,body:body||undefined}),env)
    res.writeHead(response.status,Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
    return
   }
   const file=url.pathname==='/'?'index.html':url.pathname.slice(1)
   if(!/^[\w.-]+$/.test(file))throw Error('Invalid asset path')
   res.writeHead(200,{'Content-Type':types[file.split('.').pop()]||'text/plain'})
   res.end(readFileSync(root+'public/'+file))
  }catch(error){
   res.writeHead(404)
   res.end(String(error))
  }
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 const origin='http://127.0.0.1:'+server.address().port
 let activeCampaign=1
 const call=async(key,path,body)=>{
  const response=await fetch(origin+'/api/'+path,{
   method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'X-Campaign':String(activeCampaign)},
   body:body?JSON.stringify(body):undefined
  })
  if(response.status!==200)assert.fail(path+' returned '+response.status+' '+await response.text())
  return response.json()
 }
 const today=new Date()
 const mondayOffset=(today.getUTCDay()+6)%7
 const start=new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),today.getUTCDate()-mondayOffset-7)).toISOString().slice(0,10)
 const longTitle='TheUninterruptedSymphonyForAnExtraordinarilyLongAlbumTitleThatRefusesToFitOnOneLineEvenWhenItHasManyWordsAndNoSpacesAvailable'
 const longArtist='TheExtraordinarilyLongNamedOrchestraOfTheNorthernValleyAndItsFriends'
 const longCampaign='The Unusually Long Album Club Name For Testing Narrow Screens And Selectors'
 const campaign=await call('A','campaigns',{name:longCampaign,start,weeks:8,members:[1,2]})
 activeCampaign=campaign.id
 await call('A','pick',{week:1,title:'A Previous Pick With An Unusually Long Title To Check The Memory Tile On Narrow Screens',
  artist:longArtist,link:'https://example.org/previous',note:'Previous note.'})
 await call('B','pick',{week:2,title:longTitle,artist:longArtist,link:'https://example.org/current',
  note:'A long listening note for the second week. '+('UnbrokenObservationWithoutSpacesToStressTheLayout'.repeat(3))})
 await call('A','theme',{week:2,theme:'A VeryLongThematicTitleWithoutSpacesThatStillNeedsWrapping'})
 await call('A','review',{week:2,reaction:'The final movement stayed with me for the entire walk home. '+('ReflectionWithoutSpacesThatNeedsToWrapSafely'.repeat(2)),track:'A Favorite Track With A Very Long Name That Should Wrap'})
 await call('B','review',{week:2,reaction:'Short and warm.',track:''})
 await call('C','review',{week:2,reaction:'I would play this again on Sunday morning. '+('AnotherLongWordWithoutBreaksForTheReviewPanel'.repeat(2)),track:'Closing Track'})

 const profile=mkdtempSync(join(tmpdir(),'album-club-chrome-'))
 const chrome=spawn(chromePath,[
  '--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--no-first-run',
  '--no-default-browser-check','--disable-background-networking','--disable-gpu',
  ...(process.platform==='linux'?['--no-sandbox','--disable-dev-shm-usage']:[]),'about:blank'
 ],{stdio:['ignore','ignore','pipe']})
 let stderr=''
 chrome.stderr.on('data',chunk=>{stderr+=chunk})
 let ws
 t.after(async()=>{
  ws?.close()
  if(chrome.exitCode===null){
   await new Promise(resolve=>{
    const timer=setTimeout(()=>{chrome.kill('SIGKILL');resolve()},3000)
    timer.unref()
    chrome.once('exit',()=>{clearTimeout(timer);resolve()})
    chrome.kill()
   })
  }
  await new Promise(resolve=>server.close(resolve))
  try{rmSync(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100})}catch{}
 })
 let devtools
 for(let i=0;i<200&&!devtools;i++){
  if(chrome.exitCode!==null)throw Error('Chrome exited before DevTools was ready: '+stderr)
  devtools=stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1]
  if(!devtools)await new Promise(resolve=>setTimeout(resolve,100))
 }
 assert.ok(devtools,'Chrome did not expose DevTools: '+stderr)
 ws=new WebSocket(devtools)
 await new Promise((resolve,reject)=>{
  ws.addEventListener('open',resolve,{once:true})
  ws.addEventListener('error',()=>reject(Error('Chrome DevTools connection failed')),{once:true})
 })
 let seq=0
 const pending=new Map()
 ws.addEventListener('message',event=>{
  const message=JSON.parse(event.data)
  if(!message.id||!pending.has(message.id))return
  const {resolve,reject}=pending.get(message.id)
  pending.delete(message.id)
  message.error?reject(Error(JSON.stringify(message.error))):resolve(message.result)
 })
 const sendRaw=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
  const id=++seq
  pending.set(id,{resolve,reject})
  ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}))
 })
 const {targetId}=await sendRaw('Target.createTarget',{url:'about:blank'})
 const {sessionId}=await sendRaw('Target.attachToTarget',{targetId,flatten:true})
 const send=(method,params={})=>sendRaw(method,params,sessionId)
 const evaluate=async expression=>{
  const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})
  if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails))
  return result.result.value
 }
 const waitFor=async(expression,label)=>{
  for(let i=0;i<100;i++){
   if(await evaluate(expression))return
   await new Promise(resolve=>setTimeout(resolve,100))
  }
  throw Error('Timed out waiting for '+label)
 }
 const wait=()=>new Promise(resolve=>setTimeout(resolve,100))
 const resize=(width,height,deviceScaleFactor,screenWidth=375,screenHeight=812)=>
  send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:true,screenWidth,screenHeight})
 const measure=()=>evaluate(`(()=>{
  const vw=document.documentElement.clientWidth
  const outside=[...document.querySelectorAll('body *')].filter(el=>{
   const style=getComputedStyle(el)
   if(style.display==='none'||style.visibility==='hidden'||el.closest('dialog:not([open])'))return false
   const r=el.getBoundingClientRect()
   return r.width>0&&(r.right>vw+0.5||r.left<-0.5)
  }).map(el=>el.tagName+'#'+el.id+'.'+el.className)
  return {clientWidth:vw,scrollWidth:document.documentElement.scrollWidth,
   bodyScrollWidth:document.body.scrollWidth,outside}
 })()`)
 const assertFits=async(label,width)=>{
  const metrics=await measure()
  assert.equal(metrics.clientWidth,width,label+' viewport width')
  assert.equal(metrics.scrollWidth,width,label+' document scroll width')
  assert.equal(metrics.bodyScrollWidth,width,label+' body scroll width')
  assert.deepEqual(metrics.outside,[],label+' elements extending outside viewport')
 }
 const enlargeText=()=>evaluate(`(()=>{
  const all=[...document.querySelectorAll('body,body *')]
  for(const el of all){
   el.style.removeProperty('font-size')
   el.style.removeProperty('line-height')
  }
  const values=all.map(el=>{
   const style=getComputedStyle(el)
   return [parseFloat(style.fontSize),parseFloat(style.lineHeight)]
  })
  all.forEach((el,i)=>{
   if(values[i][0])el.style.fontSize=(values[i][0]*2)+'px'
   if(Number.isFinite(values[i][1])&&values[i][1]>0)el.style.lineHeight=(values[i][1]*2)+'px'
  })
 })()`)

 await send('Page.enable')
 await send('Emulation.setTimezoneOverride',{timezoneId:'UTC'})
 await resize(375,812,1)
 await send('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('clubKey','A')"})
 await send('Page.navigate',{url:origin+'/?club='+campaign.id})
 await waitFor("document.querySelector('h2')?.textContent.includes('UninterruptedSymphony')",'long title')
 assert.equal(await evaluate('document.querySelector("h2").textContent'),longTitle)
 await evaluate("document.querySelector('details').open=true")
 await assertFits('home at 375px',375)

 await evaluate("document.querySelector('#archive').click()")
 await waitFor("document.querySelectorAll('.entry').length>0",'archive entries')
 await assertFits('archive at 375px',375)

 await evaluate("document.querySelector('#now').click()")
 await waitFor("Boolean(document.querySelector('.sleeve'))",'home')
 await evaluate("document.querySelector('#pick').click()")
 await waitFor("Boolean(document.querySelector('dialog[open]'))",'edit dialog')
 await assertFits('dialog at 375px',375)
 await evaluate("document.querySelector('#cancel').click()")
 await waitFor("!document.querySelector('dialog').open",'dialog close')
 await evaluate("document.querySelector('details').open=true")

 // Halving the CSS viewport at double density models 200% page zoom on 375px.
 await resize(188,406,2)
 await wait()
 await assertFits('home at 200% page zoom',188)
 await evaluate("document.querySelector('#archive').click()")
 await waitFor("document.querySelectorAll('.entry').length>0",'zoomed archive entries')
 await assertFits('archive at 200% page zoom',188)
 await evaluate("document.querySelector('#now').click()")
 await waitFor("Boolean(document.querySelector('.sleeve'))",'zoomed home')
 await evaluate("document.querySelector('details').open=true")

 // Double every computed font size and line height to model 200% text zoom.
 await resize(375,812,1)
 await wait()
 await enlargeText()
 await wait()
 await assertFits('home at 200% text zoom',375)
 await evaluate("document.querySelector('#archive').click()")
 await waitFor("document.querySelectorAll('.entry').length>0",'text-zoomed archive entries')
 await enlargeText()
 await wait()
 await assertFits('archive at 200% text zoom',375)
 await evaluate("document.querySelector('#now').click()")
 await waitFor("Boolean(document.querySelector('.sleeve'))",'text-zoomed home')
 await enlargeText()
 await wait()
 await evaluate("document.querySelector('#pick').click()")
 await waitFor("Boolean(document.querySelector('dialog[open]'))",'text-zoomed edit dialog')
 await assertFits('dialog at 200% text zoom',375)
})
