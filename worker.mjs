import {date} from './public/data.mjs'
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
function roster(secret){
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
  const path=new URL(req.url).pathname
  if(!path.startsWith('/api/'))return env.ASSETS.fetch(req)
  const members=roster(env.CLUB)
  if(!members)return json({error:'Club not configured'},503)
  const me=members.findIndex(m=>m.key && req.headers.get('Authorization')==='Bearer '+m.key)
  if(me<0)return json({error:'Check your member key'},401)
  const db=env.DB
  if(path==='/api/club' && req.method==='GET'){
   const [p,r,a,t,c]=await db.batch(['SELECT * FROM picks ORDER BY week','SELECT * FROM reviews ORDER BY week','SELECT * FROM assignments','SELECT * FROM themes','SELECT week FROM covers'].map(sql=>db.prepare(sql)))
   return json({version:2,assignments:a.results,themes:t.results,covers:c.results.map(x=>x.week),me,members:members.map(m=>m.name),picks:p.results,reviews:r.results})
  }
  const ownerSql='COALESCE((SELECT member FROM assignments WHERE week=?),?)'
  const cover=path.match(/^\/api\/cover\/(\d{1,2})$/)
  if(cover){
   const w=Number(cover[1])
   if(req.method==='GET'){
    const row=await db.prepare('SELECT jpeg FROM covers WHERE week=?').bind(w).first()
    return row?new Response(row.jpeg,{headers:{'Content-Type':'image/jpeg','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}}):json({error:'Missing cover'},404)
   }
   if(req.method!=='PUT'||Number(req.headers.get('content-length'))>409600)return json({error:'Cover too large'},413)
   const jpeg=await req.arrayBuffer()
   if(!squareJpeg(new Uint8Array(jpeg)))return json({error:'Expected 800px square JPEG'},400)
   const result=await db.prepare('INSERT OR REPLACE INTO covers SELECT ?,? WHERE EXISTS(SELECT 1 FROM picks WHERE week=?) AND (?=0 OR ?='+ownerSql+')').bind(w,jpeg,w,me,me,w,(w-1)%members.length).run()
   return result.meta.changes?json({saved:true}):json({error:'Pick missing or assignment changed'},403)
  }
  if(req.method!=='POST'||!['/api/pick','/api/review','/api/assign','/api/theme'].includes(path))return json({error:'Unknown action'},404)
  const body=await req.json().catch(()=>null)
  const w=body?.week
  const bad=()=>json({error:'Check the week and required fields'},400)
  if(!Number.isInteger(w)||w<1||w>52)return bad()
  const field=k=>typeof body[k]==='string'?body[k].trim():''
  const time=new Date().toISOString()
  let sql,args
  if(path==='/api/assign'||path==='/api/theme'){
   if(me!==0)return json({error:'Owner only'},403)
   if(path==='/api/assign'){
    if(!Number.isInteger(body.member)||!members[body.member])return bad()
    await db.prepare('INSERT OR REPLACE INTO assignments VALUES(?,?)').bind(w,body.member).run()
   }else{
    if(typeof body.theme!=='string'||field('theme').length>64)return bad()
    await db.prepare('INSERT OR REPLACE INTO themes VALUES(?,?)').bind(date(w).slice(0,7),field('theme')).run()
   }
   return json({saved:true})
  }
  if(path==='/api/pick'){
   const {owner}=await db.prepare('SELECT '+ownerSql+' AS owner').bind(w,(w-1)%members.length).first()
   if(me!==0&&owner!==me)return json({error:'Only the selector can pick'},403)
   const title=field('title'), artist=field('artist'), link=field('link'), note=field('note')
   if(!title||!artist||title.length>180||artist.length>180||note.length>2000||link.length>1000||
    (link&&(!URL.canParse(link)||new URL(link).protocol!=='https:')))return bad()
   sql='INSERT INTO picks SELECT ?,?,?,?,?,?,? WHERE '+ownerSql+'=? ON CONFLICT(week) DO UPDATE SET title=excluded.title,artist=excluded.artist,link=excluded.link,note=excluded.note,updated=excluded.updated WHERE NOT EXISTS(SELECT 1 FROM reviews WHERE week=excluded.week)'
   args=[w,title,artist,link,note,owner,time,w,(w-1)%members.length,owner]
  }else{
   const reaction=field('reaction'),track=field('track')
   if(!reaction||reaction.length>4000||track.length>180)return bad()
   sql='INSERT INTO reviews SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM picks WHERE week=?) ON CONFLICT(week,member) DO UPDATE SET reaction=excluded.reaction,track=excluded.track,updated=excluded.updated'
   args=[w,me,reaction,track,time,w]
  }
  const result=await db.prepare(sql).bind(...args).run()
  return result.meta.changes?json({saved:true}):json({error:'Pick missing or already reviewed. Refresh the page.'},409)
 }
}
