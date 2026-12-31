import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {local} from '../local.mjs'
import worker from '../worker.mjs'

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const jpeg=readFileSync('docs/art/blue.jpg')

function api(env){
 const call=async(key,path,{method='GET',body,campaign=1,headers={}}={})=>{
  const response=await worker.fetch(new Request('https://example.org/api/'+path,{
   method,
   headers:{Authorization:'Bearer '+key,'X-Campaign':String(campaign),...headers},
   body:method==='GET'?undefined:body instanceof Uint8Array?body:JSON.stringify(body)
  }),env)
  const data=(response.headers.get('content-type')||'').includes('application/json')?await response.json():null
  return {response,data}
 }
 return {
  call,
  post:(key,path,body,headers)=>call(key,path,{method:'POST',body,headers}),
  put:(key,path,body,headers)=>call(key,path,{method:'PUT',body,headers}),
  club:async key=>{
   const result=await call(key,'club')
   assert.equal(result.response.status,200,JSON.stringify(result.data))
   return result.data
  }
 }
}

function gatedStream(text){
 const encoded=new TextEncoder().encode(text),cut=Math.max(1,Math.floor(encoded.length/2))
 let controller
 let pulled=false
 const stream=new ReadableStream({
  start(value){controller=value},
  pull(value){
   if(pulled)return
   pulled=true
   value.enqueue(encoded.slice(0,cut))
  }
 })
 return {
  stream,
  finish(){controller.enqueue(encoded.slice(cut));controller.close()}
 }
}

function pauseFirst(env,matches){
 const prepare=env.DB.prepare.bind(env.DB)
 let armed=true,enteredResolve,releaseResolve
 const entered=new Promise(resolve=>{enteredResolve=resolve})
 const release=new Promise(resolve=>{releaseResolve=resolve})
 env.DB.prepare=sql=>{
  const statement=prepare(sql)
  if(!armed||!matches(sql))return statement
  return {
   ...statement,
   bind(...args){
    const bound=statement.bind(...args)
    if(!armed)return bound
    armed=false
    return {
     ...bound,
     async first(){
      enteredResolve()
      await release
      return bound.first()
     }
    }
   }
  }
 }
 return {entered,release:()=>releaseResolve(),restore:()=>{env.DB.prepare=prepare}}
}

