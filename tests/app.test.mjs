import test from 'node:test'
import assert from 'node:assert/strict'
import {local} from '../local.mjs'
import worker from '../worker.mjs'
import {current,date,rows,csv} from '../public/data.mjs'
const env=local()
const call=(key,route='club',data)=>worker.fetch(new Request('https://example.org/api/'+route,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+key},body:JSON.stringify(data)}),env)
const album={week:1,title:'"Blue", Red',artist:'Group'}
test('CAL-01',()=>{
 for(let week=1;week<=52;week++)assert.equal(date(week),new Date(Date.UTC(2027,0,4+7*(week-1))).toISOString().slice(0,10))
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
 assert.equal((await call('B','review',{week:1,reaction:'edited'})).status,200)
 const data=await (await call('C')).json()
 assert.equal(data.reviews.find(r=>r.member===1).reaction,'edited')
 assert.equal(new Set(rows(data).map(row=>JSON.stringify([row[1],row[7]]))).size,156)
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
 const cover=(key,body)=>worker.fetch(new Request('https://example.org/api/cover/1',{method:body?'PUT':'GET',headers:{Authorization:'Bearer '+key,...(body?{'Content-Length':body.length}:{})},body}),db)
 assert.equal((await worker.fetch(new Request('https://example.org/api/pick',{method:'POST',headers:{Authorization:'Bearer A'},body:JSON.stringify(album)}),db)).status,200)
 assert.equal((await cover('A','broken')).status,400)
 assert.equal((await cover('A',Buffer.concat([jpg,Buffer.alloc(409601)]))).status,413)
 const wrongSize=Buffer.from(jpg)
 const frame=wrongSize.indexOf(Buffer.from([255,192]))
 assert.ok(frame>=0)
 wrongSize.writeUInt16BE(799,frame+5)
 assert.equal((await cover('A',wrongSize)).status,400)
 assert.equal((await cover('B',jpg)).status,403)
 assert.equal((await cover('A',jpg)).status,200)
 assert.equal((await cover('x')).status,401)
 assert.deepEqual(Buffer.from(await (await cover('B')).arrayBuffer()),jpg)
})
