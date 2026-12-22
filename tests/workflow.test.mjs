import test from 'node:test'
import assert from 'node:assert/strict'
import {queue,checkChanges} from '../tools/workflow.mjs'

test('OPS-05 prioritize actionable musts and retain blocked checks',()=>{
  const items=[
    ['MSG-01','could','open'],['MEDIA-01','should','open'],
    ['IOS-01','must','review'],['EXP-02','must','review'],
    ['CAL-01','must','tested'],['AUTH-04','must','open']
  ].map(([id,priority,status])=>({id,priority,status}))
  const {ready,pending}=queue(items,new Set(['IOS-01']))
  assert.deepEqual(ready.map(r=>r.id),['AUTH-04','EXP-02','MEDIA-01','MSG-01'])
  assert.deepEqual(pending.map(r=>r.id),['IOS-01'])
  assert.deepEqual(queue(pending,new Set(['IOS-01'])).ready,[])
  assert.throws(()=>queue([{...items[0],status:'done'}]))
  assert.throws(()=>queue([{...items[0],priority:'urgent'}]))
})

test('OPS-05 require a handoff and regression coverage for implementation changes',()=>{
  const state='docs/PROJECT_STATE.md'
  assert.throws(()=>checkChanges(['worker.mjs']),/PROJECT_STATE/)
  assert.throws(()=>checkChanges(['worker.mjs',state]),/test/)
  checkChanges(['worker.mjs',state,'tests/app.test.mjs'])
  assert.throws(()=>checkChanges([state],['worker.mjs']),/test/)
  checkChanges(['README.md',state])
})
