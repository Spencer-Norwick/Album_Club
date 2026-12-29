import test from 'node:test'
import assert from 'node:assert/strict'
import {local} from '../local.mjs'
import worker from '../worker.mjs'
import {current,date,rows,csv} from '../public/data.mjs'
const env=local()
const call=(key,route='club',data)=>worker.fetch(new Request('https://example.org/api/'+route,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+key},body:JSON.stringify(data)}),env)
const album={week:1,title:'"Blue", Red',artist:'Group'}
test('CAL-01',()=>{
 assert.equal(date(52),'2027-12-27')
 assert.equal(current(new Date(2027,0,11)),2)
 assert.equal(current(new Date(2026,11,25)),1)
})
test('AUTH-01',async()=>{
 assert.equal((await call('x')).status,401)
 assert.equal((await call('B','pick',album)).status,403)
 assert.equal((await call('A','pick',{...album,link:'javascript:void(0)'})).status,400)
})
test('PICK-01 REV-01 EXP-01',async()=>{
 assert.equal((await call('B','review',{week:1,reaction:'early'})).status,409)
 assert.equal((await call('A','pick',album)).status,200)
 for(const key of ['A','B','C','B'])assert.equal((await call(key,'review',{week:1,reaction:'=1+1',member:0})).status,200)
 const data=await (await call('C')).json()
 assert.equal(data.reviews.length,3)
 assert.equal(data.members[0],'Listener A')
 assert.equal(rows(data).length,156)
 assert.ok(csv(data).includes('"""Blue"", Red"'))
 assert.ok(csv(data).includes("'=1+1"))
 assert.equal((await call('A','pick',album)).status,409)
})
test('OPS-04 THEME-01',async()=>{
 const post=(route,week,member,key='A')=>call(key,route,{week,member,theme:'Blue'})
 assert.equal((await post('assign',7,1,'C')).status,403)
 for(const [week,member] of [[7,1],[8,0]])assert.equal((await post('assign',week,member)).status,200)
 assert.equal((await call('B','pick',{...album,week:7})).status,200)
 assert.equal((await call('B','pick',{...album,week:8})).status,403)
 await post('theme',5)
 const c=await (await call('C')).json()
 assert.equal(rows(c)[18][2],'Listener B')
 assert.deepEqual(c.themes,[{month:'2027-02',theme:'Blue'}])
})
import {readFileSync} from 'node:fs'
test('ART-01',async()=>{
 const db=local(),jpg=readFileSync('docs/art/blue.jpg')
 const cover=(key,body)=>worker.fetch(new Request('https://example.org/api/cover/1',{method:body?'PUT':'GET',headers:{Authorization:'Bearer '+key},body}),db)
 assert.equal((await worker.fetch(new Request('https://example.org/api/pick',{method:'POST',headers:{Authorization:'Bearer A'},body:JSON.stringify(album)}),db)).status,200)
 assert.equal((await cover('A','broken')).status,400)
 assert.equal((await cover('B',jpg)).status,403)
 assert.equal((await cover('A',jpg)).status,200)
 assert.equal((await cover('x')).status,401)
 assert.deepEqual(Buffer.from(await (await cover('B')).arrayBuffer()),jpg)
 // D1 returns an array of numbers for a BLOB, SQLite returns a Uint8Array.
 const prepare=db.DB.prepare
 db.DB.prepare=sql=>{
  const statement=prepare(sql)
  if(!sql.startsWith('SELECT jpeg FROM artwork'))return statement
  return {bind:(...args)=>({first:()=>{
   const row=statement.bind(...args).first()
   return row&&{jpeg:Array.from(row.jpeg)}
  }})}
 }
 const hosted=await cover('B')
 assert.equal(hosted.status,200)
 assert.equal(hosted.headers.get('content-type'),'image/jpeg')
 assert.equal(hosted.headers.get('cache-control'),'private, no-store')
 const bytes=Buffer.from(await hosted.arrayBuffer())
 assert.equal(bytes.length,jpg.length)
 assert.deepEqual(bytes,jpg)
})

