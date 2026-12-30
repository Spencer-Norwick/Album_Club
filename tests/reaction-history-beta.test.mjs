import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {csv} from '../public/data.mjs'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

test('HIST-02 beta Activity uses plain privacy copy and safely highlights the actor',()=>{
 const context={Intl,Date,Map}
 runInNewContext(readFileSync('public/history-view.js','utf8'),context)
 const ui=context.AlbumHistory
 const markup=ui.albumHistoryMarkup({week:2})
 assert.doesNotMatch(markup,/They are not plays or listening counts/)
 assert.match(markup,/<summary>Activity<\/summary>/)
 assert.match(markup,/Notes, reactions, and favorite text stay private\. Activity records edits, link clicks, and shared track hearts\./)
 assert.doesNotMatch(markup,/History omits private text/)
 const html=ui.renderHistoryEvent({sequence:2,occurredAt:'2027-01-12T20:15:30Z',
  actor:{type:'person',id:'1'},contributorId:'2',entityType:'reaction',action:'updated',
  changes:[{field:'reaction',change:'changed',visibility:'private'}]}, {1:'<Alex>',2:'Lee'})
 assert.match(html,/<span class="history-actor">&lt;Alex&gt;<\/span>/)
 assert.match(html,/<time[^>]+datetime="2027-01-12T20:15:30Z"/)
 assert.match(html,/Lee/)
 assert.match(html,/>Reaction changed<\/li>/)
 assert.doesNotMatch(html,/private text is not retained/)
})

