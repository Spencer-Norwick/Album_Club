import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

test('Worker previews bind DB only to the verified development database',()=>{
 const config=JSON.parse(readFileSync('wrangler.jsonc','utf8'))
 assert.deepEqual(config.previews?.d1_databases,[{
  binding:'DB',database_name:'album-club-dev',database_id:'782cab3e-9ba9-436a-ae06-fbb5d006c851'
 }])
})