test('OPS-03 roster order and key rotation preserve attribution and permissions',async()=>{
 const fixture=local()
 const request=(key,route='club',body)=>worker.fetch(new Request('https://example.org/api/'+route,{
  method:body?'POST':'GET',headers:{Authorization:'Bearer '+key},body:JSON.stringify(body)
 }),fixture)
 const [a,b,c]=JSON.parse(fixture.CLUB)
 assert.equal((await request('A','assign',{week:1,member:1})).status,200)
 assert.equal((await request('B','pick',album)).status,200)
 assert.equal((await request('C','review',{week:1,reaction:'Great'})).status,200)
 const before=await (await request('C')).json()
 fixture.CLUB=JSON.stringify([{...c,key:'new'},a,b])
 const after=await (await request('new')).json()
 assert.equal(csv(after),csv(before))
 assert.deepEqual(after,before)
 assert.equal(after.members[after.picks[0].owner],'Listener B')
 assert.equal((await request('C')).status,401)
 assert.equal((await request('new','assign',{week:4,member:2})).status,403)
 assert.equal((await request('A','assign',{week:4,member:2})).status,200)
 assert.equal((await request('new','review',{week:1,reaction:'Better'})).status,200)
 const updated=await (await request('A')).json()
 assert.deepEqual(updated.reviews.map(r=>[r.member,r.reaction]),[[2,'Better']])
})

test('OPS-03 ambiguous rosters fail closed',async()=>{
 const fixture=local()
 const [a,b,c]=JSON.parse(fixture.CLUB)
 for(const roster of [[a,b],[a,b,{...c,id:0}],[a,b,{...c,id:undefined}],[a,b,{...c,id:3}],[a,b,{...c,key:a.key}]]){
  fixture.CLUB=JSON.stringify(roster)
  const response=await worker.fetch(new Request('https://example.org/api/club',{headers:{Authorization:'Bearer A'}}),fixture)
  assert.equal(response.status,503)
 }
})
import {DatabaseSync} from 'node:sqlite'
test('OPS-02 restores all v2 tables atomically into an empty database',async t=>{
 const {restore}=await import('../restore.mjs')
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const jpeg=readFileSync('docs/art/blue.jpg')
 const updated='2027-01-08T12:00:00.000Z'
 const snapshot={
  version:2,members:['Listener A','Listener B','Listener C'],me:2,
  picks:[7,1].map(week=>({...album,week,owner:week===7?1:0,link:'',note:'🎵\nEncore',updated})),
  reviews:[2,0].map(member=>({week:7,member,reaction:'Again!',track:'Intro',updated})),
  assignments:[{week:8,member:0},{week:7,member:1}],
  themes:[{month:'2027-02',theme:'Blue'}],
  covers:[7],artwork:{7:'data:image/jpeg;base64,'+jpeg.toString('base64')}
 }
 assert.throws(()=>restore(db,{...snapshot,version:3}),/version/i)
 assert.throws(()=>restore(db,{...snapshot,artwork:{}}),/cover/i)
 for(const tools of [null,'wrapped',[null],['unknown'],['wrapped','wrapped']]){
  assert.throws(()=>restore(db,{...snapshot,tools}),/Invalid campaign tools/)
 }
 const orphan={...snapshot.reviews[0],week:9}
 assert.throws(()=>restore(db,{...snapshot,reviews:[...snapshot.reviews,orphan]}),/foreign key/i)
 restore(db,JSON.parse(JSON.stringify(snapshot)))
 assert.throws(()=>restore(db,snapshot),/empty/i)
 for(const table of ['picks','reviews','assignments','themes']){
  const actual=db.prepare('SELECT * FROM '+table+' ORDER BY 1,2').all().map(row=>({...row}))
  const expected=snapshot[table].toSorted((a,b)=>table==='themes'?a.month.localeCompare(b.month):a.week-b.week||(a.member??0)-(b.member??0))
  assert.deepEqual(actual,expected)
 }
 assert.deepEqual(db.prepare('SELECT week,jpeg FROM covers').all().map(r=>[r.week,Buffer.from(r.jpeg)]),[[7,jpeg]])
 assert.deepEqual(db.prepare('SELECT * FROM campaign_tools').all(),[])
 assert.deepEqual(db.prepare('SELECT * FROM release_details').all(),[])
})

