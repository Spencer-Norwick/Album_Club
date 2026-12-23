import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {checkHosting} from '../tools/hosting.mjs'

const config=JSON.parse(readFileSync('wrangler.jsonc','utf8'))

test('OPS-01 permits the reviewed static assets and isolated D1 configuration',()=>{
  checkHosting(config)
  assert.equal(config.env.production.name,'albumclub')
  assert.notEqual(config.env.production.name,config.name)
})

test('OPS-01 blocks unreviewed resources and database drift before release',()=>{
  for(const change of [
    c=>c.ai={binding:'AI'},
    c=>c.previews.queues={producers:[]},
    c=>c.env.production.r2_buckets=[{binding:'MEDIA'}],
    c=>c.env.extra={},
    c=>c.d1_databases.push(c.d1_databases[0]),
    c=>c.previews.d1_databases[0].database_id=c.env.production.d1_databases[0].database_id,
    c=>c.env.production.d1_databases[0].database_id=c.d1_databases[0].database_id,
    c=>c.assets.directory='.'
  ]){
    const copy=structuredClone(config)
    change(copy)
    assert.throws(()=>checkHosting(copy),/OPS-01/,String(change))
  }
})
