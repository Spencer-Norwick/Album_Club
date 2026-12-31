import {masterReady,setMaster,recoverOwner} from './recovery.mjs'
import {authenticate,cabinet,changeKey,digest,newKey} from './cabinet.mjs'
import {rosterFor,joined,readable,changeMembership} from './membership.mjs'
import {AlbumCatalogError,albumCatalog,mergeReleaseMetadata,normalizeStreamingUrl,validateCatalogProvenance} from './album-catalog.mjs'
import {date} from './public/data.mjs'
import {HISTORY_SCHEMA_VERSION,eventView,linkChange,publicChange,requestHash,sha256} from './history.mjs'
import trackMarks from './public/track-marks.js'
const mediaIdPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const nameKey=value=>String(value??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()
const interactionLabels={album:'Album listening link',spotify:'Spotify link',appleMusic:'Apple Music link'}
function historyIdentityIds(events){
 const referenced=new Set()
 for(const event of events){
  if(event.actor.type==='person')referenced.add(event.actor.id)
  if(event.contributorId)referenced.add(event.contributorId)
  for(const change of event.changes){
   if(change.field!=='selector')continue
   if(typeof change.from==='string'&&change.from)referenced.add(change.from)
   if(typeof change.to==='string'&&change.to)referenced.add(change.to)
  }
 }
 return referenced
}
function storedTracks(value){
 try{const tracks=JSON.parse(value);return Array.isArray(tracks)?tracks:[]}catch{return []}
}
function savedProvenance(row){
 if(!row?.provenance)return null
 try{
  const provenance=validateCatalogProvenance(JSON.parse(row.provenance),row.release_id)
  // A rolled-back Worker can change link columns without updating catalog provenance.
  const streaming=Object.fromEntries(Object.entries(provenance.streaming).filter(([provider])=>{
   const prefix=provider==='spotify'?'spotify':'apple_music'
   return row[prefix+'_source']==='musicbrainz'&&Boolean(row[prefix+'_url'])
  }))
  return {...provenance,streaming}
 }catch{return null}
}
function releaseDetailsView(row){
 const provenance=savedProvenance(row)
 return {week:row.week,releaseId:row.release_id,status:row.status,tracks:storedTracks(row.tracks),
  streaming:{spotify:{url:row.spotify_url,source:row.spotify_source},appleMusic:{url:row.apple_music_url,source:row.apple_music_source}},
  ...(provenance?{provenance}:{}),updated:row.updated}
}
export function squareJpeg(b){
 if(b.length>409600||b[0]!==255||b[1]!==216||b.at(-2)!==255||b.at(-1)!==217)return false
 for(let i=2;i+9<b.length&&b[i]===255;){
  const mark=b[i+1],size=256*b[i+2]+b[i+3]
  if(size<2||i+size+2>b.length)return false
  if(mark===192||mark===194)return b[i+5]*256+b[i+6]===800&&b[i+7]*256+b[i+8]===800
  i+=2+size
 }
 return false
}
function json(data,status=200){
 return Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
}
function bytesOf(value){
 if(value instanceof Uint8Array)return value
 if(value instanceof ArrayBuffer)return new Uint8Array(value)
 if(Array.isArray(value))return Uint8Array.from(value)
 return new Uint8Array(0)
}
function sameBytes(left,right){
 if(left.length!==right.length)return false
 for(let i=0;i<left.length;i++)if(left[i]!==right[i])return false
 return true
}
function suppliedRequestId(req,body){
 const value=body&&Object.hasOwn(body,'requestId')?body.requestId:
  req.headers.get('X-Request-Id')??req.headers.get('Idempotency-Key')
 if(value===undefined||value===null||value==='')return ''
 return typeof value==='string'&&value.trim()&&value.length<=128?value:null
}
function requestIdFrom(req,body){
 const value=suppliedRequestId(req,body)
 if(value==='')return crypto.randomUUID()
 return value
}
async function generatedMediaId(campaign,requestId){
 const value=await sha256('album-club-media:'+campaign+':'+requestId)
 return [value.slice(0,8),value.slice(8,12),'4'+value.slice(13,16),'a'+value.slice(17,20),value.slice(20,32)].join('-')
}
function expectedRevision(req,body){
 const raw=body&&Object.hasOwn(body,'revision')?body.revision:req.headers.get('If-Match')
 if(raw===undefined||raw===null||raw==='')return null
 const value=typeof raw==='string'?Number(raw.replace(/^W\//,'').replace(/^"|"$/g,'')):raw
 return Number.isInteger(value)&&value>=0?value:NaN
}
async function priorEvent(db,campaign,requestId,hash){
 const row=await db.prepare('SELECT request_hash FROM album_events WHERE campaign=? AND request_id=?').bind(campaign,requestId).first()
 if(!row)return null
 return row.request_hash===hash?'match':'mismatch'
}
async function currentRevision(db,campaign){
 return (await db.prepare('SELECT revision FROM campaign_revisions WHERE campaign=?').bind(campaign).first())?.revision??0
}
function claimStatement(db,campaign,next,claimId){
 return db.prepare('INSERT INTO campaign_revisions(campaign,revision,request_id) VALUES(?,?,?) ON CONFLICT(campaign) DO UPDATE SET revision=excluded.revision,request_id=excluded.request_id WHERE campaign_revisions.revision=?')
  .bind(campaign,next,claimId,next-1)
}
const claimExists=()=> 'EXISTS(SELECT 1 FROM campaign_revisions WHERE campaign=? AND revision=? AND request_id=?)'
function coverageStatements(db,campaign,time){
 return [
  db.prepare('INSERT INTO album_history_coverage(campaign,coverage_start,unknown_before) SELECT ?,?,1 WHERE NOT EXISTS(SELECT 1 FROM album_history_coverage WHERE campaign=?)')
   .bind(campaign,time,campaign),
  db.prepare('UPDATE album_history_coverage SET coverage_start=COALESCE(coverage_start,?) WHERE campaign=?').bind(time,campaign)
 ]
}
function eventStatement(db,{
 campaign,scope,week=null,pickId=null,replacesPickId=null,occurredAt,actorId,contributorId=null,
 entityType,entityId=null,action,requestId,hash,changes,expectedRevision:next=null,claimId=null,condition='',conditionArgs=[],
 pickFromHead=false,entityIdFromHeadSuffix=null
 }){
 const guard=next===null?'':`AND ${claimExists()}`
 const guardArgs=next===null?[]:[campaign,next,claimId]
 const pickSql=pickFromHead?'(SELECT pick_id FROM pick_heads WHERE campaign=? AND week=?)':'?'
 const pickArgs=pickFromHead?[campaign,week]:[pickId]
 const entitySql=entityIdFromHeadSuffix===null?'?':'(SELECT pick_id FROM pick_heads WHERE campaign=? AND week=?) || ?'
 const entityArgs=entityIdFromHeadSuffix===null?[entityId]:[campaign,week,entityIdFromHeadSuffix]
 return db.prepare(`INSERT INTO album_events (
  id,schema_version,campaign,scope,week,pick_id,replaces_pick_id,sequence,occurred_at,
  actor_type,actor_id,contributor_id,entity_type,entity_id,action,request_id,request_hash,changes
 ) SELECT ?,?,?,?,?,${pickSql},?,COALESCE((SELECT MAX(sequence) FROM album_events WHERE campaign=?),0)+1,?,
  ?,?,?,?,${entitySql},?,?,?,?
  WHERE 1=1 ${guard} ${condition}`).bind(
   crypto.randomUUID(),HISTORY_SCHEMA_VERSION,campaign,scope,week,...pickArgs,replacesPickId,campaign,occurredAt,
   actorId===null?'system':'person',actorId===null?'system':actorId,contributorId,entityType,...entityArgs,action,
   requestId,hash,JSON.stringify(changes),...guardArgs,...conditionArgs
  )
}
function commitStatements(db,requestId,campaign,hash){
 const key=campaign+':'+requestId
 return [
  db.prepare('DELETE FROM history_commits WHERE request_id=?').bind(key),
  db.prepare('INSERT INTO history_commits(request_id,campaign,ok) SELECT ?,?,CASE WHEN EXISTS(SELECT 1 FROM album_events WHERE campaign=? AND request_id=? AND request_hash=?) THEN 1 ELSE 0 END')
   .bind(key,campaign,campaign,requestId,hash),
  db.prepare('DELETE FROM history_commits WHERE request_id=? AND campaign=?').bind(key,campaign)
 ]
}
async function commitBatch(db,statements){
 try{
  await db.batch(statements)
  return {ok:true}
 }catch(error){
  const message=String(error?.message??error)
  if(/history_commit_ok|history_commits/i.test(message))return {stale:true}
  if(/forced history failure|album_events/i.test(message))return {historyFailed:true}
  throw error
 }
}
async function reservePickHead(db,campaign,week){
 const existing=await db.prepare('SELECT pick_id FROM pick_heads WHERE campaign=? AND week=?').bind(campaign,week).first()
 if(existing)return {pickId:existing.pick_id,missing:false}
 const digest=await requestHash(['pick-head',campaign,week])
 const variant=((parseInt(digest[16],16)&3)|8).toString(16)
 return {
  pickId:`${digest.slice(0,8)}-${digest.slice(8,12)}-4${digest.slice(13,16)}-${variant}${digest.slice(17,20)}-${digest.slice(20,32)}`,
  missing:true
 }
}
function pickHeadStatement(db,campaign,week,pickId,claim=null){
 const guard=claim?claimExists()+' AND ':''
 const guardArgs=claim?[campaign,claim.next,claim.claimId]:[]
 return db.prepare(`INSERT OR IGNORE INTO pick_heads(campaign,week,pick_id)
  SELECT ?,?,? WHERE ${guard}EXISTS(SELECT 1 FROM records WHERE campaign=? AND week=?)`)
  .bind(campaign,week,pickId,...guardArgs,campaign,week)
}
function changedDetail(oldRow,next){
 if(!oldRow)return Boolean(next)
 if(!next)return true
 return ['release_id','status','tracks','spotify_url','spotify_source','apple_music_url','apple_music_source']
  .some(key=>oldRow[key]!==next[key])
}
function detailChanges(oldRow,next){
 next??={tracks:'[]'}
 const changes=[]
 if(!oldRow||oldRow.release_id!==next.release_id)changes.push(publicChange('releaseId',oldRow?.release_id,next.release_id))
 if(!oldRow||oldRow.status!==next.status)changes.push(publicChange('releaseStatus',oldRow?.status,next.status))
 if(!oldRow||oldRow.tracks!==next.tracks){
  const change=oldRow?.tracks&&oldRow.tracks!=='[]'?(next.tracks&&next.tracks!=='[]'?'replaced':'removed'):(next.tracks&&next.tracks!=='[]'?'added':null)
  if(change)changes.push({field:'tracks',change,count:storedTracks(next.tracks).length})
 }
 for(const provider of ['spotify','appleMusic']){
  const prefix=provider==='spotify'?'spotify':'apple_music'
  const oldUrl=oldRow?.[prefix+'_url']??'',oldSource=oldRow?.[prefix+'_source']??''
  const newUrl=next[prefix+'_url']??'',newSource=next[prefix+'_source']??''
  if(oldUrl===newUrl&&oldSource===newSource)continue
  const change=!oldUrl&&newUrl?'added':oldUrl&&!newUrl?'removed':'changed'
  const sourceLabel=value=>value==='manual'?'manual':value?'imported':'cleared'
  changes.push({field:'streaming.'+provider,change,provider,source:sourceLabel(newSource),previousSource:sourceLabel(oldSource)})
 }
 return changes.filter(Boolean)
}
// Keep v2 member indexes stable even when the secret is reordered.
function originalRoster(secret){
 let members
 try{members=JSON.parse(secret)}catch{return null}
 if(!Array.isArray(members)||members.length!==3)return null
 if(!members.every(m=>Number.isInteger(m?.id)&&typeof m.name==='string'&&m.name.trim()&&typeof m.key==='string'&&m.key.trim()))return null
 members.sort((a,b)=>a.id-b.id)
 if(!members.every((m,i)=>m.id===i)||new Set(members.map(m=>m.key)).size!==3)return null
 return members
}
export default {
 async fetch(req,env){
  const url=new URL(req.url),path=url.pathname
  if(path==='/'||path==='/prototype.html'||path==='/simple'||path==='/simple.html'){
   if((path==='/'||path==='/prototype.html')&&url.searchParams.get('view')==='simple'){
    const target=new URL('/simple',url)
    for(const [key,value] of url.searchParams)if(key!=='view')target.searchParams.append(key,value)
    return Response.redirect(target.href,302)
   }
   if(path==='/prototype.html')return Response.redirect(new URL('/'+url.search,url).href,302)
   if(path==='/simple.html')return Response.redirect(new URL('/simple'+url.search,url).href,302)
   if(path==='/simple')return env.ASSETS.fetch(new Request(new URL('/index.html',url),{method:req.method,headers:req.headers}))
   return env.ASSETS.fetch(new Request(new URL('/prototype.html',url),{method:req.method,headers:req.headers}))
  }
  if(path==='/wrapped')return env.ASSETS.fetch(new Request(new URL('/wrapped.html',url),{method:req.method,headers:req.headers}))
  if(!path.startsWith('/api/'))return env.ASSETS.fetch(req)
  const original=originalRoster(env.CLUB)
  if(!original)return json({error:'Club not configured'},503)
  const db=env.DB
  if(path==='/api/owner/recover'&&req.method==='POST'){
   const key=await recoverOwner(db,await req.json().catch(()=>null))
   return key?json({key}):json({error:'Check your master key and try again.'},401)
  }
  const token=req.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1]
  const viewer=await authenticate(db,original,token)
  if(!viewer)return json({error:'Check your member key'},401)
  const admin=viewer.id===0
  const denied=()=>json({error:'Access denied'},403)
  if(path==='/api/owner/master'&&req.method==='POST'){
   if(!admin)return denied()
   const result=await setMaster(db,await req.json().catch(()=>null))
   if(result==='invalid')return json({error:'Use the generated master key.'},400)
   if(result==='conflict')return json({error:'Check your current master key or reopen owner settings.'},409)
   return json({saved:true})
  }
  const directory=async()=>original.map(({id,name})=>({id,name})).concat((await db.prepare('SELECT id,name FROM listeners').all()).results)
  if(path==='/api/keys'&&req.method==='GET'){
   if(!admin)return denied()
   return json({listeners:await cabinet(db,await directory())})
  }
  if(path==='/api/keys/change'&&req.method==='POST'){
   if(!admin)return denied()
   const input=await req.json().catch(()=>null)
   if(input?.id===0)return denied()
   const result=await changeKey(db,await directory(),input)
   return result?json(result):json({error:'Key unavailable or changed. Reopen the cabinet.'},409)
  }
  if(path==='/api/campaigns'&&req.method==='GET'){
   const campaigns=(await db.prepare('SELECT * FROM campaigns ORDER BY start DESC,id DESC').all()).results
    .filter(c=>rosterFor(c).some(m=>m.id===viewer.id&&m.history!=='revoke'))
    .map(({roster,...summary})=>summary)
   return json({campaigns,masterReady:admin?await masterReady(db):undefined,directory:admin?await directory():undefined})
  }
  if(req.method==='POST'&&(path==='/api/keys'||path==='/api/campaigns')){
   if(!admin)return denied()
   const input=await req.json().catch(()=>null)
   const name=typeof input?.name==='string'&&input.name.trim()
   if(!name||name.length>80)return json({error:'Enter a name up to 80 characters'},400)
   if(path==='/api/keys'){
    if(input.allowDuplicate!==true&&(await directory()).some(m=>nameKey(m.name)===nameKey(name)))
     return json({error:'That name already belongs to a listener. Use Key Cabinet → Reissue to replace an existing listener’s key, or confirm this is a different person with the same name.'},409)
    const id=crypto.randomUUID(),key=newKey()
    await db.prepare('INSERT INTO listeners VALUES(?,?,?)').bind(id,name,await digest(key)).run()
    return json({id,key})
   }
   const {start,weeks,members}=input
   const monday=new Date(start)
   if(typeof start!=='string'||!/^\d{4}-\d\d-\d\d$/.test(start)||monday.getUTCDay()!==1||date(1,{start})!==start||start>'9998-12-31'||!Number.isInteger(weeks)||weeks<1||weeks>52)
    return json({error:'Choose a Monday and 1–52 weeks'},400)
   const ids=new Set((await directory()).map(m=>m.id))
   if(!Array.isArray(members)||!members.length||new Set(members).size!==members.length||members.some(id=>id===0||!ids.has(id)))
    return json({error:'Choose at least one other listener'},400)
   const created=await db.prepare('INSERT INTO campaigns(name,start,weeks,roster) VALUES(?,?,?,?) RETURNING id').bind(name,start,weeks,JSON.stringify([0,...members])).first()
   const time=new Date().toISOString()
   await db.batch([
    db.prepare('INSERT INTO album_history_coverage(campaign,coverage_start,unknown_before) VALUES(?,?,0)').bind(created.id,time),
    db.prepare('INSERT INTO campaign_revisions(campaign,revision,request_id) VALUES(?,0,NULL)').bind(created.id)
   ])
   return json(created)
  }
  const id=Number(req.headers.get('X-Campaign')??1)
  if(!Number.isSafeInteger(id))return denied()
  const campaign=await db.prepare('SELECT * FROM campaigns WHERE id=?').bind(id).first()
  if(!campaign)return denied()
  const entries=rosterFor(campaign)
  const me=entries.findIndex(m=>m.id===viewer.id)
  const self=entries[me]
  if(!self||self.history==='revoke')return denied()
  if(path==='/api/membership'&&req.method==='POST'){
   if(!admin)return denied()
   const error=await changeMembership(db,campaign,entries,await req.json().catch(()=>null),await directory())
   return error?json({error},400):json({saved:true})
  }
  const {roster,...summary}=campaign
  const visibleWeeks=Array.from({length:campaign.weeks},(_,i)=>i+1).filter(w=>readable(self,w))
  const lineup=w=>entries.flatMap((m,i)=>joined(m,w)?[i]:[])
  const rotation=w=>{const slots=lineup(w);return slots[(w-1)%slots.length]}
  const canWrite=w=>self.active&&joined(self,w)
  const catalog=env.ALBUM_CATALOG??albumCatalog
  if(path==='/api/album-search'){
   if(req.method!=='GET')return json({error:'Unknown action'},404)
   try{
    const artist=url.searchParams.get('artist'),title=url.searchParams.get('title')
    const input=artist!==null||title!==null?{artist:artist??'',title:title??''}:url.searchParams.get('q')
    const delay=Number(env.ALBUM_FALLBACK_DELAY_MS)
    const result=typeof catalog.searchWithFallback==='function'
     ?await catalog.searchWithFallback(input,{fallbackDelayMs:Number.isFinite(delay)?delay:4000})
     :await catalog.search(input)
    return json(result)
   }catch(error){
    if(error instanceof AlbumCatalogError&&error.code==='validation')return json({error:error.message},400)
    return json({error:'Album search providers are busy. Your artist and album are still here. Try Search again, or save manually.'},502)
   }
  }
  const albumRelease=path.match(/^\/api\/album-release\/([^/]+)$/)
  if(albumRelease){
   if(req.method!=='GET')return json({error:'Unknown action'},404)
   let releaseKey
   try{releaseKey=decodeURIComponent(albumRelease[1])}catch{return json({error:'Choose a valid release.'},400)}
   const fallback=/^(?:itunes|deezer):\d{1,15}$/i.test(releaseKey)
   if(!fallback&&!mediaIdPattern.test(releaseKey))return json({error:'Choose a valid MusicBrainz release ID.'},400)
   try{
    const mode=url.searchParams.get('catalog')
    if(mode==='primary'&&typeof catalog.primaryRelease==='function'){
     const details=await catalog.primaryRelease(releaseKey,{signal:req.signal})
     return json({...details,catalogPrimary:true})
    }
    if(mode==='enriched'&&typeof catalog.enrichRelease==='function')return json(await catalog.enrichRelease(releaseKey,{signal:req.signal,verifyArtwork:true}))
    return json(fallback?await catalog.fallbackRelease(releaseKey):await catalog.release(releaseKey))
   }catch(error){
    if(error instanceof AlbumCatalogError&&error.code==='validation')return json({error:error.message},400)
    return json({error:'Tracklist and streaming links are unavailable right now. Try again shortly or add links manually.'},502)
   }
  }
  const albumArt=path.match(/^\/api\/(album-art|album-group-art)\/([^/]+)$/)
  if(albumArt){
   if(req.method!=='GET')return json({error:'Unknown action'},404)
   let entityId
   try{entityId=decodeURIComponent(albumArt[2])}catch{return json({error:'Album artwork not found.'},404)}
   const fallback=/^(?:itunes|deezer):\d{1,15}$/i.test(entityId)&&albumArt[1]==='album-art'
   if(!fallback&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entityId))
    return json({error:'Album artwork not found.'},404)
   try{
    const image=fallback?await catalog.fallbackArt(entityId):albumArt[1]==='album-group-art'?await catalog.groupArt(entityId):await catalog.art(entityId)
    if(!image)return json({error:'No front artwork available. Upload a cover instead.'},404)
    return new Response(image.bytes,{headers:{'Content-Type':image.type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
   }catch(error){
    if(error instanceof AlbumCatalogError&&error.code==='validation')return json({error:error.message},400)
    return json({error:'Front artwork is unavailable. Save the album or upload a cover.'},502)
   }
  }
  if(path==='/api/history'){
   if(req.method!=='GET')return json({error:'Unknown action'},404)
   const rawWeek=url.searchParams.get('week')
   if(!rawWeek||!/^\d+$/.test(rawWeek)||Number(rawWeek)<1||Number(rawWeek)>campaign.weeks)
    return json({error:'Choose a week in this club.'},400)
   const week=Number(rawWeek)
   if(!visibleWeeks.includes(week))return denied()
   const rawBefore=url.searchParams.get('before')
   let before=null
   if(rawBefore!==null){
    if(!/^\d+$/.test(rawBefore)||!Number.isSafeInteger(Number(rawBefore))||Number(rawBefore)<1)
     return json({error:'Use a valid history cursor.'},400)
    before=Number(rawBefore)
   }
   const rawLimit=url.searchParams.get('limit')
   const limit=rawLimit===null?8:Number(rawLimit)
   if(rawLimit!==null&&(!/^\d+$/.test(rawLimit)||!Number.isInteger(limit)||limit<1||limit>25))
    return json({error:'Choose between 1 and 25 history items.'},400)
   const month=date(week,campaign).slice(0,7)
   let sql=`SELECT * FROM album_events WHERE campaign=?
    AND (week=? OR (scope='month' AND week IS NULL AND entity_id=?))`
   const args=[id,week,month]
   if(before!==null){sql+=' AND sequence<?';args.push(before)}
   sql+=' ORDER BY sequence DESC LIMIT ?'
   args.push(limit+1)
   const [rows,coverageRows]=await db.batch([
    db.prepare(sql).bind(...args),
    db.prepare('SELECT coverage_start,unknown_before FROM album_history_coverage WHERE campaign=?').bind(id)
   ])
   const hasMore=rows.results.length>limit
   const events=rows.results.slice(0,limit).map(eventView)
   const referenced=historyIdentityIds(events)
   const names=new Map((await directory()).map(m=>[String(m.id),m.name]))
   const coverage=coverageRows.results[0]
   return json({
    week,
    viewerId:String(viewer.id),
    events,
    nextBefore:hasMore?events.at(-1).sequence:null,
    identities:entries.filter(m=>referenced.has(String(m.id)))
     .map(m=>({id:String(m.id),name:names.get(String(m.id))||''})),
    historyCoverage:{
     coverageStart:coverage?.coverage_start??null,
     unknownBefore:coverage?Boolean(coverage.unknown_before):true
    }
   })
  }
  if(path==='/api/club' && req.method==='GET'){
   const names=new Map((await directory()).map(m=>[m.id,m.name]))
   const [p,r,a,t,c,m,tools,d,h,rev,heads,eventRows,l]=await db.batch([
    'SELECT week,title,artist,link,note,owner,updated FROM records WHERE campaign=? ORDER BY week',
    'SELECT week,member,reaction,track,updated FROM reactions WHERE campaign=? ORDER BY week',
    'SELECT week,member FROM selectors WHERE campaign=?',
    'SELECT month,theme FROM monthly WHERE campaign=?',
    'SELECT week FROM artwork WHERE campaign=?',
    'SELECT id,week,caption,credit FROM media WHERE campaign=? ORDER BY week,id',
    'SELECT tool FROM campaign_tools WHERE campaign=? ORDER BY tool',
    `SELECT d.*,p.details AS provenance FROM release_details d LEFT JOIN release_catalog_provenance p
      ON p.campaign=d.campaign AND p.week=d.week AND p.release_id=d.release_id
      WHERE d.campaign=? ORDER BY d.week`,
    'SELECT coverage_start,unknown_before FROM album_history_coverage WHERE campaign=?',
    'SELECT revision FROM campaign_revisions WHERE campaign=?',
    'SELECT week,pick_id FROM pick_heads WHERE campaign=? ORDER BY week',
    'SELECT * FROM album_events WHERE campaign=? ORDER BY sequence',
    `SELECT l.week,l.pick_id,l.member,l.track_id,l.label,l.updated
     FROM track_like_marks l JOIN pick_heads h
       ON h.campaign=l.campaign AND h.week=l.week AND h.pick_id=l.pick_id
     WHERE l.campaign=? ORDER BY l.week,l.member,l.track_id`
   ].map(sql=>db.prepare(sql).bind(id)))
   const visible=row=>visibleWeeks.includes(row.week)
   const months=new Set(visibleWeeks.map(w=>date(w,campaign).slice(0,7)))
   const participants=Object.fromEntries(visibleWeeks.map(w=>[w,lineup(w)]))
   const picks=p.results.filter(visible),reviews=r.results.filter(visible)
   const trackLikes=l.results.filter(visible).map(row=>({
    week:row.week,pickId:row.pick_id,trackId:row.track_id,label:row.label,member:row.member,updated:row.updated
   }))
   const known=new Set([...Object.values(participants).flat(),...picks.map(p=>p.owner),...reviews.map(r=>r.member),...trackLikes.map(l=>l.member)])
   const eventVisible=row=>row.week===null?(admin||row.scope==='month'&&months.has(row.entity_id)):row.week!==null&&visibleWeeks.includes(row.week)
   const events=eventRows.results.filter(eventVisible).map(eventView)
   const referenced=historyIdentityIds(events)
   const identities=entries.filter(m=>admin||referenced.has(String(m.id))).map(m=>({id:String(m.id),name:names.get(m.id)||''}))
   const coverage=h.results[0]
   return json({version:3,...summary,revision:rev.results[0]?.revision??0,
    historyCoverage:{coverageStart:coverage?.coverage_start??null,unknownBefore:coverage?Boolean(coverage.unknown_before):true},
    identities,pickIds:heads.results.filter(row=>admin||visibleWeeks.includes(row.week)).map(row=>({week:row.week,id:row.pick_id})),
    events,visibleWeeks,participants,editableWeeks:visibleWeeks.filter(canWrite),
    membership:admin?entries:undefined,assignments:a.results.filter(x=>visible(x)&&participants[x.week].includes(x.member)),
    themes:t.results.filter(x=>months.has(x.month)),covers:c.results.filter(visible).map(x=>x.week),
    media:m.results.filter(visible),
    tools:tools.results.map(x=>x.tool),
    releaseDetails:d.results.filter(visible).map(releaseDetailsView),
    trackLikes,me,members:entries.map((m,i)=>known.has(i)?names.get(m.id):''),picks,reviews})
  }
  const ownerSql='COALESCE((SELECT member FROM selectors WHERE campaign=? AND week=? AND member IN (SELECT value FROM json_each(?))),?)'
  const actorId=String(viewer.id)
  const stableId=index=>String(entries[index]?.id??index)
  const stale=()=>json({error:'Album changed since you opened it. Refresh and try again.'},409)
  const historyFailed=()=>json({error:'History could not be recorded. No changes were saved.'},500)
  const batchFailure=result=>result.stale?stale():result.historyFailed?historyFailed():null
  async function writeKey(req,body,hash,requestIdOverride=null){
   const requestId=requestIdOverride??requestIdFrom(req,body)
   if(!requestId)return {response:json({error:'Use a valid request ID.'},400)}
   const prior=await priorEvent(db,id,requestId,hash)
   if(prior==='mismatch')return {response:json({error:'That request ID was already used for a different change.'},409)}
   if(prior==='match')return {requestId,idempotent:true}
   const expected=expectedRevision(req,body)
   if(Number.isNaN(expected))return {response:json({error:'Use a valid album revision.'},400)}
   const revision=await currentRevision(db,id)
   if(expected!==null&&expected!==revision)return {response:stale()}
   return {requestId,revision,claimId:crypto.randomUUID()}
  }
  const cover=path.match(/^\/api\/cover\/(\d{1,2})$/)
  if(cover){
   const w=Number(cover[1])
   if(!visibleWeeks.includes(w))return denied()
   if(req.method==='GET'){
    const row=await db.prepare('SELECT jpeg FROM artwork WHERE campaign=? AND week=?').bind(id,w).first()
    if(!row)return json({error:'Missing cover'},404)
    const bytes=Array.isArray(row.jpeg)?new Uint8Array(row.jpeg):row.jpeg
    return new Response(bytes,{headers:{'Content-Type':'image/jpeg','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
   }
   if(!canWrite(w))return denied()
   if(req.method!=='PUT'||Number(req.headers.get('content-length'))>409600)return json({error:'Cover too large'},413)
   const selected=await db.prepare('SELECT '+ownerSql+' AS owner').bind(id,w,JSON.stringify(lineup(w)),rotation(w)).first()
   if(me!==0&&selected.owner!==me)return denied()
   const jpeg=await req.arrayBuffer(),bytes=new Uint8Array(jpeg)
   if(!squareJpeg(bytes))return json({error:'Expected 800px square JPEG'},400)
   const hash=await requestHash(['cover',id,actorId,w,await sha256(bytes)])
   const write=await writeKey(req,null,hash)
   if(write.response)return write.response
   if(write.idempotent)return json({saved:true,idempotent:true})
   const pick=await db.prepare('SELECT owner FROM records WHERE campaign=? AND week=?').bind(id,w).first()
   if(!pick)return json({error:'Pick missing or assignment changed'},403)
   const old=await db.prepare('SELECT jpeg FROM artwork WHERE campaign=? AND week=?').bind(id,w).first()
   if(old&&sameBytes(bytesOf(old.jpeg),bytes))return json({saved:true,unchanged:true})
   const requestId=write.requestId,claimId=write.claimId,next=write.revision+1,time=new Date().toISOString()
   const eventChanges=[{field:'artwork',change:old?'replaced':'added',ref:'/api/cover/'+w}]
   const selectorGuard='(?=0 OR ?='+ownerSql+')'
   const head=await reservePickHead(db,id,w)
   const statements=[
    claimStatement(db,id,next,claimId),
    ...coverageStatements(db,id,time),
    db.prepare(`INSERT INTO artwork(campaign,week,jpeg) SELECT ?,?,? WHERE ${claimExists()} AND EXISTS(SELECT 1 FROM records WHERE campaign=? AND week=?) AND EXISTS(SELECT 1 FROM campaigns WHERE id=? AND roster=?) AND ${selectorGuard} ON CONFLICT(campaign,week) DO UPDATE SET jpeg=excluded.jpeg`)
     .bind(id,w,jpeg,id,next,claimId,id,w,id,roster,me,me,id,w,JSON.stringify(lineup(w)),rotation(w))
   ]
   if(head.missing)statements.push(pickHeadStatement(db,id,w,head.pickId,{next,claimId}))
   statements.push(
    eventStatement(db,{
     campaign:id,scope:'pick',week:w,pickId:head.pickId,occurredAt:time,actorId,contributorId:stableId(pick.owner),
     entityType:'artwork',entityId:head.pickId,action:old?'replaced':'created',
     requestId,hash,changes:eventChanges,expectedRevision:next,claimId,
     condition:'AND EXISTS(SELECT 1 FROM artwork WHERE campaign=? AND week=?) AND EXISTS(SELECT 1 FROM campaigns WHERE id=? AND roster=?) AND '+selectorGuard,
     conditionArgs:[id,w,id,roster,me,me,id,w,JSON.stringify(lineup(w)),rotation(w)]
    }),
    ...commitStatements(db,requestId,id,hash)
   )
   const result=await commitBatch(db,statements)
   return batchFailure(result)??json({saved:true})
  }
  if(path==='/api/media'){
   if(req.method!=='POST')return json({error:'Unknown action'},404)
   if(!admin)return denied()
   const body=await req.json().catch(()=>null)
   const w=body?.week
   const caption=typeof body?.caption==='string'?body.caption.trim():''
   const credit=typeof body?.credit==='string'?body.credit.trim():''
   if(!Number.isInteger(w)||w<1||w>campaign.weeks||!caption||caption.length>500||!credit||credit.length>180)
    return json({error:'Check the week and required fields'},400)
   const supplied=suppliedRequestId(req,body)
   if(supplied===null)return json({error:'Use a valid request ID.'},400)
   if(body.id!==undefined&&body.id!==null&&(typeof body.id!=='string'||!mediaIdPattern.test(body.id)))
    return json({error:'Check the week and required fields'},400)
   const requestIdForMedia=supplied||crypto.randomUUID()
   const mediaId=body.id?body.id.toLowerCase():await generatedMediaId(id,requestIdForMedia)
   const hash=await requestHash(['media-add',id,actorId,w,mediaId,caption,credit])
   const write=await writeKey(req,body,hash,requestIdForMedia)
   if(write.response)return write.response
   if(write.idempotent)return json({id:mediaId,week:w,caption,credit,idempotent:true})
   const pick=await db.prepare('SELECT owner FROM records WHERE campaign=? AND week=?').bind(id,w).first()
   if(!pick)return json({error:'Pick missing for that week'},409)
   if(await db.prepare('SELECT 1 FROM media WHERE campaign=? AND id=?').bind(id,mediaId).first())
    return json({error:'Media ID already exists in this club'},409)
   const requestId=write.requestId,claimId=write.claimId,next=write.revision+1,time=new Date().toISOString()
   const head=await reservePickHead(db,id,w)
   const statements=[
    claimStatement(db,id,next,claimId),
    ...coverageStatements(db,id,time),
    db.prepare(`INSERT INTO media(campaign,id,week,caption,credit) SELECT ?,?,?,?,? WHERE ${claimExists()}`)
     .bind(id,mediaId,w,caption,credit,id,next,claimId)
   ]
   if(head.missing)statements.push(pickHeadStatement(db,id,w,head.pickId,{next,claimId}))
   statements.push(
    eventStatement(db,{
     campaign:id,scope:'pick',week:w,pickId:head.pickId,occurredAt:time,actorId,contributorId:stableId(pick.owner),
     entityType:'media',entityId:mediaId,action:'created',requestId,hash,
     changes:[{field:'media',change:'added',ref:mediaId,week:w}],expectedRevision:next,claimId,
     condition:'AND EXISTS(SELECT 1 FROM media WHERE campaign=? AND id=?)',conditionArgs:[id,mediaId]
    }),
    ...commitStatements(db,requestId,id,hash)
   )
   const result=await commitBatch(db,statements)
   const failure=batchFailure(result)
   return failure??json({id:mediaId,week:w,caption,credit})
  }
  const mediaRef=path.match(/^\/api\/media\/([0-9a-fA-F-]{36})$/)
  if(mediaRef){
   if(req.method!=='DELETE')return json({error:'Unknown action'},404)
   if(!admin)return denied()
   const mediaId=mediaRef[1].toLowerCase()
   if(!mediaIdPattern.test(mediaId))return json({error:'Media reference not found'},404)
   const hash=await requestHash(['media-remove',id,actorId,mediaId])
   const write=await writeKey(req,null,hash)
   if(write.response)return write.response
   if(write.idempotent)return json({removed:true,idempotent:true})
   const ref=await db.prepare('SELECT m.week,r.owner FROM media m JOIN records r ON r.campaign=m.campaign AND r.week=m.week WHERE m.campaign=? AND m.id=?').bind(id,mediaId).first()
   if(!ref)return json({error:'Media reference not found'},404)
   const requestId=write.requestId,claimId=write.claimId,next=write.revision+1,time=new Date().toISOString()
   const head=await reservePickHead(db,id,ref.week)
   const statements=[
    claimStatement(db,id,next,claimId),
    ...coverageStatements(db,id,time),
    db.prepare(`DELETE FROM media WHERE campaign=? AND id=? AND ${claimExists()}`).bind(id,mediaId,id,next,claimId)
   ]
   if(head.missing)statements.push(pickHeadStatement(db,id,ref.week,head.pickId,{next,claimId}))
   statements.push(
    eventStatement(db,{
     campaign:id,scope:'pick',week:ref.week,pickId:head.pickId,occurredAt:time,actorId,contributorId:stableId(ref.owner),
     entityType:'media',entityId:mediaId,action:'removed',requestId,hash,
     changes:[{field:'media',change:'removed',ref:mediaId,week:ref.week}],expectedRevision:next,claimId,
     condition:'AND NOT EXISTS(SELECT 1 FROM media WHERE campaign=? AND id=?)',conditionArgs:[id,mediaId]
    }),
    ...commitStatements(db,requestId,id,hash)
   )
   const result=await commitBatch(db,statements)
   return batchFailure(result)??json({removed:true})
  }
  if(path==='/api/streaming-link'){
   if(req.method!=='POST')return json({error:'Unknown action'},404)
   const body=await req.json().catch(()=>null)
   const w=body?.week,provider=body?.provider
   if(!Number.isInteger(w)||w<1||w>campaign.weeks||!['spotify','appleMusic'].includes(provider))return json({error:'Choose Spotify or Apple Music for this week.'},400)
   if(!canWrite(w))return denied()
   let url
   try{url=normalizeStreamingUrl(body.url??'','spotify'===provider?'spotify':'appleMusic')}
   catch(error){return json({error:error.message},400)}
   if(!url)return json({error:'Enter a complete album link.'},400)
   const pick=await db.prepare('SELECT owner FROM records WHERE campaign=? AND week=?').bind(id,w).first()
   if(!pick)return json({error:'Choose an album for that week first.'},409)
   const hash=await requestHash(['streaming-link',id,actorId,w,provider,url])
   const write=await writeKey(req,body,hash)
   if(write.response)return write.response
   if(write.idempotent)return json({saved:true,week:w,provider,url,idempotent:true})
   const existing=await db.prepare('SELECT release_id,status,tracks,spotify_url,spotify_source,apple_music_url,apple_music_source FROM release_details WHERE campaign=? AND week=?').bind(id,w).first()
   const prefix=provider==='spotify'?'spotify':'apple_music'
   if(existing?.[prefix+'_url'])return json({error:(provider==='spotify'?'Spotify':'Apple Music')+' already has a link for this album.'},409)
   const nextDetail=existing?{...existing}:{release_id:'',status:'manual',tracks:'[]',spotify_url:'',spotify_source:'',apple_music_url:'',apple_music_source:''}
   nextDetail[prefix+'_url']=url;nextDetail[prefix+'_source']='manual'
   const requestId=write.requestId,claimId=write.claimId,next=write.revision+1,time=new Date().toISOString()
   const head=await reservePickHead(db,id,w)
   const statements=[
    claimStatement(db,id,next,claimId),
    ...coverageStatements(db,id,time),
    db.prepare(`INSERT INTO release_details(campaign,week,release_id,status,tracks,spotify_url,spotify_source,apple_music_url,apple_music_source,updated)
      SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${claimExists()} AND EXISTS(SELECT 1 FROM campaigns WHERE id=? AND roster=?)
      ON CONFLICT(campaign,week) DO UPDATE SET release_id=excluded.release_id,status=excluded.status,tracks=excluded.tracks,spotify_url=excluded.spotify_url,spotify_source=excluded.spotify_source,apple_music_url=excluded.apple_music_url,apple_music_source=excluded.apple_music_source,updated=excluded.updated`)
     .bind(id,w,nextDetail.release_id,nextDetail.status,nextDetail.tracks,nextDetail.spotify_url,nextDetail.spotify_source,nextDetail.apple_music_url,nextDetail.apple_music_source,time,id,next,claimId,id,roster)
   ]
   if(head.missing)statements.push(pickHeadStatement(db,id,w,head.pickId,{next,claimId}))
   statements.push(
    eventStatement(db,{
     campaign:id,scope:'pick',week:w,pickId:head.pickId,occurredAt:time,actorId,contributorId:stableId(pick.owner),
     entityType:'release',entityId:head.pickId,action:'updated',requestId,hash,
     changes:[{field:'streaming.'+provider,change:'added',provider,source:'manual',previousSource:'cleared'}],expectedRevision:next,claimId,
     condition:'AND EXISTS(SELECT 1 FROM release_details WHERE campaign=? AND week=? AND '+prefix+'_url=? AND '+prefix+'_source=\'manual\') AND EXISTS(SELECT 1 FROM campaigns WHERE id=? AND roster=?)',
     conditionArgs:[id,w,url,id,roster]
    }),
    ...commitStatements(db,requestId,id,hash)
   )
   const result=await commitBatch(db,statements)
   return batchFailure(result)??json({saved:true,week:w,provider,url})
  }
  if(path==='/api/track-like'){
   if(req.method!=='POST')return json({error:'Unknown action'},404)
   const body=await req.json().catch(()=>null)
   const w=body?.week,trackId=typeof body?.trackId==='string'?body.trackId.trim():'',liked=body?.liked
   const suppliedPickId=typeof body?.pickId==='string'?body.pickId.trim().toLowerCase():''
   if(!Number.isInteger(w)||w<1||w>campaign.weeks||!trackMarks.validTrackKey(trackId)||typeof liked!=='boolean'||
      (body?.pickId!==undefined&&body?.pickId!==null&&body?.pickId!==''&&!mediaIdPattern.test(suppliedPickId)))
    return json({error:'Choose a track and whether to like it.'},400)
   if(!canWrite(w))return denied()
   const existingHead=await db.prepare('SELECT pick_id FROM pick_heads WHERE campaign=? AND week=?').bind(id,w).first()
   const reserved=existingHead?null:await reservePickHead(db,id,w)
   const targetPickId=suppliedPickId||existingHead?.pick_id||reserved.pickId
   const hash=await requestHash(['track-like',id,actorId,w,targetPickId,trackId,liked])
   const write=await writeKey(req,body,hash)
   if(write.response)return write.response
   if(write.idempotent)return json({
    saved:true,liked,trackId,pickId:targetPickId,idempotent:true,revision:await currentRevision(db,id)
   })
   if(existingHead?suppliedPickId!==existingHead.pick_id:Boolean(suppliedPickId))return stale()
   const pick=await db.prepare('SELECT owner FROM records WHERE campaign=? AND week=?').bind(id,w).first()
   if(!pick)return json({error:'Choose an album for that week first.'},409)
   const detail=await db.prepare('SELECT tracks FROM release_details WHERE campaign=? AND week=?').bind(id,w).first()
   const tracks=detail?storedTracks(detail.tracks):[]
   const allowed=trackMarks.stableTrackKeys(tracks)
   const existing=await db.prepare(`SELECT 1 FROM track_like_marks
    WHERE campaign=? AND week=? AND pick_id=? AND member=? AND track_id=?`).bind(id,w,targetPickId,me,trackId).first()
   if((liked||!existing)&&!allowed.includes(trackId))
    return json({error:'That track is no longer on this album’s tracklist. Refresh and try again.'},409)
   if(liked===Boolean(existing))
    return json({saved:true,liked,trackId,pickId:targetPickId,unchanged:true,revision:write.revision})
   const label=liked?trackMarks.trackLabel(tracks[allowed.indexOf(trackId)],tracks):''
   if(label.length>240)return json({error:'That track label is too long to mark.'},400)
   const requestId=write.requestId,claimId=write.claimId,next=write.revision+1,time=new Date().toISOString()
   const head=existingHead?{pickId:existingHead.pick_id,missing:false}:reserved
   const statements=[claimStatement(db,id,next,claimId),...coverageStatements(db,id,time)]
   if(head.missing)statements.push(pickHeadStatement(db,id,w,head.pickId,{next,claimId}))
   if(liked){
    statements.push(db.prepare(`INSERT INTO track_like_marks(campaign,week,pick_id,member,track_id,label,updated)
     SELECT ?,?,?,?,?,?,? WHERE ${claimExists()} AND EXISTS(SELECT 1 FROM campaigns WHERE id=? AND roster=?)
     AND EXISTS(SELECT 1 FROM records WHERE campaign=? AND week=?)
     AND EXISTS(SELECT 1 FROM release_details WHERE campaign=? AND week=? AND tracks=?)
     AND EXISTS(SELECT 1 FROM pick_heads WHERE campaign=? AND week=? AND pick_id=?)
     ON CONFLICT(campaign,week,pick_id,member,track_id) DO UPDATE SET label=excluded.label,updated=excluded.updated`)
     .bind(id,w,targetPickId,me,trackId,label,time,id,next,claimId,id,roster,id,w,id,w,detail.tracks,id,w,targetPickId))
   }else{
    statements.push(db.prepare(`DELETE FROM track_like_marks WHERE campaign=? AND week=? AND pick_id=? AND member=? AND track_id=?
     AND ${claimExists()} AND EXISTS(SELECT 1 FROM campaigns WHERE id=? AND roster=?)`)
     .bind(id,w,targetPickId,me,trackId,id,next,claimId,id,roster))
   }
   statements.push(
    eventStatement(db,{
     campaign:id,scope:'pick',week:w,pickId:targetPickId,occurredAt:time,actorId,contributorId:actorId,
     entityType:'reaction',entityId:targetPickId+':'+actorId,action:'updated',requestId,hash,
     changes:[{field:'trackLike',change:liked?'added':'removed',ref:trackId}],expectedRevision:next,claimId,
     condition:liked
      ?'AND EXISTS(SELECT 1 FROM track_like_marks WHERE campaign=? AND week=? AND pick_id=? AND member=? AND track_id=? AND updated=?) AND EXISTS(SELECT 1 FROM campaigns WHERE id=? AND roster=?)'
      :'AND NOT EXISTS(SELECT 1 FROM track_like_marks WHERE campaign=? AND week=? AND pick_id=? AND member=? AND track_id=?) AND EXISTS(SELECT 1 FROM campaigns WHERE id=? AND roster=?)',
     conditionArgs:liked?[id,w,targetPickId,me,trackId,time,id,roster]:[id,w,targetPickId,me,trackId,id,roster]
    }),
    ...commitStatements(db,requestId,id,hash)
   )
   const result=await commitBatch(db,statements)
   return batchFailure(result)??json({
    saved:true,liked,trackId,pickId:targetPickId,label,revision:next,updated:time
   })
  }
  if(path==='/api/interaction'){
   if(req.method!=='POST')return json({error:'Unknown action'},404)
   const body=await req.json().catch(()=>null)
   const w=body?.week,target=body?.target
   if(!Number.isInteger(w)||w<1||w>campaign.weeks||!Object.hasOwn(interactionLabels,target))
    return json({error:'Choose a listening link to record.'},400)
   if(!visibleWeeks.includes(w))return denied()
   const hash=await requestHash(['interaction',id,actorId,w,target])
   const write=await writeKey(req,body,hash)
   if(write.response)return write.response
   if(write.idempotent)return json({saved:true,idempotent:true})
   const pick=await db.prepare('SELECT owner,link FROM records WHERE campaign=? AND week=?').bind(id,w).first()
   if(!pick)return json({error:'That listening link is no longer available.'},409)
   const providerColumn=target==='spotify'?'spotify_url':target==='appleMusic'?'apple_music_url':null
   if(target==='album'){
    if(!pick.link)return json({error:'That listening link is no longer available.'},409)
   }else{
    const details=await db.prepare('SELECT '+providerColumn+' AS url FROM release_details WHERE campaign=? AND week=?').bind(id,w).first()
    if(!details?.url)return json({error:'That listening link is no longer available.'},409)
   }
   const requestId=write.requestId,time=new Date().toISOString()
   const condition=target==='album'
    ?'AND EXISTS(SELECT 1 FROM records WHERE campaign=? AND week=? AND link<>\'\')'
    :'AND EXISTS(SELECT 1 FROM release_details WHERE campaign=? AND week=? AND '+providerColumn+'<>\'\')'
   const head=await reservePickHead(db,id,w)
   const statements=[...coverageStatements(db,id,time)]
   if(head.missing)statements.push(pickHeadStatement(db,id,w,head.pickId))
   statements.push(
    eventStatement(db,{
     campaign:id,scope:'pick',week:w,pickFromHead:true,entityIdFromHeadSuffix:':'+target,
     occurredAt:time,actorId,contributorId:stableId(pick.owner),
     entityType:'interaction',action:'clicked',requestId,hash,
     changes:[{field:'link',change:'clicked',target,label:interactionLabels[target]}],
     condition,conditionArgs:[id,w]
    }),
    ...commitStatements(db,requestId,id,hash)
   )
   const result=await commitBatch(db,statements)
   return batchFailure(result)??json({saved:true})
  }
  if(req.method!=='POST'||!['/api/pick','/api/review','/api/assign','/api/theme'].includes(path))return json({error:'Unknown action'},404)
  const body=await req.json().catch(()=>null)
  const w=body?.week
  const bad=()=>json({error:'Check the week and required fields'},400)
  if(!Number.isInteger(w)||w<1||w>campaign.weeks)return bad()
  if(!canWrite(w))return denied()
  const field=k=>typeof body[k]==='string'?body[k].trim():''
  if(path==='/api/assign'){
   if(me!==0)return json({error:'Owner only'},403)
   if(!Number.isInteger(body.member)||!lineup(w).includes(body.member))return bad()
   const hash=await requestHash(['assign',id,actorId,w,body.member])
   const write=await writeKey(req,body,hash)
   if(write.response)return write.response
   if(write.idempotent)return json({saved:true,idempotent:true})
   const selected=await db.prepare('SELECT member FROM selectors WHERE campaign=? AND week=?').bind(id,w).first()
   const current=selected&&lineup(w).includes(selected.member)?selected.member:rotation(w)
   if(current===body.member)return json({saved:true,unchanged:true})
   const head=await db.prepare('SELECT pick_id FROM pick_heads WHERE campaign=? AND week=?').bind(id,w).first()
   const requestId=write.requestId,claimId=write.claimId,next=write.revision+1,time=new Date().toISOString()
   const result=await commitBatch(db,[
    claimStatement(db,id,next,claimId),
    ...coverageStatements(db,id,time),
    db.prepare(`INSERT INTO selectors(campaign,week,member) SELECT ?,?,? WHERE ${claimExists()} AND EXISTS(SELECT 1 FROM campaigns WHERE id=? AND roster=?) ON CONFLICT(campaign,week) DO UPDATE SET member=excluded.member`)
     .bind(id,w,body.member,id,next,claimId,id,roster),
    eventStatement(db,{
     campaign:id,scope:'week',week:w,pickId:head?.pick_id??null,occurredAt:time,actorId,contributorId:stableId(body.member),
     entityType:'assignment',entityId:String(w),action:'updated',requestId,hash,
     changes:[{field:'selector',change:'changed',from:stableId(current),to:stableId(body.member)}],expectedRevision:next,claimId,
     condition:'AND EXISTS(SELECT 1 FROM selectors WHERE campaign=? AND week=? AND member=?) AND EXISTS(SELECT 1 FROM campaigns WHERE id=? AND roster=?)',
     conditionArgs:[id,w,body.member,id,roster]
    }),
    ...commitStatements(db,requestId,id,hash)
   ])
   return batchFailure(result)??json({saved:true})
  }
  if(path==='/api/theme'){
   if(me!==0)return json({error:'Owner only'},403)
   if(typeof body.theme!=='string'||field('theme').length>64)return bad()
   const month=date(w,campaign).slice(0,7),theme=field('theme')
   const hash=await requestHash(['theme',id,actorId,w,month,theme])
   const write=await writeKey(req,body,hash)
   if(write.response)return write.response
   if(write.idempotent)return json({saved:true,idempotent:true})
   const existing=await db.prepare('SELECT theme FROM monthly WHERE campaign=? AND month=?').bind(id,month).first()
   const old=existing?.theme??''
   if(old===theme)return json({saved:true,unchanged:true})
   const requestId=write.requestId,claimId=write.claimId,next=write.revision+1,time=new Date().toISOString()
   const kind=!old?'added':!theme?'removed':'changed'
   const action=!old?'created':!theme?'removed':'updated'
   const mutation=theme
    ?db.prepare(`INSERT INTO monthly(campaign,month,theme) SELECT ?,?,? WHERE ${claimExists()} ON CONFLICT(campaign,month) DO UPDATE SET theme=excluded.theme`)
     .bind(id,month,theme,id,next,claimId)
    :db.prepare(`DELETE FROM monthly WHERE campaign=? AND month=? AND ${claimExists()}`).bind(id,month,id,next,claimId)
   const result=await commitBatch(db,[
    claimStatement(db,id,next,claimId),
    ...coverageStatements(db,id,time),
    mutation,
    eventStatement(db,{
     campaign:id,scope:'month',week:null,occurredAt:time,actorId,contributorId:null,
     entityType:'theme',entityId:month,action,requestId,hash,
     changes:[{field:'theme',change:kind,from:old||null,to:theme||null}],expectedRevision:next,claimId,
     condition:theme
      ?'AND EXISTS(SELECT 1 FROM monthly WHERE campaign=? AND month=? AND theme=?)'
      :'AND NOT EXISTS(SELECT 1 FROM monthly WHERE campaign=? AND month=?)',
     conditionArgs:theme?[id,month,theme]:[id,month]
    }),
    ...commitStatements(db,requestId,id,hash)
   ])
   return batchFailure(result)??json({saved:true})
  }
  if(path==='/api/pick'){
   const assigned=await db.prepare('SELECT '+ownerSql+' AS owner').bind(id,w,JSON.stringify(lineup(w)),rotation(w)).first()
   const assignedOwner=assigned.owner
   if(me!==0&&assignedOwner!==me)return json({error:'Only the selector can pick'},403)
   const title=field('title'),artist=field('artist'),link=field('link'),note=field('note')
   if(!title||!artist||title.length>180||artist.length>180||note.length>2000||link.length>1000||
    (link&&(!URL.canParse(link)||new URL(link).protocol!=='https:')))return bad()
   const releaseProvided=Object.hasOwn(body,'releaseId'),hasManualSpotify=Object.hasOwn(body,'manualSpotify'),hasManualApple=Object.hasOwn(body,'manualAppleMusic')
   let requestedReleaseId=field('releaseId')
   const fallbackRelease=/^(?:itunes|deezer):\d{1,15}$/i.test(requestedReleaseId)
   if(releaseProvided&&requestedReleaseId&&!mediaIdPattern.test(requestedReleaseId)&&!fallbackRelease)
    return json({error:'Choose a valid release ID.'},400)
   requestedReleaseId=requestedReleaseId.toLowerCase()
   let manualSpotify='',manualAppleMusic=''
   try{
    if(hasManualSpotify)manualSpotify=normalizeStreamingUrl(body.manualSpotify??'','spotify')
    if(hasManualApple)manualAppleMusic=normalizeStreamingUrl(body.manualAppleMusic??'','appleMusic')
   }catch(error){
    if(error instanceof AlbumCatalogError)return json({error:error.message},400)
    throw error
   }
   const enrich=body.catalogEnrichment===true&&typeof catalog.enrichRelease==='function'
   const requestParts=['pick',id,actorId,w,title,artist,link,note,releaseProvided,requestedReleaseId,
    hasManualSpotify,manualSpotify,hasManualApple,manualAppleMusic,body.replace===true]
   if(enrich)requestParts.push('catalog-enrichment')
   const hash=await requestHash(requestParts)
   const write=await writeKey(req,body,hash)
   if(write.response)return write.response
   if(write.idempotent)return json({saved:true,idempotent:true})
   const existing=await db.prepare('SELECT title,artist,link,note,owner,updated FROM records WHERE campaign=? AND week=?').bind(id,w).first()
   const existingDetail=await db.prepare(`SELECT d.*,p.details AS provenance FROM release_details d
    LEFT JOIN release_catalog_provenance p ON p.campaign=d.campaign AND p.week=d.week AND p.release_id=d.release_id
    WHERE d.campaign=? AND d.week=?`).bind(id,w).first()
   const existingHead=await db.prepare('SELECT pick_id FROM pick_heads WHERE campaign=? AND week=?').bind(id,w).first()
   const replacing=Boolean(existing)&&body.replace===true
   const previousDetail=replacing?null:existingDetail
   const reviewed=Boolean(existing)&&Boolean(await db.prepare('SELECT 1 FROM reactions WHERE campaign=? AND week=? LIMIT 1').bind(id,w).first())
   if(reviewed)
    return json({error:'Pick missing or already reviewed. Refresh the page.'},409)
   let releaseDetails=null,incomingProvenance=null,automaticLinks={spotify:'',appleMusic:''},releaseUnavailable=false
   if(releaseProvided&&requestedReleaseId){
    try{
     const incoming=enrich?await catalog.enrichRelease(requestedReleaseId,{signal:req.signal,verifyArtwork:true})
      :fallbackRelease?await catalog.fallbackRelease(requestedReleaseId):await catalog.release(requestedReleaseId)
     const merged=mergeReleaseMetadata(previousDetail,incoming,requestedReleaseId)
     const verifiedProvenance=incoming.provenance?validateCatalogProvenance(incoming.provenance,requestedReleaseId):null
     releaseDetails=merged.row
     incomingProvenance=verifiedProvenance
     automaticLinks=merged.automatic
    }
    catch(error){
     if(error instanceof AlbumCatalogError&&error.code==='validation')return json({error:error.message},400)
     releaseUnavailable=true
    }
   }
   let detail=previousDetail?{...previousDetail}:null
   const detailTarget=()=>detail??={release_id:'',status:'manual',tracks:'[]',spotify_url:'',spotify_source:'',apple_music_url:'',apple_music_source:''}
   if(releaseProvided){
    if(!requestedReleaseId){
     detail=detailTarget();detail.release_id='';detail.status='manual';detail.tracks='[]'
     if(detail.spotify_source!=='manual'){detail.spotify_url='';detail.spotify_source=''}
     if(detail.apple_music_source!=='manual'){detail.apple_music_url='';detail.apple_music_source=''}
    }else if(releaseDetails){
     detail={...releaseDetails}
    }else if(previousDetail?.release_id!==requestedReleaseId){
     detail=detailTarget();detail.release_id=requestedReleaseId;detail.status='unavailable';detail.tracks='[]'
     if(detail.spotify_source!=='manual'){detail.spotify_url='';detail.spotify_source=''}
     if(detail.apple_music_source!=='manual'){detail.apple_music_url='';detail.apple_music_source=''}
    }
   }
   if(hasManualSpotify){
    detail=detailTarget()
    if(manualSpotify){detail.spotify_url=manualSpotify;detail.spotify_source='manual'}
    else if(detail.spotify_source==='manual'){
     const automatic=releaseDetails&&requestedReleaseId&&detail.release_id===requestedReleaseId?automaticLinks.spotify:''
     detail.spotify_url=automatic;detail.spotify_source=automatic?'musicbrainz':''
    }
   }
   if(hasManualApple){
    detail=detailTarget()
    if(manualAppleMusic){detail.apple_music_url=manualAppleMusic;detail.apple_music_source='manual'}
    else if(detail.apple_music_source==='manual'){
     const automatic=releaseDetails&&requestedReleaseId&&detail.release_id===requestedReleaseId?automaticLinks.appleMusic:''
     detail.apple_music_url=automatic;detail.apple_music_source=automatic?'musicbrainz':''
    }
   }
   const previousProvenance=detail?.release_id===previousDetail?.release_id?savedProvenance(previousDetail):null
   let provenance=incomingProvenance??previousProvenance
   if(provenance){
    const streaming={}
    for(const [key,prefix] of [['spotify','spotify'],['appleMusic','apple_music']]){
     const source=detail[prefix+'_source']
     if(source!=='musicbrainz'||!detail[prefix+'_url'])continue
     const provider=detail[prefix+'_url']===previousDetail?.[prefix+'_url']&&previousProvenance?.streaming[key]
      ?previousProvenance.streaming[key]:incomingProvenance?.streaming[key]
     if(provider)streaming[key]=provider
    }
    provenance={...provenance,streaming,
     tracks:detail.tracks===previousDetail?.tracks&&previousProvenance?.tracks?previousProvenance.tracks:provenance.tracks,
     artwork:incomingProvenance?.artwork??previousProvenance?.artwork??null}
   }
   const provenanceJson=provenance?JSON.stringify(provenance):null
   const provenanceChanged=provenanceJson!==(existingDetail?.provenance??null)
   const recordChanged=!existing||existing.title!==title||existing.artist!==artist||existing.link!==link||existing.note!==note
   const releaseChanged=changedDetail(existingDetail,detail)
   if(!recordChanged&&!releaseChanged&&!provenanceChanged&&!replacing)
    return json({saved:true,unchanged:true,metadataStatus:detail?.status??'none'})
   let pickId=crypto.randomUUID(),replacesPickId=null,head=null
   if(existing){
    head=existingHead?.pick_id?{pickId:existingHead.pick_id,missing:false}:await reservePickHead(db,id,w)
    if(replacing){replacesPickId=head.pickId;pickId=crypto.randomUUID()}
    else pickId=head.pickId
   }
   const eventChanges=[]
   if(!existing||recordChanged||replacing){
    const boundary=existing??{}
    for(const fieldName of ['title','artist'])eventChanges.push(publicChange(fieldName,boundary[fieldName],field(fieldName)))
    eventChanges.push(linkChange(boundary.link,link))
    eventChanges.push(publicChange('note',boundary.note,note))
   }
   if(releaseChanged)eventChanges.push(...detailChanges(existingDetail,detail))
   const cleanChanges=eventChanges.filter(Boolean)
   const requestId=write.requestId,claimId=write.claimId,next=write.revision+1,time=new Date().toISOString()
   const recordOwner=existing?existing.owner:assignedOwner
   const action=!existing?'created':replacing?'replaced':'updated'
   const statements=[claimStatement(db,id,next,claimId),...coverageStatements(db,id,time)]
   statements.push(db.prepare(`INSERT INTO records(campaign,week,title,artist,link,note,owner,updated)
    SELECT ?,?,?,?,?,?,?,? WHERE ${claimExists()} AND EXISTS(SELECT 1 FROM campaigns WHERE id=? AND roster=?)
    ON CONFLICT(campaign,week) DO UPDATE SET title=excluded.title,artist=excluded.artist,link=excluded.link,note=excluded.note,updated=excluded.updated
    WHERE NOT EXISTS(SELECT 1 FROM reactions WHERE campaign=? AND week=excluded.week)`)
    .bind(id,w,title,artist,link,note,recordOwner,time,id,next,claimId,id,roster,id))
   if(releaseChanged&&detail)statements.push(db.prepare(`INSERT INTO release_details(campaign,week,release_id,status,tracks,spotify_url,spotify_source,apple_music_url,apple_music_source,updated)
    SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${claimExists()}
    ON CONFLICT(campaign,week) DO UPDATE SET release_id=excluded.release_id,status=excluded.status,tracks=excluded.tracks,spotify_url=excluded.spotify_url,spotify_source=excluded.spotify_source,apple_music_url=excluded.apple_music_url,apple_music_source=excluded.apple_music_source,updated=excluded.updated`)
    .bind(id,w,detail.release_id,detail.status,detail.tracks,detail.spotify_url,detail.spotify_source,detail.apple_music_url,detail.apple_music_source,time,id,next,claimId))
   else if(releaseChanged)statements.push(db.prepare(`DELETE FROM release_details WHERE campaign=? AND week=? AND ${claimExists()}`)
    .bind(id,w,id,next,claimId))
   if(provenanceChanged&&provenanceJson)statements.push(db.prepare(`INSERT INTO release_catalog_provenance(campaign,week,release_id,details)
    SELECT ?,?,?,? WHERE ${claimExists()}
    ON CONFLICT(campaign,week) DO UPDATE SET release_id=excluded.release_id,details=excluded.details`)
    .bind(id,w,detail.release_id,provenanceJson,id,next,claimId))
   else if(provenanceChanged)statements.push(db.prepare(`DELETE FROM release_catalog_provenance
    WHERE campaign=? AND week=? AND ${claimExists()}`).bind(id,w,id,next,claimId))
   if(!existing)statements.push(db.prepare(`INSERT INTO pick_heads(campaign,week,pick_id) SELECT ?,?,? WHERE ${claimExists()}`).bind(id,w,pickId,id,next,claimId))
   else{
    if(head.missing)statements.push(pickHeadStatement(db,id,w,head.pickId,{next,claimId}))
    if(replacing)statements.push(db.prepare(`UPDATE pick_heads SET pick_id=? WHERE campaign=? AND week=? AND pick_id=? AND ${claimExists()}`).bind(pickId,id,w,replacesPickId,id,next,claimId))
   }
   statements.push(eventStatement(db,{
    campaign:id,scope:'pick',week:w,pickId,replacesPickId,occurredAt:time,actorId,
    contributorId:stableId(recordOwner),entityType:'pick',entityId:pickId,action,requestId,hash,changes:cleanChanges,
    expectedRevision:next,claimId,condition:'AND EXISTS(SELECT 1 FROM records WHERE campaign=? AND week=? AND updated=?)',conditionArgs:[id,w,time]
   }))
   statements.push(...commitStatements(db,requestId,id,hash))
   const result=await commitBatch(db,statements)
   return batchFailure(result)??json({saved:true,metadataStatus:detail?.status??'none',metadataUnavailable:releaseUnavailable&&!releaseDetails})
  }
  const reaction=field('reaction'),track=field('track')
  if(reaction.length>4000||track.length>180)return bad()
  const hash=await requestHash(['review',id,actorId,w,reaction,track])
  const write=await writeKey(req,body,hash)
  if(write.response)return write.response
  if(write.idempotent)return json({saved:true,idempotent:true,revision:await currentRevision(db,id)})
  const existing=await db.prepare('SELECT reaction,track,updated FROM reactions WHERE campaign=? AND week=? AND member=?').bind(id,w,me).first()
  if(!reaction&&(!existing||String(existing.reaction??'').trim()!==''))
   return json({error:'Write a reaction first.'},400)
  if(!existing&&!(await db.prepare('SELECT 1 FROM records WHERE campaign=? AND week=?').bind(id,w).first()))
   return json({error:'Pick missing or already reviewed. Refresh the page.'},409)
  const changes=[publicChange('reaction',existing?.reaction,reaction),publicChange('favoriteTrack',existing?.track,track)].filter(Boolean)
  if(!changes.length)return json({saved:true,unchanged:true,revision:write.revision})
  const requestId=write.requestId,claimId=write.claimId,next=write.revision+1,time=new Date().toISOString()
  const head=await reservePickHead(db,id,w)
  const statements=[
   claimStatement(db,id,next,claimId),
   ...coverageStatements(db,id,time),
   db.prepare(`INSERT INTO reactions(campaign,week,member,reaction,track,updated)
    SELECT ?,?,?,?,?,? WHERE ${claimExists()} AND EXISTS(SELECT 1 FROM records WHERE campaign=? AND week=?)
    AND EXISTS(SELECT 1 FROM campaigns WHERE id=? AND roster=?)
    ON CONFLICT(campaign,week,member) DO UPDATE SET reaction=excluded.reaction,track=excluded.track,updated=excluded.updated`)
    .bind(id,w,me,reaction,track,time,id,next,claimId,id,w,id,roster)
  ]
  if(head.missing)statements.push(pickHeadStatement(db,id,w,head.pickId,{next,claimId}))
  statements.push(
   eventStatement(db,{
    campaign:id,scope:'pick',week:w,pickId:head.pickId,occurredAt:time,actorId,contributorId:actorId,
    entityType:'reaction',entityId:head.pickId+':'+actorId,action:existing?'updated':'created',requestId,hash,changes,
    expectedRevision:next,claimId,condition:'AND EXISTS(SELECT 1 FROM reactions WHERE campaign=? AND week=? AND member=? AND updated=?) AND EXISTS(SELECT 1 FROM campaigns WHERE id=? AND roster=?)',
    conditionArgs:[id,w,me,time,id,roster]
   }),
   ...commitStatements(db,requestId,id,hash)
  )
  const result=await commitBatch(db,statements)
  return batchFailure(result)??json({saved:true,revision:next,updated:time})
 }
}
