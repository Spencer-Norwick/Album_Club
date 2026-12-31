import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {squareJpeg} from './worker.mjs'
import {normalizeStreamingUrl,validateCatalogProvenance} from './album-catalog.mjs'
import {isoUtc,isUuid,validateEvent} from './history.mjs'
import trackMarks from './public/track-marks.js'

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
 if(![2,3].includes(snapshot?.version))throw Error('Expected snapshot version 2 or 3')
 const legacy=snapshot.version===2
 const {members,covers,artwork,media=[],tools=[],releaseDetails=[],trackLikes=[],events=[],identities=[],pickIds=[],
  historyCoverage=null,revision=events.length,id=1,weeks=52,start='2027-01-04',name='Album Club 2027'}=snapshot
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
 const detailWeeks=new Set(),uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,provider=/^(?:itunes|deezer):\d{1,15}$/i
 const storedPicks=new Set(Array.isArray(snapshot.picks)?snapshot.picks.map(row=>row?.week):[])
 for(const detail of releaseDetails){
  if(!detail||!validWeek(detail.week)||detailWeeks.has(detail.week)||!storedPicks.has(detail.week)||
     typeof detail.releaseId!=='string'||(detail.releaseId&&!uuid.test(detail.releaseId)&&!provider.test(detail.releaseId))||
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
  if(detail.provenance!==undefined){
   const provenance=validateCatalogProvenance(detail.provenance,detail.releaseId)
   if(Object.keys(provenance.streaming).some(provider=>detail.streaming[provider].source!=='musicbrainz'))
    throw Error('Invalid catalog provenance.')
  }
 }
 if(!Array.isArray(trackLikes))throw Error('Invalid track likes')
 if(snapshot.visibleWeeks&&!snapshot.policies)throw Error('Use an owner export to restore membership')
 if(!legacy){
  if(!Array.isArray(events)||!Array.isArray(identities)||!Array.isArray(pickIds)||
     !historyCoverage||typeof historyCoverage!=='object'||Array.isArray(historyCoverage))
   throw Error('Invalid history archive')
  if(!Number.isInteger(revision)||revision<0)throw Error('Invalid history revision')
  if(identities.length!==members.length)throw Error('Invalid history identities')
  const identityKeys=new Set()
  for(const [index,identity] of identities.entries()){
   if(!identity||typeof identity.id!=='string'||!identity.id||identityKeys.has(identity.id)||
      typeof identity.name!=='string')throw Error('Invalid history identities')
   if(index===0&&identity.id!=='0')throw Error('Invalid history identity order')
   if(id===1&&index<3&&identity.id!==String(index))throw Error('Invalid history identity order')
   if(identity.name!==members[index])throw Error('Invalid history identity name')
   identityKeys.add(identity.id)
  }
  if(typeof historyCoverage.unknownBefore!=='boolean'||
     (historyCoverage.coverageStart!==null&&!isoUtc(historyCoverage.coverageStart))||
     (!historyCoverage.unknownBefore&&!historyCoverage.coverageStart))
   throw Error('Invalid history coverage')
  const currentPickIds=new Set(),pickWeeks=new Set()
  for(const entry of pickIds){
   if(!entry||!validWeek(entry.week)||pickWeeks.has(entry.week)||!storedPicks.has(entry.week)||!isUuid(entry.id)||
      currentPickIds.has(entry.id))throw Error('Invalid pick IDs')
   pickWeeks.add(entry.week)
   currentPickIds.add(entry.id)
  }
  const historicalPickWeeks=new Map(pickIds.map(entry=>[entry.id,entry.week]))
  for(const event of events){
   if(event?.replacesPickId!==undefined&&event?.replacesPickId!==null){
    if(!isUuid(event.replacesPickId))throw Error('Invalid replacement pick reference')
    if(!validWeek(event.week))throw Error('Invalid replacement pick week')
    const knownWeek=historicalPickWeeks.get(event.replacesPickId)
    if(knownWeek!==undefined&&knownWeek!==event.week)throw Error('Replacement pick belongs to another week')
    historicalPickWeeks.set(event.replacesPickId,event.week)
   }
  }
  const eventIds=new Set(),requestIds=new Set()
  let sequence=0,revisionEvents=0
  for(const event of events){
   if(!isUuid(event?.id)||eventIds.has(event.id))throw Error('Invalid or duplicate event ID')
   if(!Number.isInteger(event.sequence)||event.sequence!==sequence+1)throw Error('Invalid event sequence order')
   if(typeof event.requestId!=='string'||requestIds.has(event.requestId))throw Error('Duplicate event request ID')
   eventIds.add(event.id)
   requestIds.add(event.requestId)
   validateEvent(event,id,weeks,identityKeys,historicalPickWeeks)
   for(const change of event.changes){
    if(change.field==='selector'&&(!identityKeys.has(change.from)||!identityKeys.has(change.to)))
     throw Error('Unknown selector identity')
   }
   if(event.entityType==='reaction'){
    const separator=event.entityId.lastIndexOf(':')
    const reactionMember=event.contributorId??(event.actor.type==='person'?event.actor.id:null)
    if(event.actor.type!=='person'||separator<1||event.entityId.slice(0,separator)!==event.pickId||
       !reactionMember||event.entityId.slice(separator+1)!==reactionMember)
     throw Error('Invalid reaction identity reference')
   }
   if(!(event.entityType==='interaction'&&event.action==='clicked'))revisionEvents++
   sequence=event.sequence
  }
  if(revision!==revisionEvents)throw Error('Invalid history revision')
 }
 const resolvedTrackLikes=[],legacyPickByWeek=new Map()
 const trackLikeKeys=new Set()
 const currentTrackPick=new Map(legacy?[]:pickIds.map(entry=>[entry.week,entry.id]))
 const currentTrackPickIds=new Set(currentTrackPick.values())
 for(const like of trackLikes){
  if(!like||typeof like!=='object'||Array.isArray(like)||!validWeek(like.week)||!storedPicks.has(like.week)||
     !Number.isInteger(like.member)||like.member<0||like.member>=members.length||
     !trackMarks.validTrackKey(like.trackId)||typeof like.updated!=='string'||!like.updated.trim()||
     (like.label!==undefined&&like.label!==null&&(typeof like.label!=='string'||like.label.length>240)))
   throw Error('Invalid track like')
  const rawPickId=like.pickId
  if(rawPickId!==undefined&&rawPickId!==null&&rawPickId!==''&&(typeof rawPickId!=='string'||!isUuid(rawPickId)))
   throw Error('Invalid track like')
  let pickId=typeof rawPickId==='string'?rawPickId.toLowerCase():''
  if(!legacy){
   const current=currentTrackPick.get(like.week)
   if(!pickId)pickId=current
   if(!pickId||!currentTrackPickIds.has(pickId)||pickId!==current)throw Error('Invalid track like')
  }else{
   const prior=legacyPickByWeek.get(like.week)
   if(prior&&pickId&&prior!==pickId)throw Error('Invalid track like')
   if(prior)pickId=prior
   else{
    pickId=pickId||crypto.randomUUID()
    legacyPickByWeek.set(like.week,pickId)
   }
  }
  const key=[like.week,pickId,like.member,like.trackId].join('\u0000')
  if(trackLikeKeys.has(key))throw Error('Invalid track like')
  trackLikeKeys.add(key)
  resolvedTrackLikes.push({
   week:like.week,pickId,member:like.member,trackId:like.trackId,
   label:typeof like.label==='string'?like.label:'',updated:like.updated
  })
 }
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
  for(const table of [...Object.keys(columns),'covers','records','reactions','selectors','monthly','artwork','release_catalog_provenance','release_details','track_likes','track_like_marks','pick_heads','album_events','album_history_coverage','campaign_revisions','history_commits','media','campaign_tools','listeners','key_state','owner_recovery',"campaigns WHERE id<>1 OR roster<>'[0,1,2]'"]){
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
  const insertProvenance=db.prepare('INSERT INTO release_catalog_provenance (campaign,week,release_id,details) VALUES (?,?,?,?)')
  for(const detail of releaseDetails){
   insertRelease.run(id,detail.week,detail.releaseId,detail.status,JSON.stringify(detail.tracks),
    detail.streaming.spotify.url,detail.streaming.spotify.source,detail.streaming.appleMusic.url,
    detail.streaming.appleMusic.source,detail.updated)
   if(detail.provenance!==undefined)insertProvenance.run(id,detail.week,detail.releaseId,
    JSON.stringify(validateCatalogProvenance(detail.provenance,detail.releaseId)))
  }
  const insertTrackLike=db.prepare(`INSERT INTO track_like_marks
   (campaign,week,pick_id,member,track_id,label,updated) VALUES (?,?,?,?,?,?,?)`)
  for(const like of resolvedTrackLikes)insertTrackLike.run(
   id,like.week,like.pickId,like.member,like.trackId,like.label,like.updated
  )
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
  const identityMap=new Map(identities.map((identity,index)=>[identity.id,String(ids[index])]))
  if(legacy){
   db.prepare('INSERT INTO album_history_coverage(campaign,coverage_start,unknown_before) VALUES(?,?,1)').run(id,null)
   db.prepare('INSERT INTO campaign_revisions(campaign,revision,request_id) VALUES(?,0,NULL)').run(id)
   const insertPickId=db.prepare('INSERT INTO pick_heads(campaign,week,pick_id) VALUES (?,?,?)')
   for(const [week,pickId] of legacyPickByWeek)insertPickId.run(id,week,pickId)
  }else{
   db.prepare('INSERT INTO album_history_coverage(campaign,coverage_start,unknown_before) VALUES(?,?,?)')
    .run(id,historyCoverage.coverageStart,historyCoverage.unknownBefore?1:0)
   db.prepare('INSERT INTO campaign_revisions(campaign,revision,request_id) VALUES(?,?,NULL)').run(id,revision)
   const insertPickId=db.prepare('INSERT INTO pick_heads(campaign,week,pick_id) VALUES (?,?,?)')
   for(const entry of pickIds)insertPickId.run(id,entry.week,entry.id)
   const insertEvent=db.prepare(`INSERT INTO album_events(
    id,schema_version,campaign,scope,week,pick_id,replaces_pick_id,sequence,occurred_at,
    actor_type,actor_id,contributor_id,entity_type,entity_id,action,request_id,request_hash,changes
   ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
   for(const event of events){
    const mappedActor=event.actor.type==='system'?'system':identityMap.get(event.actor.id)
    const mappedContributor=event.contributorId?identityMap.get(event.contributorId):null
    const mappedReactionMember=event.entityType==='reaction'
     ?(event.contributorId?identityMap.get(event.contributorId):mappedActor)
     :null
    const mappedEntityId=event.entityType==='reaction'
     ?event.entityId.slice(0,event.entityId.lastIndexOf(':')+1)+mappedReactionMember
     :event.entityId
    const mappedChanges=event.changes.map(change=>change.field==='selector'
     ?{...change,from:identityMap.get(change.from),to:identityMap.get(change.to)}
     :change)
    insertEvent.run(
     event.id,event.schemaVersion,id,event.scope,event.week,event.pickId??null,event.replacesPickId??null,
     event.sequence,event.occurredAt,event.actor.type,
     mappedActor,mappedContributor,event.entityType,mappedEntityId,event.action,
     event.requestId,event.requestHash,JSON.stringify(mappedChanges)
    )
   }
  }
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
