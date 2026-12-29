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

test('HIST-02 history pages keep stable cursors, local-change privacy and week permissions',async()=>{
 const env=local(),{call,post,club}=api(env)
 let result=await post('B','pick',{
  week:2,title:'Signal Garden',artist:'Tidal Octet',link:'https://listen.example/one',
  note:'Private first note.',requestId:'page-pick-create'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await post('A','pick',{
  week:2,title:'Signal Garden Revised',artist:'Tidal Octet',link:'https://listen.example/two',
  note:'Private second note.',requestId:'page-pick-correct'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await post('A','pick',{
  week:2,title:'Signal Garden Revised',artist:'Tidal Octet',link:'',note:'',
  requestId:'page-pick-clear'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await post('C','review',{
  week:2,reaction:'Private first reaction.',track:'A1. Opening Bell',requestId:'page-review-create'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await post('C','review',{
  week:2,reaction:'Private revised reaction.',track:'A2. After the Rain',requestId:'page-review-edit'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await post('A','theme',{week:2,theme:'Midwinter',requestId:'page-theme'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await post('C','streaming-link',{
  week:2,provider:'spotify',url:'https://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv',
  requestId:'page-streaming'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await post('C','interaction',{week:2,target:'spotify',requestId:'page-click'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))

 result=await post('A','pick',{
  week:6,title:'Hidden February Record',artist:'Private Artist',link:'https://hidden.example/',
  note:'Hidden week private note.',requestId:'page-hidden-pick'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await post('A','theme',{week:6,theme:'Hidden February theme',requestId:'page-hidden-theme'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))

 const equalTime='2027-01-12T12:34:56.789Z'
 await env.DB.prepare(`UPDATE album_events SET occurred_at=?
  WHERE campaign=1 AND (week=2 OR (scope='month' AND week IS NULL AND entity_id='2027-01'))`)
  .bind(equalTime).run()

 result=await post('A','membership',{listener:1,week:2,action:'remove',history:'joined'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 let first=await call('B','history?week=2&limit=3')
 assert.equal(first.response.status,200,JSON.stringify(first.data))
 assert.equal(first.data.week,2)
 assert.equal(first.data.viewerId,'1')
 assert.equal(first.data.events.length,3)
 assert.equal(first.data.nextBefore,first.data.events.at(-1).sequence)
 assert.deepEqual(first.data.events.map(event=>event.sequence),
  first.data.events.map(event=>event.sequence).toSorted((a,b)=>b-a))
 assert.ok(first.data.events.every(event=>event.occurredAt===equalTime))
 assert.deepEqual(first.data.events.map(event=>event.sequence),[8,7,6],
  'newest-first page includes first click, manual streaming link and month-scoped theme')

 const cursor=first.data.nextBefore
 result=await post('A','interaction',{week:2,target:'spotify',requestId:'page-click-after-first'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 const second=await call('B',`history?week=2&limit=3&before=${cursor}`)
 assert.equal(second.response.status,200,JSON.stringify(second.data))
 assert.ok(second.data.events.every(event=>event.sequence<cursor),
  'new writes above the cursor never shift an older page')
 assert.ok(second.data.events.every(event=>event.sequence<first.data.events.at(-1).sequence))
 assert.equal(second.data.nextBefore,second.data.events.at(-1).sequence)
 const third=await call('B',`history?week=2&limit=3&before=${second.data.nextBefore}`)
 assert.equal(third.response.status,200,JSON.stringify(third.data))
 assert.equal(third.data.nextBefore,null)

 const all=[...first.data.events,...second.data.events,...third.data.events]
 assert.deepEqual(all.map(event=>event.sequence),[8,7,6,5,4,3,2,1])
 assert.ok(all.every(event=>event.week===2||event.scope==='month'&&event.entityId==='2027-01'))
 assert.ok(all.some(event=>event.scope==='month'),'the affected month theme is related to the card')
 assert.ok(all.every(event=>event.occurredAt===equalTime),'equal timestamps page only by sequence')
 const correction=all.find(event=>event.requestId==='page-pick-correct')
 assert.deepEqual(correction.actor,{type:'person',id:'0'})
 assert.equal(correction.contributorId,'1')
 assert.deepEqual(changesFor(correction,'title')[0],{
  field:'title',change:'changed',from:'Signal Garden',to:'Signal Garden Revised'
 })
 const privacy=all.find(event=>event.requestId==='page-review-edit')
 assert.deepEqual(changesFor(privacy,'reaction'),[{field:'reaction',change:'changed',visibility:'private'}])
 assert.deepEqual(changesFor(privacy,'favoriteTrack'),[{field:'favoriteTrack',change:'changed',visibility:'private'}])
 assert.ok(first.data.identities.some(identity=>identity.id==='0'&&identity.name==='Listener A'))
 assert.ok(first.data.identities.some(identity=>identity.id==='1'&&identity.name==='Listener B'))
 const serialized=JSON.stringify([first.data,second.data,third.data])
 for(const secret of ['Private first note.','Private second note.','Private first reaction.',
  'Private revised reaction.','Hidden February Record','Private Artist','Hidden week private note.',
  'Hidden February theme','private-token']){
  assert.doesNotMatch(serialized,new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')))
 }

 const ownerHidden=await call('A','history?week=6&limit=10')
 assert.equal(ownerHidden.response.status,200)
 assert.ok(ownerHidden.data.events.length>=2)
 assert.equal((await call('B','history?week=6&limit=10')).response.status,403,
  'a restricted reader cannot request a hidden week or its related theme')

 result=await post('A','membership',{listener:2,week:1,action:'remove',history:'joined'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 assert.equal((await call('C','history?week=2&limit=10')).response.status,403,
  'restricted weeks stay closed on the history route')
 result=await post('A','membership',{listener:1,week:2,action:'access',history:'revoke'})
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 assert.equal((await call('B','history?week=2&limit=10')).response.status,403,
  'revoked club access closes history immediately')
 assert.equal((await call('B','club')).response.status,403)

 for(const query of ['history','history?week=abc','history?week=0','history?week=99',
  'history?week=2&before=0','history?week=2&before=abc','history?week=2&limit=0',
  'history?week=2&limit=26','history?week=2&limit=abc']){
  assert.equal((await call('A',query)).response.status,400,query)
 }
 const empty=await call('A','history?week=9&limit=10')
 assert.equal(empty.response.status,200)
 assert.deepEqual(empty.data.events,[])
 assert.equal(empty.data.nextBefore,null)
 assert.equal(empty.data.historyCoverage.unknownBefore,true)
 assert.equal((await call('A','history?week=2&limit=10',{method:'POST'})).response.status,404)
})

test('HIST-02 timeline wording covers replacements, public differences and escaped private-safe output',()=>{
 const context={Intl,Date,Map}
 runInNewContext(readFileSync('public/history-view.js','utf8'),context)
 const ui=context.AlbumHistory
 assert.ok(ui)
 const names={0:'Alex',1:'Lee',2:'Sam'}
 const event=(entityType,action,changes,extra={})=>({
  sequence:7,occurredAt:'2027-01-12T20:15:30.000Z',actor:{type:'person',id:'2'},
  contributorId:'1',entityType,action,changes,...extra
 })
 const replaced=ui.formatHistoryEvent(event('pick','replaced',[
  {field:'title',change:'changed',from:'Old Signal',to:'New Signal'},
  {field:'note',change:'removed',visibility:'private'}
 ],{contributorId:'1'}),names)
 assert.equal(replaced.summary,'Sam replaced Lee’s pick.')
 assert.deepEqual(replaced.details,[
  'Title changed from “Old Signal” to “New Signal”',
  'Note removed · private text is not kept'
 ])
 assert.doesNotMatch(JSON.stringify(replaced),/private prose|secret reaction/)

 const release=ui.formatHistoryEvent(event('release','updated',[
  {field:'releaseId',change:'changed',from:'11111111-1111-4111-8111-111111111111',to:'22222222-2222-4222-8222-222222222222'},
  {field:'tracks',change:'replaced',count:4},
  {field:'streaming.spotify',change:'changed',provider:'spotify',source:'manual',previousSource:'imported'}
 ]),names)
 assert.match(release.summary,/updated release details on Lee’s pick/)
 assert.deepEqual(release.details,[
  'Release edition changed from 11111111… to 22222222…',
  'Tracklist replaced · 4 tracks',
  'Spotify link changed · manual (before: imported)'
 ])

 const reaction=ui.formatHistoryEvent(event('reaction','updated',[
  {field:'reaction',change:'changed',visibility:'private'},
  {field:'favoriteTrack',change:'removed',visibility:'private'}
 ],{contributorId:'2'}),names)
 assert.equal(reaction.summary,'Sam edited their own reaction.')
 assert.deepEqual(reaction.details,[
  'Reaction changed · private text is not retained',
  'Favorite track removed · private text is not kept'
 ])

 assert.deepEqual(ui.formatHistoryEvent(event('artwork','replaced',[
  {field:'artwork',change:'replaced',ref:'/api/cover/2'}
 ]),names).details,['Cover replaced'])
 assert.deepEqual(ui.formatHistoryEvent(event('media','removed',[
  {field:'media',change:'removed',ref:'44444444-4444-4444-8444-444444444444',week:2}
 ]),names).details,['Club photo reference removed · Caption and credit are private and not kept'])

 const assigned=ui.formatHistoryEvent(event('assignment','updated',[
  {field:'selector',change:'changed',from:'1',to:'2'}
 ],{actor:{type:'person',id:'0'},contributorId:'2'}),names)
 assert.equal(assigned.summary,'Alex changed the selector from Lee to Sam.')
 assert.deepEqual(assigned.details,['Selector changed from Lee to Sam'])

 const themed=ui.formatHistoryEvent(event('theme','updated',[
  {field:'theme',change:'changed',from:'After dark',to:'First light'}
 ],{contributorId:null,entityId:'2027-01'}),names)
 assert.equal(themed.summary,'Sam changed the January 2027 theme.')
 assert.deepEqual(themed.details,['Theme changed from “After dark” to “First light”'])

 const clicked=ui.formatHistoryEvent(event('interaction','clicked',[
  {field:'link',change:'clicked',target:'album',label:'Album listening link'}
 ]),names)
 assert.equal(clicked.summary,'Sam clicked the album listening link on Lee’s pick.')
 assert.deepEqual(clicked.details,['Recorded as a click, not a play'])
 const legacyClick=ui.formatHistoryEvent(event('interaction','clicked',[
  {field:'link',target:'spotify'}
 ]),names)
 assert.equal(legacyClick.summary,'Sam clicked the Spotify link on Lee’s pick.')
 assert.deepEqual(legacyClick.details,['Recorded as a click, not a play'])

 const implicitAssignment=ui.formatHistoryEvent(event('assignment','updated',[
  {field:'selector',from:'1',to:'2'}
 ],{actor:{type:'person',id:'0'},contributorId:'2'}),names)
 assert.equal(implicitAssignment.summary,'Alex changed the selector from Lee to Sam.')
 assert.deepEqual(implicitAssignment.details,['Selector changed from Lee to Sam'])
 const absentAssignment=ui.formatHistoryEvent(event('assignment','updated',[],{
  actor:{type:'person',id:'0'},contributorId:'2'
 }),names)
 assert.equal(absentAssignment.summary,'Alex changed the selector for Sam’s turn.')
 assert.deepEqual(absentAssignment.details,[])

 const html=ui.renderHistoryEvent({
  sequence:9,occurredAt:'2027-01-12T20:15:30.000Z',actor:{type:'person',id:'0'},contributorId:'1',
  entityType:'pick',action:'updated',changes:[{field:'title',change:'changed',from:'Safe',to:'<script>alert(1)</script>'}]
 },{0:'<img src=x onerror=boom>',1:'Lee'})
 assert.match(html,/datetime="2027-01-12T20:15:30.000Z"/)
 assert.match(html,/&lt;img src=x onerror=boom&gt;/)
 assert.match(html,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
 assert.doesNotMatch(html,/<img|<script/)

 assert.match(ui.coverageMessage({coverageStart:null,unknownBefore:true},{eventCount:0}),
  /No recorded changes.*Earlier activity is unknown/)
 assert.match(ui.coverageMessage({coverageStart:'2027-01-12T20:15:30.000Z',unknownBefore:true},{eventCount:1}),
  /Earlier activity before .* is unknown/)
 assert.equal(ui.coverageMessage({coverageStart:'2027-01-12T20:15:30.000Z',unknownBefore:false},{eventCount:0}),
  'No recorded changes for this album yet.')
})

test('HIST-02 current and past album cards expose paged private history with recovery at both widths',
 {skip:skipWithoutChrome},async t=>{
 const app=await startAlbumClub()
 let browser
 t.after(async()=>{
  await browser?.close()
  await app.close()
 })
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{
  timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'
 }).formatToParts(new Date()).map(part=>[part.type,part.value]))
 const localToday=Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day))
 const offset=(new Date(localToday).getUTCDay()+6)%7
 const start=new Date(localToday-offset*86400000-7*86400000).toISOString().slice(0,10)
 const campaign=await app.call('A','campaigns',{
  name:'Album History Club',start,weeks:8,members:[1,2]
 })
 app.setCampaign(campaign.id)
 await app.call('A','pick',{week:1,title:'Winter Static',artist:'Lantern Quire'})
 await app.call('A','pick',{week:1,title:'Winter Static Revised',artist:'Lantern Quire',note:'Private previous note.'})
 await app.call('B','pick',{
  week:2,title:'Signal Garden',artist:'Tidal Octet',link:'https://listen.example/one',
  note:'Private first note.'
 })
 await app.call('A','pick',{
  week:2,title:'Signal Garden Revised',artist:'Tidal Octet',link:'https://listen.example/two',
  note:'Private second note.'
 })
 await app.call('A','pick',{
  week:2,title:'Signal Garden Revised',artist:'Tidal Octet',link:'',note:''
 })
 await app.call('A','pick',{
  week:2,title:'Signal Garden Revised',artist:'Tidal Octet',link:'https://listen.example/three',note:''
 })
 const media=await app.call('A','media',{
  week:2,id:'44444444-4444-4444-8444-444444444444',
  caption:'Private caption text.',credit:'Private credit text.'
 })
 const removed=await fetch(app.origin+'/api/media/'+media.id,{
  method:'DELETE',headers:{Authorization:'Bearer A','X-Campaign':String(campaign.id)}
 })
 assert.equal(removed.status,200)
 await app.call('B','review',{week:2,reaction:'Private reaction first.',track:'A1. Opening Bell'})
 await app.call('B','review',{week:2,reaction:'Private reaction revised.',track:'A2. After the Rain'})
 await app.call('B','streaming-link',{
  week:2,provider:'spotify',url:'https://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv'
 })
 await app.call('C','interaction',{week:2,target:'spotify'})
 await app.call('A','interaction',{week:2,target:'spotify'})
 await app.call('B','interaction',{week:2,target:'spotify'})
 await app.call('A','interaction',{week:2,target:'spotify'})
 const ownerSnapshot=await app.call('A','club')
 const newest=ownerSnapshot.events.filter(event=>event.week===2).at(-1)
 assert.equal(newest.action,'clicked')
 assert.equal(newest.sequence,15)

 const emptyCampaign=await app.call('A','campaigns',{
  name:'Quiet Empty Club',start,weeks:8,members:[1,2]
 })
 await app.env.DB.prepare(`INSERT INTO records(campaign,week,title,artist,link,note,owner,updated)
  VALUES(?,?,?,?,?,?,?,?)`).bind(emptyCampaign.id,1,'Paper Moons','Lantern Trio','','','0',
  new Date().toISOString()).run()
 const legacyCampaign=await app.call('A','campaigns',{
  name:'Legacy Static Club',start,weeks:8,members:[1,2]
 })
 await app.env.DB.prepare('DELETE FROM album_history_coverage WHERE campaign=?').bind(legacyCampaign.id).run()
 await app.env.DB.prepare(`INSERT INTO records(campaign,week,title,artist,link,note,owner,updated)
  VALUES(?,?,?,?,?,?,?,?)`).bind(legacyCampaign.id,1,'Old Paper Moons','Lantern Trio','','','0',
  new Date().toISOString()).run()
 app.setCampaign(campaign.id)

 browser=await launchChrome()
 const {send,evaluate,waitFor}=browser
 await send('Page.enable')
 await send('Emulation.setTimezoneOverride',{timezoneId:'America/Los_Angeles'})
 const expectedTime=value=>new Intl.DateTimeFormat('en-US',{
  timeZone:'America/Los_Angeles',year:'numeric',month:'short',day:'numeric',
  hour:'numeric',minute:'2-digit',second:'2-digit',timeZoneName:'short'
 }).format(new Date(value))
 const expectedUtc=value=>new Intl.DateTimeFormat('en-US',{
  timeZone:'UTC',year:'numeric',month:'short',day:'numeric',
  hour:'numeric',minute:'2-digit',second:'2-digit',timeZoneName:'short'
 }).format(new Date(value))
 assert.notEqual(expectedTime(newest.occurredAt),expectedUtc(newest.occurredAt))

 const scenarios=[
  {view:'bar',width:375,height:812},
  {view:'simple',width:375,height:812},
  {view:'bar',width:1280,height:800},
  {view:'simple',width:1280,height:800}
 ]
 for(const scenario of scenarios){
  const label=scenario.view+' '+scenario.width
  const {identifier}=await send('Page.addScriptToEvaluateOnNewDocument',{
   source:"localStorage.setItem('clubKey','A')"
  })
  await send('Emulation.setDeviceMetricsOverride',{
   width:scenario.width,height:scenario.height,deviceScaleFactor:1,
   mobile:scenario.width<500,screenWidth:scenario.width,screenHeight:scenario.height
  })
  await send('Page.navigate',{
   url:app.origin+(scenario.view==='bar'
    ?'/?club='+campaign.id+'&week=2'
    :'/simple?club='+campaign.id+'&week=2')
  })
  await send('Page.removeScriptToEvaluateOnNewDocument',{identifier})
  await waitFor("document.body?.innerText.includes('Signal Garden Revised')",label+' current card')

  const beforeOpen=await evaluate(`(()=>{
   const history=document.querySelector('.album-history[data-history-week="2"]')
   return {
    exists:Boolean(history),open:history?.open,items:history?.querySelectorAll('.history-item').length||0,
    summaryHeight:history?.querySelector('summary')?.getBoundingClientRect().height||0
   }
  })()`)
  assert.equal(beforeOpen.exists,true,label+' current History exists')
  assert.equal(beforeOpen.open,false,label+' History starts collapsed')
  assert.equal(beforeOpen.items,0,label+' History does not fetch while collapsed')
  assert.ok(beforeOpen.summaryHeight>=44,label+' History summary is a 44px target')

  await evaluate(`(()=>{
   window.__realHistoryFetch=window.fetch.bind(window)
   window.__historyMode='fail'
   window.__historyGate=false
   window.fetch=(input,init)=>{
    const path=String(input?.url??input)
    if(path.includes('/api/history')){
     if(window.__historyMode==='fail'){
      window.__historyMode=''
      return Promise.resolve(new Response(JSON.stringify({error:'History unavailable'}),
       {status:503,headers:{'Content-Type':'application/json'}}))
     }
     if(window.__historyGate){
      return new Promise((resolve,reject)=>{
       window.__releaseHistory=()=>{
        window.__historyGate=false
        Promise.resolve(window.__realHistoryFetch(input,init)).then(resolve,reject)
       }
      })
     }
    }
    return window.__realHistoryFetch(input,init)
   }
   document.querySelector('.album-history[data-history-week="2"] summary').click()
  })()`)
  await waitFor(`(()=>{
   const history=document.querySelector('.album-history[data-history-week="2"]')
   const button=history?.querySelector('.history-older')
   return history?.querySelector('[data-history-status]')?.textContent.includes('could not be loaded') &&
    button && !button.hidden && button.textContent==='Retry'
  })()`,label+' initial loading error')
  const retryFocused=await evaluate(`(()=>{
   const button=document.querySelector('.album-history[data-history-week="2"] .history-older')
   return document.activeElement===button
  })()`)
  assert.equal(retryFocused,true,label+' Retry receives focus')
  await evaluate(`(()=>{
   const button=document.querySelector('.album-history[data-history-week="2"] .history-older')
   button.focus({preventScroll:true})
   button.click()
  })()`)
  await waitFor("document.querySelectorAll('.album-history[data-history-week=\"2\"] .history-item').length===6",
   label+' first History page')
  let result=await evaluate(`(()=>{
   const history=document.querySelector('.album-history[data-history-week="2"]')
   const button=history.querySelector('.history-older')
   const first=history.querySelector('.history-item')
   const time=first.querySelector('time')
   return {
    buttonText:button.textContent,buttonHidden:button.hidden,
    buttonFocused:document.activeElement===button,
    buttonHeight:button.getBoundingClientRect().height,
    sequence:first.dataset.historySequence,datetime:time.getAttribute('datetime'),time:time.textContent,
    listLabel:history.querySelector('.history-list').getAttribute('aria-label'),
    busy:history.querySelector('.history-feed').getAttribute('aria-busy')
   }
  })()`)
  assert.equal(result.buttonText,'Load older',label+' older control')
  assert.equal(result.buttonHidden,false)
  assert.equal(result.buttonFocused,true,label+' focus remains on Load older')
  assert.ok(result.buttonHeight>=44,label+' Load older is a 44px target')
  assert.equal(result.sequence,String(newest.sequence))
  assert.equal(result.datetime,newest.occurredAt)
  assert.equal(result.time,expectedTime(newest.occurredAt),label+' shows local time')
  assert.match(result.listLabel,/newest first/i)
  assert.equal(result.busy,'false')

  await evaluate(`(()=>{
   window.__historyGate=true
   const button=document.querySelector('.album-history[data-history-week="2"] .history-older')
   button.focus({preventScroll:true})
   button.click()
   document.querySelector(${JSON.stringify(scenario.view==='bar'?'#write-review':'#review')}).click()
  })()`)
  await waitFor(`(()=>{
   const form=document.querySelector(${JSON.stringify(scenario.view==='bar'?'#form-card':'dialog')})
   return Boolean(form?.open && form.querySelector('[name=reaction]'))
  })()`,label+' reaction draft while older page loads')
  await evaluate(`document.querySelector('[name=reaction]').value='Unrelated draft reaction.'`)
  await evaluate('window.__releaseHistory()')
  await waitFor("document.querySelectorAll('.album-history[data-history-week=\"2\"] .history-item').length===12",
   label+' second History page')
  result=await evaluate(`(()=>{
   const form=document.querySelector(${JSON.stringify(scenario.view==='bar'?'#form-card':'dialog')})
   const history=document.querySelector('.album-history[data-history-week="2"]')
   return {
    formOpen:form.open,
    draft:form.querySelector('[name=reaction]').value,
    historyOpen:history.open,
    buttonFocused:document.activeElement===history.querySelector('.history-older')
   }
  })()`)
  assert.equal(result.formOpen,true,label+' loading history keeps the draft dialog open')
  assert.equal(result.draft,'Unrelated draft reaction.',label+' draft value survives paging')
  assert.equal(result.historyOpen,true)
  assert.equal(result.buttonFocused,false,'focus remains in the draft while the dialog is open')
  await evaluate(`document.querySelector(${JSON.stringify(scenario.view==='bar'?'#form-cancel':'#cancel')}).click()`)
  await waitFor(`!document.querySelector(${JSON.stringify(scenario.view==='bar'?'#form-card':'dialog')}).open`,
   label+' draft dialog closes')

  await evaluate(`(()=>{
   const button=document.querySelector('.album-history[data-history-week="2"] .history-older')
   button.scrollIntoView({block:'center'})
   window.__historyScroll=window.scrollY
   button.focus({preventScroll:true})
   button.click()
  })()`)
  await waitFor("document.querySelectorAll('.album-history[data-history-week=\"2\"] .history-item').length===13",
   label+' final History page')
  result=await evaluate(`(()=>{
   const history=document.querySelector('.album-history[data-history-week="2"]')
   const list=history.querySelector('.history-list')
   const button=history.querySelector('.history-older')
   const active=document.activeElement
   const text=history.innerText
   const bounds=[...history.querySelectorAll('summary,time,.history-summary,.history-change,.history-note')]
    .every(node=>{const rect=node.getBoundingClientRect();return rect.left>=-1&&rect.right<=innerWidth+1})
   return {
    text,buttonHidden:button.hidden,scrollY:window.scrollY,
    activeTag:active?.tagName,activeIsLast:active===list.lastElementChild,
    overflow:document.documentElement.scrollWidth>innerWidth+1,bounds,
    clicks:[...history.querySelectorAll('.history-item')]
     .filter(item=>item.textContent.includes('clicked the Spotify link')).length
   }
  })()`)
  assert.equal(result.buttonHidden,true,label+' Load older leaves once complete')
  assert.equal(result.activeTag,'LI',label+' focus returns to the new oldest item')
  assert.equal(result.activeIsLast,true)
  assert.ok(Math.abs(result.scrollY-await evaluate('window.__historyScroll'))<=1,
   label+' paging preserves reading position')
  assert.equal(result.overflow,false,label+' no horizontal overflow')
  assert.equal(result.bounds,true,label+' history stays within the viewport')
  assert.match(result.text,/Listener A corrected Listener B’s pick/)
  assert.match(result.text,/Title changed from “Signal Garden” to “Signal Garden Revised”/)
  assert.match(result.text,/Listening link removed/)
  assert.match(result.text,/Note removed · private text is not kept/)
  assert.match(result.text,/Club photo reference removed/)
  assert.match(result.text,/Caption and credit are private/)
  assert.match(result.text,/Listener B edited their own reaction/)
  assert.match(result.text,/Reaction changed · private text is not retained/)
  assert.match(result.text,/Spotify link added · manual/)
  assert.equal(result.clicks,4,label+' deliberate repeated clicks remain separate timeline items')
  assert.match(result.text,/Recorded as a click, not a play/)
  for(const secret of ['Private previous note.','Private first note.','Private second note.',
   'Private reaction first.','Private reaction revised.','Private caption text.','Private credit text.']){
   assert.equal(await evaluate(`document.body.innerText.includes(${JSON.stringify(secret)})`),false,
    label+' hides private prose '+secret)
  }

  if(scenario.view==='simple'){
   await evaluate("document.querySelector('#last').click()")
   await waitFor("document.body?.innerText.includes('Winter Static Revised')",label+' earlier card')
   await evaluate(`document.querySelector('.album-history[data-history-week="1"] summary').click()`)
   await waitFor("document.querySelectorAll('.album-history[data-history-week=\"1\"] .history-item').length===2",
    label+' earlier History')
   result=await evaluate(`(()=>{
    const history=document.querySelector('.album-history[data-history-week="1"]')
    const button=history.querySelector('.history-older')
    const bounds=[...history.querySelectorAll('summary,time,.history-summary,.history-change')]
     .every(node=>{const rect=node.getBoundingClientRect();return rect.left>=-1&&rect.right<=innerWidth+1})
    return {text:history.innerText,buttonHidden:button.hidden,bounds,
     overflow:document.documentElement.scrollWidth>innerWidth+1}
   })()`)
  }else{
   await evaluate("document.querySelector('#previous-pick').click()")
   await waitFor("document.querySelector('#previous-record')?.open",label+' earlier dialog')
   await evaluate(`document.querySelector('#previous-record .album-history[data-history-week="1"] summary').click()`)
   await waitFor("document.querySelectorAll('#previous-record .album-history[data-history-week=\"1\"] .history-item').length===2",
    label+' earlier History')
   result=await evaluate(`(()=>{
    const history=document.querySelector('#previous-record .album-history[data-history-week="1"]')
    const button=history.querySelector('.history-older')
    const bounds=[...history.querySelectorAll('summary,time,.history-summary,.history-change')]
     .every(node=>{const rect=node.getBoundingClientRect();return rect.left>=-1&&rect.right<=innerWidth+1})
    return {text:history.innerText,buttonHidden:button.hidden,bounds,
     overflow:document.querySelector('#previous-record').scrollWidth>
      document.querySelector('#previous-record').clientWidth+1}
   })()`)
  }
  assert.equal(result.buttonHidden,true,label+' earlier short history is complete')
  assert.equal(result.bounds,true,label+' earlier History stays within the viewport')
  assert.equal(result.overflow,false,label+' earlier card has no horizontal overflow')
  assert.match(result.text,/Listener A corrected their own pick/)
  assert.match(result.text,/Title changed from “Winter Static” to “Winter Static Revised”/)
  assert.match(result.text,/Note added · text is private and not kept here/)
 }

 for(const fixture of [
  {campaign:emptyCampaign,title:'Paper Moons',pattern:/No recorded changes for this album yet/,unknown:false},
  {campaign:legacyCampaign,title:'Old Paper Moons',pattern:/Earlier activity is unknown/,unknown:true}
 ]){
  const {identifier}=await send('Page.addScriptToEvaluateOnNewDocument',{
   source:"localStorage.setItem('clubKey','A')"
  })
  await send('Emulation.setDeviceMetricsOverride',{
   width:375,height:812,deviceScaleFactor:1,mobile:true,screenWidth:375,screenHeight:812
  })
  await send('Page.navigate',{
   url:app.origin+'/simple?club='+fixture.campaign.id+'&week=1'
  })
  await send('Page.removeScriptToEvaluateOnNewDocument',{identifier})
  await waitFor(`document.body?.innerText.includes(${JSON.stringify(fixture.title)})`,fixture.title+' empty fixture')
  await evaluate("document.querySelector('.album-history[data-history-week=\"1\"] summary').click()")
  await waitFor(`(()=>{
   const history=document.querySelector('.album-history[data-history-week="1"]')
   const feed=history?.querySelector('.history-feed')
   return feed?.getAttribute('aria-busy')==='false' &&
    history?.querySelector('.history-note')?.textContent.includes('No recorded changes')
  })()`,fixture.title+' empty History')
  const empty=await evaluate(`document.querySelector('.album-history[data-history-week="1"]').innerText`)
  assert.match(empty,fixture.pattern)
  assert.equal(/Earlier activity is unknown/.test(empty),fixture.unknown)
  assert.equal(await evaluate("document.querySelectorAll('.album-history[data-history-week=\"1\"] .history-item').length"),0)
 }

 const {identifier}=await send('Page.addScriptToEvaluateOnNewDocument',{
  source:"localStorage.setItem('clubKey','B')"
 })
 await send('Page.navigate',{url:app.origin+'/simple?club='+campaign.id+'&week=2'})
 await send('Page.removeScriptToEvaluateOnNewDocument',{identifier})
 await waitFor("document.body?.innerText.includes('Signal Garden Revised')",'ordinary member current card')
 await evaluate("document.querySelector('.album-history[data-history-week=\"2\"] summary').click()")
 await waitFor("document.querySelectorAll('.album-history[data-history-week=\"2\"] .history-item').length===6",
  'ordinary member first History page')
 await app.call('A','membership',{listener:1,week:2,action:'remove',history:'joined'})
 await app.call('A','membership',{listener:1,week:2,action:'access',history:'revoke'})
 await evaluate("document.querySelector('.album-history[data-history-week=\"2\"] .history-older').click()")
 await waitFor(`(()=>{
  const history=document.querySelector('.album-history[data-history-week="2"]')
  return history?.querySelector('[data-history-status]')?.textContent.includes('Access to this album may have changed')
 })()`,'revoked History cleared')
 const revoked=await evaluate(`(()=>{
  const history=document.querySelector('.album-history[data-history-week="2"]')
  const list=history.querySelector('.history-list')
  return {
   items:list.querySelectorAll('.history-item').length,listHidden:list.hidden,
   olderHidden:history.querySelector('.history-older').hidden,
   text:history.innerText,
   leak:['Signal Garden','Listener A corrected','Spotify link'].some(value=>history.innerText.includes(value))
  }
 })()`)
 assert.equal(revoked.items,0,'revoked access removes previously displayed history items')
 assert.equal(revoked.listHidden,true)
 assert.equal(revoked.olderHidden,true)
 assert.equal(revoked.leak,false)
 assert.match(revoked.text,/History is unavailable/)
})
