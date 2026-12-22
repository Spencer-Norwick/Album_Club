import {readFileSync,writeFileSync} from 'node:fs'
import {parse,summary,render,checkOutput} from './tools/map.mjs'
import {execFileSync} from 'node:child_process'

const items=parse(readFileSync('docs/requirements.csv','utf8'))
const path='docs/progress.md'
const map=render(items)
switch(process.argv[2]){
  case 'build': writeFileSync(path,map);break
  case 'check': checkOutput(path,map);break
  case 'status': console.log(JSON.stringify({revision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),counts:summary(items),items},null,2));break
  default: throw Error('Use build, check or status --json')
}
