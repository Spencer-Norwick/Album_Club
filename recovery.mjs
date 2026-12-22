import {digest,newKey} from './cabinet.mjs'

const masterFormat=/^master-(?:[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}){2}$/
const valid=value=>typeof value==='string'&&masterFormat.test(value)

export async function masterReady(db){
 return !!await db.prepare('SELECT id FROM owner_recovery WHERE id=?').bind(1).first()
}

export async function setMaster(db,input){
 if(!valid(input?.master))return 'invalid'
 const hash=await digest(input.master)
 // Initial enrollment cannot overwrite an existing master, even from a stale tab.
 const result=input.previous===undefined?
  await db.prepare('INSERT OR IGNORE INTO owner_recovery(id,master_digest) VALUES(1,?)').bind(hash).run():
  valid(input.previous)&&await db.prepare('UPDATE owner_recovery SET master_digest=? WHERE id=1 AND master_digest=?')
   .bind(hash,await digest(input.previous)).run()
 return result&&result.meta.changes?'saved':'conflict'
}

export async function recoverOwner(db,input){
 if(!valid(input?.master))return null
 const hash=await digest(input.master)
 const active=await db.prepare('SELECT everyday_digest FROM owner_recovery WHERE id=1 AND master_digest=?').bind(hash).first()
 if(!active)return null
 const key='owner-'+newKey()
 const result=await db.prepare('UPDATE owner_recovery SET everyday_digest=? WHERE id=1 AND master_digest=? AND everyday_digest IS ?')
  .bind(await digest(key),hash,active.everyday_digest).run()
 return result.meta.changes?key:null
}
