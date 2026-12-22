import {rosterFor} from './membership.mjs'

export const newKey=()=>crypto.randomUUID()+crypto.randomUUID()
export const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('')

export async function authenticate(db,original,token){
 if(!token)return null
 const configured=original.find(m=>m.key===token)
 const hash=await digest(token)
 if(configured?.id===0||token.startsWith('owner-')){
  const state=await db.prepare('SELECT everyday_digest FROM owner_recovery WHERE id=?').bind(1).first()
  if(state?.everyday_digest===hash)return {id:0}
  if(configured?.id===0)return state?.everyday_digest?null:configured
 }
 // A suspended or retired original key must never bypass a replacement.
 const person=configured??await db.prepare('SELECT id FROM listeners WHERE digest=?').bind(hash).first()
 if(person){
  const state=await db.prepare('SELECT status,replacement FROM key_state WHERE person=?').bind(String(person.id)).first()
  return !state||(state.status==='active'&&!state.replacement)?person:null
 }
 const row=await db.prepare("SELECT person FROM key_state WHERE replacement=? AND status='active'").bind(hash).first()
 if(!row)return null
 return {id:['1','2'].includes(row.person)?Number(row.person):row.person}
}

async function states(db,directory){
 const saved=(await db.prepare('SELECT person,status,version FROM key_state').all()).results
 const disabled=(await db.prepare("SELECT id FROM listeners WHERE digest LIKE 'disabled-%'").all()).results
 const byId=new Map(saved.map(s=>[s.person,s]))
 return directory.map(({id,name})=>{
  const record=byId.get(String(id))
  const status=record?.status??(disabled.some(m=>m.id===id)?'revoked':'active')
  return {id,name,status,version:record?.version??0}
 })
}

export async function cabinet(db,directory){
 const campaigns=(await db.prepare('SELECT * FROM campaigns ORDER BY start DESC,id DESC').all()).results
 const groups=campaigns.map(c=>({...c,entries:rosterFor(c)}))
 return (await states(db,directory)).map(listener=>{
  const clubs=[]
  for(const {id,name,entries} of groups){
   const member=entries.find(m=>m.id===listener.id)
   if(member&&member.history!=='revoke')clubs.push({id,name,readOnly:!member.active})
  }
  return {...listener,clubs}
 })
}

export async function changeKey(db,directory,input){
 const {id,version,action}=input??{}
 const person=(await states(db,directory)).find(m=>m.id===id)
 if(!person||id===0)return null
 const allowed={active:['suspend','reissue','revoke'],suspended:['resume','reissue','revoke'],revoked:['reissue']}
 if(person.version!==version||!allowed[person.status].includes(action))return null
 const status={suspend:'suspended',resume:'active',revoke:'revoked',reissue:'active'}[action]
 const key=action==='reissue'?newKey():undefined
 const hash=key?await digest(key):null
 // Compare versions at write time so a stale cabinet cannot retire a newer key.
 const result=version===0?
  await db.prepare('INSERT OR IGNORE INTO key_state VALUES(?,?,?,1)').bind(String(id),status,hash).run():
  await db.prepare(`UPDATE key_state SET status=?,version=version+1,
   replacement=CASE WHEN ? IN ('reissue','revoke') THEN ? ELSE replacement END
   WHERE person=? AND version=?`).bind(status,action,hash,String(id),version).run()
 return result.meta.changes?{status,key,version:version+1}:null
}
