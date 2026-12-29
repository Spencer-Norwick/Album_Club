import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {squareJpeg} from './worker.mjs'
import {normalizeStreamingUrl} from './album-catalog.mjs'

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
 const {members,covers,artwork,media=[],tools=[],releaseDetails=[],id=1,weeks=52,start='2027-01-04',name='Album Club 2027'}=snapshot
 if(!Number.isSafeInteger(id)||id<1||typeof name!=='string'||typeof start!=='string'||new Date(start).getUTCDay()!==1||
    new Date(start).toISOString().slice(0,10)!==start||!Number.isInteger(weeks)||weeks<1||weeks>52||
    (id===1&&(weeks!==52||start!=='2027-01-04')))throw Error('Invalid campaign')
 if(!Array.isArray(members)||(id===1?members.length<3:members.length<2)||!members.every(name=>typeof name==='string'))
  throw Error('Expected members in original roster order')
 if(!Array.isArray(covers)||!artwork||typeof artwork!=='object'||Array.isArray(artwork)||
    Object.keys(artwork).length!==covers.length)throw Error('Incomplete cover index')
 if(!Array.isArray(tools)||tools.some(tool=>tool!=='wrapped')||new Set(tools).size!==tools.length)
  throw Error('Invalid campaign tools')
 const validWeek=w=>Number.isInteger(w)&&w>=1&&w<=weeks
 if(!Array.isArray(media))throw Error('Invalid media references')
 const mediaIds=new Set()
 for(const ref of media){
  const refId=typeof ref?.id==='string'?ref.id.toLowerCase():''
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(refId)||mediaIds.has(refId)||
     !validWeek(ref?.week)||typeof ref?.caption!=='string'||!ref.caption.trim()||ref.caption.length>500||
     typeof ref?.credit!=='string'||!ref.credit.trim()||ref.credit.length>180)throw Error('Invalid media reference')
  mediaIds.add(refId)
 }
 const {policies}=snapshot
 if(!Array.isArray(releaseDetails))throw Error('Invalid release details')
 const detailWeeks=new Set(),uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
 const storedPicks=new Set(Array.isArray(snapshot.picks)?snapshot.picks.map(row=>row?.week):[])
 for(const detail of releaseDetails){
  if(!detail||!validWeek(detail.week)||detailWeeks.has(detail.week)||!storedPicks.has(detail.week)||
     typeof detail.releaseId!=='string'||(detail.releaseId&&!uuid.test(detail.releaseId))||
     !['ready','unavailable','manual'].includes(detail.status)||!Array.isArray(detail.tracks)||
     typeof detail.updated!=='string'||!detail.updated.trim())throw Error('Invalid release details')
  detailWeeks.add(detail.week)
  for(const track of detail.tracks){
   if(!track||!Number.isInteger(track.discNumber)||track.discNumber<1||!Number.isInteger(track.position)||track.position<1||
      typeof track.number!=='string'||!track.number.trim()||typeof track.title!=='string'||!track.title.trim()||
      typeof track.recordingId!=='string'||(track.recordingId&&!uuid.test(track.recordingId))||
      (track.lengthMs!==null&&(!Number.isInteger(track.lengthMs)||track.lengthMs<0)))throw Error('Invalid release details')
  }
  if(!detail.streaming||typeof detail.streaming!=='object'||Array.isArray(detail.streaming))throw Error('Invalid release details')
  for(const [provider,key] of [['spotify','spotify'],['appleMusic','appleMusic']]){
   const link=detail.streaming[key]
   if(!link||typeof link!=='object'||typeof link.url!=='string'||!['','manual','musicbrainz'].includes(link.source)||
      Boolean(link.url)!==Boolean(link.source))throw Error('Invalid release details')
   if(link.url){
    try{if(normalizeStreamingUrl(link.url,provider)!==link.url)throw Error('Invalid release details')}
    catch{throw Error('Invalid release details')}
   }
  }
 }
 if(snapshot.visibleWeeks&&!policies)throw Error('Use an owner export to restore membership')
 if(policies){
  if(!Array.isArray(policies)||policies.length!==members.length)throw Error('Invalid membership')
  for(const policy of policies){
   if(!Array.isArray(policy?.periods)||!policy.periods.length||typeof policy.active!=='boolean'||
      !['all','joined','revoke'].includes(policy.history))throw Error('Invalid membership')
   let end=0
   for(const period of policy.periods){
    if(!Array.isArray(period)||period.length!==2||!period.every(validWeek)||period[0]<=end||period[1]<period[0])throw Error('Invalid membership weeks')
    end=period[1]
   }
   if(policy.active&&(end!==weeks||policy.history==='revoke'))throw Error('Invalid active membership')
  }
  if(!policies[0].active||policies[0].periods.length!==1||policies[0].periods[0][0]!==1)throw Error('Invalid owner')
 }
 db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE')
 try{
  db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'))
  for(const table of [...Object.keys(columns),'covers','records','reactions','selectors','monthly','artwork','release_details','media','campaign_tools','listeners','key_state','owner_recovery',"campaigns WHERE id<>1 OR roster<>'[0,1,2]'"]){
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
  const insertMedia=db.prepare('INSERT INTO media (campaign,id,week,caption,credit) VALUES (?,?,?,?,?)')
  for(const ref of media)insertMedia.run(id,ref.id.toLowerCase(),ref.week,ref.caption,ref.credit)
  const insertRelease=db.prepare('INSERT INTO release_details (campaign,week,release_id,status,tracks,spotify_url,spotify_source,apple_music_url,apple_music_source,updated) VALUES (?,?,?,?,?,?,?,?,?,?)')
  for(const detail of releaseDetails){
   insertRelease.run(id,detail.week,detail.releaseId,detail.status,JSON.stringify(detail.tracks),
    detail.streaming.spotify.url,detail.streaming.spotify.source,detail.streaming.appleMusic.url,
    detail.streaming.appleMusic.source,detail.updated)
  }
  // Legacy tables validate references before moving a non-original snapshot.
  // A club snapshot carries no credentials. Require fresh keys for original
  // listeners too, so an old configured key cannot return after recovery.
  if(id===1)db.exec("INSERT INTO key_state VALUES('1','revoked',NULL,1),('2','revoked',NULL,1)")
  const ids=id===1?[0,1,2]:[0]
  for(const listener of members.slice(ids.length)){
   const uuid=crypto.randomUUID()
   db.prepare('INSERT INTO listeners VALUES(?,?,?)').run(uuid,listener,'disabled-'+uuid)
   ids.push(uuid)
  }
  const roster=JSON.stringify(policies?policies.map(({active,history,periods},i)=>({id:ids[i],active,history,periods})):ids)
  if(id===1)db.prepare('UPDATE campaigns SET roster=? WHERE id=1').run(roster)
  else db.prepare('INSERT INTO campaigns VALUES(?,?,?,?,?)').run(id,name,start,weeks,roster)
  const insertTool=db.prepare('INSERT INTO campaign_tools (campaign,tool) VALUES (?,?)')
  for(const tool of tools)insertTool.run(id,tool)
  for(const [source,target] of Object.entries({picks:'records',reviews:'reactions',assignments:'selectors',themes:'monthly',covers:'artwork'})){
   db.prepare('INSERT INTO '+target+' SELECT ?,* FROM '+source).run(id)
  }
  if(id!==1)db.exec('DELETE FROM covers; DELETE FROM reviews; DELETE FROM picks; DELETE FROM assignments; DELETE FROM themes')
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
