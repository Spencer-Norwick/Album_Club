import {writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {summary,render,serialize,checkOutput} from './tools/map.mjs'
import {assess} from './tools/evidence.mjs'

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
const cmd=process.argv[2]
const {items,errors}=await assess()
const outputs={
  'docs/requirements.csv':serialize(items),
  'docs/progress.md':render(items),
  'docs/verification.json':JSON.stringify(items.map(({id,digest,checks})=>({id,digest,checks})),null,2)+'\n'
}
if(errors.length){
  console.error(errors.join('\n'))
  process.exitCode=1
}
switch(cmd){
  case 'build':
    if(!errors.length)for(const [path,body] of Object.entries(outputs))writeFileSync(path,body)
    break
  case 'check':
    for(const [path,body] of Object.entries(outputs))checkOutput(path,body)
    break
  case 'status':
    console.log(JSON.stringify({revision:git('rev-parse','HEAD'),dirty:!!git('status','--porcelain'),counts:summary(items),items,errors},null,2))
    break
  default:throw Error('Use build, check or status --json')
}
