import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {launchChrome,skipWithoutChrome,startAlbumClub} from './browser.mjs'

test('ARCH-01 archive artist search returns only the matching seeded week',
 {skip:skipWithoutChrome},async t=>{
 const app=await startAlbumClub()
 let browser
 t.after(async()=>{
  await browser?.close()
  await app.close()
 })
 const {call,origin}=app
 await call('A','pick',{week:1,title:'High Country',artist:'Mara Vale',link:'',note:'First week.'})
 await call('B','pick',{week:2,title:'Blue Hour',artist:'The Kiso Trio',link:'https://example.org/blue',note:'Second week.'})
 await call('C','pick',{week:3,title:'Paper Lanterns',artist:'June Harbour',link:'',note:'Third week.'})
 const screenshots=process.env.ARCH_SCREENSHOT_DIR
 if(screenshots)mkdirSync(screenshots,{recursive:true})

 browser=await launchChrome()
 const {send,evaluate,waitFor,resize}=browser
 await send('Page.enable')
 await send('Emulation.setTimezoneOverride',{timezoneId:'UTC'})
 await resize(375,812,1)
 await send('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('clubKey','A')"})
 await send('Page.navigate',{url:origin+'/simple'})
 await waitFor("document.querySelector('#account')?.textContent.includes('Listener A')",'owner sign in')
 await evaluate("document.querySelector('#archive').click()")
 await waitFor("document.querySelectorAll('.entry').length===52",'unfiltered archive')
 const capture=async name=>{
  if(!screenshots)return
  const shot=await send('Page.captureScreenshot',{format:'png'})
  writeFileSync(join(screenshots,name),Buffer.from(shot.data,'base64'))
 }
 await capture('arch-01-unfiltered-375.png')

 const search=value=>evaluate(`(()=>{
  const input=document.querySelector('input[type=search]')
  input.value=${JSON.stringify(value)}
  input.dispatchEvent(new Event('input',{bubbles:true}))
  return [...document.querySelectorAll('.entry')].map(entry=>{
   const spans=entry.querySelectorAll('span')
   return {date:spans[0].textContent,label:spans[1].textContent,selector:entry.querySelector('small').textContent}
  })
 })()`)
 assert.deepEqual(await search('The Kiso Trio'),[
  {date:'01-11',label:'Blue Hour / The Kiso Trio',selector:'Listener B'}
 ])
 assert.deepEqual(await search('the kiso trio'),[
  {date:'01-11',label:'Blue Hour / The Kiso Trio',selector:'Listener B'}
 ])
 assert.deepEqual(await search('Mara Vale'),[
  {date:'01-04',label:'High Country / Mara Vale',selector:'Listener A'}
 ])
 assert.deepEqual(await search('No Such Artist'),[])
 assert.equal(await evaluate("document.querySelector('main section').textContent"),'No matches')
 assert.equal((await search('')).length,52)
 await search('The Kiso Trio')
 await capture('arch-01-filtered-375.png')
 await evaluate("document.querySelector('.entry').click()")
 await waitFor("document.querySelector('.sleeve h2')?.textContent==='Blue Hour'",'matching week view')
 await capture('arch-01-opened-375.png')
 const opened=await evaluate(`({
  week:document.querySelector('.week-navigation-current small').textContent,
  title:document.querySelector('.sleeve h2').textContent,
  artist:document.querySelector('.sleeve h3').textContent,
  archiveCurrent:document.querySelector('#archive').getAttribute('aria-current')
 })`)
 assert.equal(opened.week,'Week 02')
 assert.equal(opened.title,'Blue Hour')
 assert.equal(opened.artist,'The Kiso Trio')
 assert.equal(opened.archiveCurrent,'false')
})
