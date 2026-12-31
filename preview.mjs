import {readFileSync as read,writeFileSync} from 'node:fs'
const src=f=>read('public/'+f,'utf8')
const historyView=src('history-view.js')
const trackMarks=src('track-marks.js')
const releaseDisplay=src('release-display.js')
const albumSearch=src('album-search.js').replace('return globalThis.localStorage || null','return null')
const imageInput=src('image-input.js')
const inline=f=>'data:image/'+(f.endsWith('jpg')?'jpeg':'png')+';base64,'+read(f).toString('base64')
const mock=`
const previewTracks=[
 {discNumber:1,position:1,number:'1',title:'First Light',recordingId:'',lengthMs:214000},
 {discNumber:1,position:2,number:'2',title:'Platform Nine',recordingId:'',lengthMs:239000},
 {discNumber:1,position:3,number:'3',title:'Snow on the Wiring',recordingId:'',lengthMs:271000},
 {discNumber:2,position:1,number:'1',title:'Last Train Home',recordingId:'',lengthMs:306000}
]
const previewStreaming={spotify:{url:'',source:''},appleMusic:{url:'',source:''}}
const previewTrackIds=AlbumTrackMarks.stableTrackKeys(previewTracks)
const previewPickId='20000000-0000-4000-8000-000000000002'
let key='A',w=2,club={version:2,revision:1,me:0,members:['Alex','Jules','Sam'],assignments:[],themes:[{month:'2027-01',theme:'After dark'}],covers:[2],pickIds:[{week:2,id:previewPickId}],releaseDetails:[{week:2,releaseId:'11111111-1111-4111-8111-111111111111',status:'ready',tracks:previewTracks,streaming:previewStreaming,updated:'2027-01-11T00:00:00.000Z'}],trackLikes:[{week:2,pickId:previewPickId,trackId:previewTrackIds[0],label:'Disc 1 · 1. First Light',member:1,updated:'2027-01-12T19:30:00.000Z'}],picks:[{week:2,title:'Blue Hour',artist:'The Kiso Trio',note:'For the last train home.',owner:1},{week:1,title:'High Country',artist:'Mara Vale',owner:0}],reviews:[]}
const historyEvents=[
 {id:'10000000-0000-4000-8000-000000000002',schemaVersion:1,campaign:1,scope:'pick',week:2,pickId:'20000000-0000-4000-8000-000000000002',replacesPickId:null,sequence:2,occurredAt:'2027-01-12T19:15:00.000Z',actor:{type:'person',id:'0'},contributorId:'1',entityType:'pick',entityId:'20000000-0000-4000-8000-000000000002',action:'updated',requestId:'preview-correction',requestHash:'0'.repeat(64),changes:[{field:'title',change:'changed',from:'Blue Hour',to:'Blue Hour · Late Train Edition'}]},
 {id:'10000000-0000-4000-8000-000000000001',schemaVersion:1,campaign:1,scope:'pick',week:2,pickId:'20000000-0000-4000-8000-000000000002',replacesPickId:null,sequence:1,occurredAt:'2027-01-12T18:05:00.000Z',actor:{type:'person',id:'1'},contributorId:'1',entityType:'pick',entityId:'20000000-0000-4000-8000-000000000002',action:'created',requestId:'preview-create',requestHash:'0'.repeat(64),changes:[{field:'title',change:'added',to:'Blue Hour'},{field:'artist',change:'added',to:'The Kiso Trio'},{field:'note',change:'added',visibility:'private'}]}
]
const art={2:'${inline('docs/art/blue.jpg')}'}
async function coverBlob(n){return typeof art[n]==='string'? (await fetch(art[n])).blob():art[n]}
async function albumArt(id){
 if(!['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'].includes(id))throw Error('No fictional preview artwork for that edition.')
 return (await fetch(art[2])).blob()
}
async function albumGroupArt(id){
 if(id!=='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')throw Error('No fictional preview artwork for that album.')
 return (await fetch(art[2])).blob()
}
async function upload(n,b){art[n]=b;if(!club.covers.includes(n))club.covers.push(n)}
async function api(action,d){
 if(typeof action==='string'&&action.startsWith('history?')){
  const query=new URLSearchParams(action.slice(action.indexOf('?')+1))
  const wanted=Number(query.get('week')),limit=Number(query.get('limit')||8)
  const before=query.has('before')?Number(query.get('before')):Infinity
  const events=historyEvents.filter(event=>event.week===wanted&&event.sequence<before)
   .sort((a,b)=>b.sequence-a.sequence)
  return {week:wanted,viewerId:'0',events:events.slice(0,limit),nextBefore:events.length>limit?events[limit-1].sequence:null,
   identities:[{id:'0',name:'Alex'},{id:'1',name:'Jules'}],
   historyCoverage:{coverageStart:'2027-01-11T00:00:00.000Z',unknownBefore:true}}
 }
 if(typeof action==='string'&&action.startsWith('album-release/')){
  const [path,query]=action.split('?')
  const primary=new URLSearchParams(query).get('catalog')==='primary'
  return {id:path.slice('album-release/'.length),catalogPrimary:primary,hasFrontArt:true,
   ...(!primary?{enrichment:{missing:['spotify','appleMusic'],unavailable:[]}}:{}),releaseGroupId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',status:'ready',title:'Blue Hour',artist:'The Kiso Trio',date:'2025-03-07',tracks:previewTracks,streaming:{spotify:'',appleMusic:''}}
 }
 if(typeof action==='string'&&action.startsWith('album-search?')){
  const first={id:'11111111-1111-4111-8111-111111111111',releaseGroupId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',releaseGroupTitle:'Blue Hour',title:'Blue Hour',artist:'The Kiso Trio',date:'2025-03-07',year:'2025',country:'GB',status:'Official',disambiguation:'Fictional Preview Edition',primaryType:'Album',secondaryTypes:[],formats:['Digital Media'],trackCount:9,label:'Preview Records',catalogNumber:'PV-02',hasFrontArt:true}
  const second={...first,id:'22222222-2222-4222-8222-222222222222',date:'2025-10-17',country:'US',formats:['CD'],catalogNumber:'PV-02-CD',trackCount:11,disambiguation:'Fictional deluxe edition',hasFrontArt:false}
  return {releases:[first,second],groups:[{key:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',releaseGroupId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',title:'Blue Hour',artist:'The Kiso Trio',year:'2025',primaryType:'Album',trackCount:9,editions:[first,second]}]}
 }
 if(action==='pick'){
  club.picks=club.picks.filter(p=>p.week!==w);club.picks.push({...d,owner:selector(club,w)})
  club.releaseDetails=club.releaseDetails.filter(item=>item.week!==w)
  if(d.releaseId||d.manualSpotify||d.manualAppleMusic)club.releaseDetails.push({week:w,releaseId:d.releaseId||'',status:d.releaseId?'ready':'manual',tracks:d.releaseId?previewTracks:[],streaming:{spotify:d.manualSpotify?{url:d.manualSpotify,source:'manual'}:previewStreaming.spotify,appleMusic:d.manualAppleMusic?{url:d.manualAppleMusic,source:'manual'}:previewStreaming.appleMusic},updated:'2027-01-11T00:00:00.000Z'})
 }
 if(action==='streaming-link'){
  let details=club.releaseDetails.find(item=>item.week===w)
  if(!details){
   details={week:w,releaseId:'',status:'manual',tracks:[],streaming:{spotify:{url:'',source:''},appleMusic:{url:'',source:''}},updated:'2027-01-11T00:00:00.000Z'}
   club.releaseDetails.push(details)
  }
  if(!details.streaming[d.provider]?.url)details.streaming[d.provider]={url:d.url,source:'manual'}
 }
 if(action==='review'){club.reviews=club.reviews.filter(r=>r.week!==w||r.member!==0);club.reviews.push({...d,member:0})}
 if(action==='assign')club.assignments.unshift(d)
 if(action==='theme')club.themes.unshift({month:date(w).slice(0,7),theme:d.theme})
 return club
}
`
const app=src('data.mjs').replaceAll('export ','').replace(/const current=.*$/m,'const current=()=>2')+src('app.mjs').replace(/^import .*$/m,'').replace(/let key=[\s\S]*?function edit/,()=>mock+'let listing,campaignId;let editAfterSuccess=null,editReturnFocus=null,editSucceeded=false,editImageInput=null,activeDraftProvider=null,draftRestorePending=true;function edit').replace(/function login\(\)[\s\S]*?async function fit/,'async function fit').replace('if(key)load(show);else show()','show()').replace("+' / Exit'","+' / Demo'").replace(/localStorage.removeItem.*?reload\(\)/,'location.reload()')
export const html=src('index.html').replace(/<link .*head>/,'<style>'+src('style.css')+'</style></head>').replace(/<script.*script>/,()=>'<script>'+trackMarks+'\n;\n'+historyView+'\n;\n'+releaseDisplay+'\n;\n'+albumSearch+'\n;\n'+imageInput+'\n;\n'+app+'</script>').replace('/club.jpg',inline('public/club.jpg')).replace('/icon180.png',inline('public/icon180.png')).replace('</body>','<p><small>Fictional demo · Reload to reset</small></p></body>')
if(import.meta.main)writeFileSync('Preview.html',html)
