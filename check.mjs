import {checkHosting} from './tools/hosting.mjs'
import {parse,matches,checkOutput} from './tools/map.mjs'
import {audit,failingCriteria} from './tools/evidence.mjs'
import {queue} from './tools/workflow.mjs'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const filters=process.argv.slice(2)
const report=audit({root:process.cwd()})
assert(report.run,'No test results at '+report.resultsFile+'. Run node tools/run-tests.mjs first (or set TEST_RESULTS)')
const csv=readFileSync('docs/requirements.csv','utf8')
const items=parse(csv)
const trackedStatus=new Map(items.map(row=>[row.id,row.status]))
const failures=failingCriteria(report.evaluation).filter(failure=>trackedStatus.get(failure.id)==='tested')
if(failures.length){
  for(const failure of failures){
    const details=[failure.automated&&'automated='+failure.automated,failure.manual&&'manual='+failure.manual].filter(Boolean).join(' ')
    console.error('Not verified:',failure.id,failure.key,failure.status,details)
  }
  assert.fail('Verification failed for '+[...new Set(failures.map(failure=>failure.id))].join(', ')+'. Fix failing, skipped, missing or stale evidence before release.')
}
assert.ok(report.run.success,'Test run did not succeed')
checkOutput('docs/requirements.csv',report.csv)
checkOutput('docs/progress.md',report.map)
queue(items)
const ids=new Set()
for(const row of items){
 const fields=[row.id,row.priority,row.component,row.status,row.shall,row.verification]
 assert(fields.every(Boolean)&&!ids.has(row.id)&&/^[A-Z]+-\d+$/.test(row.id))
 ids.add(row.id)
 if(matches(row,filters))console.log(row.id,row.priority,row.status,row.component,row.shall,row.verification)
}
checkHosting(JSON.parse(readFileSync('wrangler.jsonc','utf8')))
if(!filters.length) console.log('OPS-01 local configuration passed. Verify the live free plan and bindings before release.')