test('OPS-02 rejects a restore target that already has a campaign tool',async t=>{
 const {restore}=await import('../restore.mjs')
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 db.exec(readFileSync('schema.sql','utf8'))
 db.prepare('INSERT INTO campaign_tools VALUES(?,?)').run(1,'wrapped')
 const snapshot={
  version:2,members:['Listener A','Listener B','Listener C'],
  picks:[],reviews:[],assignments:[],themes:[],covers:[],artwork:{},tools:[]
 }
 assert.throws(()=>restore(db,snapshot),/Target club tables must be empty/)
 assert.deepEqual(db.prepare('SELECT tool FROM campaign_tools WHERE campaign=1').all().map(row=>row.tool),['wrapped'])
})

test('CLUB-01 one key opens only joined campaigns, including history',async()=>{
 const db=local()
 const request=(key,path,body,id=1)=>worker.fetch(new Request('https://example.org/api/'+path,{
  method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'X-Campaign':String(id)},body:JSON.stringify(body)
 }),db)
 const {key,id}=await (await request('A','keys',{name:'River'})).json()
 assert.equal((await request(key,'club')).status,403)
 const spec={name:'Late nights',start:'2028-07-03',weeks:6,members:[id]}
 assert.equal((await request('B','campaigns',spec)).status,403)
 const room=(await (await request('A','campaigns',spec)).json()).id
 assert.equal((await request('A','pick',album,room)).status,200)
 assert.equal((await request(key,'review',{week:1,reaction:'Warm'},room)).status,200)
 assert.equal((await request(key,'pick',{...album,week:2},room)).status,200)
 for(const [route,data] of [['club'],['cover/1'],['review',{week:1,reaction:'Hidden'}],['pick',album]]){
  assert.equal((await request('B',route,data,room)).status,403)
 }
 await request('A','campaigns',{...spec,start:'2025-01-06',members:[1,id]})
 const list=await (await request(key,'campaigns')).json()
 assert.equal(list.campaigns.length,2)
 assert.equal(list.directory,undefined)
 assert.equal((await (await request('B','campaigns')).json()).campaigns.some(c=>c.id===room),false)
 const view=await (await request(key,'club',undefined,room)).json()
 assert.deepEqual(view.members,['Listener A','River'])
 const restored=new DatabaseSync(':memory:')
 const {restore}=await import('../restore.mjs')
 assert.throws(()=>restore(restored,{...view,artwork:{}}),/owner export/)
 const {membership,...backup}=await (await request('A','club',undefined,room)).json()
 restore(restored,{...backup,policies:membership.map(({id,...policy})=>policy),artwork:{}})
 assert.equal(restored.prepare('SELECT count(*) AS n FROM records WHERE campaign=1').get().n,0)
 assert.equal(restored.prepare('SELECT count(*) AS n FROM records WHERE campaign=2').get().n,2)
 restored.close()
 assert.equal(rows(view).length,12)
 assert.equal(rows(view)[0][0],spec.start)
 assert.equal((await (await request('A','club')).json()).picks.length,0)
})

