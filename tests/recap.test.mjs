import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {spawnSync} from 'node:child_process'
import {local} from '../local.mjs'
import worker from '../worker.mjs'
import {buildRecap, renderRecap} from '../recap.mjs'
import {launchChrome, skipWithoutChrome} from './browser.mjs'

const fixture = name => JSON.parse(readFileSync(join('fixtures','recap',name+'.json'),'utf8'))
const fullYear = fixture('full-year')
const midyear = fixture('midyear')
const restricted = fixture('restricted')
const legacy = fixture('legacy-v2')
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
const screenshotDir = process.env.RECAP_SCREENSHOT_DIR

async function capture(browser,name,fullPage=false){
 if(!screenshotDir)return
 mkdirSync(screenshotDir,{recursive:true})
 const shot=await browser.send('Page.captureScreenshot',{format:'png',...(fullPage?{captureBeyondViewport:true,fromSurface:true}:{})})
 writeFileSync(join(screenshotDir,name+'.png'),Buffer.from(shot.data,'base64'))
}

async function setViewport(browser,width,height){
 if(width<=820)await browser.resize(width,height,1,width,height)
 else await browser.send('Emulation.setDeviceMetricsOverride',{
  width,height,deviceScaleFactor:1,mobile:false,screenWidth:width,screenHeight:height
 })
}

async function scrollToSelector(browser,selector){
 await browser.evaluate(`(()=>{
  document.documentElement.style.scrollBehavior='auto'
  document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({block:'start'})
 })()`)
 await pause(80)
}

test('WRAP-01 reports deterministic midyear and full-year current contributions and event totals',()=>{
 const full=buildRecap(fullYear)
 assert.deepEqual(full.current,{picks:12,reactions:25,favorites:17,media:5,covers:8})
 assert.deepEqual({
  contributions:full.activity.contributions,
  edits:full.activity.edits,
  removals:full.activity.removals,
  clicks:full.activity.clicks,
  total:full.activity.total
 },{contributions:53,edits:10,removals:3,clicks:7,total:73})
 assert.deepEqual(full.activity.clicksByTarget,{album:4,spotify:2,appleMusic:1})
 assert.equal(full.activity.listens,null,'clicks are never converted to listens')
 assert.equal(full.activity.available,true)
 assert.deepEqual(full.coverage.gaps,[])
 assert.equal(full.weeks.length,12)
 assert.equal(new Set(full.weeks.map(week=>week.pickId)).size,12)
 assert.deepEqual(full.weeks.filter(week=>week.title==='Glass Orchard').map(week=>week.week),[1,9])

 const mid=buildRecap(midyear)
 assert.deepEqual(mid.current,{picks:6,reactions:12,favorites:7,media:3,covers:5})
 assert.deepEqual({
  contributions:mid.activity.contributions,
  edits:mid.activity.edits,
  removals:mid.activity.removals,
  clicks:mid.activity.clicks,
  total:mid.activity.total
 },{contributions:29,edits:7,removals:2,clicks:5,total:43})

 const filtered=buildRecap(fullYear,{from:'2027-01-01',to:'2027-06-30'})
 assert.deepEqual(filtered.current,mid.current)
 assert.deepEqual(filtered.activity,mid.activity)
 assert.equal(filtered.coverage.revision,66,'coverage still discloses the full export write revision')
 assert.equal(filtered.events.length,mid.events.length)
})

test('WRAP-01 counts one edited reaction as one contribution and two edits',()=>{
 const report=buildRecap(fullYear,{week:1})
 assert.deepEqual(report.current,{picks:1,reactions:3,favorites:2,media:1,covers:1})
 assert.deepEqual({
  contributions:report.activity.contributions,
  edits:report.activity.edits,
  removals:report.activity.removals,
  clicks:report.activity.clicks,
  total:report.activity.total
 },{contributions:6,edits:3,removals:0,clicks:2,total:11})
 const reactionId=`${fullYear.pickIds.find(item=>item.week===1).id}:0`
 const reactionEvents=report.events.filter(event=>event.entityType==='reaction'&&event.entityId===reactionId)
 assert.deepEqual(reactionEvents.map(event=>event.action).sort(),['created','updated','updated'])
 assert.equal(reactionEvents.filter(event=>event.category==='edit').length,2)
 const clicks=report.events.filter(event=>event.category==='click')
 assert.deepEqual(clicks.map(event=>event.sequence),[10,11])
 assert.ok(report.charts.monthly.every(month=>(month.clicks??0)>=0))
})

