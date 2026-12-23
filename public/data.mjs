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