test('CLUB-02 effective membership, history, rejoining and club-only revocation',async()=>{
 const db=local()
 const request=(key,path='club',body,id=1)=>worker.fetch(new Request('https://example.org/api/'+path,{
  method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'X-Campaign':String(id)},body:JSON.stringify(body)
 }),db)
 const {id,key}=await (await request('A','keys',{name:'Elm'})).json()
 const change=(action,week,history,actor='A')=>request(actor,'membership',{listener:id,action,week,history})
 const view=async()=> (await request(key)).json()
 for(const week of [1,6,9,12])await request('A','pick',{...album,week,title:'Record '+week})
 assert.equal((await change('add',6,'joined','B')).status,403)
 assert.equal((await change('add',6,'joined')).status,200)
 assert.equal((await request(key,'cover/1')).status,403)
 assert.deepEqual((await view()).picks.map(p=>p.week),[6,9,12])
 assert.equal((await request(key,'review',{week:6,reaction:'Keep this'})).status,200)
 assert.equal((await change('remove',7,'joined')).status,200)
 const history=await view()
 assert.equal(history.members[history.reviews[0].member],'Elm')
 assert.match(csv(history),/Keep this/)
 assert.doesNotMatch(csv(history),/Record 9/)
 assert.equal((await request('A','assign',{week:8,member:3})).status,400)
 assert.deepEqual((await view()).visibleWeeks,[6,7])
 assert.equal(rows(await view()).length,8)
 assert.equal((await request(key,'review',{week:9,reaction:'No'})).status,403)
 assert.equal((await change('add',11,'joined')).status,200)
 assert.deepEqual((await view()).picks.map(p=>p.week),[6,12])
 assert.equal((await change('remove',12,'all')).status,200)
 assert.deepEqual((await view()).picks.map(p=>p.week),[1,6,9,12])
 assert.equal((await request(key,'review',{week:1,reaction:'No'})).status,403)
 assert.equal((await change('add',14,'all')).status,200)
 assert.equal((await view()).visibleWeeks.length,52)
 const other=await (await request('A','campaigns',{name:'Second',start:'2027-01-04',weeks:8,members:[id]})).json()
 assert.equal((await change('remove',16,'revoke')).status,200)
 assert.equal((await request(key)).status,403)
 assert.equal((await request(key,'cover/6')).status,403)
 assert.deepEqual((await (await request(key,'campaigns')).json()).campaigns.map(c=>c.id),[other.id])
 assert.equal((await request(key,'club',undefined,other.id)).status,200)
 assert.equal((await change('access',1,'joined')).status,200)
 assert.deepEqual((await view()).visibleWeeks,[6,7,11,12,14,15,16])
 assert.equal((await request(key,'review',{week:6,reaction:'No'})).status,403)
 const {membership,...backup}=await (await request('A')).json()
 const restored=new DatabaseSync(':memory:')
 const {restore}=await import('../restore.mjs')
 restore(restored,{...backup,policies:membership.map(({id,...policy})=>policy),artwork:{}})
 const saved=JSON.parse(restored.prepare('SELECT roster FROM campaigns WHERE id=1').get().roster)
 assert.deepEqual(saved[3].periods,[[6,7],[11,12],[14,16]])
 assert.equal(saved[3].active,false)
 assert.equal(restored.prepare("SELECT count(*) AS n FROM key_state WHERE status='revoked'").get().n,2)
 restored.close()
})