test('REV-01 beta multiline reactions survive both editors, reload and CSV export',
 {skip:skipWithoutChrome},async t=>{
 const app=await startAlbumClub()
 let browser
 t.after(async()=>{await browser?.close();await app.close()})
 const today=new Date()
 const monday=Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),today.getUTCDate()-(today.getUTCDay()+6)%7-7)
 const campaign=await app.call('A','campaigns',{name:'Fictional Listening Club',start:new Date(monday).toISOString().slice(0,10),weeks:8,members:[1,2]})
 app.setCampaign(campaign.id)
 await app.call('A','pick',{week:2,title:'Paper Satellites',artist:'Lantern Trio'})
 browser=await launchChrome()
 const {send,evaluate,waitFor}=browser
 await send('Page.enable')
  const pressEnter=async()=>{
   const key={key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13}
   await send('Input.dispatchKeyEvent',{type:'keyDown',...key,text:'\r'})
   await send('Input.dispatchKeyEvent',{type:'keyUp',...key})
  }
  const typeInto=async(selectorText,text)=>{
   await evaluate(`document.querySelector(${JSON.stringify(selectorText)}).focus();document.querySelector(${JSON.stringify(selectorText)}).select()`)
   await send('Input.insertText',{text})
  }
  const capture=async name=>{
   if(!process.env.REACTION_HISTORY_SCREENSHOT_DIR)return
   mkdirSync(process.env.REACTION_HISTORY_SCREENSHOT_DIR,{recursive:true})
   await new Promise(resolve=>setTimeout(resolve,100))
   const shot=await send('Page.captureScreenshot',{format:'png'})
   writeFileSync(join(process.env.REACTION_HISTORY_SCREENSHOT_DIR,name+'.png'),Buffer.from(shot.data,'base64'))
  }
 const draft='First line <b>quiet</b>\n\n'+('A long fictional impression. '.repeat(65))+'\nFinal line.'
 for(const [width,height,view] of [[375,812,'bar'],[1280,800,'simple']]){
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
  const {identifier}=await send('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('clubKey','B')"})
  await send('Page.navigate',{url:app.origin+'/?club='+campaign.id+'&view='+view})
  const action=view==='bar'?"#write-review, #edit-review":"#review"
  await waitFor(`Boolean(document.querySelector(${JSON.stringify(action)}))`,view+' reaction action')
  await send('Page.removeScriptToEvaluateOnNewDocument',{identifier})
  await evaluate(`document.querySelector(${JSON.stringify(action)}).focus()`)
  await pressEnter()
  const field=view==='bar'?'#reaction-field':'textarea[name=reaction]'
  await waitFor(`Boolean(document.querySelector(${JSON.stringify(field)}))`,view+' editor')
  const info=await evaluate(`(()=>{const f=document.querySelector(${JSON.stringify(field)});return {
   title:document.querySelector('dialog h2')?.textContent,label:f.labels[0]?.textContent.trim(),
   placeholder:f.placeholder,max:f.maxLength,value:f.value}})()`)
  assert.doesNotMatch(info.title,/What stayed with you/)
  assert.doesNotMatch(info.label,/What stayed with you/)
  assert.equal(info.placeholder,'')
  assert.equal(info.max,4000)
  assert.equal(info.value,view==='bar'?'':draft)
  await typeInto(field,'   ')
  await evaluate("document.querySelector('dialog form').requestSubmit()")
  await waitFor("document.querySelector('dialog [role=alert]')?.textContent.includes('Write a reaction first')",view+' empty reaction feedback')
  const value=view==='bar'?draft:draft+'\nEdited.'
  await typeInto(field,value)
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(field)}).value`),value,'keyboard-entered multiline reaction remains intact')
  await evaluate("document.querySelector('dialog form').requestSubmit()")
  await waitFor("!document.querySelector('dialog[open]')",view+' saved')
  if(view==='bar'){
   await app.call('B','streaming-link',{week:2,provider:'spotify',
    url:'https://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv'})
  }
  await send('Page.reload')
  await waitFor(`Boolean(document.querySelector(${JSON.stringify(action)}))`,view+' reloaded')
  await evaluate(view==='bar'
   ?"document.querySelector('#club-notes').click()"
   :"[...document.querySelectorAll('summary')].find(s=>s.textContent.includes('Reactions')).click()")
  const rendered=await evaluate(`(()=>{const p=document.querySelector(${JSON.stringify(view==='bar'?'.note-text':'.simple-reaction-text')});
   return {text:p.textContent,whiteSpace:getComputedStyle(p).whiteSpace,children:p.children.length}})()`)
  assert.equal(rendered.text,value)
  assert.equal(rendered.whiteSpace,'pre-wrap')
  assert.equal(rendered.children,0,'reaction text is escaped')
  await evaluate(`document.querySelector(${JSON.stringify(view==='bar'?'.notes-list':'.simple-reaction-text')}).scrollIntoView({block:'start'})`)
  await capture('multiline-reaction-'+view+'-'+width)
  if(view==='bar')await evaluate("document.querySelector('#back-to-bar').click()")
  await evaluate("document.querySelector('.album-history > summary').focus()")
  await pressEnter()
  await waitFor("document.querySelectorAll('.album-history .history-item').length > 0 && document.querySelector('.history-status')?.classList.contains('is-complete')",view+' compact history by keyboard')
  const history=await evaluate(`(()=>{
   const summary=document.querySelector('.album-history > summary')
   const status=document.querySelector('.album-history .history-status')
   return {
    privacy:document.querySelector('.album-history .history-privacy')?.textContent,
    actors:[...document.querySelectorAll('.album-history .history-actor')].map(item=>item.textContent),
    times:[...document.querySelectorAll('.album-history time')].map(item=>item.getAttribute('datetime')),
    transform:getComputedStyle(summary).textTransform,
    statusRole:status?.getAttribute('role'),
    statusClass:status?.classList.contains('is-complete'),
    statusPosition:getComputedStyle(status).position,
    changes:[...document.querySelectorAll('.album-history .history-change')].map(item=>item.textContent)
   }
  })()`)
  assert.equal(history.privacy,'Notes, reactions, and favorite text stay private. Activity records edits, link clicks, and shared track hearts.')
  assert.ok(history.actors.length>0,'the actor is highlighted in each opened History feed')
  assert.ok(history.times.length>0 && history.times.every(value=>/^\d{4}-\d{2}-\d{2}T/.test(value)),'History keeps UTC instants in time elements')
  assert.equal(history.transform,'none','History heading keeps normal case')
  assert.equal(history.statusRole,'status')
  assert.equal(history.statusClass,true)
  assert.equal(history.statusPosition,'absolute','completed load status is visually hidden')
  assert.ok(history.changes.length>0)
  assert.equal(history.changes.some(label=>/private text is not/i.test(label)),false,'private-change labels stay concise')
  await evaluate("document.querySelector('.album-history .history-panel').scrollIntoView({block:'start'})")
  await capture('compact-history-'+view+'-'+width)
  await evaluate(`document.querySelector(${JSON.stringify(action)}).click()`)
  await waitFor(`Boolean(document.querySelector(${JSON.stringify(field)}))`,view+' edit after reload')
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(field)}).value`),value)
  await evaluate(view==='bar'?"document.querySelector('#form-cancel').click()":"document.querySelector('#cancel').click()")
  const snapshot=await app.call('B','club')
  const reaction=snapshot.reviews.find(r=>r.week===2&&r.member===1)
  assert.equal(reaction.reaction,value)
  assert.ok(csv(snapshot).includes(value))
  assert.equal(JSON.parse(JSON.stringify(snapshot)).reviews.find(r=>r.week===2&&r.member===1).reaction,value)
 }
})
