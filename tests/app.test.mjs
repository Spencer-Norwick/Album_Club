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