test('AUTH-02 cabinet manages original and issued keys without changing permissions or history',async()=>{
 const db=local()
 const request=(key,path='club',body,id=1)=>worker.fetch(new Request('https://example.org/api/'+path,{
  method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'X-Campaign':String(id)},body:JSON.stringify(body)
 }),db)
 const issued=await (await request('A','keys',{name:'River'})).json()
 const room=await (await request('A','campaigns',{name:'Night',start:'2027-04-05',weeks:8,members:[1,issued.id]})).json()
 assert.equal((await request('A','membership',{listener:issued.id,action:'add',week:5,history:'joined'})).status,200)
 assert.equal((await request('A','pick',{...album,week:5})).status,200)
 assert.equal((await request('A','pick',{...album,title:'Night Lines'},room.id)).status,200)
 assert.equal((await request('B','keys')).status,403)
 assert.equal((await request('B','keys/change',{id:1,action:'revoke',version:0})).status,403)
 assert.equal((await request('A','keys/change',{id:0,action:'suspend',version:0})).status,403)
 const cabinet=async()=> (await (await request('A','keys')).json()).listeners
 for(const {id,key} of [{id:1,key:'B'},issued]){
  const change=(action,version)=>request('A','keys/change',{id,action,version})
  const row=async()=> (await cabinet()).find(m=>m.id===id)
  const {clubs,name}=await row()
  assert.deepEqual(clubs.map(c=>c.id),[room.id,1])
  assert.equal((await request(key,'review',{week:5,reaction:'Warm'})).status,200)
  assert.equal((await request(key,'review',{week:1,reaction:'Quiet',track:'Last Train'},room.id)).status,200)
  const clubView=async (token,campaign)=>{
   const response=await request(token,'club',undefined,campaign)
   assert.equal(response.status,200)
   return response.json()
  }
  const before=await clubView(key,1)
  const roomBefore=await clubView(key,room.id)
  assert.equal(before.reviews.find(r=>r.member===before.me)?.reaction,'Warm')
  assert.equal(before.members[before.me],name)
  const roomReaction=roomBefore.reviews.find(r=>r.member===roomBefore.me)
  assert.ok(roomReaction)
  assert.equal(roomReaction.reaction,'Quiet')
  assert.equal(roomReaction.track,'Last Train')
  assert.equal(roomBefore.members[roomReaction.member],name)
  assert.equal((await change('suspend',0)).status,200)
  assert.equal((await row()).status,'suspended')
  for(const path of ['club','campaigns','cover/5'])assert.equal((await request(key,path)).status,401)
  assert.equal((await request(key,'club',undefined,room.id)).status,401)
  assert.equal((await change('resume',1)).status,200)
  assert.deepEqual(await (await request(key)).json(),before)
  const next=await (await change('reissue',2)).json()
  assert.ok(next.key&&next.key!==key)
  assert.equal((await change('reissue',2)).status,409)
  assert.equal((await request(key)).status,401)
  assert.equal((await request(key,'club',undefined,room.id)).status,401)
  assert.deepEqual(await clubView(next.key,1),before)
  assert.deepEqual(await clubView(next.key,room.id),roomBefore)
  assert.deepEqual((await row()).clubs,clubs)
  assert.equal((await change('revoke',3)).status,200)
  assert.equal((await request(next.key)).status,401)
  assert.equal((await change('resume',4)).status,409)
  const replacement=await (await change('reissue',4)).json()
  assert.equal((await request(next.key)).status,401)
  assert.equal((await request(next.key,'club',undefined,room.id)).status,401)
  assert.equal((await request(key)).status,401)
  assert.deepEqual(await clubView(replacement.key,1),before)
  assert.deepEqual(await clubView(replacement.key,room.id),roomBefore)
  assert.equal((await change('suspend',5)).status,200)
  assert.equal((await request(replacement.key)).status,401)
  assert.equal((await change('resume',6)).status,200)
  assert.equal((await request(key)).status,401)
  assert.equal((await request(replacement.key)).status,200)
  assert.doesNotMatch(JSON.stringify(await cabinet()),/digest|"key":/)
 }
})

