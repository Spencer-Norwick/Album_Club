function json(data,status=200){
 return Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
}
export default {
 async fetch(req,env){
  const path=new URL(req.url).pathname
  if(!path.startsWith('/api/'))return env.ASSETS.fetch(req)
  if(!env.CLUB)return json({error:'Club not configured'},503)
  const members=JSON.parse(env.CLUB)
  const me=members.findIndex(m=>m.key && req.headers.get('Authorization')==='Bearer '+m.key)
  if(me<0)return json({error:'Check your member key'},401)
  const db=env.DB
  if(path==='/api/club' && req.method==='GET'){
   const [p,r]=await db.batch(['picks','reviews'].map(t=>db.prepare('SELECT * FROM '+t+' ORDER BY week')))
   return json({version:1,me,members:members.map(m=>m.name),picks:p.results,reviews:r.results})
  }
  if(req.method!=='POST'||!['/api/pick','/api/review'].includes(path))return json({error:'Unknown action'},404)
  const body=await req.json().catch(()=>null)
  const w=body?.week
  const bad=()=>json({error:'Check the week and required fields'},400)
  if(!Number.isInteger(w)||w<1||w>52)return bad()
  const field=k=>typeof body[k]==='string'?body[k].trim():''
  const time=new Date().toISOString()
  let sql,args
  if(path==='/api/pick'){
   if((w-1)%members.length!==me)return json({error:'Only the selector can pick'},403)
   const title=field('title'), artist=field('artist'), link=field('link'), note=field('note')
   if(!title||!artist||title.length>180||artist.length>180||note.length>2000||link.length>1000||
    (link&&(!URL.canParse(link)||new URL(link).protocol!=='https:')))return bad()
   sql='INSERT INTO picks VALUES(?,?,?,?,?,?,?) ON CONFLICT(week) DO UPDATE SET title=excluded.title,artist=excluded.artist,link=excluded.link,note=excluded.note,updated=excluded.updated WHERE NOT EXISTS(SELECT 1 FROM reviews WHERE week=excluded.week)'
   args=[w,title,artist,link,note,me,time]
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
