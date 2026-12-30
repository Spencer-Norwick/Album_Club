import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {fileURLToPath} from 'node:url'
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
const restoreCli=fileURLToPath(new URL('../restore.mjs',import.meta.url))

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
 assert.deepEqual(assigned.changes,[{field:'selector',change:'changed',from:'2',to:'1'}])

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

test('LINK-01 replacement isolates listening links and rolls them back with history',async()=>{
 const env=local(),{post,club}=api(env)
 const firstId='22222222-2222-4222-8222-222222222222'
 const nextId='33333333-3333-4333-8333-333333333333'
 const manualSpotify='https://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv'
 const automaticSpotify='https://open.spotify.com/album/ImportedAlbum123456789'
 const manualAppleMusic='https://music.apple.com/us/album/paper-moons/555'
 const link='https://music.example/paper-moons'
 const original={week:2,title:'Paper Moons',artist:'Lantern Trio',link}
 const replacement={week:2,title:'Signal Garden',artist:'Tidal Octet',replace:true}
 let catalogAvailable=true
 env.ALBUM_CATALOG={
  async release(id){
   if(!catalogAvailable)throw new Error('Fictional catalog outage')
   return {id,tracks:[],streaming:{spotify:automaticSpotify}}
  }
 }
 const save=async(body,requestId)=>{
  const result=await post('B','pick',{...body,requestId})
  assert.equal(result.response.status,200,JSON.stringify(result.data))
  return club('A')
 }

 await save({...original,releaseId:firstId,manualSpotify,manualAppleMusic},'original')
 let snapshot=await save({...original,releaseId:nextId,note:'Edition corrected.'},'edition')
 assert.deepEqual(snapshot.releaseDetails[0].streaming,{
  spotify:{url:manualSpotify,source:'manual'},
  appleMusic:{url:manualAppleMusic,source:'manual'}
 })
 snapshot=await save({...original,releaseId:nextId,manualSpotify:''},'clear-override')
 assert.deepEqual(snapshot.releaseDetails[0].streaming.spotify,{url:automaticSpotify,source:'musicbrainz'})
 const before=snapshot

 await env.DB.prepare(`CREATE TRIGGER history_failure BEFORE INSERT ON album_events
  WHEN NEW.action='replaced' BEGIN SELECT RAISE(ABORT,'forced history failure'); END`).bind().run()
 const failed=await post('B','pick',{...replacement,requestId:'replace'})
 assert.equal(failed.response.status,500)
 assert.deepEqual(await club('A'),before)
 await env.DB.prepare('DROP TRIGGER history_failure').bind().run()

 snapshot=await save(replacement,'replace')
 assert.equal(snapshot.picks[0].link,'')
 assert.deepEqual(snapshot.releaseDetails,[])
 const event=snapshot.events.at(-1)
 assert.equal(event.action,'replaced')
 assert.equal(event.pickId,snapshot.pickIds[0].id)
 assert.equal(event.replacesPickId,before.pickIds[0].id)
 assert.deepEqual(changesFor(event,'streaming.spotify'),[
  {field:'streaming.spotify',change:'removed',provider:'spotify',source:'cleared',previousSource:'imported'}
 ])
 assert.deepEqual(changesFor(event,'streaming.appleMusic'),[
  {field:'streaming.appleMusic',change:'removed',provider:'appleMusic',source:'cleared',previousSource:'manual'}
 ])
 assert.deepEqual(await save(replacement,'replace'),snapshot,'retry leaves the replacement unchanged')

 await save({...original,releaseId:firstId,manualSpotify,manualAppleMusic},'link-old-occurrence')
 snapshot=await save({...replacement,releaseId:nextId,manualAppleMusic},'replace-with-edition')
 assert.deepEqual(snapshot.releaseDetails[0].streaming,{
  spotify:{url:automaticSpotify,source:'musicbrainz'},
  appleMusic:{url:manualAppleMusic,source:'manual'}
 })

 catalogAvailable=false
 snapshot=await save({...original,replace:true,releaseId:nextId},'replace-during-outage')
 assert.equal(snapshot.releaseDetails[0].status,'unavailable')
 assert.deepEqual(snapshot.releaseDetails[0].streaming,{
  spotify:{url:'',source:''},
  appleMusic:{url:'',source:''}
 })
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

test('HIST-01 keeps pick heads and request checks transactional across write paths and campaigns',async()=>{
 const env=local(),{post,put,del,club}=api(env)
 const run=sql=>env.DB.prepare(sql).bind().run()
 const counts=()=>env.DB.prepare(`SELECT
  (SELECT count(*) FROM pick_heads) AS heads,
  (SELECT count(*) FROM album_events) AS events,
  (SELECT count(*) FROM history_commits) AS commits,
  (SELECT revision FROM campaign_revisions WHERE campaign=1) AS revision,
  (SELECT count(*) FROM artwork) AS artwork,
  (SELECT count(*) FROM release_details) AS details,
  (SELECT count(*) FROM media) AS media`).all().results[0]
 let result=await post('B','pick',{
  week:2,title:'Paper Moons',artist:'Lantern Trio',link:'https://music.example/signal',
  note:'Original.',requestId:'pick-base'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 await run('DELETE FROM pick_heads WHERE campaign=1 AND week=2')
 assert.deepEqual({...counts()},{
  heads:0,events:1,commits:0,revision:1,artwork:0,details:0,media:0
 })
 const fail=(entity,action)=>run(`CREATE TRIGGER history_failure BEFORE INSERT ON album_events
  WHEN NEW.entity_type='${entity}' AND NEW.action='${action}'
  BEGIN SELECT RAISE(ABORT,'forced history failure'); END`)
 const failed=async(label,entity,action,attempt)=>{
  await fail(entity,action)
  try{
   const response=await attempt()
   assert.equal(response.response.status,500,label+' fails closed')
   assert.equal(response.data.error,'History could not be recorded. No changes were saved.')
  }finally{
   await run('DROP TRIGGER history_failure')
  }
  assert.equal(counts().heads,0,label+' leaves no eventless pick head')
  assert.equal(counts().commits,0,label+' leaves no commit marker')
 }
 await failed('cover create','artwork','created',()=>put('B','cover/2',jpegBlue,1,{'X-Request-Id':'failed-cover'}))
 assert.equal(counts().artwork,0)
 await failed('reaction create','reaction','created',()=>post('B','review',{
  week:2,reaction:'Should roll back.',track:'1. Rollback track',requestId:'failed-review'
 }))
 await failed('interaction click','interaction','clicked',()=>post('B','interaction',{
  week:2,target:'album',requestId:'failed-click'
 }))
 await failed('streaming fill','release','updated',()=>post('B','streaming-link',{
  week:2,provider:'spotify',url:'https://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv',
  requestId:'failed-streaming'
 }))
 assert.equal(counts().details,0)
 const mediaId='55555555-5555-4555-8555-555555555555'
 await failed('media add','media','created',()=>post('A','media',{
  id:mediaId,week:2,caption:'Fictional caption',credit:'Fictional credit',requestId:'failed-media-add'
 }))
 assert.equal(counts().media,0)
 await failed('pick correction','pick','updated',()=>post('A','pick',{
  week:2,title:'Corrected title',artist:'Lantern Trio',link:'https://music.example/signal',
  note:'Original.',requestId:'failed-pick-update'
 }))
 assert.equal((await club('A')).picks[0].title,'Paper Moons')
 await env.DB.prepare('INSERT INTO media(campaign,id,week,caption,credit) VALUES(?,?,?,?,?)')
  .bind(1,'66666666-6666-4666-8666-666666666666',2,'Fictional caption','Fictional credit').run()
 await run('DELETE FROM pick_heads WHERE campaign=1 AND week=2')
 await failed('media remove','media','removed',()=>del(
  'A','media/66666666-6666-4666-8666-666666666666',1,{'X-Request-Id':'failed-media-remove'}
 ))
 assert.equal(counts().media,1)
 assert.equal(counts().events,1)
 assert.equal(counts().revision,1)

 result=await post('B','review',{
  week:2,reaction:'Saved once.',track:'1. Saved track',requestId:'saved-review'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 const afterSave=await club('A')
 const head=afterSave.pickIds.find(item=>item.week===2)
 assert.ok(head)
 assert.equal(afterSave.events.at(-1).pickId,head.id)
 assert.equal(counts().heads,1)
 assert.equal(counts().commits,0,'successful commit checks do not accumulate')

 const second=await post('A','campaigns',{
  name:'Second Fictional Club',start:'2027-01-04',weeks:8,members:[1,2]
 })
 assert.equal(second.response.status,200)
 const otherId=second.data.id
 result=await post('A','pick',{
  week:1,title:'Other Club Record',artist:'Elsewhere',note:'Other private note',requestId:'pick-base'
 },otherId)
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 const otherClub=await club('A',otherId)
 assert.equal(otherClub.events.length,1)
 assert.equal(otherClub.events[0].requestId,'pick-base')
 assert.equal(otherClub.events[0].campaign,otherId)
 assert.equal((await club('A')).events.length,2)
 assert.equal(counts().commits,0,'campaign request checks clean up after success')

 const raceEnv=local(),raceApi=api(raceEnv)
 const originalBatch=raceEnv.DB.batch
 let waiting=0,releaseGate
 const gate=new Promise(resolve=>{releaseGate=resolve})
 raceEnv.DB.batch=statements=>{
  waiting++
  if(waiting===2)releaseGate()
  return gate.then(()=>originalBatch(statements))
 }
 const raced=await Promise.all([
  raceApi.post('A','theme',{week:1,theme:'Race afternoon',requestId:'same-race'},1),
  raceApi.post('A','theme',{week:1,theme:'Race midnight',requestId:'same-race'},1)
 ])
 assert.deepEqual(raced.map(item=>item.response.status).toSorted(),[200,409],
  'a losing replay with different input cannot pass the hash-matching commit check')
 const raceClub=await raceApi.club('A')
 assert.equal(raceClub.events.length,1)
 assert.equal(raceEnv.DB.prepare('SELECT count(*) AS n FROM history_commits').all().results[0].n,0)
})

test('HIST-01 member export names both sides of visible selector changes',async()=>{
 const env=local(),{post,call}=api(env)
 const checked=async promise=>{
  const result=await promise
  assert.equal(result.response.status,200,JSON.stringify(result.data))
  return result.data
 }
 const hidden=await checked(post('A','keys',{name:'Hidden Listener'}))
 const overlap=await checked(post('A','campaigns',{
  name:'Fictional Overlap',start:'2027-01-04',weeks:6,members:[1,2,hidden.id]
 }))
 await checked(post('A','assign',{week:3,member:1},overlap.id))
 await checked(post('A','assign',{week:4,member:0},overlap.id))
 await checked(post('A','membership',{
  listener:1,week:3,action:'remove',history:'joined'
 },overlap.id))
 const page=await checked(call('B','history?week=3',{campaign:overlap.id}))
 const file=await exportArchive(env,'B','https://example.org/?club='+overlap.id)
 const archive=JSON.parse(file.text)
 assert.deepEqual(archive.visibleWeeks,[1,2,3])
 assert.equal(archive.events.length,1)
 assert.deepEqual(archive.events[0].changes,[{field:'selector',change:'changed',from:'2',to:'1'}])
 assert.deepEqual(archive.identities,page.identities)
 assert.deepEqual(archive.identities.map(identity=>identity.id),['0','1','2'])
 assert.doesNotMatch(JSON.stringify(archive.identities),/Hidden Listener/)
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
 assert.equal((await post('A','assign',{week:2,member:0,requestId:'assign-visible'})).response.status,200)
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
  {label:'misaligned identities',edit:value=>{value.identities=value.identities.toReversed()},pattern:/identity/i},
  {label:'duplicate event id',edit:value=>{value.events[1].id=value.events[0].id},pattern:/event ID|unique/i},
  {label:'duplicate sequence',edit:value=>{value.events[1].sequence=value.events[0].sequence},pattern:/sequence/i},
  {label:'out of order sequence',edit:value=>{value.events.reverse()},pattern:/sequence|order/i},
  {label:'revision mismatch',edit:value=>{value.revision-=1},pattern:/revision/i},
  {label:'unknown pick reference',edit:value=>{value.events[0].pickId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'},pattern:/pick/i},
  {label:'cross-week pick reference',edit:value=>{value.events[0].pickId=value.pickIds.find(item=>item.week===6).id},pattern:/pick.*week|week.*pick/i},
  {label:'invalid week',edit:value=>{value.events[0].week=99},pattern:/week/i},
  {label:'private prose in change',edit:value=>{value.events[0].changes.push({field:'note',from:'Secret prose',to:'More secret prose'})},pattern:/private|change/i},
  {label:'private prose in label',edit:value=>{value.events[0].changes.push({field:'note',change:'changed',visibility:'private',label:'Secret prose'})},pattern:/private|change/i},
  {label:'selector range missing',edit:value=>{delete value.events.find(event=>event.entityType==='assignment').changes[0].to},pattern:/selector|change/i},
  {label:'unknown selector identity',edit:value=>{value.events.find(event=>event.entityType==='assignment').changes[0].to='999'},pattern:/selector identity/i},
  {label:'campaign ID mismatch',edit:value=>{value.events[1].campaign=value.id+1},pattern:/campaign/i},
  {label:'duplicate request ID',edit:value=>{value.events[1].requestId=value.events[0].requestId},pattern:/request ID/i}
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
 const historicalShape=structuredClone(snapshot)
 for(const event of historicalShape.events){
  if(event.entityType==='assignment')delete event.changes[0].change
 }
 const historicalDb=new DatabaseSync(':memory:')
 t.after(()=>historicalDb.close())
 restore(historicalDb,historicalShape)
 assert.deepEqual(
  JSON.parse(historicalDb.prepare("SELECT changes FROM album_events WHERE entity_type='assignment'").get().changes),
  [{field:'selector',from:'1',to:'0'}],
  'known assignment events without a change discriminator restore unchanged'
 )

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
 result=await legacyApi.post('A','assign',{week:3,member:2,requestId:'legacy-append'})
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

test('HIST-01 remaps reordered club identities in selector changes and reaction references',async t=>{
 const env=local(),{post,club}=api(env)
 let result=await post('A','campaigns',{
  name:'Reordered Fictional Club',start:'2027-01-04',weeks:8,members:[2,1]
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 const campaign=result.data.id
 result=await post('A','pick',{
  week:1,title:'Reordered Signal',artist:'Index Four',link:'https://music.example/reordered',
  note:'Original.',requestId:'reordered-pick'
 },campaign)
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await post('A','assign',{week:1,member:2,requestId:'reordered-assign'},campaign)
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 result=await post('C','review',{
  week:1,reaction:'Private reordered reaction.',track:'1. Reordered track',requestId:'reordered-review'
 },campaign)
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 const exported=await exportArchive(env,'A','https://example.org/?club='+campaign)
 const snapshot=JSON.parse(exported.text)
 assert.deepEqual(snapshot.identities.map(identity=>[identity.id,identity.name]),[
  ['0','Listener A'],['2','Listener C'],['1','Listener B']
 ])
 const originalPick=snapshot.pickIds.find(item=>item.week===1).id
 const originalAssignment=snapshot.events.find(event=>event.entityType==='assignment')
 assert.deepEqual(originalAssignment.changes,[{field:'selector',change:'changed',from:'0',to:'1'}])
 const originalReaction=snapshot.events.find(event=>event.entityType==='reaction')
 assert.equal(originalReaction.actor.id,'2')
 assert.equal(originalReaction.entityId,originalPick+':2')

 const folder=mkdtempSync(join(tmpdir(),'hist-reordered-'))
 t.after(()=>rmSync(folder,{recursive:true,force:true}))
 const target=join(folder,'restored.sqlite')
 const db=new DatabaseSync(target)
 restore(db,snapshot)
 const roster=JSON.parse(db.prepare('SELECT roster FROM campaigns WHERE id=?').get(campaign).roster)
 const assignment=JSON.parse(db.prepare("SELECT changes FROM album_events WHERE entity_type='assignment'").get().changes)[0]
 const reaction=db.prepare("SELECT actor_id,contributor_id,entity_id FROM album_events WHERE entity_type='reaction'").get()
 db.close()
 assert.deepEqual(roster.map(entry=>entry.id),[0,roster[1].id,roster[2].id])
 assert.equal(assignment.from,'0')
 assert.equal(assignment.to,String(roster[2].id),'raw member 1 maps to restored slot 2')
 assert.equal(reaction.actor_id,String(roster[1].id),'raw member 2 maps to restored slot 1')
 assert.equal(reaction.contributor_id,String(roster[1].id))
 assert.equal(reaction.entity_id,originalPick+':'+roster[1].id,'reaction suffix follows the mapped actor')

 const restored=api(local(target))
 const view=await restored.club('A',campaign)
 const names=new Map(view.identities.map(identity=>[identity.id,identity.name]))
 assert.equal(names.get(assignment.from),'Listener A')
 assert.equal(names.get(assignment.to),'Listener B')
 assert.equal(names.get(reaction.actor_id),'Listener C')
})

test('HIST-01 legacy imports run once and cannot resurrect cleared campaign themes',()=>{
 const schema=readFileSync('schema.sql','utf8')
 const legacyDb=new DatabaseSync(':memory:')
 legacyDb.exec(`
  CREATE TABLE picks(week INTEGER PRIMARY KEY,title TEXT NOT NULL,artist TEXT NOT NULL,link TEXT NOT NULL,note TEXT NOT NULL,owner INTEGER NOT NULL,updated TEXT NOT NULL);
  CREATE TABLE reviews(week INTEGER,member INTEGER NOT NULL,reaction TEXT NOT NULL,track TEXT NOT NULL,updated TEXT NOT NULL,PRIMARY KEY(week,member));
  CREATE TABLE assignments(week INTEGER PRIMARY KEY,member INTEGER NOT NULL);
  CREATE TABLE themes(month TEXT PRIMARY KEY,theme TEXT NOT NULL);
  CREATE TABLE covers(week INTEGER PRIMARY KEY,jpeg BLOB NOT NULL);
  INSERT INTO picks VALUES(1,'Legacy Paper Moons','Lantern Trio','','','1','2027-01-04T00:00:00.000Z');
  INSERT INTO themes VALUES('2027-01','Legacy January');
  INSERT INTO assignments VALUES(1,1);
 `)
 legacyDb.exec(schema)
 assert.equal(legacyDb.prepare('SELECT count(*) AS n FROM records WHERE campaign=1').get().n,1)
 assert.equal(legacyDb.prepare("SELECT theme FROM monthly WHERE campaign=1 AND month='2027-01'").get().theme,'Legacy January')
 legacyDb.prepare("DELETE FROM monthly WHERE campaign=1 AND month='2027-01'").run()
 legacyDb.exec(schema)
 assert.equal(legacyDb.prepare("SELECT 1 FROM monthly WHERE campaign=1 AND month='2027-01'").get(),undefined)
 assert.equal(legacyDb.prepare("SELECT theme FROM themes WHERE month='2027-01'").get().theme,'Legacy January')
 legacyDb.close()

 const restoredDb=new DatabaseSync(':memory:')
 restore(restoredDb,{
  version:2,members:['Listener A','Listener B','Listener C'],
  picks:[{week:1,title:'Restored Paper Moons',artist:'Lantern Trio',link:'',note:'',owner:1,updated:'2027-01-04T00:00:00.000Z'}],
  reviews:[],assignments:[],themes:[{month:'2027-01',theme:'Restored January'}],covers:[],artwork:{}
 })
 restoredDb.prepare("DELETE FROM monthly WHERE campaign=1 AND month='2027-01'").run()
 restoredDb.exec(schema)
 assert.equal(restoredDb.prepare("SELECT 1 FROM monthly WHERE campaign=1 AND month='2027-01'").get(),undefined)
 assert.equal(restoredDb.prepare("SELECT theme FROM themes WHERE month='2027-01'").get().theme,'Restored January')
 restoredDb.close()
})

test('HIST-01 round-trips the audited 52-week owner archive and preserves history, permissions and legacy continuation',async t=>{
 const env=local(),{post,put,del,club}=api(env)
 const releaseId=week=>'00000000-0000-4000-8000-'+String(week).padStart(12,'0')
 const mediaId=index=>'10000000-0000-4000-8000-'+String(index).padStart(12,'0')
 const titles=['Glass Harbor','Midnight Cartography','Static Orchard','Copper Meridian','Velvet Relay','North of Signal','Paper Constellations','Amber Transit']
 const artists=['The Quiet Index','Marlowe Circuit','Ivy Telegraph','Northbound Choir','Tessellate','Harbor Lights','June Assembly','Lumen Field']
 env.ALBUM_CATALOG={
  async release(id){
   const week=Number(id.slice(-12))
   return {
    id,title:titles[week%titles.length],artist:artists[week%artists.length],status:'ready',
    tracks:Array.from({length:8+(week%7)},(_,index)=>({
     discNumber:1,position:index+1,number:String(index+1),
     title:'Movement '+(index+1)+' for '+titles[week%titles.length],
     recordingId:'20000000-0000-4000-8000-'+String(week*100+index).padStart(12,'0'),
     lengthMs:185000+index*13000
    })),
    streaming:{
     spotify:'https://open.spotify.com/album/'+('AlbumId'+String(week).padStart(9,'0')),
     appleMusic:''
    }
   }
  }
 }
 const memberKeys=['A','B','C']
 let requestNumber=0
 const nextId=label=>label+'-'+String(++requestNumber).padStart(4,'0')
 const expectOk=async(label,promise)=>{
  const result=await promise
  assert.equal(result.response.status,200,label+' '+JSON.stringify(result.data))
  return result
 }
 const manualWeeks=[2,6,10,14,18,22,26,30,34,38,42,46]
 const correctionWeeks=[2,7,12,17,22,27,32,37,42,47]
 const replacementWeeks=[10,20,30]
 const coverReplaceWeeks=[5,15,25,35,43]
 const editWeeks=[4,8,12,16,20,24,28,32,36,40,44,48]
 const mediaWeeks=Array.from({length:20},(_,index)=>1+index*2)
 const removeMediaIndexes=new Set([0,2,4,6,8,10,12,14])
 const themeWeeks=[]
 for(let week=1;week<=52;week++){
  const month=data.date(week,{start:'2027-01-04'}).slice(0,7)
  if(!themeWeeks.some(other=>data.date(other,{start:'2027-01-04'}).slice(0,7)===month))themeWeeks.push(week)
 }
 const themeEdits=new Set([1,4,7,10])
 const clicks=new Map()
 const addClick=(week,member,target,label)=>{
  if(!clicks.has(week))clicks.set(week,[])
  clicks.get(week).push({member,target,label})
 }
 for(let index=0;index<120;index++)addClick((index%52)+1,index%3,'album','click-album')
 for(let index=0;index<40;index++)addClick(index+1,index%3,'spotify','click-spotify')
 for(let index=0;index<20;index++)addClick(manualWeeks[index%manualWeeks.length],(index+1)%3,'appleMusic','click-apple')
 const reactions=new Map()
 let clickNumber=0
 for(let week=1;week<=52;week++){
  const selector=(week-1)%3
  const title=titles[week%titles.length],artist=artists[week%artists.length]
  const link='https://listen.example/albums/'+week+'?session=privateToken'+week
  const note='Private selector note for week '+week+': chosen after a late-night walk and kept here only as fictional rehearsal text.'
  await expectOk('pick '+week,post(memberKeys[selector],'pick',{
   week,title,artist,link,note,releaseId:releaseId(week),requestId:nextId('pick')
  }))
  if(correctionWeeks.includes(week))await expectOk('correction '+week,post('A','pick',{
   week,title:title+' (Owner corrected)',artist,link,note:note+' Owner correction applied.',
   requestId:nextId('pick-correct')
  }))
  if(replacementWeeks.includes(week))await expectOk('replacement '+week,post(memberKeys[selector],'pick',{
   week,title:title+' (Replacement edition)',artist,link,note,releaseId:releaseId(week),
   replace:true,requestId:nextId('pick-replace')
  }))
  if(week<=44)await expectOk('cover '+week,put(memberKeys[selector],'cover/'+week,
   week%2?jpegBlue:jpegClub,1,{'X-Request-Id':nextId('cover-create')}))
  const reviewers=week<=40?[0,1,2]:[0,1]
  for(const member of reviewers){
   const payload={
    week,
    reaction:'Fictional private reaction for week '+week+', member '+member+': the second half changed how I heard the record.',
    track:(1+(member%2))+'. '+(member%2?'Second':'Opening')+' movement for week '+week,
    requestId:nextId('review-create')
   }
   await expectOk('review '+week+' '+member,post(memberKeys[member],'review',payload))
   reactions.set(week+':'+member,{key:memberKeys[member],payload})
  }
  if(manualWeeks.includes(week))await expectOk('streaming '+week,post(memberKeys[[0,1,2][week%3]],'streaming-link',{
   week,provider:'appleMusic',
   url:'https://music.apple.com/us/album/fictional-album-'+week+'/'+(5000+week),
   requestId:nextId('streaming')
  }))
  if(editWeeks.includes(week)){
   for(const member of [0,1,2])await expectOk('review edit '+week+' '+member,post(memberKeys[member],'review',{
    week,
    reaction:'Fictional private reaction for week '+week+', member '+member+' after relistening: the second half changed how I heard the record.',
    track:'2. Revised favorite movement for week '+week,
    requestId:nextId('review-edit')
   }))
  }
  for(const click of clicks.get(week)??[]){
   const requestId=nextId(click.label),payload={week,target:click.target,requestId}
   await expectOk('click '+week,post(memberKeys[click.member],'interaction',payload))
   if(clickNumber%30===0){
    const retry=await expectOk('click retry '+week,post(memberKeys[click.member],'interaction',payload))
    assert.equal(retry.data.idempotent,true)
   }
   clickNumber++
  }
 }
 for(const week of coverReplaceWeeks)await expectOk('cover replace '+week,put('A','cover/'+week,
  week%2?jpegClub:jpegBlue,1,{'X-Request-Id':nextId('cover-replace')}))
 for(let index=0;index<mediaWeeks.length;index++)await expectOk('media add '+index,post('A','media',{
  id:mediaId(index+1),week:mediaWeeks[index],
  caption:'Private fictional photo caption '+(index+1)+' for week '+mediaWeeks[index]+'.',
  credit:'Private fictional photo credit '+(index+1)+'.',
  requestId:nextId('media-add')
 }))
 for(const index of removeMediaIndexes)await expectOk('media remove '+index,del(
  'A','media/'+mediaId(index+1),1,{'X-Request-Id':nextId('media-remove')}
 ))
 for(let index=0;index<themeWeeks.length;index++){
  await expectOk('theme '+index,post('A','theme',{
   week:themeWeeks[index],theme:'Monthly theme '+(index+1),requestId:nextId('theme-create')
  }))
  if(themeEdits.has(index))await expectOk('theme edit '+index,post('A','theme',{
   week:themeWeeks[index],theme:'Monthly theme '+(index+1)+' revised',requestId:nextId('theme-edit')
  }))
 }
 for(const week of correctionWeeks)await expectOk('assignment '+week,post('A','assign',{
  week,member:((week-1)%3+1)%3,requestId:nextId('assign')
 }))
 const reviewRetry=await expectOk('review retry',post(reactions.get('1:1').key,'review',reactions.get('1:1').payload))
 assert.equal(reviewRetry.data.idempotent,true)
 const unchangedTheme=await expectOk('theme unchanged',post('A','theme',{
  week:themeWeeks[11],theme:'Monthly theme 12',requestId:nextId('theme-unchanged')
 }))
 assert.equal(unchangedTheme.data.unchanged,true)
 for(const [label,key,path,body,campaign] of [
  ['denied-pick','B','pick',{week:52,title:'Forbidden',artist:'Nobody',link:'',note:'',requestId:nextId('denied')}],
  ['denied-theme','B','theme',{week:52,theme:'Forbidden',requestId:nextId('denied')},1],
  ['denied-media','B','media',{week:52,caption:'Forbidden',credit:'Forbidden',requestId:nextId('denied')}]
 ]){
  const denied=await post(key,path,body,campaign??1)
  assert.equal(denied.response.status,403,label)
 }

 const sourceClub=await club('A')
 const sourceHistory=await api(env).call('A','history?week=2&limit=25')
 assert.equal(sourceHistory.response.status,200)
 const actionCounts=Object.fromEntries(sourceClub.events
  .reduce((counts,event)=>{
   const key=event.entityType+'.'+event.action
   counts.set(key,(counts.get(key)??0)+1)
   return counts
  },new Map()))
 assert.deepEqual(actionCounts,{
  'pick.created':52,'pick.updated':10,'pick.replaced':3,
  'artwork.created':44,'artwork.replaced':5,
  'reaction.created':146,'reaction.updated':34,
  'release.updated':12,'interaction.clicked':180,
  'media.created':20,'media.removed':8,
  'theme.created':12,'theme.updated':4,'assignment.updated':10
 })
 assert.equal(sourceClub.events.length,540)
 assert.equal(sourceClub.revision,360)
 assert.equal(sourceClub.pickIds.length,52)
 assert.equal(sourceClub.identities.length,3)
 assert.deepEqual(changesFor(sourceClub.events.find(event=>event.entityType==='assignment'),'selector'),[
  {field:'selector',change:'changed',from:'1',to:'2'}
 ])
 assert.deepEqual(changesFor(sourceClub.events.find(event=>event.entityType==='interaction'),'link'),[
  {field:'link',change:'clicked',target:'album',label:'Album listening link'}
 ])

 const ownerExport=await exportArchive(env,'A','https://example.org/?club=1')
 assert.equal(ownerExport.ext,'json')
 const snapshot=JSON.parse(ownerExport.text)
 assert.equal(snapshot.version,3)
 assert.equal(snapshot.events.length,540)
 assert.equal(snapshot.revision,360)
 assert.equal(snapshot.covers.length,44)
 const folder=mkdtempSync(join(tmpdir(),'hist-audit-'))
 t.after(()=>rmSync(folder,{recursive:true,force:true}))
 const snapshotPath=join(folder,'owner-v3.json')
 const restoredPath=join(folder,'restored.sqlite')
 writeFileSync(snapshotPath,ownerExport.text)
 execFileSync(process.execPath,[restoreCli,snapshotPath,restoredPath],{encoding:'utf8'})
 const restoredRead=new DatabaseSync(restoredPath)
 const restoredRows=restoredRead.prepare('SELECT * FROM album_events ORDER BY sequence').all().map(row=>({...row}))
 restoredRead.close()
 const sourceRows=env.DB.prepare('SELECT * FROM album_events ORDER BY sequence').all().results.map(row=>({...row}))
 assert.deepEqual(restoredRows,sourceRows,'unmodified owner export restores every event field and change')
 const restoredDb=new DatabaseSync(restoredPath)
 assert.equal(restoredDb.prepare('SELECT count(*) AS n FROM history_commits').get().n,0)
 restoredDb.close()
 const restoredEnv=local(restoredPath),restored=api(restoredEnv)
 const restoredClub=await restored.club('A')
 assert.deepEqual(restoredClub,sourceClub,'restored Worker view matches the source club')
 assert.equal(data.csv(restoredClub),data.csv(sourceClub),'CSV matches after restore')
 const restoredHistory=await restored.call('A','history?week=2&limit=25')
 assert.equal(restoredHistory.response.status,200)
 assert.deepEqual(restoredHistory.data,sourceHistory.data,'paged History matches after restore')

 const historical=structuredClone(snapshot)
 for(const event of historical.events){
  if(event.entityType==='assignment')delete event.changes[0].change
 }
 delete historical.events.find(event=>event.entityType==='interaction').changes[0].change
 const historicalDb=new DatabaseSync(':memory:')
 t.after(()=>historicalDb.close())
 restore(historicalDb,historical)
 assert.equal(historicalDb.prepare('SELECT count(*) AS n FROM album_events').get().n,540)
 assert.deepEqual(
  JSON.parse(historicalDb.prepare("SELECT changes FROM album_events WHERE entity_type='assignment' LIMIT 1").get().changes),
  [{field:'selector',from:'1',to:'2'}],
  'pre-fix assignment snapshots restore their original changes'
 )
 assert.deepEqual(
  JSON.parse(historicalDb.prepare("SELECT changes FROM album_events WHERE entity_type='interaction' LIMIT 1").get().changes),
  [{field:'link',target:'album',label:'Album listening link'}],
  'known legacy click snapshots without a change discriminator restore unchanged'
 )

 const rejects=(label,edit,pattern)=>{
  const broken=structuredClone(snapshot)
  edit(broken)
  const target=new DatabaseSync(':memory:')
  try{
   assert.throws(()=>restore(target,broken),pattern,label)
   assert.equal(target.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='campaigns'").get().n,0,label+' remains empty')
  }finally{target.close()}
 }
 const clickEvent=broken=>broken.events.find(event=>event.entityType==='interaction')
 rejects('invalid click target',broken=>{clickEvent(broken).changes[0].target='youtube'},/click|target|history/i)
 rejects('click target missing',broken=>{delete clickEvent(broken).changes[0].target},/click|target|history/i)
 rejects('click with unrelated range',broken=>{clickEvent(broken).changes[0].from='old'},/click|history|change/i)
 rejects('reaction missing pick ID',broken=>{broken.events.find(event=>event.entityType==='reaction').pickId=null},/pick/i)
 rejects('reaction entity identity mismatch',broken=>{broken.events.find(event=>event.entityType==='reaction').entityId+=':999'},/reaction identity/i)
 rejects('selector member outside identities',broken=>{broken.events.find(event=>event.entityType==='assignment').changes[0].to='999'},/selector identity/i)
 rejects('revision zero',broken=>{broken.revision=0},/revision/i)
 rejects('revision short by one',broken=>{broken.revision-=1},/revision/i)
 rejects('misordered identities',broken=>{[broken.identities[1],broken.identities[2]]=[broken.identities[2],broken.identities[1]]},/identity/i)
 rejects('week two event uses week one pick',broken=>{
  broken.events.find(event=>event.week===2&&event.entityType==='reaction').pickId=broken.pickIds.find(item=>item.week===1).id
 },/pick.*week|week.*pick/i)
 rejects('week ten replacement uses week twenty pick',broken=>{
  broken.events.find(event=>event.action==='replaced').replacesPickId=broken.pickIds.find(item=>item.week===20).id
 },/pick.*week|week.*pick/i)

 assert.equal((await post('A','membership',{
  listener:1,week:13,action:'remove',history:'joined',requestId:'audit-restrict'
 })).response.status,200)
 const limited=await club('B')
 assert.deepEqual(limited.visibleWeeks,Array.from({length:13},(_,index)=>index+1))
 assert.equal(limited.events.length,158)
 assert.ok(limited.events.every(event=>event.scope==='month'||Number.isInteger(event.week)&&event.week<=13))
 assert.ok(limited.picks.every(pick=>pick.week<=13))
 assert.doesNotMatch(JSON.stringify(limited),/for week 40:|privateToken40/)
 const memberExport=await exportArchive(env,'B','https://example.org/?club=1')
 const memberSnapshot=JSON.parse(memberExport.text)
 assert.equal(memberSnapshot.events.length,158)
 assert.equal(memberSnapshot.policies,undefined)
 const memberTarget=new DatabaseSync(':memory:')
 try{
  assert.throws(()=>restore(memberTarget,memberSnapshot),/owner export/)
 }finally{
  memberTarget.close()
 }

 assert.equal((await restored.call('B','club')).response.status,401,'restore retires original member keys')
 const keys=(await restored.call('A','keys')).data
 const memberOne=keys.listeners.find(person=>person.id===1)
 assert.equal(memberOne.status,'revoked')
 const reissued=await restored.post('A','keys/change',{id:1,version:memberOne.version,action:'reissue'})
 assert.equal(reissued.response.status,200,JSON.stringify(reissued.data))
 assert.equal((await restored.club(reissued.data.key)).visibleWeeks.length,52)
 const append=await restored.post(reissued.data.key,'review',{
  week:1,reaction:'Post-restore private reaction by reissued member one.',
  track:'1. Post-restore favorite',requestId:'post-restore-append'
 })
 assert.equal(append.response.status,200,JSON.stringify(append.data))
 const continued=await restored.club('A')
 assert.equal(continued.events.length,541)
 assert.equal(continued.revision,361)
 assert.equal(continued.events.at(-1).sequence,541)
 assert.equal(continued.events.at(-1).actor.id,'1')
 assert.equal(continued.events.at(-1).contributorId,'1')
 assert.deepEqual(continued.events.slice(0,540),sourceClub.events)
 const afterAppend=new DatabaseSync(restoredPath)
 assert.equal(afterAppend.prepare('SELECT count(*) AS n FROM history_commits').get().n,0)
 afterAppend.close()

 const legacy=structuredClone(snapshot)
 legacy.version=2
 for(const key of ['events','identities','pickIds','historyCoverage','revision'])delete legacy[key]
 const legacyPath=join(folder,'legacy.json'),legacyDbPath=join(folder,'legacy.sqlite')
 writeFileSync(legacyPath,JSON.stringify(legacy,null,2))
 execFileSync(process.execPath,[restoreCli,legacyPath,legacyDbPath],{encoding:'utf8'})
 const legacyApi=api(local(legacyDbPath))
 const legacyBefore=await legacyApi.club('A')
 assert.equal(legacyBefore.events.length,0)
 assert.equal(legacyBefore.revision,0)
 assert.deepEqual(legacyBefore.pickIds,[])
 assert.deepEqual(legacyBefore.historyCoverage,{coverageStart:null,unknownBefore:true})
 assert.equal(data.csv(legacyBefore),data.csv(sourceClub))
 assert.equal((await legacyApi.post('A','theme',{
  week:1,theme:'Post-legacy first recorded theme',requestId:'legacy-append'
 })).response.status,200)
 const legacyAfter=await legacyApi.club('A')
 assert.equal(legacyAfter.events.length,1)
 assert.equal(legacyAfter.events[0].sequence,1)
 assert.equal(legacyAfter.revision,1)
 assert.equal(legacyAfter.historyCoverage.unknownBefore,true)
 assert.match(legacyAfter.historyCoverage.coverageStart,/^\d{4}-\d\d-\d\dT/)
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
  'Note removed'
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
  'Reaction changed',
  'Favorite track removed'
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
  assert.match(result.text,/Note removed/)
  assert.match(result.text,/Club photo reference removed/)
  assert.match(result.text,/Caption and credit are private/)
  assert.match(result.text,/Listener B edited their own reaction/)
  assert.match(result.text,/Reaction changed/)
  assert.match(result.text,/Spotify link added · manual/)
  assert.equal(result.clicks,4,label+' deliberate repeated clicks remain separate timeline items')
  assert.match(result.text,/Recorded as a click, not a play/)
  for(const secret of ['Private previous note.','Private first note.','Private second note.',
   'Private reaction first.','Private reaction revised.','Private caption text.','Private credit text.']){
   assert.equal(await evaluate(`document.body.innerText.includes(${JSON.stringify(secret)})`),false,
    label+' hides private prose '+secret)
  }

  if(scenario.view==='simple'){
   await evaluate("document.querySelector('#week-previous').click()")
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
  assert.match(result.text,/Note added/)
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