async function seedPick(env,api,requestId='race-pick'){
 const result=await api.post('B','pick',{
  week:2,title:'Signal Garden',artist:'Tidal Octet',note:'Fictional race fixture.',requestId
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
}

test('HIST-01 cover upload cannot commit after selector reassignment during upload',async()=>{
 const env=local(),call=api(env)
 await seedPick(env,call,'cover-race-pick')
 let controller,openedResolve
 const opened=new Promise(resolve=>{openedResolve=resolve})
 const cut=1024
 let pulled=false
 const body=new ReadableStream({
  start(value){controller=value},
  pull(value){
   if(pulled)return
   pulled=true
   value.enqueue(jpeg.subarray(0,cut))
   openedResolve()
  }
 })
 const upload=worker.fetch(new Request('https://example.org/api/cover/2',{
  method:'PUT',
  headers:{Authorization:'Bearer B','X-Campaign':'1','X-Request-Id':'cover-mid-reassignment'},
  body,
  duplex:'half'
 }),env)
 await opened
 const reassigned=await call.post('A','assign',{week:2,member:2,requestId:'mid-upload-reassignment'})
 assert.equal(reassigned.response.status,200,JSON.stringify(reassigned.data))
 controller.enqueue(jpeg.subarray(cut))
 controller.close()
 const response=await upload
 assert.equal(response.status,409,'the stale selector upload is rejected atomically')
 assert.equal((await call.call('A','cover/2')).response.status,404,'no stale cover bytes are stored')
 const snapshot=await call.club('A')
 assert.deepEqual(snapshot.covers,[])
 assert.deepEqual(snapshot.events.filter(event=>event.entityType==='artwork'),[])
 assert.equal(snapshot.events.at(-1).requestId,'mid-upload-reassignment')
})

test('HIST-01 streaming link cannot commit after the writer loses roster access',async()=>{
 const env=local(),call=api(env)
 await seedPick(env,call,'stream-race-pick')
 const before=await call.club('A')
 const payload=JSON.stringify({
  week:2,provider:'appleMusic',url:'https://music.apple.com/us/album/signal-garden/555',
  requestId:'stream-after-roster-revoke'
 })
 const gated=gatedStream(payload)
 const request=new Request('https://example.org/api/streaming-link',{
  method:'POST',
  headers:{Authorization:'Bearer C','X-Campaign':'1','Content-Type':'application/json'},
  body:gated.stream,
  duplex:'half'
 })
 const readJson=request.json.bind(request)
 let startReading
 const reading=new Promise(resolve=>{startReading=resolve})
 request.json=()=>{startReading();return readJson()}
 const streaming=worker.fetch(request,env)
 await reading
 const revoked=await call.post('A','membership',{listener:2,week:1,action:'remove',history:'revoke'})
 assert.equal(revoked.response.status,200,JSON.stringify(revoked.data))
 gated.finish()
 const response=await streaming
 assert.equal(response.status,409,'the revoked writer cannot fill the link')
 const after=await call.club('A')
 assert.equal(after.releaseDetails.find(item=>item.week===2),undefined)
 assert.equal(after.revision,before.revision,'the rejected batch rolls back its revision claim')
 assert.deepEqual(after.events.map(event=>event.requestId),before.events.map(event=>event.requestId))
})

test('HIST-01 legacy reaction creation cannot duplicate created after a concurrent first reaction',async()=>{
 const env=local(),call=api(env)
 await seedPick(env,call,'reaction-create-race-pick')
 const pause=pauseFirst(env,sql=>sql.startsWith('SELECT reaction,track,updated FROM reactions WHERE campaign=? AND week=? AND member=?'))
 try{
  const first=call.post('C','review',{
   week:2,reaction:'First private reaction.',track:'First favorite',requestId:'reaction-race-first'
  })
  await pause.entered
  const winner=await call.post('C','review',{
   week:2,reaction:'Concurrent private reaction.',track:'Winner favorite',requestId:'reaction-race-winner'
  })
  assert.equal(winner.response.status,200,JSON.stringify(winner.data))
  pause.release()
  const stale=await first
  assert.equal(stale.response.status,409,'legacy reaction write without revision becomes stale')
 }finally{pause.restore()}
 const snapshot=await call.club('A')
 assert.deepEqual(snapshot.reviews.map(row=>[row.member,row.reaction,row.track]),[
  [2,'Concurrent private reaction.','Winner favorite']
 ])
 const events=snapshot.events.filter(event=>event.entityType==='reaction')
 assert.deepEqual(events.map(event=>[event.action,event.requestId]),[['created','reaction-race-winner']])
})

test('HIST-01 legacy reaction edit cannot lose a concurrent favorite choice',async()=>{
 const env=local(),call=api(env)
 await seedPick(env,call,'favorite-race-pick')
 let result=await call.post('C','review',{
  week:2,reaction:'Original shared note.',track:'Original favorite',requestId:'favorite-race-seed'
 })
 assert.equal(result.response.status,200,JSON.stringify(result.data))
 const pause=pauseFirst(env,sql=>sql.startsWith('SELECT reaction,track,updated FROM reactions WHERE campaign=? AND week=? AND member=?'))
 try{
  const staleEdit=call.post('C','review',{
   week:2,reaction:'Stale edited note.',track:'Original favorite',requestId:'favorite-race-edit'
  })
  await pause.entered
  const favorite=await call.post('C','review',{
   week:2,reaction:'Original shared note.',track:'Concurrent favorite',requestId:'favorite-race-choice'
  })
  assert.equal(favorite.response.status,200,JSON.stringify(favorite.data))
  pause.release()
  const stale=await staleEdit
  assert.equal(stale.response.status,409,'the stale reaction edit does not overwrite the favorite')
 }finally{pause.restore()}
 const snapshot=await call.club('A')
 assert.deepEqual(snapshot.reviews.map(row=>[row.reaction,row.track]),[
  ['Original shared note.','Concurrent favorite']
 ])
 const events=snapshot.events.filter(event=>event.entityType==='reaction')
 assert.deepEqual(events.map(event=>[event.action,event.requestId]),[
  ['created','favorite-race-seed'],
  ['updated','favorite-race-choice']
 ])
})

test('HIST-01 legacy assignment reads revision before its predecessor selector',async()=>{
 const env=local(),call=api(env)
 const pause=pauseFirst(env,sql=>sql.startsWith('SELECT member FROM selectors WHERE campaign=? AND week=?'))
 try{
  const stale=call.post('A','assign',{week:3,member:1,requestId:'assignment-race-stale'})
  await pause.entered
  const winner=await call.post('A','assign',{week:3,member:0,requestId:'assignment-race-winner'})
  assert.equal(winner.response.status,200,JSON.stringify(winner.data))
  pause.release()
  assert.equal((await stale).response.status,409,'the stale assignment is rejected')
 }finally{pause.restore()}
 const snapshot=await call.club('A')
 assert.deepEqual(snapshot.assignments,[{week:3,member:0}])
 const events=snapshot.events.filter(event=>event.entityType==='assignment')
 assert.deepEqual(events.map(event=>[event.action,event.requestId]),[['updated','assignment-race-winner']])
})

test('HIST-01 legacy theme reads revision before its predecessor month',async()=>{
 const env=local(),call=api(env)
 const pause=pauseFirst(env,sql=>sql.startsWith('SELECT theme FROM monthly WHERE campaign=? AND month=?'))
 try{
  const stale=call.post('A','theme',{week:2,theme:'Stale theme',requestId:'theme-race-stale'})
  await pause.entered
  const winner=await call.post('A','theme',{week:2,theme:'Concurrent theme',requestId:'theme-race-winner'})
  assert.equal(winner.response.status,200,JSON.stringify(winner.data))
  pause.release()
  assert.equal((await stale).response.status,409,'the stale theme write is rejected')
 }finally{pause.restore()}
 const snapshot=await call.club('A')
 assert.deepEqual(snapshot.themes,[{month:'2027-01',theme:'Concurrent theme'}])
 const events=snapshot.events.filter(event=>event.entityType==='theme')
 assert.deepEqual(events.map(event=>[event.action,event.requestId]),[['created','theme-race-winner']])
})

test('HIST-01 retries keep one stable generated media ID and reject changed reuse',async()=>{
 const env=local(),call=api(env)
 await seedPick(env,call,'media-retry-pick')
 const input={week:2,caption:'Fictional retry caption.',credit:'Fictional retry credit.',requestId:'media-generated-retry'}
 const first=await call.post('A','media',input)
 assert.equal(first.response.status,200,JSON.stringify(first.data))
 assert.match(first.data.id,UUID)
 const retry=await call.post('A','media',input)
 assert.equal(retry.response.status,200,JSON.stringify(retry.data))
 assert.equal(retry.data.id,first.data.id,'the retry returns the original generated ID')
 assert.equal(retry.data.idempotent,true)
 let snapshot=await call.club('A')
 assert.deepEqual(snapshot.media,[{id:first.data.id,week:2,caption:input.caption,credit:input.credit}])
 assert.deepEqual(snapshot.events.filter(event=>event.entityType==='media').map(event=>event.requestId),['media-generated-retry'])
 const changed=await call.post('A','media',{...input,caption:'Different fictional caption.'})
 assert.equal(changed.response.status,409,'reusing the request ID with different input is rejected')
 snapshot=await call.club('A')
 assert.equal(snapshot.media[0].caption,input.caption)
 assert.equal(snapshot.events.filter(event=>event.entityType==='media').length,1)

})
