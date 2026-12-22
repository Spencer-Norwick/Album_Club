import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {squareJpeg} from './worker.mjs'

const columns={
 picks:['week','title','artist','link','note','owner','updated'],
 reviews:['week','member','reaction','track','updated'],
 assignments:['week','member'],
 themes:['month','theme']
}

function coverBytes(url){
 const prefix='data:image/jpeg;base64,'
 if(typeof url!=='string'||!url.startsWith(prefix))throw Error('Missing JPEG cover')
 const encoded=url.slice(prefix.length)
 const bytes=Buffer.from(encoded,'base64')
 if(!squareJpeg(bytes)||bytes.toString('base64')!==encoded)throw Error('Invalid JPEG cover')
 return bytes
}

export function restore(db,snapshot){
 if(snapshot?.version!==2)throw Error('Expected snapshot version 2')
 const {members,covers,artwork}=snapshot
 if(!Array.isArray(members)||members.length!==3||!members.every(name=>typeof name==='string'))
  throw Error('Expected three members in original roster order')
 if(!Array.isArray(covers)||!artwork||typeof artwork!=='object'||Array.isArray(artwork)||
    Object.keys(artwork).length!==covers.length)throw Error('Incomplete cover index')
 const validWeek=w=>Number.isInteger(w)&&w>=1&&w<=52
 db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE')
 try{
  db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'))
  for(const table of [...Object.keys(columns),'covers']){
   if(db.prepare('SELECT 1 FROM '+table+' LIMIT 1').get())throw Error('Target club tables must be empty')
  }
  for(const [table,fields] of Object.entries(columns)){
   if(!Array.isArray(snapshot[table]))throw Error('Missing '+table)
   const insert=db.prepare(`INSERT INTO ${table} (${fields.join(',')}) VALUES (${fields.map(()=>'?').join(',')})`)
   for(const row of snapshot[table]){
    for(const field of fields){
     const value=row?.[field]
     const valid=field==='week'?validWeek(value):
      field==='owner'||field==='member'?Number.isInteger(value)&&value>=0&&value<members.length:
      typeof value==='string'
     if(!valid)throw Error('Invalid '+table+'.'+field)
    }
    insert.run(...fields.map(field=>row[field]))
   }
  }
  const insertCover=db.prepare('INSERT INTO covers (week,jpeg) VALUES (?,?)')
  for(const week of covers){
   if(!validWeek(week))throw Error('Invalid cover week')
   insertCover.run(week,coverBytes(artwork[week]))
  }
  db.exec('COMMIT')
 }catch(error){
  db.exec('ROLLBACK')
  throw error
 }
}

if(import.meta.main){
 const [input,target]=process.argv.slice(2)
 if(!input||!target)throw Error('Usage: node restore.mjs snapshot.json restored.sqlite')
 const snapshot=JSON.parse(readFileSync(input,'utf8'))
 const db=new DatabaseSync(target)
 try{
  restore(db,snapshot)
  console.log('Restored '+snapshot.picks.length+' picks, '+snapshot.reviews.length+' reviews and '+snapshot.covers.length+' covers.')
 }finally{db.close()}
}
