// Old rosters contain bare IDs. Never reuse or reorder a campaign slot.
export function rosterFor({roster,weeks}){
 return JSON.parse(roster).map(entry=>typeof entry==='object'?entry:
  {id:entry,periods:[[1,weeks]],history:'joined',active:true})
}
export const joined=(entry,w)=>entry.periods.some(([first,last])=>first<=w&&w<=last)
export const readable=(entry,w)=>entry.history!=='revoke'&&(entry.history==='all'?w<=entry.periods.at(-1)[1]:joined(entry,w))

export async function changeMembership(db,campaign,roster,input,directory){
 const {listener,week,action,history}=input??{}
 if(!Number.isInteger(week)||week<1||week>campaign.weeks)return 'Choose a week in this club'
 if(!['joined','all','revoke'].includes(history)||!['add','remove','access'].includes(action))return 'Choose an access option'
 if(listener===0||!directory.some(m=>m.id===listener))return 'Choose a listener other than the owner'
 let entry=roster.find(m=>m.id===listener)
 if(action==='add'){
  if(history==='revoke'||entry?.active)return 'Choose a listener outside the current lineup'
  if(!entry){
   entry={id:listener,periods:[]}
   roster.push(entry)
  }
  if(week<=entry.periods.at(-1)?.[1])return 'Choose a week after the previous membership'
  entry.periods.push([week,campaign.weeks])
  entry.active=true
 }else if(action==='remove'){
  if(!entry?.active||week<entry.periods.at(-1)[0])return 'Choose a last week within this membership'
  entry.periods.at(-1)[1]=week
  entry.active=false
 }else if(!entry||entry.active&&history==='revoke')return 'Remove the listener before revoking access'
 entry.history=history
 const result=await db.prepare('UPDATE campaigns SET roster=? WHERE id=? AND roster=?')
  .bind(JSON.stringify(roster),campaign.id,campaign.roster).run()
 if(!result.meta.changes)return 'Membership changed. Refresh and try again.'
}