test('WRAP-01 filters by album and inclusive date boundaries and keeps removed media in activity only',()=>{
 const band=buildRecap(fullYear,{album:'glass orchard'})
 assert.deepEqual(band.current,{picks:2,reactions:4,favorites:3,media:1,covers:2})
 assert.deepEqual({
  contributions:band.activity.contributions,
  edits:band.activity.edits,
  removals:band.activity.removals,
  clicks:band.activity.clicks,
  total:band.activity.total
 },{contributions:10,edits:3,removals:1,clicks:2,total:16})
 assert.deepEqual(band.weeks.map(week=>week.week),[1,9])
 assert.equal(band.activity.removalsByEntity.media,1)
 assert.equal(band.events.filter(event=>event.entityType==='media'&&event.action==='removed').length,1)

 const firstQuarter=buildRecap(fullYear,{from:'2027-01-01',to:'2027-03-31'})
 assert.deepEqual(firstQuarter.current,{picks:3,reactions:6,favorites:4,media:2,covers:3})
 assert.deepEqual({
  contributions:firstQuarter.activity.contributions,
  edits:firstQuarter.activity.edits,
  removals:firstQuarter.activity.removals,
  clicks:firstQuarter.activity.clicks,
  total:firstQuarter.activity.total
 },{contributions:16,edits:4,removals:1,clicks:2,total:23})

 const utc=buildRecap(fullYear,{from:'2027-07-01',to:'2027-07-01',timezone:'UTC'})
 const tokyo=buildRecap(fullYear,{from:'2027-07-01',to:'2027-07-01',timezone:'Asia/Tokyo'})
 assert.equal(utc.activity.clicks,0)
 assert.equal(tokyo.activity.clicks,1,'the June 30 UTC click is July 1 in Tokyo')
 assert.equal(tokyo.events.find(event=>event.category==='click').localDate,'2027-07-01')

 assert.throws(()=>buildRecap(fullYear,{from:'2027-06-30',to:'2027-01-01'}),/date range/i)
 assert.throws(()=>buildRecap(fullYear,{from:'2027-02-30'}),/date/i)
 assert.throws(()=>buildRecap(fullYear,{timezone:'Mars/Olympus'}),/timezone/i)
})

test('WRAP-01 labels legacy, partial and restricted exports without inventing activity',()=>{
 const yearEnd=buildRecap(legacy)
 assert.deepEqual(yearEnd.current,{picks:6,reactions:12,favorites:7,media:3,covers:5})
 assert.equal(yearEnd.activity.available,false)
 assert.equal(yearEnd.activity.contributions,null)
 assert.equal(yearEnd.activity.edits,null)
 assert.equal(yearEnd.activity.removals,null)
 assert.equal(yearEnd.activity.clicks,null)
 assert.equal(yearEnd.activity.total,null)
 assert.deepEqual(yearEnd.events,[])
 assert.equal(yearEnd.coverage.historyAvailable,false)
 assert.ok(yearEnd.coverage.gaps.some(gap=>gap.code==='legacy'))
 assert.equal(yearEnd.charts.monthly.length,0)
 assert.deepEqual(
  buildRecap(legacy,{album:'Glass Orchard'}).current,
  {picks:2,reactions:4,favorites:3,media:1,covers:2}
 )

 const partial=structuredClone(fullYear)
 partial.events=partial.events.filter(event=>event.sequence<=5)
 partial.revision=66
 partial.historyCoverage={coverageStart:'2027-01-06T10:00:00.000Z',unknownBefore:true}
 const partialReport=buildRecap(partial)
 assert.equal(partialReport.activity.available,true)
 assert.equal(partialReport.activity.total,5)
 assert.ok(partialReport.coverage.gaps.some(gap=>gap.code==='unknown-before'))
 assert.ok(partialReport.coverage.gaps.some(gap=>gap.code==='missing-revisions'))

 const member=buildRecap(restricted)
 assert.deepEqual(member.current,{picks:4,reactions:8,favorites:5,media:2,covers:4})
 assert.deepEqual({
  contributions:member.activity.contributions,
  edits:member.activity.edits,
  removals:member.activity.removals,
  clicks:member.activity.clicks,
  total:member.activity.total
 },{contributions:20,edits:2,removals:2,clicks:2,total:26})
 assert.equal(member.coverage.isRestricted,true)
 assert.equal(member.coverage.visibleWeeks.length,4)
 assert.equal(member.coverage.hiddenWeeks.length,48)
 assert.equal(member.coverage.includedEvents,26)
 assert.equal(member.coverage.includedWriteEvents,24)
 assert.equal(member.coverage.revision,66)
 const gap=member.coverage.gaps.find(item=>item.code==='restricted-export')
 assert.ok(gap)
 assert.match(gap.detail,/26 included events \(24 write revisions\).*revision 66/)
 assert.deepEqual(member.weeks.map(week=>week.week),[5,9,14,18])
})

