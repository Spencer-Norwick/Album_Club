import {checkHosting} from './tools/hosting.mjs'
import {parse} from './tools/map.mjs'
import {queue} from './tools/workflow.mjs'
import {readFileSync,readdirSync} from 'node:fs'
import assert from 'node:assert/strict'
const items=parse(readFileSync('docs/requirements.csv','utf8'))
queue(items)
const tests=new Set(readdirSync('tests').filter(f=>f.endsWith('.test.mjs'))
  .flatMap(f=>Array.from(readFileSync('tests/'+f,'utf8').matchAll(/^test\(['"`]([^'"`]+)['"`]/gm),
    m=>m[1].match(/\b[A-Z]+-\d+\b/g)||[])).flat())
const ids=new Set()
for(const {id,priority,component,status,shall,verification} of items){
 const fields=[id,priority,component,status,shall,verification]
 assert(fields.every(Boolean)&&!ids.has(id)&&/^[A-Z]+-\d+$/.test(id))
 ids.add(id)
 if(status==='tested')assert(tests.has(id),'Missing named test for '+id)
 if(process.argv.slice(2).every(q=>fields.includes(q)))console.log(id,priority,status,component,shall,verification)
}
checkHosting(JSON.parse(readFileSync('wrangler.jsonc','utf8')))
if(!process.argv.slice(2).length) console.log('OPS-01 local configuration passed. Verify the live free plan and bindings before release.')
