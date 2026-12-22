import {queue,checkChanges} from './tools/workflow.mjs'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {parse,summary,checkOutput} from './tools/map.mjs'
import {loadRegistry,parseRegistry,compareCriteria} from './tools/registry.mjs'
import {audit,failingCriteria} from './tools/evidence.mjs'
import {execFileSync} from 'node:child_process'

const root=process.cwd()
const csvPath='docs/requirements.csv'
const mapPath='docs/progress.md'
const readTracked=()=>parse(readFileSync(csvPath,'utf8'))
const printFailures=list=>{
  for(const failure of list){
    const details=[failure.automated&&'automated='+failure.automated,failure.manual&&'manual='+failure.manual].filter(Boolean).join(' ')
    console.error('Not verified:',failure.id,failure.key,failure.status,details)
  }
}
const state=readFileSync('docs/PROJECT_STATE.md','utf8')
const line=state.match(/^Blocked IDs: (.+)$/m)
assert(line,'List Blocked IDs in PROJECT_STATE.md or use none')
const blocked=new Set(line[1]==='none'?[]:line[1].trim().split(/\s+/))
{
  const tracked=readTracked()
  for(const id of blocked) assert(tracked.some(r=>r.id===id&&r.status!=='tested'),'Invalid blocked ID '+id)
}
switch(process.argv[2]){
  case 'next':
    {
    const items=readTracked()
    const {ready,pending}=queue(items,blocked)
    for(const [i,r] of ready.entries()) console.log(i?'Then':'Next',r.id,r.priority,r.status,r.shall,'—',r.verification)
    if(!ready.length) console.log('No actionable work. Review blockers with the owner.')
    for(const r of pending) console.log('Blocked',r.id,r.verification)
    break
    }
  case 'changes': {
    const base=process.argv[3]||'origin/main'
    assert(/^[a-f0-9]{40}$|^origin\/main$/.test(base))
    const files=filter=>execFileSync('git',['diff','--no-renames','--diff-filter='+filter,'--name-only','-z',base],{encoding:'utf8'})
    checkChanges(files('ACMT').split('\0'),files('D').split('\0'))
    let hasBase=false
    try{
      execFileSync('git',['cat-file','-e',base+':docs/requirements.json'],{stdio:'ignore'})
      hasBase=true
    }catch{}
    if(hasBase){
      const baseRegistry=parseRegistry(execFileSync('git',['show',base+':docs/requirements.json'],{encoding:'utf8'}),{root,checkPaths:false})
      compareCriteria(baseRegistry,loadRegistry(root))
    }
    break
  }
  case 'build': {
    const report=audit({root})
    assert(report.run,'No test results at '+report.resultsFile+'. Run node tools/run-tests.mjs first (or set TEST_RESULTS)')
    const tracked=readTracked()
    const trackedStatus=new Map(tracked.map(row=>[row.id,row.status]))
    const regressions=report.evaluation.items.filter(item=>trackedStatus.get(item.id)==='tested'&&!item.verified)
    const failures=failingCriteria(report.evaluation).filter(failure=>regressions.some(item=>item.id===failure.id))
    if(failures.length) printFailures(failures)
    assert.ok(report.run.success,'Test run did not succeed; fix failures before building the map')
    assert.equal(regressions.length,0,'Verification regressed for '+regressions.map(item=>item.id).join(', ')+'; fix the evidence before building the map')
    writeFileSync(csvPath,report.csv)
    writeFileSync(mapPath,report.map)
    break
  }
  case 'check': {
    const report=audit({root})
    assert(report.run,'No test results at '+report.resultsFile+'. Run node tools/run-tests.mjs first (or set TEST_RESULTS)')
    const tracked=readTracked()
    const trackedStatus=new Map(tracked.map(row=>[row.id,row.status]))
    const failures=failingCriteria(report.evaluation).filter(failure=>trackedStatus.get(failure.id)==='tested')
    if(failures.length){
      printFailures(failures)
      assert.fail('Verification failed for '+[...new Set(failures.map(failure=>failure.id))].join(', ')+'. Fix failing, skipped, missing or stale evidence before release.')
    }
    assert.ok(report.run.success,'Test run did not succeed')
    checkOutput(csvPath,report.csv)
    checkOutput(mapPath,report.map)
    break
  }
  case 'status': {
    const items=readTracked()
    console.log(JSON.stringify({revision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),counts:summary(items),items},null,2))
    break
  }
  default: throw Error('Use next, changes, build, check or status --json')
}