test('WRAP-01 reads the real v3 owner export shape from the Worker',async()=>{
 const env=local()
 const call=async(key,path,method='GET',body)=>{
  const response=await worker.fetch(new Request('https://example.org/api/'+path,{
   method,headers:{Authorization:'Bearer '+key,'X-Campaign':'1'},
   body:body?JSON.stringify(body):undefined
  }),env)
  assert.equal(response.status,200,path+' '+(await response.clone().text()))
  return response.json()
 }
 await call('A','pick','POST',{
  week:1,title:'Orbital Library',artist:'Fictional Receivers',link:'https://example.test/listen',
  note:'Private synthetic note',requestId:'recap-pick'
 })
 await call('B','review','POST',{week:1,reaction:'Private synthetic reflection',requestId:'recap-review'})
 await call('C','interaction','POST',{week:1,target:'album',requestId:'recap-click'})
 const snapshot=await call('A','club')
 assert.equal(snapshot.version,3)
 const report=buildRecap(snapshot)
 assert.equal(report.club.id,1)
 assert.deepEqual(report.current,{picks:1,reactions:1,favorites:0,media:0,covers:0})
 assert.equal(report.activity.contributions,2)
 assert.equal(report.activity.edits,0)
 assert.equal(report.activity.removals,0)
 assert.equal(report.activity.clicks,1)
 assert.ok(report.coverage.gaps.some(gap=>gap.code==='unknown-before'))

 await call('A','membership','POST',{listener:1,week:1,action:'remove',history:'joined',requestId:'recap-restrict'})
 const memberSnapshot=await call('B','club')
 assert.deepEqual(memberSnapshot.visibleWeeks,[1])
 const memberReport=buildRecap(memberSnapshot)
 assert.equal(memberReport.coverage.isRestricted,true)
 assert.equal(memberReport.coverage.hiddenWeeks.length,51)
 assert.equal(memberReport.current.picks,1)
 assert.equal(memberReport.activity.contributions,2)
 assert.equal(memberReport.activity.clicks,1)
 assert.ok(memberReport.coverage.gaps.some(gap=>gap.code==='restricted-export'))
})

test('WRAP-01 resolves roster slots and legacy click targets from existing archives',()=>{
 const snapshot=structuredClone(fullYear)
 snapshot.members=['Avery Quill','Cedar Vale','Briar Moss']
 snapshot.identities=[
  {id:'0',name:'Avery Quill'},
  {id:'2',name:'Cedar Vale'},
  {id:'1',name:'Briar Moss'}
 ]
 const click=snapshot.events.find(event=>event.entityType==='interaction')
 click.changes=[{field:'link',target:'spotify',label:'private provider URL'}]
 const unknown=snapshot.events.find(event=>event.entityType==='interaction'&&event.id!==click.id)
 unknown.changes=[]
 const report=buildRecap(snapshot)
 assert.equal(report.weeks.find(week=>week.owner===1).ownerName,'Cedar Vale')
 assert.equal(report.events.find(event=>event.id===click.id).target,'spotify')
 assert.equal(report.events.find(event=>event.id===click.id).label,'Spotify link')
 assert.equal(report.activity.clicksByTarget.other,1)
 assert.doesNotMatch(renderRecap({...snapshot,me:1}),/private provider URL|This owner export includes/)
})

