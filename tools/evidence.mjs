import {readFileSync,existsSync,statSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {relative} from 'node:path'
import {run} from 'node:test'
import assert from 'node:assert/strict'
import {capabilities} from './map.mjs'

const read=file=>JSON.parse(readFileSync(file,'utf8'))
const nonempty=s=>typeof s==='string'&&s.trim().length>0
const validPath=p=>nonempty(p)&&/^[\w./-]+$/.test(p)&&!p.startsWith('/')&&!p.includes('..')&&existsSync(p)&&statSync(p).isFile()
export function validate(data){
  assert(data.version===1&&Array.isArray(data.items)&&data.items.length,'Invalid registry')
  const index=new Map()
  for(const r of data.items){
    const {id,criteria}=r
    assert(/^[A-Z]+-\d+$/.test(id)&&!index.has(id),'Invalid or duplicate ID '+id)
    index.set(id,r)
    assert(!('status' in r)&&[r.shall,r.verification,r.title,r.component,r.release].every(nonempty),id)
    assert(['must','should','could'].includes(r.priority)&&capabilities.includes(r.capability),id)
    assert(['approved','idea','deferred'].includes(r.scope)&&Number.isInteger(r.order),id)
    assert(typeof r.implemented==='boolean'&&Array.isArray(r.paths)&&r.paths.every(validPath),id+' invalid paths')
    assert(!r.implemented||r.paths.length,id+' missing implementation link')
    assert(Array.isArray(r.depends)&&(!('decision' in r)||nonempty(r.decision)),id)
    assert(Array.isArray(criteria)&&(criteria.length||r.scope!=='approved'),id+' missing criteria')
    const keys=new Set()
    for(const c of criteria){
      assert(nonempty(c.key)&&/^[a-z][a-z0-9-]*$/.test(c.key)&&!keys.has(c.key)&&nonempty(c.expected),id+' invalid criterion')
      keys.add(c.key)
      assert(['automated','manual','both'].includes(c.method),id)
      if(c.method!=='automated') assert(nonempty(c.procedure),id+' missing procedure')
      if('test' in c) assert(c.method!=='manual'&&Array.isArray(c.test)&&c.test.length===2&&validPath(c.test[0])&&
        /^tests\/.+\.test\.mjs$/.test(c.test[0])&&nonempty(c.test[1]),id+' invalid test')
    }
  }
  const done=new Set()
  function visit(id,path=[]){
    if(done.has(id))return
    assert(index.has(id)&&!path.includes(id),'Invalid dependency '+[...path,id].join(' -> '))
    for(const dep of index.get(id).depends) visit(dep,[...path,id])
    done.add(id)
  }
  for(const id of index.keys())visit(id)
  return data
}
export const loadRegistry=()=>validate(read('docs/requirements.json'))

// Bind only uniquely named top-level tests. Ignore suite summaries and nested passes.
export async function collect(events){
  const results=new Map(),errors=[]
  for await(const {type,data:d} of events){
    if(type!=='test:pass'&&type!=='test:fail')continue
    if(type==='test:fail'&&!d.todo) errors.push(d.name+' — '+(d.details?.error?.message||'failed'))
    if(d.nesting||!d.file||d.details?.type!=='test')continue
    const key=JSON.stringify([relative(process.cwd(),d.file),d.name])
    const outcome=d.skip?'skipped':d.todo?'todo':type==='test:pass'?'pass':'fail'
    results.set(key,results.has(key)?'ambiguous':outcome)
  }
  return {results,errors}
}
export function evidenceDigest(item,inputs=[]){
  const hash=createHash('sha256').update(JSON.stringify([item,inputs]))
  const files=new Set([...item.paths,...item.criteria.flatMap(c=>c.test?[c.test[0]]:[])])
  for(const path of [...files].sort()) hash.update(JSON.stringify([path,createHash('sha256').update(readFileSync(path)).digest('hex')]))
  return hash.digest('hex')
}
function lookup(id,key){
  const file='docs/evidence/'+id+'-'+key+'.json'
  return existsSync(file)?read(file):null
}
function manualResult(record,id,c,digest){
  if(!record)return 'missing'
  assert(record.id===id&&record.key===c.key&&/^[a-f0-9]{40}$/.test(record.revision)&&
    /^\d{4}-\d\d-\d\d$/.test(record.date)&&[record.environment,record.reference,record.procedure].every(nonempty)&&
    ['pass','fail'].includes(record.outcome),id+' invalid evidence for '+c.key)
  return record.digest===digest&&record.procedure===c.procedure?record.outcome:'stale'
}
export function evaluate(item,run,readRecord=lookup,inputs=[]){
  const digest=evidenceDigest(item,inputs)
  const checks=item.criteria.map(c=>{
    const check={key:c.key}
    if(c.method!=='manual') check.automated=c.test?(run.results.get(JSON.stringify(c.test))||'missing'):'unbound'
    if(c.method!=='automated') check.manual=manualResult(readRecord(item.id,c.key),item.id,c,digest)
    check.passed=[check.automated,check.manual].every(v=>v===undefined||v==='pass')
    return check
  })
  const verified=item.implemented&&!item.decision&&checks.length&&checks.every(c=>c.passed)
  return {...item,digest,checks,status:verified?'tested':item.implemented?'review':'open'}
}
export async function assess(registry=loadRegistry()){
  const report=await collect(run())
  const index=new Map()
  const assessItem=r=>{
    if(!index.has(r.id)){
      const inputs=r.depends.map(id=>assessItem(registry.items.find(x=>x.id===id)).digest)
      index.set(r.id,evaluate(r,report,lookup,inputs))
    }
    return index.get(r.id)
  }
  const items=registry.items.map(assessItem)
  for(const r of items) for(const c of r.checks){
    if(c.automated&& !['pass','unbound'].includes(c.automated)) report.errors.push(r.id+'/'+c.key+' '+c.automated)
  }
  return {items,errors:report.errors}
}