test('JOIN-01 duplicate names need namesake confirmation and reissue keeps the existing identity',async()=>{
 const db=local()
 const request=(key,path='club',body,id=1)=>worker.fetch(new Request('https://example.org/api/'+path,{
  method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'X-Campaign':String(id)},body:JSON.stringify(body)
 }),db)
 const river=await (await request('A','keys',{name:'River'})).json()
 const room=await (await request('A','campaigns',{name:'Night Room',start:'2027-04-05',weeks:8,members:[river.id]})).json()
 assert.equal((await request('A','membership',{listener:river.id,action:'add',week:1,history:'joined'})).status,200)
 for(const [campaign,albumTitle] of [[1,album],[room.id,{...album,title:'Night Lines'}]]){
  assert.equal((await request('A','pick',{...albumTitle,week:1},campaign)).status,200)
  assert.equal((await request(river.key,'review',{week:1,reaction:'Keep this'},campaign)).status,200)
 }
 const original=await (await request(river.key,'club',undefined,1)).json()
 const second=await (await request(river.key,'club',undefined,room.id)).json()
 for(const name of ['River','  river  ','\tRiver\n']){
  const response=await request('A','keys',{name})
  assert.equal(response.status,409)
  assert.match((await response.json()).error,/Key Cabinet.*Reissue.*same name/i)
 }
 assert.equal((await request('B','keys',{name:'River',allowDuplicate:true})).status,403)
 const beforeListeners=(await (await request('A','keys')).json()).listeners
 assert.equal(beforeListeners.filter(m=>m.name==='River').length,1)
 const namesake=await (await request('A','keys',{name:'River',allowDuplicate:true})).json()
 assert.notEqual(namesake.id,river.id)
 const rivers=(await (await request('A','keys')).json()).listeners.filter(m=>m.name==='River')
 assert.equal(rivers.length,2,'explicit confirmation preserves legitimate namesakes')
 assert.deepEqual(rivers.find(m=>m.id===river.id).clubs.map(c=>c.id).sort(),[1,room.id].sort())
 assert.deepEqual(rivers.find(m=>m.id===namesake.id).clubs,[])
 const changed=await (await request('A','keys/change',{id:river.id,version:0,action:'reissue'})).json()
 assert.ok(changed.key&&changed.key!==river.key)
 for(const [campaign,before] of [[1,original],[room.id,second]]){
  assert.equal((await request(river.key,'club',undefined,campaign)).status,401)
  assert.deepEqual(await (await request(changed.key,'club',undefined,campaign)).json(),before)
 }
 assert.deepEqual((await (await request('A','keys')).json()).listeners
  .find(m=>m.id===river.id).clubs.map(c=>c.id).sort(),[1,room.id].sort())
})

test('AUTH-03 master key recovers only the owner and never signs in',async()=>{
 const db=local()
 const request=(token,path='club',data)=>worker.fetch(new Request('https://example.org/api/'+path,{
  method:data?'POST':'GET',headers:token?{Authorization:'Bearer '+token}:{},body:JSON.stringify(data)
 }),db)
 const master='master-'+crypto.randomUUID()+crypto.randomUUID()
 const setup=(token,next=master,previous)=>request(token,'owner/master',{master:next,previous})
 const recover=value=>request(null,'owner/recover',{master:value})
 assert.equal((await recover(master)).status,401)
 assert.equal((await setup('B')).status,403)
 assert.equal((await setup('A','weak')).status,400)
 await request('A','pick',album)
 await request('B','review',{week:1,reaction:'Still here'})
 const before=await (await request('A')).json()
 assert.equal((await setup('A')).status,200)
 assert.equal((await setup('A')).status,409)
 assert.equal((await request(master)).status,401)
 for(const invalid of ['A','B',master+'x',null])assert.equal((await recover(invalid)).status,401)
 const result=await recover(master)
 assert.match(result.headers.get('cache-control'),/no-store/)
 const {key}=await result.json()
 assert.ok(key&&key!==master)
 assert.equal((await request('A')).status,401)
 assert.equal((await request('A','keys')).status,401)
 assert.equal((await request('B')).status,200)
 assert.deepEqual(await (await request(key)).json(),before)
 const cabinet=await (await request(key,'keys')).text()
 assert.ok(!cabinet.includes(master)&&!cabinet.includes(key))
 const next='master-'+crypto.randomUUID()+crypto.randomUUID()
 assert.equal((await setup(key,next,'wrong')).status,409)
 assert.equal((await setup(key,next,master)).status,200)
 assert.equal((await recover(master)).status,401)
 const again=await (await recover(next)).json()
 assert.equal((await request(key)).status,401)
 assert.equal((await request(again.key,'keys')).status,200)
 assert.deepEqual(await (await request(again.key)).json(),before)
})
