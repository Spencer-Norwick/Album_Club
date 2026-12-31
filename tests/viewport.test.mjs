import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {launchChrome,skipWithoutChrome,startAlbumClub} from './browser.mjs'

test('UX-02 long titles and 200% zoom fit a 375px viewport without horizontal scrolling',
 {skip:skipWithoutChrome},async t=>{
 const app=await startAlbumClub()
 let browser
 t.after(async()=>{
  await browser?.close()
  await app.close()
 })
 const {call,origin,setCampaign}=app
 const today=new Date()
 const mondayOffset=(today.getUTCDay()+6)%7
 const start=new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),today.getUTCDate()-mondayOffset-7)).toISOString().slice(0,10)
 const longTitle='TheUninterruptedSymphonyForAnExtraordinarilyLongAlbumTitleThatRefusesToFitOnOneLineEvenWhenItHasManyWordsAndNoSpacesAvailable'
 const longArtist='TheExtraordinarilyLongNamedOrchestraOfTheNorthernValleyAndItsFriends'
 const longCampaign='The Unusually Long Album Club Name For Testing Narrow Screens And Selectors'
 const campaign=await call('A','campaigns',{name:longCampaign,start,weeks:8,members:[1,2]})
 setCampaign(campaign.id)
 await call('A','pick',{week:1,title:'A Previous Pick With An Unusually Long Title To Check The Memory Tile On Narrow Screens',
  artist:longArtist,link:'https://example.org/previous',note:'Previous note.'})
 await call('B','pick',{week:2,title:longTitle,artist:longArtist,link:'https://example.org/current',
  note:'A long listening note for the second week. '+('UnbrokenObservationWithoutSpacesToStressTheLayout'.repeat(3))})
 await call('A','theme',{week:2,theme:'A VeryLongThematicTitleWithoutSpacesThatStillNeedsWrapping'})
 await call('A','review',{week:2,reaction:'The final movement stayed with me for the entire walk home. '+('ReflectionWithoutSpacesThatNeedsToWrapSafely'.repeat(2)),track:'A Favorite Track With A Very Long Name That Should Wrap'})
 await call('B','review',{week:2,reaction:'Short and warm.',track:''})
 await call('C','review',{week:2,reaction:'I would play this again on Sunday morning. '+('AnotherLongWordWithoutBreaksForTheReviewPanel'.repeat(2)),track:'Closing Track'})
 const screenshots=process.env.UX_SCREENSHOT_DIR
 if(screenshots)mkdirSync(screenshots,{recursive:true})

 browser=await launchChrome()
 const {send,evaluate,wait,waitFor,resize}=browser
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
 const capture=async name=>{
  if(!screenshots)return
  const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})
  writeFileSync(join(screenshots,name),Buffer.from(shot.data,'base64'))
 }

 await send('Page.enable')
 await send('Emulation.setTimezoneOverride',{timezoneId:'UTC'})
 await resize(375,812,1)
 await send('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('clubKey','A')"})
 await send('Page.navigate',{url:origin+'/simple?club='+campaign.id})
 await waitFor("document.querySelector('h2')?.textContent.includes('UninterruptedSymphony')",'long title')
 assert.equal(await evaluate('document.querySelector("h2").textContent'),longTitle)
 await evaluate("document.querySelector('details').open=true")
 await assertFits('home at 375px',375)
 await capture('ux-02-home-375.png')

 await evaluate("document.querySelector('#archive').click()")
 await waitFor("document.querySelectorAll('.entry').length>0",'archive entries')
 await assertFits('archive at 375px',375)
 await capture('ux-02-archive-375.png')

 await evaluate("document.querySelector('#now').click()")
 await waitFor("Boolean(document.querySelector('.sleeve'))",'home')
 await evaluate("document.querySelector('#change-cover').click()")
 await waitFor("Boolean(document.querySelector('dialog[open]'))",'edit dialog')
 await assertFits('dialog at 375px',375)
 await capture('ux-02-dialog-375.png')
 await evaluate("document.querySelector('#cancel').click()")
 await waitFor("!document.querySelector('dialog').open",'dialog close')
 await evaluate("document.querySelector('details').open=true")

 // Halving the CSS viewport at double density models 200% page zoom on 375px.
 await resize(188,406,2)
 await wait()
 await assertFits('home at 200% page zoom',188)
 await capture('ux-02-home-zoom-188.png')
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
 await evaluate("document.querySelector('#change-cover').click()")
 await waitFor("Boolean(document.querySelector('dialog[open]'))",'text-zoomed edit dialog')
 await assertFits('dialog at 200% text zoom',375)
})
