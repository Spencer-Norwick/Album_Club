import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {createServer} from 'node:http'
import worker from './worker.mjs'
export function local(path=':memory:'){
 const db=new DatabaseSync(path)
 db.exec(readFileSync('schema.sql','utf8'))
 const values=args=>args.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x)
 return {CLUB:JSON.stringify(['A','B','C'].map((name,id)=>({id,name:'Listener '+name,key:name}))),
 DB:{prepare(sql){
  const s=db.prepare(sql)
  const bind=(...a)=>({all:()=>({results:s.all(...values(a))}),first:()=>s.get(...values(a)),
   run:()=>({meta:s.run(...values(a))}),_batch:()=>/^\s*(SELECT|PRAGMA)\b/i.test(sql)?
    {results:s.all(...values(a))}:{results:[],meta:s.run(...values(a))}})
  return {all:()=>({results:s.all()}),bind}
 },
 batch(q){
  db.exec('BEGIN IMMEDIATE')
  try{
   const results=q.map(statement=>statement._batch())
   db.exec('COMMIT')
   return results
  }catch(error){
   db.exec('ROLLBACK')
   throw error
  }
 }}}
}
if(import.meta.main){
 const env=local('demo.sqlite')
 const types={html:'text/html',css:'text/css',js:'text/javascript',mjs:'text/javascript',png:'image/png',svg:'image/svg+xml',webmanifest:'application/manifest+json',jpg:'image/jpeg'}
 createServer(async(req,res)=>{
 try{
 const url=new URL(req.url,'http://localhost')
 if(url.pathname.startsWith('/api/')){
 const parts=[];for await(const part of req)parts.push(part);const body=parts.length?Buffer.concat(parts):undefined
 const r=await worker.fetch(new Request(url,{method:req.method,headers:req.headers,body:body||undefined}),env)
 res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));return
 }
 if(url.pathname==='/'||url.pathname==='/prototype.html'){
  if(url.searchParams.get('view')==='simple'){
   const target=new URL('/simple',url)
   for(const [key,value] of url.searchParams)if(key!=='view')target.searchParams.append(key,value)
   res.writeHead(302,{Location:target.pathname+target.search});res.end();return
  }
  if(url.pathname==='/prototype.html'){res.writeHead(302,{Location:'/'+url.search});res.end();return}
 }
 if(url.pathname==='/simple.html'){res.writeHead(307,{Location:'/simple'+url.search});res.end();return}
 if(url.pathname==='/wrapped'){res.writeHead(307,{Location:'/wrapped.html'+url.search});res.end();return}
 const file=url.pathname==='/'?'prototype.html':url.pathname==='/simple'?'index.html':url.pathname.slice(1)
 if(!/^[\w./-]+$/.test(file)||file.includes('..'))throw Error()
 const data=readFileSync('public/'+file)
 res.setHeader('Content-Type',types[file.split('.').pop()]||'text/plain');res.end(data)
 }catch{res.writeHead(404);res.end()}
 }).listen(4321,'127.0.0.1',()=>console.log('http://127.0.0.1:4321'))
}
