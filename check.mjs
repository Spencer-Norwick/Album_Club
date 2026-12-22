import {checkHosting} from './tools/hosting.mjs'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const lines=readFileSync('docs/requirements.csv','utf8').trim().split('\n').slice(1)
const ids=new Set()
for(const line of lines){
 const fields=line.split(',')
 const [id,priority,component,status,shall,verification]=fields
 assert.equal(fields.length,6)
 assert(fields.every(Boolean)&&!ids.has(id)&&/^[A-Z]+-\d+$/.test(id))
 ids.add(id)
 if(status==='tested')assert(readFileSync('tests/app.test.mjs','utf8').includes(id))
 if(process.argv.slice(2).every(q=>fields.includes(q)))console.log(id,priority,status,component,shall,verification)
}
checkHosting(JSON.parse(readFileSync('wrangler.jsonc','utf8')))
if(!process.argv.slice(2).length) console.log('OPS-01 local configuration passed. Verify the live free plan and bindings before release.')
