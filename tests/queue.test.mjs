import test from 'node:test'
import assert from 'node:assert/strict'
import {queue,claim,reservations,guard} from '../tools/queue.mjs'
import {loadRegistry} from '../tools/evidence.mjs'

const item=(id,props={})=>({id,implemented:false,scope:'approved',priority:'must',order:2,
  paths:[],status:'open',depends:[],criteria:[{key:'check',expected:'behavior'}],checks:[{key:'check',automated:'unbound'}],...props})
const fixture=[
  item('B-01'),item('A-01'),item('D-01',{depends:['B-01'],order:0}),
  item('X-01',{scope:'idea'}),item('M-01',{checks:[{manual:'missing',key:'check'}]}),
  item('Y-01',{priority:'should'}),item('Q-01',{decision:'Need approval'})
]
test('MAP-03 • stable order, scope, regressions, decisions, blockers and empty queue',()=>{
  assert.equal(queue(fixture).selected.id,'A-01')
  assert.deepEqual(queue(fixture),queue([...fixture].reverse()))
  const failed=item('Z-01',{order:5,checks:[{key:'check',automated:'fail'}]})
  assert.equal(queue([...fixture,failed]).selected.id,'Z-01')
  const q=queue(fixture,new Set(['A-01','B-01']))
  assert.equal(q.selected,null)
  assert.equal(q.excluded.length,fixture.length)
  assert.deepEqual(q.human.map(x=>x.id),['M-01','Q-01'])
  assert.match(q.blocked[0].reason,/B-01/)
  const merged=fixture.map(i=>i.id==='B-01'?{...i,status:'tested'}:i)
  assert.equal(queue(merged).selected.id,'D-01')
})
test('MAP-03 • detect active PRs and branches, reject competing claims and preserve resume ID',()=>{
  const taken=reservations(['work/OPS-03','codex/ops-02-snapshot-restore','main'],['EXP-02 · tests'])
  assert.deepEqual([...taken].sort(),['EXP-02','OPS-02','OPS-03'])
  const q=queue(fixture)
  let ref
  const create=name=>{if(ref)throw Error('conflict');ref=name}
  assert.equal(claim(q,'A-01',create),'work/A-01')
  assert.throws(()=>claim(q,'A-01',create),/conflict/)
  assert.throws(()=>claim(q,'Q-01',create))
  const resumed=queue(fixture,reservations([ref],[]))
  assert.equal(resumed.selected.id,'B-01')
  assert.match(resumed.excluded.find(r=>r.id==='A-01').reason,/claimed/)
})
test('MAP-03 • reject disappearing requirements, criteria or bindings',()=>{
  const data=loadRegistry()
  for(const change of [items=>items.shift(),items=>items[0].criteria.pop(),items=>delete items[0].criteria[0].test]){
    const after=structuredClone(data)
    change(after.items)
    assert.throws(()=>guard(data,after))
  }
})
