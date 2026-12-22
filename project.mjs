import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {summary,render,serialize,checkOutput} from './tools/map.mjs'
import {assess,loadRegistry} from './tools/evidence.mjs'
import {queue,guard} from './tools/queue.mjs'
import {git,inspect,reserve} from './tools/claims.mjs'

const [cmd,arg]=process.argv.slice(2)
const json=value=>console.log(JSON.stringify(value,null,2))
const registry=loadRegistry()
const {items,errors}=await assess(registry)
const outputs={
  'docs/requirements.csv':serialize(items),
  'docs/progress.md':render(items),
  'docs/verification.json':JSON.stringify(items.map(({id,digest,checks})=>({id,digest,checks})),null,2)+'\n'
}
if(errors.length){
  console.error(errors.join('\n'))
  process.exitCode=1
}
function revision(){
  return {revision:git('rev-parse','HEAD'),dirty:!!git('status','--porcelain')}
}
function check(){
  for(const [path,body] of Object.entries(outputs))checkOutput(path,body)
}
switch(cmd){
  case 'build':
  case 'finish':{
    const item=items.find(r=>r.id===arg)
    if(cmd==='finish')assert(item,'Unknown requirement '+arg)
    if(errors.length)break
    for(const [path,body] of Object.entries(outputs))writeFileSync(path,body)
    check()
    if(cmd==='finish'){
      const pending=item.criteria.filter((c,i)=>!item.checks[i].passed)
      const state=revision()
      console.log('## '+item.id+' · '+item.title+' · '+item.status)
      console.log('Tested checkout '+state.revision+(state.dirty?' plus working changes. Recheck after commit.':'.'))
      console.log('Full Node suite and generated file comparison passed. Input digest '+item.digest)
      for(const c of pending)console.log('- Outstanding — '+(c.procedure||c.expected))
      if(item.decision)console.log('- Decision — '+item.decision)
      console.log('Reproduce with node project.mjs verify '+item.id)
      if(item.status!=='tested')process.exitCode=1
    }
    break
  }
  case 'check':
    check()
    if(arg){
      assert(/^[0-9a-f]{40}$/.test(arg),'Expected base commit SHA')
      if(git('ls-tree','--name-only',arg,'docs/requirements.json')){
        guard(JSON.parse(git('show',arg+':docs/requirements.json')),registry)
      }else{
        // A migration PR must account for every row added on main since it branched.
        const prior=git('show',arg+':docs/requirements.csv')
        const imported=serialize(items.map(r=>({...r,status:r.imported}))).trim()
        assert.equal(imported,prior,'Reconcile CSV changes before migration')
      }
    }
    break
  case 'status':
    json({version:1,...revision(),counts:summary(items),items,errors})
    break
  case 'next':
  case 'claim':{
    const {claimed,...state}=inspect(process.argv.includes('--offline'))
    const plan=queue(items,claimed)
    if(cmd==='claim'){
      assert(!errors.length||plan.selected?.reason==='Regression','Resolve baseline failures before reserving new work')
      reserve(plan,arg,state)
    }else if(process.argv.includes('--json'))json({...state,...plan,errors})
    else{
      console.log(state.mode+' · '+state.revision+(state.dirty?' (dirty)':''))
      if(state.warning)console.log(state.warning)
      console.log(plan.selected?'Next · '+plan.selected.id+' · '+plan.selected.title:'No eligible must')
      for(const [name,list] of [['Ready',plan.ready],['Human',plan.human],['Blocked',plan.blocked]]){
        for(const entry of list)console.log(name,entry.id,entry.reason)
      }
    }
    break
  }
  case 'verify':{
    const item=items.find(r=>r.id===arg)
    assert(item,'Unknown requirement '+arg)
    json({...revision(),item,errors})
    if(item.status!=='tested')process.exitCode=1
    break
  }
  case 'release':{
    check()
    const outstanding=items.filter(i=>i.priority==='must'&&i.status!=='tested').map(i=>i.id)
    json({...revision(),outstanding,errors})
    if(outstanding.length)process.exitCode=1
    break
  }
  default:throw Error('Use build, check [base SHA], status, next [--offline] [--json], claim ID, verify ID, finish ID or release')
}
