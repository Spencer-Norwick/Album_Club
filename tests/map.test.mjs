import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parse,serialize,summary,render,checkOutput} from '../tools/map.mjs'

const baseline=readFileSync('docs/requirements.csv','utf8')
test('MAP-01 • map and status agree, including the restore branch delta',()=>{
  const items=parse(baseline)
  assert.equal(serialize(items),baseline)
  const before=render(items)
  assert.equal(before,render(items))
  for(const {id} of items) assert.equal(before.split('**'+id+'**').length,2)
  const restore=items.find(i=>i.id==='OPS-02')
  restore.status='open'
  const a=summary(items)
  restore.status='tested'
  const b=summary(items)
  assert.equal(b.tested,a.tested+1)
  assert.equal(b.open,a.open-1)
  assert.match(render(items),/OPS-02\*\*.*tested/)
  assert.throws(()=>checkOutput('missing-map.md',before))
  assert.throws(()=>checkOutput('README.md',before))
  items[0].capability='unknown'
  assert.throws(()=>render(items))
})
test('MAP-01 • preserve quotes, commas and multiline fields',()=>{
  const items=parse(baseline)
  items[0].shall='One, "two"\nthree'
  assert.deepEqual(parse(serialize(items)),items)
})
