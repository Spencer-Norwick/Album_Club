import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {runInNewContext} from 'node:vm'
import {local} from '../local.mjs'
import worker from '../worker.mjs'
import * as data from '../public/data.mjs'

const root=fileURLToPath(new URL('..',import.meta.url))
const source=readFileSync(join(root,'public/app.mjs'),'utf8').replace(/^import (.*) from .*$/m,'const $1=data')

function exportArchive(env,key,locationHref){
 const nodes={}
 const node=s=>nodes[s]??={value:'',textContent:'',innerHTML:'',children:[],replaceChildren(){},
  append(){},insertAdjacentHTML(){},addEventListener(){}}
 const document={querySelector:node,querySelectorAll:()=>[],createElement:()=>node('created')}
 class FileReader{
  async readAsDataURL(blob){
   this.result='data:image/jpeg;base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64')
   this.onload()
  }
 }
 const fetch=(path,init={})=>worker.fetch(new Request(new URL(path,'https://example.org'),init),env)
 const context={document,localStorage:{clubKey:''},location:{href:locationHref},fetch,FileReader,
  Response,Request,Blob,URL,Buffer,TextEncoder,setTimeout,crypto,data}
 return runInNewContext(source+`
  ;(async()=>{
   let output
   download=(ext,text)=>{output={ext,text}}
   key=${JSON.stringify(key)}
   await enter()
   archive()
   await $('#json').onclick()
   return output
  })()`,context)
}

function runRestore(t,snapshot){
 const dir=mkdtempSync(join(tmpdir(),'album-club-restore-tools-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const input=join(dir,'snapshot.json'),target=join(dir,'restored.sqlite')
 writeFileSync(input,JSON.stringify(snapshot))
 const result=spawnSync(process.execPath,[join(root,'restore.mjs'),input,target],{encoding:'utf8'})
 assert.equal(result.status,0,result.stderr||result.stdout)
 assert.match(result.stdout,/^Restored \d+ picks, \d+ reviews and \d+ covers\./)
 return target
}

async function seededClubs(){
 const env=local()
 const call=(id,key,path,body)=>worker.fetch(new Request('https://example.org/api/'+path,{
  method:body===undefined?'GET':'POST',
  headers:{Authorization:'Bearer '+key,'X-Campaign':String(id)},
  body:body===undefined?undefined:JSON.stringify(body)
 }),env)
 const created=await call(1,'A','campaigns',{
  name:'Fictional Year-End Club',start:'2026-12-21',weeks:4,members:[2,1]
 })
 assert.equal(created.status,200)
 const {id:yearEnd}=await created.json()
 env.DB.prepare('INSERT INTO campaign_tools(campaign,tool) VALUES(?,?)').bind(yearEnd,'wrapped').run()
 assert.equal((await call(1,'A','pick',{week:1,title:'January Echo',artist:'Fictional Trio'})).status,200)
 assert.equal((await call(1,'B','review',{week:1,reaction:'A bright opening.',track:'First Light'})).status,200)
 assert.equal((await call(yearEnd,'A','pick',{week:1,title:'Closing Hours',artist:'Fictional Quartet'})).status,200)
 assert.equal((await call(yearEnd,'B','review',{week:1,reaction:'A warm ending.',track:'Last Light'})).status,200)
 return {env,yearEnd}
}

function restoredDb(target){
 const env=local(target)
 return {
  env,
  rows:sql=>env.DB.prepare(sql).all().results.map(row=>({...row}))
 }
}

function club(env,id){
 return worker.fetch(new Request('https://example.org/api/club',{
  headers:{Authorization:'Bearer A','X-Campaign':String(id)}
 }),env)
}

test('OPS-02 exported EOY Wrapped opt-in survives CLI restore without leaking to Album Club 2027',async t=>{
 const {env,yearEnd}=await seededClubs()
 const exported=await exportArchive(env,'A','https://example.org/?club='+yearEnd)
 assert.equal(exported.ext,'json')
 const snapshot=JSON.parse(exported.text)
 assert.equal(snapshot.id,yearEnd)
 assert.deepEqual(snapshot.tools,['wrapped'])
 assert.deepEqual(snapshot.picks.map(pick=>pick.title),['Closing Hours'])

 const restored=restoredDb(runRestore(t,snapshot))
 assert.deepEqual(restored.rows('SELECT campaign,tool FROM campaign_tools ORDER BY campaign,tool'),
  [{campaign:yearEnd,tool:'wrapped'}])

 const restoredYearEnd=await club(restored.env,yearEnd)
 assert.equal(restoredYearEnd.status,200)
 const yearEndClub=await restoredYearEnd.json()
 assert.deepEqual(yearEndClub.tools,['wrapped'])
 assert.deepEqual(yearEndClub.picks.map(pick=>pick.title),['Closing Hours'])

 const restoredOriginal=await club(restored.env,1)
 assert.equal(restoredOriginal.status,200)
 const originalClub=await restoredOriginal.json()
 assert.deepEqual(originalClub.tools,[])
 assert.deepEqual(originalClub.picks,[])
})

test('OPS-02 exports without tools restore with no campaign flags',async t=>{
 const {env,yearEnd}=await seededClubs()
 const exported=await exportArchive(env,'A','https://example.org/?club='+yearEnd)
 const snapshot=JSON.parse(exported.text)
 assert.deepEqual(snapshot.tools,['wrapped'])
 delete snapshot.tools

 const restored=restoredDb(runRestore(t,snapshot))
 assert.deepEqual(restored.rows('SELECT campaign,tool FROM campaign_tools ORDER BY campaign,tool'),[])
 const legacyYearEnd=await club(restored.env,yearEnd)
 assert.equal(legacyYearEnd.status,200)
 const legacyClub=await legacyYearEnd.json()
 assert.deepEqual(legacyClub.tools,[])
 assert.deepEqual(legacyClub.picks.map(pick=>pick.title),['Closing Hours'])
 const legacyOriginal=await club(restored.env,1)
 assert.equal(legacyOriginal.status,200)
 assert.deepEqual((await legacyOriginal.json()).tools,[])

 const originalExport=await exportArchive(env,'A','https://example.org/?club=1')
 const originalSnapshot=JSON.parse(originalExport.text)
 assert.deepEqual(originalSnapshot.tools,[])
 const restoredOriginal=restoredDb(runRestore(t,originalSnapshot))
 assert.deepEqual(restoredOriginal.rows('SELECT campaign,tool FROM campaign_tools ORDER BY campaign,tool'),[])
 const originalView=await club(restoredOriginal.env,1)
 assert.equal(originalView.status,200)
 const originalClub=await originalView.json()
 assert.deepEqual(originalClub.tools,[])
 assert.deepEqual(originalClub.picks.map(pick=>pick.title),['January Echo'])
})
