import {masterReady,setMaster,recoverOwner} from './recovery.mjs'
import {authenticate,cabinet,changeKey,digest,newKey} from './cabinet.mjs'
import {rosterFor,joined,readable,changeMembership} from './membership.mjs'
import {AlbumCatalogError,albumCatalog,normalizeStreamingUrl} from './album-catalog.mjs'
import {date} from './public/data.mjs'
const mediaIdPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const nameKey=value=>String(value??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()
function storedTracks(value){
 try{const tracks=JSON.parse(value);return Array.isArray(tracks)?tracks:[]}catch{return []}
}
function releaseDetailsView(row){
 return {week:row.week,releaseId:row.release_id,status:row.status,tracks:storedTracks(row.tracks),
  streaming:{spotify:{url:row.spotify_url,source:row.spotify_source},appleMusic:{url:row.apple_music_url,source:row.apple_music_source}},
  updated:row.updated}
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
   return json(await db.prepare('INSERT INTO campaigns(name,start,weeks,roster) VALUES(?,?,?,?) RETURNING id').bind(name,start,weeks,JSON.stringify([0,...members])).first())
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
    const result=await catalog.search(artist!==null||title!==null?{artist:artist??'',title:title??''}:url.searchParams.get('q'))
    return json(result)
   }catch(error){
    if(error instanceof AlbumCatalogError&&error.code==='validation')return json({error:error.message},400)
    return json({error:'MusicBrainz is busy. Your artist and album are still here. Try Search again, or save manually.'},502)
   }
  }
  const albumRelease=path.match(/^\/api\/album-release\/([^/]+)$/)
  if(albumRelease){
   if(req.method!=='GET')return json({error:'Unknown action'},404)
   if(!mediaIdPattern.test(albumRelease[1]))return json({error:'Choose a valid MusicBrainz release ID.'},400)
   try{return json(await catalog.release(albumRelease[1]))}
   catch(error){
    if(error instanceof AlbumCatalogError&&error.code==='validation')return json({error:error.message},400)
    return json({error:'Tracklist and streaming links are unavailable right now. Try again shortly or add links manually.'},502)
   }
  }
  const albumArt=path.match(/^\/api\/(album-art|album-group-art)\/([^/]+)$/)
  if(albumArt){
   if(req.method!=='GET')return json({error:'Unknown action'},404)
   const entityId=albumArt[2]
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entityId))
    return json({error:'Album artwork not found.'},404)
   try{
    const image=albumArt[1]==='album-group-art'?await catalog.groupArt(entityId):await catalog.art(entityId)
    if(!image)return json({error:'No front artwork available. Upload a cover instead.'},404)
    return new Response(image.bytes,{headers:{'Content-Type':image.type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
   }catch(error){
    if(error instanceof AlbumCatalogError&&error.code==='validation')return json({error:error.message},400)
    return json({error:'Front artwork is unavailable. Save the album or upload a cover.'},502)
   }
  }
  if(path==='/api/club' && req.method==='GET'){
   const names=new Map((await directory()).map(m=>[m.id,m.name]))
   const [p,r,a,t,c,m,tools,d]=await db.batch([
    'SELECT week,title,artist,link,note,owner,updated FROM records WHERE campaign=? ORDER BY week',
    'SELECT week,member,reaction,track,updated FROM reactions WHERE campaign=? ORDER BY week',
    'SELECT week,member FROM selectors WHERE campaign=?',
    'SELECT month,theme FROM monthly WHERE campaign=?',
    'SELECT week FROM artwork WHERE campaign=?',
    'SELECT id,week,caption,credit FROM media WHERE campaign=? ORDER BY week,id',
    'SELECT tool FROM campaign_tools WHERE campaign=? ORDER BY tool',
    'SELECT week,release_id,status,tracks,spotify_url,spotify_source,apple_music_url,apple_music_source,updated FROM release_details WHERE campaign=? ORDER BY week'
   ].map(sql=>db.prepare(sql).bind(id)))
   const visible=row=>visibleWeeks.includes(row.week)
   const months=new Set(visibleWeeks.map(w=>date(w,campaign).slice(0,7)))
   const participants=Object.fromEntries(visibleWeeks.map(w=>[w,lineup(w)]))
   const picks=p.results.filter(visible),reviews=r.results.filter(visible)
   const known=new Set([...Object.values(participants).flat(),...picks.map(p=>p.owner),...reviews.map(r=>r.member)])
   return json({version:2,...summary,visibleWeeks,participants,editableWeeks:visibleWeeks.filter(canWrite),
    membership:admin?entries:undefined,assignments:a.results.filter(x=>visible(x)&&participants[x.week].includes(x.member)),
    themes:t.results.filter(x=>months.has(x.month)),covers:c.results.filter(visible).map(x=>x.week),
    media:m.results.filter(visible),
    tools:tools.results.map(x=>x.tool),
    releaseDetails:d.results.filter(visible).map(releaseDetailsView),
    me,members:entries.map((m,i)=>known.has(i)?names.get(m.id):''),picks,reviews})
  }
  const ownerSql='COALESCE((SELECT member FROM selectors WHERE campaign=? AND week=? AND member IN (SELECT value FROM json_each(?))),?)'
  const cover=path.match(/^\/api\/cover\/(\d{1,2})$/)
  if(cover){
   const w=Number(cover[1])
   if(!visibleWeeks.includes(w))return denied()
   if(req.method==='GET'){
    const row=await db.prepare('SELECT jpeg FROM artwork WHERE campaign=? AND week=?').bind(id,w).first()
    if(!row)return json({error:'Missing cover'},404)
    // D1 BLOBs can be number arrays. Response would stringify them as CSV.
    const bytes=Array.isArray(row.jpeg)?new Uint8Array(row.jpeg):row.jpeg
    return new Response(bytes,{headers:{'Content-Type':'image/jpeg','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
   }
   if(!canWrite(w))return denied()
   if(req.method!=='PUT'||Number(req.headers.get('content-length'))>409600)return json({error:'Cover too large'},413)
   const jpeg=await req.arrayBuffer()
   if(!squareJpeg(new Uint8Array(jpeg)))return json({error:'Expected 800px square JPEG'},400)
   const result=await db.prepare('INSERT OR REPLACE INTO artwork SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM records WHERE campaign=? AND week=?) AND EXISTS(SELECT 1 FROM campaigns WHERE id=? AND roster=?) AND (?=0 OR ?='+ownerSql+')').bind(id,w,jpeg,id,w,id,roster,me,me,id,w,JSON.stringify(lineup(w)),rotation(w)).run()
   return result.meta.changes?json({saved:true}):json({error:'Pick missing or assignment changed'},403)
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
   const rawId=body.id??crypto.randomUUID()
   if(typeof rawId!=='string'||!mediaIdPattern.test(rawId))return json({error:'Check the week and required fields'},400)
   const mediaId=rawId.toLowerCase()
   const pick=await db.prepare('SELECT 1 FROM records WHERE campaign=? AND week=?').bind(id,w).first()
   if(!pick)return json({error:'Pick missing for that week'},409)
   const result=await db.prepare('INSERT OR IGNORE INTO media (campaign,id,week,caption,credit) VALUES (?,?,?,?,?)')
    .bind(id,mediaId,w,caption,credit).run()
   return result.meta.changes?json({id:mediaId,week:w,caption,credit}):json({error:'Media ID already exists in this club'},409)
  }
  const mediaRef=path.match(/^\/api\/media\/([0-9a-fA-F-]{36})$/)
  if(mediaRef){
   if(req.method!=='DELETE')return json({error:'Unknown action'},404)
   if(!admin)return denied()
   const mediaId=mediaRef[1].toLowerCase()
   if(!mediaIdPattern.test(mediaId))return json({error:'Media reference not found'},404)
   const result=await db.prepare('DELETE FROM media WHERE campaign=? AND id=?').bind(id,mediaId).run()
   return result.meta.changes?json({removed:true}):json({error:'Media reference not found'},404)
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
   const pick=await db.prepare('SELECT 1 FROM records WHERE campaign=? AND week=?').bind(id,w).first()
   if(!pick)return json({error:'Choose an album for that week first.'},409)
   const column=provider==='spotify'?'spotify_url':'apple_music_url'
   const sourceColumn=provider==='spotify'?'spotify_source':'apple_music_source'
   const sql=provider==='spotify'
    ?"INSERT INTO release_details (campaign,week,release_id,status,tracks,spotify_url,spotify_source,apple_music_url,apple_music_source,updated) VALUES (?,?,'','manual','[]',?,'manual','','',?) ON CONFLICT(campaign,week) DO UPDATE SET spotify_url=CASE WHEN release_details.spotify_url='' THEN excluded.spotify_url ELSE release_details.spotify_url END,spotify_source=CASE WHEN release_details.spotify_url='' THEN 'manual' ELSE release_details.spotify_source END,updated=CASE WHEN release_details.spotify_url='' THEN excluded.updated ELSE release_details.updated END"
    :"INSERT INTO release_details (campaign,week,release_id,status,tracks,spotify_url,spotify_source,apple_music_url,apple_music_source,updated) VALUES (?,?,'','manual','[]','','',?,'manual',?) ON CONFLICT(campaign,week) DO UPDATE SET apple_music_url=CASE WHEN release_details.apple_music_url='' THEN excluded.apple_music_url ELSE release_details.apple_music_url END,apple_music_source=CASE WHEN release_details.apple_music_url='' THEN 'manual' ELSE release_details.apple_music_source END,updated=CASE WHEN release_details.apple_music_url='' THEN excluded.updated ELSE release_details.updated END"
   await db.prepare(sql).bind(id,w,url,new Date().toISOString()).run()
   const stored=await db.prepare('SELECT '+column+' AS url,'+sourceColumn+' AS source FROM release_details WHERE campaign=? AND week=?').bind(id,w).first()
   if(!stored||stored.url!==url||stored.source!=='manual'){
    const label=provider==='spotify'?'Spotify':'Apple Music'
    return json({error:label+' already has a link for this album. Only its selector or the owner can replace it while album details are editable.'},409)
   }
   return json({saved:true,week:w,provider,url})
  }
  if(req.method!=='POST'||!['/api/pick','/api/review','/api/assign','/api/theme'].includes(path))return json({error:'Unknown action'},404)
  const body=await req.json().catch(()=>null)
  const w=body?.week
  const bad=()=>json({error:'Check the week and required fields'},400)
  if(!Number.isInteger(w)||w<1||w>campaign.weeks)return bad()
  if(!canWrite(w))return denied()
  const field=k=>typeof body[k]==='string'?body[k].trim():''
  const time=new Date().toISOString()
  if(path==='/api/assign'||path==='/api/theme'){
   if(me!==0)return json({error:'Owner only'},403)
   if(path==='/api/assign'){
    if(!Number.isInteger(body.member)||!lineup(w).includes(body.member))return bad()
    await db.prepare('INSERT OR REPLACE INTO selectors VALUES(?,?,?)').bind(id,w,body.member).run()
   }else{
    if(typeof body.theme!=='string'||field('theme').length>64)return bad()
    await db.prepare('INSERT OR REPLACE INTO monthly VALUES(?,?,?)').bind(id,date(w,campaign).slice(0,7),field('theme')).run()
   }
   return json({saved:true})
  }
  if(path==='/api/pick'){
   const {owner}=await db.prepare('SELECT '+ownerSql+' AS owner').bind(id,w,JSON.stringify(lineup(w)),rotation(w)).first()
   if(me!==0&&owner!==me)return json({error:'Only the selector can pick'},403)
   const title=field('title'), artist=field('artist'), link=field('link'), note=field('note')
   if(!title||!artist||title.length>180||artist.length>180||note.length>2000||link.length>1000||
    (link&&(!URL.canParse(link)||new URL(link).protocol!=='https:')))return bad()
   const releaseProvided=Object.hasOwn(body,'releaseId')
   let requestedReleaseId='',releaseDetails=null,releaseUnavailable=false
   if(releaseProvided){
    requestedReleaseId=field('releaseId')
    if(requestedReleaseId&&!mediaIdPattern.test(requestedReleaseId))
     return json({error:'Choose a valid MusicBrainz release ID.'},400)
    requestedReleaseId=requestedReleaseId.toLowerCase()
    if(requestedReleaseId){
     try{releaseDetails=await catalog.release(requestedReleaseId)}
     catch(error){
      if(error instanceof AlbumCatalogError&&error.code==='validation')return json({error:error.message},400)
      releaseUnavailable=true
     }
    }
   }
   const hasManualSpotify=Object.hasOwn(body,'manualSpotify'),hasManualApple=Object.hasOwn(body,'manualAppleMusic')
   let manualSpotify='',manualAppleMusic=''
   try{
    if(hasManualSpotify)manualSpotify=normalizeStreamingUrl(body.manualSpotify??'','spotify')
    if(hasManualApple)manualAppleMusic=normalizeStreamingUrl(body.manualAppleMusic??'','appleMusic')
   }catch(error){
    if(error instanceof AlbumCatalogError)return json({error:error.message},400)
    throw error
   }
   const recordSql='INSERT INTO records SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM campaigns WHERE id=? AND roster=?) AND '+ownerSql+'=? ON CONFLICT(campaign,week) DO UPDATE SET title=excluded.title,artist=excluded.artist,link=excluded.link,note=excluded.note,updated=excluded.updated WHERE NOT EXISTS(SELECT 1 FROM reactions WHERE campaign=? AND week=excluded.week)'
   const result=await db.prepare(recordSql).bind(id,w,title,artist,link,note,owner,time,id,roster,id,w,JSON.stringify(lineup(w)),rotation(w),owner,id).run()
   if(!result.meta.changes)return json({error:'Pick missing or already reviewed. Refresh the page.'},409)
   const existing=await db.prepare('SELECT release_id,status,tracks,spotify_url,spotify_source,apple_music_url,apple_music_source FROM release_details WHERE campaign=? AND week=?').bind(id,w).first()
   let detail=existing?{release_id:existing.release_id,status:existing.status,tracks:existing.tracks,spotify_url:existing.spotify_url,spotify_source:existing.spotify_source,apple_music_url:existing.apple_music_url,apple_music_source:existing.apple_music_source}:null
   const detailTarget=()=>detail??={release_id:'',status:'manual',tracks:'[]',spotify_url:'',spotify_source:'',apple_music_url:'',apple_music_source:''}
   if(releaseProvided){
    if(!requestedReleaseId){
     detail=detailTarget()
     detail.release_id=''
     detail.status='manual'
     detail.tracks='[]'
     if(detail.spotify_source!=='manual'){detail.spotify_url='';detail.spotify_source=''}
     if(detail.apple_music_source!=='manual'){detail.apple_music_url='';detail.apple_music_source=''}
    }else if(releaseDetails){
     detail=detailTarget()
     detail.release_id=requestedReleaseId
     detail.status='ready'
     detail.tracks=JSON.stringify(Array.isArray(releaseDetails.tracks)?releaseDetails.tracks:[])
     if(detail.spotify_source!=='manual'){
      detail.spotify_url=releaseDetails.streaming?.spotify??''
      detail.spotify_source=detail.spotify_url?'musicbrainz':''
     }
     if(detail.apple_music_source!=='manual'){
      detail.apple_music_url=releaseDetails.streaming?.appleMusic??''
      detail.apple_music_source=detail.apple_music_url?'musicbrainz':''
     }
    }else if(!existing||existing.release_id!==requestedReleaseId){
     detail=detailTarget()
     detail.release_id=requestedReleaseId
     detail.status='unavailable'
     detail.tracks='[]'
     if(detail.spotify_source!=='manual'){detail.spotify_url='';detail.spotify_source=''}
     if(detail.apple_music_source!=='manual'){detail.apple_music_url='';detail.apple_music_source=''}
    }
   }
   if(hasManualSpotify){
    detail=detailTarget()
    if(manualSpotify){detail.spotify_url=manualSpotify;detail.spotify_source='manual'}
    else if(detail.spotify_source==='manual'){
     const automatic=releaseDetails&&requestedReleaseId&&detail.release_id===requestedReleaseId?releaseDetails.streaming?.spotify??'':''
     detail.spotify_url=automatic;detail.spotify_source=automatic?'musicbrainz':''
    }
   }
   if(hasManualApple){
    detail=detailTarget()
    if(manualAppleMusic){detail.apple_music_url=manualAppleMusic;detail.apple_music_source='manual'}
    else if(detail.apple_music_source==='manual'){
     const automatic=releaseDetails&&requestedReleaseId&&detail.release_id===requestedReleaseId?releaseDetails.streaming?.appleMusic??'':''
     detail.apple_music_url=automatic;detail.apple_music_source=automatic?'musicbrainz':''
    }
   }
   if(detail){
    const upsert='INSERT INTO release_details (campaign,week,release_id,status,tracks,spotify_url,spotify_source,apple_music_url,apple_music_source,updated) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(campaign,week) DO UPDATE SET release_id=excluded.release_id,status=excluded.status,tracks=excluded.tracks,spotify_url=excluded.spotify_url,spotify_source=excluded.spotify_source,apple_music_url=excluded.apple_music_url,apple_music_source=excluded.apple_music_source,updated=excluded.updated'
    await db.prepare(upsert).bind(id,w,detail.release_id,detail.status,detail.tracks,detail.spotify_url,detail.spotify_source,detail.apple_music_url,detail.apple_music_source,time).run()
   }
   return json({saved:true,metadataStatus:detail?.status??'none',metadataUnavailable:releaseUnavailable&&!releaseDetails})
  }else{
   const reaction=field('reaction'),track=field('track')
   if(!reaction||reaction.length>4000||track.length>180)return bad()
   const result=await db.prepare('INSERT INTO reactions SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM records WHERE campaign=? AND week=?) AND EXISTS(SELECT 1 FROM campaigns WHERE id=? AND roster=?) ON CONFLICT(campaign,week,member) DO UPDATE SET reaction=excluded.reaction,track=excluded.track,updated=excluded.updated').bind(id,w,me,reaction,track,time,id,w,id,roster).run()
   return result.meta.changes?json({saved:true}):json({error:'Pick missing or already reviewed. Refresh the page.'},409)
  }
 }
}
