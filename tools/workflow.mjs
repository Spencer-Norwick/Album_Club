import assert from 'node:assert/strict'

const priorities=['must','should','could']
export function queue(items,blocked=new Set()){
  const ready=[],pending=[]
  for(const item of items){
    assert(priorities.includes(item.priority),'Invalid priority for '+item.id)
    assert(['open','review','tested'].includes(item.status),'Invalid status for '+item.id)
    if(item.status==='tested') continue
    if(blocked.has(item.id)) pending.push(item)
    else ready.push(item)
  }
  ready.sort((a,b)=>priorities.indexOf(a.priority)-priorities.indexOf(b.priority)
    || Number(a.status==='review')-Number(b.status==='review'))
  return {ready,pending}
}

export function checkChanges(files,deleted=[]){
  assert(files.includes('docs/PROJECT_STATE.md'),'Update docs/PROJECT_STATE.md with results and next action')
  if([...files,...deleted].some(f=>!f.startsWith('tests/') && /\.(m?js|sql)$/.test(f))){
    assert(files.some(f=>/^tests\/.+\.test\.mjs$/.test(f)),'Include a regression or acceptance test')
  }
}
