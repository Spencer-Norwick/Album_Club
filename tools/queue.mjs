import assert from 'node:assert/strict'

export function reservations(branches,titles){
  const ids=new Set()
  for(const text of [...branches,...titles]){
    for(const id of text.toUpperCase().match(/\b[A-Z]+-\d+\b/g)||[])ids.add(id)
  }
  return ids
}

const regression=r=>r.checks.some(c=>['fail','missing','skipped','todo','ambiguous'].includes(c.automated))
const compare=(a,b)=>Number(regression(b))-Number(regression(a))||a.order-b.order||a.id.localeCompare(b.id,'en')
export function queue(items,claimed=new Set()){
  const ready=[],human=[],blocked=[],excluded=[]
  const index=new Map(items.map(r=>[r.id,r]))
  function pending(item){
    return item.depends.filter(id=>index.get(id).status!=='tested').map(id=>{
      const chain=pending(index.get(id))
      return chain.length?id+' → '+chain.join(', '):id
    })
  }
  for(const r of [...items].sort(compare)){
    const {id,title,depends,paths}=r
    const outstanding=r.criteria.filter(c=>!r.checks.find(x=>x.key===c.key)?.passed)
    const entry={id,title,depends,paths,outstanding}
    const exclude=(reason,list)=>{
      excluded.push({id,reason})
      if(list)list.push({...entry,reason})
    }
    if(r.status==='tested')exclude('Verified in this checkout')
    else if(r.scope!=='approved'||r.priority!=='must')exclude('Outside approved musts')
    else if(claimed.has(id))exclude('Already claimed or under review on a branch')
    else if(r.decision)exclude(r.decision,human)
    else if(pending(r).length)exclude('Waiting for '+pending(r).join(', '),blocked)
    else if(!r.checks.some(c=>c.automated&&c.automated!=='pass')&&r.checks.some(c=>c.manual&&c.manual!=='pass')){
      exclude('Manual verification required',human)
    }else ready.push({...entry,reason:regression(r)?'Regression':'Approved must in release order',verify:'node project.mjs verify '+id})
  }
  return {version:1,selected:ready[0]||null,ready,human,blocked,excluded}
}

export function claim(plan,id,create){
  assert(plan.selected&&plan.selected.id===id,'Task unavailable. Refresh next before claiming.')
  const branch='work/'+id
  create(branch)
  return branch
}

export function guard(before,after){
  for(const r of before.items.filter(r=>r.scope==='approved')){
    const candidate=after.items.find(x=>x.id===r.id)
    assert(candidate&&candidate.scope==='approved'&&candidate.priority===r.priority,r.id+' removed or demoted')
    for(const c of r.criteria){
      const d=candidate.criteria.find(x=>x.key===c.key)
      assert(d&&(!c.test||d.test)&&(d.method===c.method||d.method==='both'),r.id+' removed or weakened '+c.key)
      if(JSON.stringify(c)!==JSON.stringify(d))console.error('Review changed criterion',r.id,c.key)
    }
  }
}
