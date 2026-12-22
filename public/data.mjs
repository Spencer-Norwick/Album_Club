export const start=Date.UTC(2027,0,4)
export const date=w=>new Date(start+(w-1)*604800000).toISOString().slice(0,10)
export const current=(d=new Date())=>Math.max(1,Math.min(52,Math.floor((Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())-start)/604800000)+1))
export function rows(c){
 return Array.from({length:52},(_,i)=>c.members.map((member,m)=>{
 const w=i+1,p=c.picks.find(x=>x.week===w),r=c.reviews.find(x=>x.week===w&&x.member===m)
 return [date(w),w,c.members[selector(c,w)],p?.title,p?.artist,p?.link,p?.note,member,r?.reaction,r?.track,r?.updated,themeFor(c,w)]
 })).flat()
}
export function csv(c){
 const data=[['date','week','selector','album','artist','url','note','listener','reaction','track','review_updated','theme'],...rows(c)]
 return data.map(row=>row.map(v=>'"'+String(v??'').replace(/^(?=\s*[=+@-])/,"'").replaceAll('"','""')+'"').join(',')).join('\r\n')
}

export const selector=(c,w)=>c.assignments?.find(a=>a.week===w)?.member??(w-1)%c.members.length
export const themeFor=(c,w)=>c.themes?.find(t=>t.month===date(w).slice(0,7))?.theme||''
