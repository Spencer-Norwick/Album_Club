import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import worker from '../worker.mjs'
test('UX-01 timing and VIS-12 bar samples open without the member API',async()=>{
  const env={ASSETS:{fetch:r=>new Response(readFileSync('phone'+new URL(r.url).pathname+'index.html'))}}
  for(const [path,text] of [['/timing/', 'Start trial 1'],['/bar/', 'The listening bar']]){
    const res=await worker.fetch(new Request('https://example.org'+path),env)
    assert.equal(res.status,200)
    const body=await res.text()
    assert(body.includes(text))
    assert(!body.includes('/api/'))
  }
  assert(!readFileSync('phone/bar/prototype.js','utf8').includes('/api/'))
  assert.equal((await worker.fetch(new Request('https://example.org/api/club'),env)).status,404)
  assert.equal((await worker.fetch(new Request('https://example.org/api/review',{method:'POST'}),env)).status,405)
})
