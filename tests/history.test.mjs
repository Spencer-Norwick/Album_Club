import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {runInNewContext} from 'node:vm'
import {local} from '../local.mjs'
import {restore} from '../restore.mjs'
import worker from '../worker.mjs'
import * as data from '../public/data.mjs'
import {launchChrome,skipWithoutChrome,startAlbumClub} from './browser.mjs'

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const jpegBlue=readFileSync('docs/art/blue.jpg')
const jpegClub=readFileSync('public/club.jpg')
const source=readFileSync('public/app.mjs','utf8').replace(/^import (.*) from .*$/m,'const $1=data')

function api(env){
 const call=async(key,path,{method='GET',body,campaign=1,headers={}}={})=>{
  const response=await worker.fetch(new Request('https://example.org/api/'+path,{
   method,
   headers:{Authorization:'Bearer '+key,'X-Campaign':String(campaign),...headers},
   body:method==='GET'?undefined:body instanceof Uint8Array||Buffer.isBuffer(body)?body:JSON.stringify(body)
  }),env)
  const isJson=(response.headers.get('content-type')||'').includes('application/json')
  return {response,data:isJson?await response.json():null}
 }
 return {
  call,
  post:(key,path,body,campaign=1,headers)=>call(key,path,{method:'POST',body,campaign,headers}),
  put:(key,path,body,campaign=1,headers)=>call(key,path,{method:'PUT',body,campaign,headers}),
  del:(key,path,campaign=1,headers)=>call(key,path,{method:'DELETE',campaign,headers}),
  club:async(key,campaign=1)=>{
   const result=await call(key,'club',{campaign})
   assert.equal(result.response.status,200,JSON.stringify(result.data))
   return result.data
  }
 }
}

function exportArchive(env,key,locationHref){
 const nodes={}
 const node=selector=>nodes[selector]??={value:'',textContent:'',innerHTML:'',children:[],replaceChildren(){},
  append(){},insertAdjacentHTML(){},addEventListener(){}}
 const document={querySelector:node,querySelectorAll:()=>[],createElement:()=>node('created')}
 class FileReader{
  async readAsDataURL(blob){
   this.result='data:image/jpeg;base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64')
   this.onload()
  }
 }
 const fetch=(path,init={})=>worker.fetch(new Request(new URL(path,'https://example.org'),init),env)
 const context={document,localStorage:{clubKey:''},location:{href:locationHref},fetch,FileReader,
  Response,Request,Blob,URL,Buffer,TextEncoder,setTimeout,crypto,data}
 return runInNewContext(source+`
  ;(async()=>{
   let output
   download=(ext,text)=>{output={ext,text}}
   key=${JSON.stringify(key)}
   await enter()
   archive()
   await $('#json').onclick()
   return output
  })()`,context)
}

const changesFor=(event,field)=>event.changes.filter(change=>change.field===field)

