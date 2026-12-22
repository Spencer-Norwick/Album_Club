import test from 'node:test'
import assert from 'node:assert/strict'
import {evaluate,loadRegistry,validate,collect} from '../tools/evidence.mjs'

const source=loadRegistry()
const copy=()=>structuredClone(source)
test('MAP-02 • reject duplicate, cyclic, dangling and missing definitions',()=>{
  for(const alter of [
    (a,b)=>{b.id=a.id},
    (a,b)=>{a.depends=[b.id];b.depends=[a.id]},
    a=>{a.depends=['FAKE-01']},
    a=>{a.paths=['missing.txt']},
    a=>{a.criteria=[]},
    a=>{a.criteria.push(a.criteria[0])},
    a=>{a.status='tested'}
  ]){
    const data=copy()
    alter(...data.items)
    assert.throws(()=>validate(data))
  }
})
const example={...source.items[0],criteria:[{key:'example',method:'automated',expected:'A',test:['tests/preview.test.mjs','exact']}]}
const event=(data={},type='test:pass')=>({type,data:{name:'exact',file:'tests/preview.test.mjs',details:{type:'test'},...data}})
test('MAP-02 • only unique executed passes for the exact file and name qualify',async()=>{
  for(const events of [[],[event({name:'exact plus'})],[event({file:'tests/app.test.mjs'})],
    [event({skip:true})],[event({todo:true})],[event(),event()],[event({},'test:fail')],
    [event({details:{type:'suite'}})]]){
    const run=await collect(events)
    assert.notEqual(evaluate(example,run).status,'tested')
  }
  assert.equal(evaluate(example,await collect([event()])).status,'tested')
})
test('MAP-02 • manual evidence cannot be inferred, reused after changes or override a failed test',async()=>{
  const item=structuredClone(example)
  Object.assign(item.criteria[0],{method:'both',procedure:'Inspect'})
  const run=await collect([event()])
  const first=evaluate(item,run)
  assert.equal(first.status,'review')
  const record={id:item.id,key:'example',digest:first.digest,revision:'a'.repeat(40),date:'2026-12-21',environment:'fictional',outcome:'pass',reference:'fixture',procedure:'Inspect'}
  const lookup=()=>record
  assert.equal(evaluate(item,run,lookup).status,'tested')
  assert.notEqual(evaluate(item,await collect([event({},'test:fail')]),lookup).status,'tested')
  item.criteria[0].expected='B'
  assert.equal(evaluate(item,run,lookup).checks[0].manual,'stale')
})
