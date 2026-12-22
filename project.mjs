import {queue,checkChanges} from './tools/workflow.mjs'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {parse,summary,render,checkOutput} from './tools/map.mjs'
import {execFileSync} from 'node:child_process'

const items=parse(readFileSync('docs/requirements.csv','utf8'))
const path='docs/progress.md'
const map=render(items)
const state=readFileSync('docs/PROJECT_STATE.md','utf8')
const line=state.match(/^Blocked IDs: (.+)$/m)
assert(line,'List Blocked IDs in PROJECT_STATE.md or use none')
const blocked=new Set(line[1]==='none'?[]:line[1].trim().split(/\s+/))
for(const id of blocked) assert(items.some(r=>r.id===id&&r.status!=='tested'),'Invalid blocked ID '+id)
const {ready,pending}=queue(items,blocked)
switch(process.argv[2]){
  case 'next':
    for(const [i,r] of ready.entries()) console.log(i?'Then':'Next',r.id,r.priority,r.status,r.shall,'—',r.verification)
    if(!ready.length) console.log('No actionable work. Review blockers with the owner.')
    for(const r of pending) console.log('Blocked',r.id,r.verification)
    break
  case 'changes': {
    const base=process.argv[3]||'origin/main'
    assert(/^[a-f0-9]{40}$|^origin\/main$/.test(base))
    const files=filter=>execFileSync('git',['diff','--no-renames','--diff-filter='+filter,'--name-only','-z',base],{encoding:'utf8'})
    checkChanges(files('ACMT').split('\0'),files('D').split('\0'))
    break
  }
  case 'build': writeFileSync(path,map);break
  case 'check': checkOutput(path,map);break
  case 'status': console.log(JSON.stringify({revision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),counts:summary(items),items},null,2));break
  default: throw Error('Use next, changes, build, check or status --json')
}
