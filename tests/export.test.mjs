import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {local} from '../local.mjs'
import worker from '../worker.mjs'
import * as data from '../public/data.mjs'

const source=readFileSync('public/app.mjs','utf8').replace(/^import (.*) from .*$/m,'const $1=data')

function browser(env,key){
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
 const storage={clubKey:''}
 const fetch=(path,init={})=>worker.fetch(new Request(new URL(path,'https://example.org'),init),env)
 const context={document,localStorage:storage,location:{href:'https://example.org/'},fetch,FileReader,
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

test('EXP-02 exports every pick, review and scheduled turn as versioned JSON',async()=>{
 const env=local()
 const post=(key,path,body)=>worker.fetch(new Request('https://example.org/api/'+path,{
  method:'POST',headers:{Authorization:'Bearer '+key},body:JSON.stringify(body)
 }),env)
 assert.equal((await post('A','assign',{week:7,member:2})).status,200)
 const picks=[
  {week:1,title:'Blue Hour',artist:'The Kiso Trio',link:'https://example.org/blue',note:'Snow on the platform.',owner:0},
  {week:2,title:'High Country',artist:'Mara Vale',link:'',note:'Road trip.',owner:1},
  {week:7,title:'Paper Lanterns',artist:'June Harbour',link:'https://example.org/lanterns',note:'Second half.',owner:2},
  {week:12,title:'Night Bus',artist:'Low Atlas',link:'',note:'Quiet outro.',owner:2}
 ]
 for(const pick of picks){
  const key=['A','B','C'][pick.owner]
  assert.equal((await post(key,'pick',pick)).status,200)
 }
 const reviews=[
  {week:1,member:0,reaction:'Snow on the platform.',track:'Blue Hour'},
  {week:1,member:1,reaction:'A slow warm start.',track:'Winter Line'},
  {week:1,member:2,reaction:'The last verse stayed with me.',track:''},
  {week:2,member:1,reaction:'Windows down.',track:'High Country'},
  {week:7,member:0,reaction:'Lanterns over the river.',track:'Northbound'},
  {week:7,member:2,reaction:'A bright ending.',track:'Paper Lanterns'}
 ]
 for(const {week,member,reaction,track} of reviews){
  assert.equal((await post(['A','B','C'][member],'review',{week,reaction,track})).status,200)
 }
 assert.equal((await post('A','theme',{week:1,theme:'Midwinter'})).status,200)
 assert.equal((await post('A','theme',{week:5,theme:'Thaw'})).status,200)
 const jpeg=readFileSync('docs/art/blue.jpg')
 assert.equal((await worker.fetch(new Request('https://example.org/api/cover/2',{
  method:'PUT',headers:{Authorization:'Bearer B'},body:jpeg
 }),env)).status,200)

 const result=await browser(env,'A')
 assert.equal(result.ext,'json')
 const exported=JSON.parse(result.text)
 const names=['Listener A','Listener B','Listener C']

 // The original club always has three members. Week seven is owned by C.
 assert.equal(exported.version,2)
 assert.equal(exported.id,1)
 assert.equal(exported.name,'Album Club 2027')
 assert.equal(exported.start,'2027-01-04')
 assert.equal(exported.weeks,52)
 assert.deepEqual(exported.members,names)
 assert.deepEqual(exported.assignments,[{week:7,member:2}])
 assert.deepEqual(exported.themes.toSorted((a,b)=>a.month.localeCompare(b.month)),[
  {month:'2027-01',theme:'Midwinter'},{month:'2027-02',theme:'Thaw'}
 ])
 assert.deepEqual(exported.covers,[2])
 assert.deepEqual(exported.artwork,{2:'data:image/jpeg;base64,'+jpeg.toString('base64')})
 assert.deepEqual(exported.policies,names.map(()=>({periods:[[1,52]],history:'joined',active:true})))

 const withoutTime=row=>{
  assert.match(row.updated,/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)
  const {updated,...rest}=row
  return rest
 }
 assert.deepEqual(exported.picks.map(withoutTime),picks)
 assert.deepEqual(exported.reviews.map(withoutTime).toSorted((a,b)=>a.week-b.week||a.member-b.member),reviews)

 const dates=Array.from({length:52},(_,i)=>new Date(Date.UTC(2027,0,4)+i*7*86400000).toISOString().slice(0,10))
 assert.deepEqual(exported.schedule,dates.map((day,i)=>({
  date:day,
  week:i+1,
  selector:names[i+1===7?2:i%3]
 })))
})
