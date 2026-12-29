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
export const chromePath=browsers.find(path=>existsSync(path))
export const skipWithoutChrome=chromePath?false:'Chrome not found; set CHROME_PATH to run the browser check'

export async function startAlbumClub(){
 const root=fileURLToPath(new URL('../',import.meta.url))
 const types={html:'text/html',css:'text/css',js:'text/javascript',mjs:'text/javascript',png:'image/png',svg:'image/svg+xml',webmanifest:'application/manifest+json',jpg:'image/jpeg'}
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
   if(url.pathname==='/'||url.pathname==='/prototype.html'){
    if(url.searchParams.get('view')==='simple'){
     const target=new URL('/simple',url)
     for(const [key,value] of url.searchParams)if(key!=='view')target.searchParams.append(key,value)
     res.writeHead(302,{Location:target.pathname+target.search})
     res.end()
     return
    }
    if(url.pathname==='/prototype.html'){
     res.writeHead(302,{Location:'/'+url.search})
     res.end()
     return
    }
   }
   if(url.pathname==='/simple.html'){
    res.writeHead(307,{Location:'/simple'+url.search})
    res.end()
    return
   }
   if(url.pathname==='/wrapped'){
    res.writeHead(307,{Location:'/wrapped.html'+url.search})
    res.end()
    return
   }
   const file=url.pathname==='/'?'prototype.html':url.pathname==='/simple'?'index.html':url.pathname.slice(1)
   if(!/^[\w./-]+$/.test(file)||file.includes('..'))throw Error('Invalid asset path')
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
 return {
  origin,
  env,
  call,
  setCampaign(id){activeCampaign=id},
  close:()=>new Promise(resolve=>server.close(resolve))
 }
}

export async function launchChrome(){
 if(!chromePath)throw Error(skipWithoutChrome)
 const profile=mkdtempSync(join(tmpdir(),'album-club-chrome-'))
 let chrome,ws
 let closed=false
 const close=async()=>{
  if(closed)return
  closed=true
  ws?.close()
  if(chrome&&chrome.exitCode===null){
   await new Promise(resolve=>{
    const timer=setTimeout(()=>{chrome.kill('SIGKILL');resolve()},3000)
    timer.unref()
    chrome.once('exit',()=>{clearTimeout(timer);resolve()})
    chrome.kill()
   })
  }
  // A Chrome child can retain the inherited stderr pipe after the browser exits.
  chrome?.stderr?.destroy()
  try{rmSync(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100})}catch{}
 }
 try{
  chrome=spawn(chromePath,[
   '--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--no-first-run',
   '--no-default-browser-check','--disable-background-networking','--disable-gpu',
   ...(process.platform==='linux'?['--no-sandbox','--disable-dev-shm-usage']:[]),'about:blank'
  ],{stdio:['ignore','ignore','pipe']})
  let stderr=''
  chrome.stderr.on('data',chunk=>{stderr+=chunk})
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
  // Chrome also starts a blank tab. Exercise keyboard and frame callbacks on the test tab.
  await send('Page.bringToFront')
  const evaluate=async expression=>{
   const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})
   if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails))
   return result.result.value
  }
  const wait=()=>new Promise(resolve=>setTimeout(resolve,100))
  const waitFor=async(expression,label)=>{
   for(let i=0;i<100;i++){
    try{
     if(await evaluate(expression))return
    }catch(error){
     const message=error?.message||String(error)
     if(!/Inspected target navigated or closed|Execution context was destroyed|Cannot find context|Target closed/i.test(message))throw error
    }
    await wait()
   }
   throw Error('Timed out waiting for '+label)
  }
  const resize=(width,height,deviceScaleFactor,screenWidth=375,screenHeight=812)=>
   send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:true,screenWidth,screenHeight})
  return {send,evaluate,wait,waitFor,resize,close}
 }catch(error){
  await close()
  throw error
 }
}
