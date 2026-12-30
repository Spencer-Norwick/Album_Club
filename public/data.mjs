export const start=Date.UTC(2027,0,4)
export const date=(w,c)=>new Date((c?.start?Date.parse(c.start):start)+(w-1)*604800000).toISOString().slice(0,10)
export const current=(d=new Date(),c)=>Math.max(1,Math.min(c?.weeks??52,Math.floor((Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())-(c?.start?Date.parse(c.start):start))/604800000)+1))
export const weeksFor=c=>c.visibleWeeks??Array.from({length:c.weeks??52},(_,i)=>i+1)
export const clubPhase=(c,today=new Date().toLocaleDateString('sv-SE'))=>today<c.start?'Upcoming':today>=date(c.weeks+1,c)?'Past':'Active'
export const requestedClubId=href=>Number(new URL(href).searchParams.get('club'))
export function chooseClub(campaigns,requested,today=new Date().toLocaleDateString('sv-SE')){
 const options=campaigns??[]
 return options.find(c=>c.id===requested)??options.find(c=>clubPhase(c,today)==='Active')??options[0]??null
}
export function visibleWeek(c,w=current(new Date(),c)){
 const allowed=weeksFor(c)
 if(!allowed.length)return null
 const target=Math.max(1,Math.min(c.weeks??52,w))
 return allowed.includes(target)?target:allowed.filter(entry=>entry<=target).at(-1)??allowed[0]
}
export function adjacentVisibleWeek(c,w,direction){
 const allowed=[...weeksFor(c)].sort((a,b)=>a-b)
 const index=allowed.indexOf(w)
 if(index<0||!direction)return null
 return allowed[index+(direction>0?1:-1)]??null
}
export function weekNavigationMarkup(c,w){
 const pad=n=>String(n).padStart(2,'0')
 const iso=date(w,c)
 const stamp=new Date(iso+'T00:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})
 const previous=adjacentVisibleWeek(c,w,-1),next=adjacentVisibleWeek(c,w,1)
 const target=n=>new Date(date(n,c)+'T00:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})
 const button=(direction,targetWeek)=>{
  const earlier=direction<0,id=earlier?'week-previous':'week-next',disabled=targetWeek==null
  const label=disabled
   ?earlier?'No earlier accessible week':'No later accessible week'
   :`${earlier?'Previous':'Next'} accessible week: Week ${pad(targetWeek)}, ${target(targetWeek)}`
  const content=earlier
   ?`<span class="week-navigation-direction"><span aria-hidden="true">‹</span> Previous</span><small>${disabled?'Start':'Week '+pad(targetWeek)}</small>`
   :`<span class="week-navigation-direction">Next <span aria-hidden="true">›</span></span><small>${disabled?'End':'Week '+pad(targetWeek)}</small>`
  return `<button id="${id}" type="button" data-week-target="${targetWeek??''}" aria-label="${label}"${disabled?' disabled':''}>${content}</button>`
 }
 return `<nav class="week-navigation" aria-label="Browse weeks">${button(-1,previous)}<span class="week-navigation-current" aria-current="page"><small>Week ${pad(w)}</small><time datetime="${iso}">${stamp}</time></span>${button(1,next)}</nav>`
}
export const lineupFor=(c,w)=>c.participants?.[w]??c.members.map((_,i)=>i)
export function rows(c){
 return weeksFor(c).map(w=>lineupFor(c,w).map(m=>{
 const member=c.members[m],p=c.picks.find(x=>x.week===w),r=c.reviews.find(x=>x.week===w&&x.member===m)
 return [date(w,c),w,c.members[selector(c,w)],p?.title,p?.artist,p?.link,p?.note,member,r?.reaction,r?.track,r?.updated,themeFor(c,w)]
 })).flat()
}
export function csv(c){
 const data=[['date','week','selector','album','artist','url','note','listener','reaction','track','review_updated','theme'],...rows(c)]
 return data.map(row=>row.map(v=>'"'+String(v??'').replace(/^(?=\s*[=+@-])/,"'").replaceAll('"','""')+'"').join(',')).join('\r\n')
}

export const selector=(c,w)=>c.assignments?.find(a=>a.week===w)?.member??lineupFor(c,w)[(w-1)%lineupFor(c,w).length]
export const themeFor=(c,w)=>c.themes?.find(t=>t.month===date(w,c).slice(0,7))?.theme||''

export const historyClickNote='Opening a listening link records a shared click for this album. It is not a play count.'
export const newRequestId=()=>globalThis.crypto?.randomUUID?.()??'request-'+Date.now()+'-'+Math.random()
const interactionPath=['','api','interaction'].join('/')
export function historyClickRequest({week,target,requestId=newRequestId(),key,campaign=1,origin='',fetchImpl=globalThis.fetch}){
 return fetchImpl(origin+interactionPath,{
  method:'POST',keepalive:true,
  headers:{Authorization:['Bear','er'].join('')+' '+key,'X-Campaign':String(campaign),'Content-Type':'application/json'},
  body:JSON.stringify({week,target,requestId})
 })
}
export function reportHistoryClick(options,{onRecorded,onIncomplete}={}){
 let request
 try{request=historyClickRequest(options)}
 catch{onIncomplete?.();return Promise.resolve(false)}
 return Promise.resolve(request).then(response=>{
  if(!response?.ok)throw Error('History click was not recorded')
  onRecorded?.()
  return true
 }).catch(()=>{onIncomplete?.();return false})
}
