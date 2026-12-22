import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {claim,reservations} from './queue.mjs'

const repo='Spencer-Norwick/Album_Club'
function exec(cmd,args){
  return execFileSync(cmd,args,{encoding:'utf8',timeout:15000,stdio:['ignore','pipe','pipe'],
    env:{...process.env,GIT_TERMINAL_PROMPT:'0',GH_PROMPT_DISABLED:'1'}}).trim()
}
export const git=(...args)=>exec('git',args)
const gh=(...args)=>exec('gh',args)
export function inspect(offline=false){
  const revision=git('rev-parse','HEAD')
  const dirty=!!git('status','--porcelain')
  const cached=git('for-each-ref','--format=%(refname:short)','refs/remotes/origin','refs/heads').split('\n')
  if(!offline)try{
    assert.equal(git('remote','get-url','origin'),'https://github.com/'+repo+'.git')
    const refs=git('ls-remote','--heads','origin').split('\n').map(line=>line.split('\t'))
    const main=refs.find(([,name])=>name==='refs/heads/main')?.[0]
    assert(main,'Missing remote main')
    const prs=JSON.parse(gh('pr','list','--repo',repo,'--state','open','--limit','100','--json','title,headRefName'))
    assert(prs.length<100,'Incomplete PR list')
    const claimed=reservations(refs.map(([,name])=>name),prs.flatMap(p=>[p.title,p.headRefName]))
    return {revision,dirty,main,claimed,mode:revision===main?'live':'branch preview'}
  }catch{
    // The fallback is advisory only. Never claim from a stale or partial view.
  }
  return {revision,dirty,claimed:reservations(cached,[]),mode:'offline preview',warning:'Remote branches and PRs unconfirmed. No reservation available.'}
}

export function reserve(plan,id,state){
  assert(state.mode==='live'&&!state.dirty,'Claim needs clean, current origin/main, git connectivity and authenticated gh')
  const branch=claim(plan,id,name=>{
    // GitHub create-ref is exclusive even when two contributors start at the same SHA.
    try{
      gh('api','--method','POST','repos/'+repo+'/git/refs','-f','ref=refs/heads/'+name,'-f','sha='+state.revision)
    }catch{
      throw Error('Could not confirm exclusive creation of '+name+'. Stop, inspect origin and reconcile before retrying.')
    }
  })
  console.log('Reserved '+branch+' at '+state.revision)
  console.log('git worktree add -b '+branch+' ../album-'+id+' '+state.revision)
}