test('WRAP-01 renders one self-contained deterministic accessible offline file without private content',()=>{
 const html=renderRecap(fullYear)
 assert.equal(html,renderRecap(fullYear),'identical exports produce byte-identical recaps')
 assert.match(html,/^<!doctype html>/i)
 assert.match(html,/Content-Security-Policy[^>]+default-src 'none'/)
 assert.match(html,/connect-src 'none'/)
 assert.match(html,/lang="en"/)
 assert.match(html,/aria-live="polite"/)
 assert.match(html,/for="recap-album"/)
 assert.match(html,/for="recap-from"/)
 assert.match(html,/for="recap-to"/)
 assert.match(html,/Clicks are shared link opens and are never counted as listens or plays/)
 assert.doesNotMatch(html,/<(?:script|link|img|iframe)[^>]+(?:src|href)=["']https?:/i)
 assert.doesNotMatch(html,/\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon|navigator\.sendBeacon)\s*\(/)
 assert.doesNotMatch(html,/Private reflection|Private caption|private-note-token|secret\.example|private-caption-token/)
 for(const url of fullYear.picks.map(pick=>pick.link).filter(Boolean))assert.ok(!html.includes(url),url+' is not copied into the recap')
 const legacyHtml=renderRecap(legacy)
 assert.match(legacyHtml,/Earlier activity is unavailable/)
 assert.match(legacyHtml,/version 2 export/i)
 const emptyWeek=renderRecap(fullYear,{week:2})
 assert.match(emptyWeek,/<option value="week:2" selected>Week 2 · no saved pick<\/option>/)
 assert.match(emptyWeek,/0 current pick occurrences/)
})

test('WRAP-01 CLI writes a filtered recap locally and rejects invalid invocations',()=>{
 const dir=mkdtempSync(join(tmpdir(),'album-club-recap-'))
 try{
  const out=join(dir,'recap.html')
  const result=spawnSync(process.execPath,[
   'recap.mjs','fixtures/recap/full-year.json','--out',out,
   '--from','2027-01-01','--to','2027-06-30','--album','Glass Orchard','--timezone','UTC'
  ],{encoding:'utf8'})
  assert.equal(result.status,0,result.stderr)
  assert.match(result.stdout,/Wrote /)
  const html=readFileSync(out,'utf8')
  assert.match(html,/data-recap-version="1"/)
  assert.match(html,/"initialFilters":\{"from":"2027-01-01","to":"2027-06-30","album":"Glass Orchard","week":null\}/)
  assert.match(html,/2 current pick occurrences/)

  const bad=spawnSync(process.execPath,['recap.mjs','fixtures/recap/full-year.json','--timezone','No/Such_Zone'],{encoding:'utf8'})
  assert.notEqual(bad.status,0)
  assert.match(bad.stderr,/timezone/i)
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('WRAP-01 local artwork-free recap filters offline at 375 and 1280 px',
  {skip:skipWithoutChrome},async t=>{
   const dir=mkdtempSync(join(tmpdir(),'album-club-recap-browser-'))
   const fullFile=join(dir,'full-year.html')
   const legacyFile=join(dir,'legacy.html')
   const restrictedFile=join(dir,'restricted.html')
   const emptyWeekFile=join(dir,'empty-week.html')
   writeFileSync(fullFile,renderRecap(fullYear))
   writeFileSync(legacyFile,renderRecap(legacy))
   writeFileSync(restrictedFile,renderRecap(restricted))
   writeFileSync(emptyWeekFile,renderRecap(fullYear,{week:2}))
   let browser
   t.after(async()=>{
    await browser?.close()
    rmSync(dir,{recursive:true,force:true})
   })
   browser=await launchChrome()
   const {send,evaluate,waitFor}=browser
   await send('Page.enable')
   await send('Emulation.setTimezoneOverride',{timezoneId:'UTC'})

   for(const [width,height,label] of [[375,812,'375'],[1280,800,'1280']]){
    await setViewport(browser,width,height)
    await send('Page.navigate',{url:pathToFileURL(fullFile).href})
    await waitFor("document.documentElement?.dataset.recapReady==='true'",'recap ready at '+label)
    await pause(100)
    const initial=await evaluate(`(()=>{
      const root=document.documentElement
      const controls=[...document.querySelectorAll('input,select,button')].filter(el=>!el.hidden)
      const metric=name=>document.querySelector('[data-metric="'+name+'"] .metric-value')?.textContent.trim()
      const resources=performance.getEntriesByType('resource').map(entry=>entry.name)
      return {
        title:document.querySelector('h1')?.textContent.trim(),
        lang:root.lang,
        scrollWidth:root.scrollWidth,
        clientWidth:root.clientWidth,
        bodyScrollWidth:document.body.scrollWidth,
        minControl:Math.min(...controls.map(el=>el.getBoundingClientRect().height)),
        metricNames:[...document.querySelectorAll('[data-metric]')].map(el=>el.dataset.metric),
        currentPicks:metric('current-picks'),
        currentReactions:metric('current-reactions'),
        recordedContributions:metric('recorded-contributions'),
        edits:metric('edits'),
        removals:metric('removals'),
        trackHearts:metric('track-hearts'),
        clicks:metric('clicks'),
        listens:metric('listens'),
        albumOptions:[...document.querySelectorAll('#recap-album option')].map(option=>option.textContent.trim()),
        resources,
        live:document.querySelector('#recap-status')?.getAttribute('aria-live'),
        clickNote:document.body.textContent.includes('never counted as listens or plays'),
        skip:document.querySelector('.skip-link')?.getAttribute('href')
      }
    })()`)
    assert.equal(initial.title,'Offline club recap')
    assert.equal(initial.lang,'en')
    assert.equal(initial.scrollWidth,initial.clientWidth,label+' page has no horizontal overflow')
    assert.equal(initial.bodyScrollWidth,initial.clientWidth,label+' body fits viewport')
    assert.ok(initial.minControl>=44,label+' controls are at least 44px')
    assert.deepEqual(initial.resources,[],label+' loads no external resources')
    assert.equal(initial.live,'polite')
    assert.equal(initial.skip,'#recap-main')
    assert.equal(initial.clickNote,true)
    assert.deepEqual(initial.metricNames,[
      'current-picks','current-reactions','current-favorites','current-media','current-covers',
      'recorded-contributions','edits','removals','track-hearts','clicks','listens'
    ])
    assert.equal(initial.currentPicks,'12')
    assert.equal(initial.currentReactions,'25')
    assert.equal(initial.recordedContributions,'53')
    assert.equal(initial.edits,'10')
    assert.equal(initial.removals,'3')
    assert.equal(initial.trackHearts,'0')
    assert.equal(initial.clicks,'7')
    assert.equal(initial.listens,'Not tracked')
    assert.equal(initial.albumOptions.length,13)
    assert.ok(initial.albumOptions.some(option=>option.includes('Week 1')&&option.includes('Glass Orchard')))
    assert.ok(initial.albumOptions.some(option=>option.includes('Week 9')&&option.includes('Glass Orchard')))
    await capture(browser,label+'-full-year')
    await capture(browser,label+'-full-page',true)
    await scrollToSelector(browser,'.chart-panel')
    await capture(browser,label+'-charts')

    await evaluate(`(()=>{
      const album=document.querySelector('#recap-album')
      album.value='week:1'
      album.dispatchEvent(new Event('change',{bubbles:true}))
    })()`)
    await waitFor("document.querySelector('[data-metric=\"current-picks\"] .metric-value').textContent.trim()==='1'",'album filter at '+label)
    const filtered=await evaluate(`(()=>{
      const metric=name=>document.querySelector('[data-metric="'+name+'"] .metric-value')?.textContent.trim()
      return {
        picks:metric('current-picks'),
        reactions:metric('current-reactions'),
        contributions:metric('recorded-contributions'),
        edits:metric('edits'),
        clicks:metric('clicks'),
        status:document.querySelector('#recap-status').textContent,
        eventRows:document.querySelectorAll('.activity-event').length
      }
    })()`)
    assert.deepEqual(filtered,{
      picks:'1',reactions:'3',contributions:'6',edits:'3',clicks:'2',
      status:filtered.status,eventRows:11
    })
    assert.match(filtered.status,/Week 1/)
    const afterFilter=await evaluate(`document.documentElement.scrollWidth===document.documentElement.clientWidth`)
    assert.equal(afterFilter,true,label+' filtered page has no horizontal overflow')
    await scrollToSelector(browser,'.ledger-panel')
    await capture(browser,label+'-ledger')
    await evaluate('window.scrollTo(0,0)')

    await evaluate(`(()=>{
      const album=document.querySelector('#recap-album')
      album.value='all'
      album.dispatchEvent(new Event('change',{bubbles:true}))
      for(const [id,value] of [['#recap-from','2027-01-01'],['#recap-to','2027-03-31']]){
        const input=document.querySelector(id)
        input.value=value
        input.dispatchEvent(new Event('change',{bubbles:true}))
      }
    })()`)
    await waitFor("document.querySelector('[data-metric=\"current-picks\"] .metric-value').textContent.trim()==='3'",'date filter at '+label)
    const dated=await evaluate(`(()=>{
      const metric=name=>document.querySelector('[data-metric="'+name+'"] .metric-value')?.textContent.trim()
      return {picks:metric('current-picks'),contributions:metric('recorded-contributions'),edits:metric('edits'),clicks:metric('clicks')}
    })()`)
    assert.deepEqual(dated,{picks:'3',contributions:'16',edits:'4',clicks:'2'})
    await capture(browser,label+'-date-filtered')

    await evaluate(`document.querySelector('#recap-reset').click()`)
    await waitFor("document.querySelector('[data-metric=\"current-picks\"] .metric-value').textContent.trim()==='12'",'reset at '+label)
   }

   await setViewport(browser,375,812)
   await send('Page.navigate',{url:pathToFileURL(legacyFile).href})
   await waitFor("document.documentElement?.dataset.recapReady==='true'",'legacy recap ready')
   const old=await evaluate(`(()=>{
     const metric=name=>document.querySelector('[data-metric="'+name+'"] .metric-value')?.textContent.trim()
     return {
       picks:metric('current-picks'),
       contributions:metric('recorded-contributions'),
       edits:metric('edits'),
       clicks:metric('clicks'),
       listens:metric('listens'),
       gaps:[...document.querySelectorAll('.coverage-gap')].map(el=>el.textContent).join(' '),
       resources:performance.getEntriesByType('resource').length,
       overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth
     }
   })()`)
   assert.deepEqual(old,{
     picks:'6',contributions:'Unknown',edits:'Unknown',clicks:'Unknown',listens:'Not tracked',
     gaps:old.gaps,resources:0,overflow:0
   })
   assert.match(old.gaps,/version 2 export/i)
   assert.match(old.gaps,/cannot be reconstructed/i)
   await capture(browser,'375-legacy')
   await capture(browser,'375-legacy-full',true)

   await send('Page.navigate',{url:pathToFileURL(restrictedFile).href})
   await waitFor("document.documentElement?.dataset.recapReady==='true'",'restricted recap ready')
   const member=await evaluate(`(()=>{
     const metric=name=>document.querySelector('[data-metric="'+name+'"] .metric-value')?.textContent.trim()
     return {
       picks:metric('current-picks'),
       contributions:metric('recorded-contributions'),
       edits:metric('edits'),
       removals:metric('removals'),
       clicks:metric('clicks'),
       albumOptions:[...document.querySelectorAll('#recap-album option')].map(option=>option.textContent.trim()),
       gaps:[...document.querySelectorAll('.coverage-gap')].map(el=>el.textContent).join(' '),
       body:document.body.textContent,
       resources:performance.getEntriesByType('resource').length,
       overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth
     }
   })()`)
   assert.equal(member.picks,'4')
   assert.equal(member.contributions,'20')
   assert.equal(member.edits,'2')
   assert.equal(member.removals,'2')
   assert.equal(member.clicks,'2')
   assert.equal(member.albumOptions.length,5)
   assert.match(member.gaps,/Restricted export/i)
   assert.match(member.gaps,/4 of 52 readable weeks/i)
   assert.match(member.gaps,/26 included events \(24 write revisions\)/i)
   assert.doesNotMatch(member.body,/Harbor of Small Hours|Tangerine Transit|The Last Arcade/)
   assert.equal(member.resources,0)
   assert.equal(member.overflow,0)
   await capture(browser,'375-restricted')
   await capture(browser,'375-restricted-full',true)

   await send('Page.navigate',{url:pathToFileURL(emptyWeekFile).href})
   await waitFor("document.documentElement?.dataset.recapReady==='true'",'empty-week recap ready')
   const empty=await evaluate(`(()=>({
     filtered:document.querySelector('#recap-album').value,
     picks:document.querySelector('[data-metric="current-picks"] .metric-value').textContent.trim(),
     status:document.querySelector('#recap-status').textContent
   }))()`)
   assert.equal(empty.filtered,'week:2')
   assert.equal(empty.picks,'0')
   assert.match(empty.status,/^Showing Week 2/)
  })