test('HIST-01 captures ordered album writes with stable actors, contributors and safe differences',async()=>{
 const env=local(),{post,put,del,club}=api(env)
 const spotify='https://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv?si=private-token'
 const apple='https://music.apple.com/us/album/signal-garden/555'
 const albumLink='https://music.example/signal?token=private-link-token'

 let result=await post('B','pick',{
  week:2,title:'Signal Garden',artist:'Tidal Octet',link:albumLink,note:'First private note.',
  manualSpotify:spotify,requestId:'pick-create'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 const firstClub=await club('A')
 const pickId=firstClub.pickIds.find(item=>item.week===2).id
 assert.match(pickId,UUID)
 assert.equal(firstClub.version,3)

 result=await post('A','pick',{
  week:2,title:'Signal Garden II',artist:'Tidal Octet',link:albumLink,note:'Second private note.',
  requestId:'owner-correction'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))

 result=await post('C','review',{
  week:2,reaction:'The first private reaction.',track:'1. Opening Bell',requestId:'review-create'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await post('C','review',{
  week:2,reaction:'A replacement private reaction.',track:'2. After the Rain',requestId:'review-edit'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))

 result=await put('B','cover/2',jpegBlue,1,{'X-Request-Id':'cover-create'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await put('A','cover/2',jpegClub,1,{'X-Request-Id':'cover-replace'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))

 result=await post('A','media',{
  id:'11111111-1111-4111-8111-111111111111',week:2,caption:'Private caption one.',
  credit:'Private credit one.',requestId:'media-add'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await del('A','media/11111111-1111-4111-8111-111111111111',1,{'X-Request-Id':'media-remove'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))

 result=await post('A','assign',{week:3,member:1,requestId:'assignment'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await post('A','theme',{week:2,theme:'Midwinter',requestId:'theme-create'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await post('C','streaming-link',{
  week:2,provider:'appleMusic',url:apple,requestId:'streaming-link'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))

 result=await post('C','interaction',{week:2,target:'album',requestId:'click-once'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await post('C','interaction',{week:2,target:'album',requestId:'click-once'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await post('C','interaction',{week:2,target:'album',requestId:'click-twice'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await post('C','interaction',{week:2,target:'spotify',requestId:'click-spotify'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await post('C','interaction',{week:2,target:'appleMusic',requestId:'click-apple'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))

 const snapshot=await club('A')
 const events=snapshot.events
 assert.deepEqual(events.map(event=>event.sequence),Array.from({length:events.length},(_,i)=>i+1))
 assert.deepEqual(events.map(event=>event.requestId),[
  'pick-create','owner-correction','review-create','review-edit','cover-create','cover-replace',
  'media-add','media-remove','assignment','theme-create','streaming-link','click-once','click-twice','click-spotify','click-apple'
 ])
 for(const event of events){
  assert.match(event.id,UUID)
  assert.equal(event.schemaVersion,1)
  assert.equal(event.campaign,1)
  assert.match(event.occurredAt,/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)
  assert.match(event.requestHash,/^[0-9a-f]{64}$/)
  assert.ok(Array.isArray(event.changes))
 }

 const [created,corrected,reviewed,reviewEdited,coverCreated,coverReplaced,mediaAdded,mediaRemoved,
  assigned,themed,streaming,clickOne,clickTwo,clickSpotify,clickApple]=events
 assert.equal(created.action,'created')
 assert.equal(created.actor.type,'person')
 assert.equal(created.actor.id,'1')
 assert.equal(created.contributorId,'1')
 assert.equal(created.pickId,pickId)
 assert.equal(created.scope,'pick')
 assert.equal(changesFor(created,'title')[0].to,'Signal Garden')
 assert.deepEqual(changesFor(created,'link')[0],{field:'link',change:'added',label:'music.example'})
 assert.deepEqual(changesFor(created,'note')[0],{field:'note',change:'added',visibility:'private'})
 assert.deepEqual(changesFor(created,'streaming.spotify')[0],{
  field:'streaming.spotify',change:'added',provider:'spotify',source:'manual',previousSource:'cleared'
 })

 assert.equal(corrected.actor.id,'0')
 assert.equal(corrected.contributorId,'1')
 assert.equal(corrected.pickId,pickId)
 assert.equal(corrected.action,'updated')
 assert.deepEqual(changesFor(corrected,'title')[0],{field:'title',change:'changed',from:'Signal Garden',to:'Signal Garden II'})
 assert.deepEqual(changesFor(corrected,'note')[0],{field:'note',change:'changed',visibility:'private'})

 assert.equal(reviewed.actor.id,'2')
 assert.equal(reviewed.contributorId,'2')
 assert.equal(reviewed.pickId,pickId)
 assert.equal(reviewed.entityType,'reaction')
 assert.equal(reviewed.action,'created')
 assert.deepEqual(changesFor(reviewed,'reaction')[0],{field:'reaction',change:'added',visibility:'private'})
 assert.deepEqual(changesFor(reviewed,'favoriteTrack')[0],{field:'favoriteTrack',change:'added',visibility:'private'})
 assert.equal(reviewEdited.action,'updated')
 assert.deepEqual(changesFor(reviewEdited,'favoriteTrack')[0],{field:'favoriteTrack',change:'changed',visibility:'private'})

 assert.equal(coverCreated.entityType,'artwork')
 assert.equal(coverCreated.action,'created')
 assert.deepEqual(coverCreated.changes,[{field:'artwork',change:'added',ref:'/api/cover/2'}])
 assert.equal(coverReplaced.action,'replaced')
 assert.deepEqual(coverReplaced.changes,[{field:'artwork',change:'replaced',ref:'/api/cover/2'}])

 assert.equal(mediaAdded.entityType,'media')
 assert.equal(mediaAdded.entityId,'11111111-1111-4111-8111-111111111111')
 assert.equal(mediaAdded.action,'created')
 assert.deepEqual(changesFor(mediaAdded,'media')[0],{
  field:'media',change:'added',ref:'11111111-1111-4111-8111-111111111111',week:2
 })
 assert.equal(mediaRemoved.action,'removed')
 assert.equal(changesFor(mediaRemoved,'media')[0].change,'removed')

 assert.equal(assigned.entityType,'assignment')
 assert.equal(assigned.scope,'week')
 assert.equal(assigned.actor.id,'0')
 assert.equal(assigned.contributorId,'1')
 assert.deepEqual(assigned.changes,[{field:'selector',from:'2',to:'1'}])

 assert.equal(themed.entityType,'theme')
 assert.equal(themed.scope,'month')
 assert.equal(themed.week,null)
 assert.equal(themed.entityId,'2027-01')
 assert.equal(themed.contributorId,null)
 assert.deepEqual(themed.changes,[{field:'theme',change:'added',from:null,to:'Midwinter'}])

 assert.equal(streaming.entityType,'release')
 assert.equal(streaming.actor.id,'2')
 assert.equal(streaming.contributorId,'1')
 assert.equal(streaming.action,'updated')
 assert.deepEqual(changesFor(streaming,'streaming.appleMusic')[0],{
  field:'streaming.appleMusic',change:'added',provider:'appleMusic',source:'manual',previousSource:'cleared'
 })

 for(const click of [clickOne,clickTwo]){
  assert.equal(click.entityType,'interaction')
  assert.equal(click.action,'clicked')
  assert.equal(click.actor.id,'2')
  assert.equal(click.contributorId,'1')
  assert.equal(click.pickId,pickId)
  assert.deepEqual(click.changes,[{field:'link',change:'clicked',target:'album',label:'Album listening link'}])
 }
 assert.notEqual(clickOne.id,clickTwo.id)
 assert.equal(events.filter(event=>event.requestId==='click-once').length,1)
 assert.deepEqual(clickSpotify.changes,[{field:'link',change:'clicked',target:'spotify',label:'Spotify link'}])
 assert.deepEqual(clickApple.changes,[{field:'link',change:'clicked',target:'appleMusic',label:'Apple Music link'}])

 const serialized=JSON.stringify(events)
 for(const secret of ['First private note.','Second private note.','The first private reaction.',
  'A replacement private reaction.','Private caption one.','Private credit one.','private-token',
  'private-link-token','open.spotify.com/album/AbCd','music.apple.com/us/album']){
  assert.doesNotMatch(serialized,new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')))
 }
 assert.deepEqual(snapshot.pickIds,[{week:2,id:pickId}])
 assert.deepEqual(snapshot.events.find(event=>event.entityType==='theme').week,null)
})

test('HIST-01 captures LINK-01 metadata and preserves identities through rotation and replacement',async()=>{
 const env=local()
 const catalog={
  async search(){return {releases:[],groups:[]}},
  async release(id){
   return {id,title:'Signal Garden',artist:'Tidal Octet',status:'ready',tracks:[
    {discNumber:1,position:1,number:'1',title:'Opening Bell',recordingId:'',lengthMs:180000},
    {discNumber:1,position:2,number:'2',title:'After the Rain',recordingId:'',lengthMs:200000}
   ],streaming:{spotify:'https://open.spotify.com/album/ImportedAlbum123456789',appleMusic:''}}
  },
  async art(){return null},
  async groupArt(){return null}
 }
 env.ALBUM_CATALOG=catalog
 const {post,club}=api(env)
 const releaseId='22222222-2222-4222-8222-222222222222'
 let result=await post('B','pick',{
  week:2,title:'Signal Garden',artist:'Tidal Octet',releaseId,note:'First.',
  manualAppleMusic:'https://music.apple.com/us/album/signal-garden/555',requestId:'release-create'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 let snapshot=await club('A')
 const originalPickId=snapshot.pickIds.find(item=>item.week===2).id
 const firstEvent=snapshot.events.at(-1)
 assert.equal(firstEvent.entityType,'pick')
 assert.equal(changesFor(firstEvent,'releaseId')[0].to,releaseId)
 assert.deepEqual(changesFor(firstEvent,'tracks')[0],{field:'tracks',change:'added',count:2})
 assert.deepEqual(changesFor(firstEvent,'streaming.appleMusic')[0],{
  field:'streaming.appleMusic',change:'added',provider:'appleMusic',source:'manual',previousSource:'cleared'
 })
 assert.deepEqual(changesFor(firstEvent,'streaming.spotify')[0],{
  field:'streaming.spotify',change:'added',provider:'spotify',source:'imported',previousSource:'cleared'
 })

 const reissued=await post('A','keys/change',{id:1,version:0,action:'reissue'})
 assert.equal(reissued.response.status,200,JSON.stringify(reissued.data))
 const replacementKey=reissued.data.key
 assert.equal((await api(env).call('B','club')).response.status,401)
 snapshot=await club(replacementKey)
 assert.equal(snapshot.events[0].actor.id,'1')

 result=await post(replacementKey,'pick',{
  week:2,title:'Signal Garden',artist:'Tidal Octet',releaseId,note:'First.',
  manualAppleMusic:'https://music.apple.com/us/album/signal-garden/555',requestId:'release-retry'
 })
 assert.equal(result.response.status,200)
 assert.equal(result.data.unchanged,true)
 assert.equal((await club('A')).events.length,1)

 result=await post(replacementKey,'review',{
  week:2,reaction:'Kept me listening.',track:'2. After the Rain',requestId:'favorite-choice'
 })
 assert.equal(result.response.status,200)
 result=await post(replacementKey,'review',{
  week:2,reaction:'Kept me listening.',track:'Free-text favorite',requestId:'favorite-only-edit'
 })
 assert.equal(result.response.status,200)
 let favoriteOnly=(await club('A')).events.at(-1)
 assert.deepEqual(favoriteOnly.changes,[{
  field:'favoriteTrack',change:'changed',visibility:'private'
 }],'favorite-only edit is one reaction field change')

 result=await post('A','pick',{
  week:2,title:'Signal Garden',artist:'Tidal Octet',releaseId,note:'First.',
  manualAppleMusic:'https://music.apple.com/us/album/signal-garden/555',replace:true,requestId:'replace-pick'
 })
 assert.equal(result.response.status,409,'a reviewed pick cannot be replaced')
 assert.equal((await club('A')).events.length,3)

 result=await post(replacementKey,'pick',{
  week:5,title:'Signal Garden',artist:'Tidal Octet',releaseId,note:'',requestId:'second-occurrence'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 const beforeReplacement=await club('A')
 const originalWeekFivePickId=beforeReplacement.pickIds.find(item=>item.week===5).id
 result=await post('C','pick',{
  week:5,title:'Signal Garden',artist:'Tidal Octet',releaseId,note:'',replace:true,requestId:'replace-unreviewed'
 })
 assert.equal(result.response.status,403)
 result=await post(replacementKey,'pick',{
  week:5,title:'Signal Garden',artist:'Tidal Octet',releaseId,note:'',replace:true,requestId:'replace-by-selector'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 snapshot=await club('A')
 const occurrence=snapshot.pickIds.find(item=>item.week===5)
 assert.ok(occurrence)
 assert.match(occurrence.id,UUID)
 assert.notEqual(occurrence.id,originalPickId)
 const replacementEvent=snapshot.events.at(-1)
 assert.equal(replacementEvent.action,'replaced')
 assert.equal(replacementEvent.pickId,occurrence.id)
 assert.equal(replacementEvent.replacesPickId,originalWeekFivePickId)
 assert.equal(replacementEvent.actor.id,'1')
 assert.equal(replacementEvent.contributorId,'1')

 result=await post('C','review',{week:5,reaction:'Locked after listening.',requestId:'lock-week-five'})
 assert.equal(result.response.status,200)
 const raced=await Promise.all([
  post(replacementKey,'streaming-link',{
   week:5,provider:'appleMusic',url:'https://music.apple.com/us/album/signal-garden/111',requestId:'race-b'
  }),
  post('C','streaming-link',{
   week:5,provider:'appleMusic',url:'https://music.apple.com/us/album/signal-garden/222',requestId:'race-c'
  })
 ])
 assert.deepEqual(raced.map(item=>item.response.status).toSorted(),[200,409])
 snapshot=await club('A')
 const racedEvents=snapshot.events.filter(event=>['race-b','race-c'].includes(event.requestId))
 assert.equal(racedEvents.length,1,'only the winning missing-link writer appends an event')
 assert.equal(racedEvents[0].contributorId,'1')
 assert.ok(['1','2'].includes(racedEvents[0].actor.id))
 assert.deepEqual(racedEvents[0].changes,[{
  field:'streaming.appleMusic',change:'added',provider:'appleMusic',source:'manual',previousSource:'cleared'
 }])
})

test('HIST-01 keeps mutations atomic under conflicts, retries and capture failure',async()=>{
 const env=local(),{post,put,del,club}=api(env)
 let result=await post('B','pick',{
  week:2,title:'Paper Moons',artist:'Lantern Trio',note:'Original.',requestId:'create-pick'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 let before=await club('A')
 assert.equal(before.events.length,1)
 const originalRevision=before.revision

 result=await post('B','pick',{
  week:2,title:'Paper Moons',artist:'Lantern Trio',note:'Original.',requestId:'create-pick'
 })
 assert.equal(result.response.status,200)
 assert.equal(result.data.idempotent,true)
 assert.equal((await club('A')).events.length,1,'same request retry does not append')

 result=await post('B','pick',{
  week:2,title:'Different Payload',artist:'Lantern Trio',note:'Original.',requestId:'create-pick'
 })
 assert.equal(result.response.status,409)
 assert.equal((await club('A')).picks[0].title,'Paper Moons')
 assert.equal((await club('A')).events.length,1)

 result=await post('B','pick',{
  week:2,title:'Paper Moons',artist:'Lantern Trio',note:'Original.',requestId:'same-values'
 })
 assert.equal(result.response.status,200)
 assert.equal(result.data.unchanged,true)
 assert.equal((await club('A')).events.length,1)

 for(const attempt of [
  ()=>post('C','pick',{week:2,title:'Denied',artist:'Tri',requestId:'denied-pick'}),
  ()=>post('B','theme',{week:2,theme:'Denied',requestId:'denied-theme'}),
  ()=>put('C','cover/2',jpegBlue,1,{'X-Request-Id':'denied-cover'}),
  ()=>del('A','media/33333333-3333-4333-8333-333333333333',1,{'X-Request-Id':'missing-media'})
 ]){
  result=await attempt()
  assert.ok([403,404].includes(result.response.status))
 }
 assert.equal((await club('A')).events.length,1,'denied and missing writes do not append')

 before=await club('A')
 const competing=await Promise.all([
  post('B','pick',{
   week:2,title:'Paper Moons A',artist:'Lantern Trio',note:'Original.',revision:before.revision,
   requestId:'competing-a'
  }),
  post('A','pick',{
   week:2,title:'Paper Moons B',artist:'Lantern Trio',note:'Original.',revision:before.revision,
   requestId:'competing-b'
  })
 ])
 assert.deepEqual(competing.map(item=>item.response.status).toSorted(),[200,409])
 const afterRace=await club('A')
 assert.equal(afterRace.events.length,2)
 assert.equal(afterRace.revision,before.revision+1)
 const winningTitle=afterRace.picks[0].title

 result=await post('B','pick',{
  week:2,title:'Stale Retry',artist:'Lantern Trio',note:'Original.',revision:before.revision,
  requestId:'stale-retry'
 })
 assert.equal(result.response.status,409)
 assert.equal((await club('A')).picks[0].title,winningTitle)

 const current=await club('A')
 await env.DB.prepare("CREATE TRIGGER history_failure BEFORE INSERT ON album_events WHEN NEW.action='updated' BEGIN SELECT RAISE(ABORT,'forced history failure'); END").bind().run()
 const failed=await post('B','pick',{
  week:2,title:'Must Roll Back',artist:'Lantern Trio',note:'Original.',revision:current.revision,
  requestId:'event-failure'
 })
 assert.ok(failed.response.status>=500)
 assert.equal(failed.data.error,'History could not be recorded. No changes were saved.')
 const rolledBack=await club('A')
 assert.equal(rolledBack.picks[0].title,winningTitle,'album mutation rolls back with failed event')
 assert.equal(rolledBack.revision,current.revision,'revision claim rolls back')
 assert.equal(rolledBack.events.length,current.events.length)
 await env.DB.prepare('DROP TRIGGER history_failure').bind().run()

 result=await post('B','pick',{
  week:2,title:'After Rollback',artist:'Lantern Trio',note:'Original.',revision:current.revision,
  requestId:'event-failure'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 const final=await club('A')
 assert.equal(final.picks[0].title,'After Rollback')
 assert.equal(final.events.length,current.events.length+1)
 assert.equal(final.events.at(-1).sequence,current.events.length+1)
})

test('HIST-01 filters, archives and restores history while marking legacy activity unknown',async t=>{
 const env=local(),{post,club}=api(env)
 const releaseId='33333333-3333-4333-8333-333333333333'
 for(const week of [1,6]){
  let result=await post('A','pick',{
   week,title:'Visible '+week,artist:'Fictional Band',note:'Hidden note '+week,requestId:'pick-'+week
  })
  assert.equal(result.response.status,200,JSON.stringify(result.data))
  result=await post('B','review',{
   week,reaction:'Private reaction '+week,track:'Track '+week,requestId:'review-'+week
  })
  assert.equal(result.response.status,200,JSON.stringify(result.data))
 }
 assert.equal((await post('A','theme',{week:1,theme:'January theme',requestId:'theme-jan'})).response.status,200)
 assert.equal((await post('A','theme',{week:6,theme:'February theme',requestId:'theme-feb'})).response.status,200)
 const second=await post('A','campaigns',{
  name:'Overlapping Fictional Club',start:'2027-01-04',weeks:8,members:[1,2]
 })
 assert.equal(second.response.status,200)
 const otherId=second.data.id
 let result=await post('A','pick',{
  week:1,title:'Other Club Record',artist:'Elsewhere',releaseId,requestId:'other-pick'
 },otherId)
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await post('B','review',{
  week:1,reaction:'Other private reaction.',track:'Other favorite',requestId:'other-review'
 },otherId)
 assert.equal(result.response.status,200,JSON.stringify(result.data))

 result=await post('A','membership',{
  listener:1,week:1,action:'remove',history:'joined',requestId:'membership-restrict'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 const limited=await club('B')
 assert.deepEqual(limited.visibleWeeks,[1])
 assert.ok(limited.events.length>0)
 assert.ok(limited.events.every(event=>event.week===1||event.scope==='month'&&event.entityId==='2027-01'))
 assert.ok(limited.events.every(event=>event.campaign===1))
 assert.doesNotMatch(JSON.stringify(limited),/Visible 6|Hidden note 6|Private reaction 6|February theme|Other Club Record/)

 const ownerExport=await exportArchive(env,'A','https://example.org/?club=1')
 assert.equal(ownerExport.ext,'json')
 const snapshot=JSON.parse(ownerExport.text)
 assert.equal(snapshot.version,3)
 assert.equal(snapshot.id,1)
 assert.ok(snapshot.events.length>=6)
 assert.deepEqual(snapshot.events.map(event=>event.sequence),Array.from({length:snapshot.events.length},(_,i)=>i+1))
 assert.ok(snapshot.identities.some(identity=>identity.id==='0'))
 assert.ok(snapshot.pickIds.some(item=>item.week===1))
 assert.deepEqual(snapshot.historyCoverage.unknownBefore,true)
 assert.match(snapshot.historyCoverage.coverageStart,/^\d{4}-\d\d-\d\dT/)

 const memberExport=await exportArchive(env,'B','https://example.org/?club=1')
 const memberSnapshot=JSON.parse(memberExport.text)
 assert.equal(memberSnapshot.version,3)
 assert.ok(memberSnapshot.events.length<snapshot.events.length)
 assert.ok(memberSnapshot.events.every(event=>event.week===1||event.scope==='month'&&event.entityId==='2027-01'))
 assert.equal(memberSnapshot.policies,undefined)
 assert.doesNotMatch(memberExport.text,/Visible 6|Hidden note 6|Private reaction 6|February theme/)
 assert.ok(snapshot.events.every(event=>event.campaign===1))
 assert.doesNotMatch(ownerExport.text,/Other Club Record|Other private reaction/)
 const rejectedDb=new DatabaseSync(':memory:')
 t.after(()=>rejectedDb.close())
 assert.throws(()=>restore(rejectedDb,memberSnapshot),/owner export/)

 const restored=new DatabaseSync(':memory:')
 t.after(()=>restored.close())
 restore(restored,snapshot)
 const rows=restored.prepare('SELECT * FROM album_events ORDER BY sequence').all()
 assert.deepEqual(rows.map(row=>row.id),snapshot.events.map(event=>event.id))
 assert.deepEqual(rows.map(row=>row.sequence),snapshot.events.map(event=>event.sequence))
 assert.deepEqual(rows.map(row=>row.occurred_at),snapshot.events.map(event=>event.occurredAt))
 assert.deepEqual(rows.map(row=>JSON.parse(row.changes)),snapshot.events.map(event=>event.changes))
 assert.deepEqual(restored.prepare('SELECT week,pick_id FROM pick_heads ORDER BY week').all().map(row=>({week:row.week,id:row.pick_id})),snapshot.pickIds)
 assert.equal(restored.prepare('SELECT revision FROM campaign_revisions WHERE campaign=1').get().revision,snapshot.events.length)
 assert.throws(()=>restore(restored,snapshot),/empty/i)

 const otherExport=await exportArchive(env,'A','https://example.org/?club='+otherId)
 const otherSnapshot=JSON.parse(otherExport.text)
 assert.equal(otherSnapshot.id,otherId)
 assert.deepEqual(otherSnapshot.events.map(event=>event.campaign),[otherId,otherId])
 assert.deepEqual(otherSnapshot.events.map(event=>event.actor.id),['0','1'])
 const otherDb=new DatabaseSync(':memory:')
 t.after(()=>otherDb.close())
 restore(otherDb,otherSnapshot)
 const restoredRoster=JSON.parse(otherDb.prepare('SELECT roster FROM campaigns WHERE id=?').get(otherId).roster)
 assert.deepEqual(otherDb.prepare('SELECT actor_id,contributor_id,action FROM album_events ORDER BY sequence').all().map(row=>({...row})),[
  {actor_id:'0',contributor_id:'0',action:'created'},
  {actor_id:restoredRoster[1].id,contributor_id:restoredRoster[1].id,action:'created'}
 ])

 result=await post('A','membership',{listener:1,week:1,action:'access',history:'revoke',requestId:'membership-revoke'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 assert.equal((await api(env).call('B','club')).response.status,403)

 const invalidCases=[
  {label:'unknown actor',edit:value=>{value.events[0].actor.id='999'},pattern:/actor|identity/i},
  {label:'duplicate event id',edit:value=>{value.events[1].id=value.events[0].id},pattern:/event ID|unique/i},
  {label:'duplicate sequence',edit:value=>{value.events[1].sequence=value.events[0].sequence},pattern:/sequence/i},
  {label:'out of order sequence',edit:value=>{value.events.reverse()},pattern:/sequence|order/i},
  {label:'unknown pick reference',edit:value=>{value.events[0].pickId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'},pattern:/pick/i},
  {label:'invalid week',edit:value=>{value.events[0].week=99},pattern:/week/i},
  {label:'private prose in change',edit:value=>{value.events[0].changes.push({field:'note',from:'Secret prose',to:'More secret prose'})},pattern:/private|change/i}
 ]
 for(const item of invalidCases){
  const broken=structuredClone(snapshot)
  item.edit(broken)
  const target=new DatabaseSync(':memory:')
  try{
   assert.throws(()=>restore(target,broken),item.pattern,item.label)
   assert.equal(target.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='campaigns'").get().n,0,item.label+' remains empty')
  }finally{target.close()}
 }

 const legacy=structuredClone(snapshot)
 legacy.version=2
 delete legacy.events
 delete legacy.identities
 delete legacy.pickIds
 delete legacy.historyCoverage
 delete legacy.revision
 const legacyTarget=join(mkdtempSync(join(tmpdir(),'hist-legacy-')),'legacy.sqlite')
 t.after(()=>rmSync(join(legacyTarget,'..'),{recursive:true,force:true}))
 const legacyDb=new DatabaseSync(legacyTarget)
 restore(legacyDb,legacy)
 assert.deepEqual(legacyDb.prepare('SELECT * FROM album_events').all(),[])
 assert.deepEqual({...legacyDb.prepare('SELECT * FROM album_history_coverage WHERE campaign=1').get()},{
  campaign:1,coverage_start:null,unknown_before:1
 })
 assert.equal(legacyDb.prepare('SELECT revision FROM campaign_revisions WHERE campaign=1').get().revision,0)
 legacyDb.close()

 const legacyEnv=local(legacyTarget)
 const legacyApi=api(legacyEnv)
 result=await legacyApi.post('A','assign',{week:2,member:0,requestId:'legacy-append'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 const appended=await legacyApi.club('A')
 assert.equal(appended.events.length,1)
 assert.equal(appended.events[0].sequence,1)
 assert.equal(appended.events[0].requestId,'legacy-append')
 assert.equal(appended.historyCoverage.unknownBefore,true)

 const restoredTarget=join(mkdtempSync(join(tmpdir(),'hist-restored-')),'restored.sqlite')
 t.after(()=>rmSync(join(restoredTarget,'..'),{recursive:true,force:true}))
 const restoredDb=new DatabaseSync(restoredTarget)
 restore(restoredDb,snapshot)
 restoredDb.close()
 const restoredEnv=local(restoredTarget)
 const restoredApi=api(restoredEnv)
 result=await restoredApi.post('A','assign',{week:3,member:2,requestId:'post-restore-append'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 const continued=await restoredApi.club('A')
 assert.equal(continued.events.length,snapshot.events.length+1)
 assert.equal(continued.events.at(-1).sequence,snapshot.events.length+1)
 assert.deepEqual(continued.events.slice(0,-1).map(event=>event.id),snapshot.events.map(event=>event.id))
})

test('HIST-01 records explicit link clicks without blocking navigation or passive collection',async()=>{
 let seen=null
 data.reportHistoryClick({
  week:2,target:'album',requestId:'click-sync',key:'B',campaign:4,
  fetchImpl:(path,init)=>{
   seen={path,init}
   return new Promise(()=>{})
  }
 })
 assert.ok(seen,'click delivery starts synchronously without awaiting the network')
 assert.equal(seen.path,'/api/interaction')
 assert.equal(seen.init.method,'POST')
 assert.equal(seen.init.keepalive,true)
 assert.deepEqual(JSON.parse(seen.init.body),{week:2,target:'album',requestId:'click-sync'})
 assert.equal(seen.init.headers.Authorization,'Bearer B')
 assert.equal(seen.init.headers['X-Campaign'],'4')

 let incomplete=false,recorded=false
 const failed=await data.reportHistoryClick({
  week:2,target:'spotify',requestId:'click-fails',key:'B',campaign:1,
  fetchImpl:async()=>new Response('',{status:503})
 },{onRecorded:()=>{recorded=true},onIncomplete:()=>{incomplete=true}})
 assert.equal(failed,false)
 assert.equal(incomplete,true)
 assert.equal(recorded,false)

 let completed=false
 assert.equal(await data.reportHistoryClick({
  week:2,target:'album',requestId:'click-ok',key:'B',campaign:1,
  fetchImpl:async()=>new Response('{}',{status:200,headers:{'Content-Type':'application/json'}})
 },{onRecorded:()=>{completed=true}}),true)
 assert.equal(completed,true)
})

test('HIST-01 link clicks preserve unrelated drafts and disclose incomplete coverage at both widths',
 {skip:skipWithoutChrome},async t=>{
 const app=await startAlbumClub()
 let browser
 t.after(async()=>{
  await browser?.close()
  await app.close()
 })
 browser=await launchChrome()
 const {send,evaluate,waitFor}=browser
 await send('Page.enable')
 await send('Emulation.setTimezoneOverride',{timezoneId:'UTC'})
 const today=new Date(),offset=(today.getUTCDay()+6)%7
 const start=new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),today.getUTCDate()-offset-7)).toISOString().slice(0,10)
 const campaign=await app.call('A','campaigns',{
  name:'History Click Club',start,weeks:8,members:[1,2]
 })
 app.setCampaign(campaign.id)
 const created=await app.call('B','pick',{
  week:2,title:'Signal Garden',artist:'Tidal Octet',link:'https://music.example/listen',
  manualSpotify:'https://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv',
  manualAppleMusic:'https://music.apple.com/us/album/signal-garden/555'
 })
 assert.equal(created.saved,true)

 const scenarios=[
  {view:'bar',width:375,height:812,fail:false},
  {view:'simple',width:375,height:812,fail:false},
  {view:'bar',width:1280,height:800,fail:false},
  {view:'simple',width:1280,height:800,fail:true}
 ]
 for(const scenario of scenarios){
  const {identifier}=await send('Page.addScriptToEvaluateOnNewDocument',{
   source:"localStorage.setItem('clubKey','B')"
  })
  await send('Emulation.setDeviceMetricsOverride',{
   width:scenario.width,height:scenario.height,deviceScaleFactor:1,
   mobile:scenario.width<500,screenWidth:scenario.width,screenHeight:scenario.height
  })
  await send('Page.navigate',{
   url:app.origin+(scenario.view==='bar'?'/?club='+campaign.id+'&week=2':'/simple?club='+campaign.id+'&week=2')
  })
  await send('Page.removeScriptToEvaluateOnNewDocument',{identifier})
  await waitFor("document.body?.innerText.includes('Signal Garden') && document.querySelectorAll('[data-history-link]').length === 3",
   scenario.view+' listening links at '+scenario.width)
  const disclosure=await evaluate(`(()=>{
   const notes=[...document.querySelectorAll('.history-click-note')]
   return {
    text:notes.map(node=>node.textContent).join(' '),
    inside:notes.every(node=>{
     const rect=node.getBoundingClientRect()
     return rect.left>=-1&&rect.right<=innerWidth+1
    }),
    links:[...document.querySelectorAll('[data-history-link]')].map(node=>({
     target:node.dataset.historyLink,week:node.dataset.historyWeek,href:node.getAttribute('href'),tag:node.tagName
    })),
    status:Boolean(document.querySelector('[data-history-click-status]'))
   }
  })()`)
  assert.match(disclosure.text,/shared click.*not a play count/i)
  assert.equal(disclosure.inside,true,scenario.view+' disclosure fits at '+scenario.width)
  assert.equal(disclosure.status,true)
  assert.deepEqual(disclosure.links.map(link=>link.target).toSorted(),['album','appleMusic','spotify'])
  assert.ok(disclosure.links.every(link=>link.tag==='A'&&link.week==='2'&&link.href))

  const before=(await app.call('A','club')).events.length
  if(scenario.view==='bar'){
   await evaluate("document.querySelector('#edit-album').click()")
   await waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#album-title-field'))",'Bar album draft')
   await evaluate("document.querySelector('#album-title-field').value = 'Unrelated draft title.'")
  }else{
   await evaluate("document.querySelector('#review').click()")
   await waitFor("document.querySelector('dialog')?.open && Boolean(document.querySelector('[name=reaction]'))",'Simple reaction draft')
   await evaluate("document.querySelector('[name=reaction]').value = 'Unrelated draft reaction.'")
  }
  await evaluate(`(()=>{
   const link=document.querySelector('[data-history-link="album"]')
   link.addEventListener('click',event=>event.preventDefault(),{capture:true,once:true})
   link.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}))
  })()`)
  await waitFor("document.querySelector('[data-history-click-status]')?.textContent.includes('shared History')",'successful click history status')
  const after=(await app.call('A','club')).events
  assert.equal(after.length,before+1,scenario.view+' deliberate click appends one event')
  assert.equal(after.at(-1).action,'clicked')
  assert.equal(after.at(-1).changes[0].target,'album')
  if(scenario.view==='bar'){
   const draft=await evaluate(`({
    open:document.querySelector('#form-card').open,
    value:document.querySelector('#album-title-field').value,
    disabled:document.querySelector('#album-title-field').disabled
   })`)
   assert.deepEqual(draft,{open:true,value:'Unrelated draft title.',disabled:false})
   await evaluate("document.querySelector('#album-title-field').value += ' Still editable.'")
   assert.equal(await evaluate("document.querySelector('#album-title-field').value"),'Unrelated draft title. Still editable.')
   await evaluate("document.querySelector('#form-cancel').click()")
  }else{
   const draft=await evaluate(`({
    open:document.querySelector('dialog').open,
    value:document.querySelector('[name=reaction]').value,
    disabled:document.querySelector('[name=reaction]').disabled
   })`)
   assert.deepEqual(draft,{open:true,value:'Unrelated draft reaction.',disabled:false})
   await evaluate("document.querySelector('[name=reaction]').value += ' Still editable.'")
   assert.equal(await evaluate("document.querySelector('[name=reaction]').value"),'Unrelated draft reaction. Still editable.')
   await evaluate("document.querySelector('#cancel').click()")
  }

  if(scenario.fail){
   await evaluate(`(()=>{
    window.__historyFetch=window.fetch
    window.fetch=(path,init)=>String(path).includes('/api/interaction')
     ?Promise.resolve(new Response('',{status:503}))
     :window.__historyFetch(path,init)
    const link=document.querySelector('[data-history-link="album"]')
    link.addEventListener('click',event=>event.preventDefault(),{capture:true,once:true})
    link.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}))
   })()`)
   await waitFor("document.querySelector('[data-history-click-status]')?.textContent.includes('coverage is incomplete')",
    'incomplete coverage status')
   assert.equal((await app.call('A','club')).events.length,after.length,'failed delivery does not invent a click')
   assert.equal(await evaluate("Boolean(document.querySelector('[data-history-link=\"album\"]'))"),true,'navigation remains available')
  }
 }
})
