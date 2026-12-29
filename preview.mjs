import {readFileSync as read,writeFileSync} from 'node:fs'
const src=f=>read('public/'+f,'utf8')
const albumSearch=src('album-search.js')
const inline=f=>'data:image/'+(f.endsWith('jpg')?'jpeg':'png')+';base64,'+read(f).toString('base64')
const mock=`
let key='A',w=2,club={version:2,me:0,members:['Alex','Jules','Sam'],assignments:[],themes:[{month:'2027-01',theme:'After dark'}],covers:[2],picks:[{week:2,title:'Blue Hour',artist:'The Kiso Trio',note:'For the last train home.',owner:1},{week:1,title:'High Country',artist:'Mara Vale',owner:0}],reviews:[]}
const art={2:'${inline('docs/art/blue.jpg')}'}
async function coverBlob(n){return typeof art[n]==='string'? (await fetch(art[n])).blob():art[n]}
async function albumArt(id){
 if(id!=='11111111-1111-4111-8111-111111111111')throw Error('No fictional preview artwork for that edition.')
 return (await fetch(art[2])).blob()
}
async function upload(n,b){art[n]=b;if(!club.covers.includes(n))club.covers.push(n)}
async function api(action,d){
 if(typeof action==='string'&&action.startsWith('album-search?'))return {releases:[{id:'11111111-1111-4111-8111-111111111111',title:'Blue Hour',artist:'The Kiso Trio',date:'2025-03-07',country:'GB',status:'Official',disambiguation:'Fictional Preview Edition',formats:['Digital Media'],label:'Preview Records',catalogNumber:'PV-02',hasFrontArt:true}]}
 if(action==='pick'){club.picks=club.picks.filter(p=>p.week!==w);club.picks.push({...d,owner:selector(club,w)})}
 if(action==='review'){club.reviews=club.reviews.filter(r=>r.week!==w||r.member!==0);club.reviews.push({...d,member:0})}
 if(action==='assign')club.assignments.unshift(d)
 if(action==='theme')club.themes.unshift({month:date(w).slice(0,7),theme:d.theme})
 return club
}
`
const app=src('data.mjs').replaceAll('export ','').replace(/const current=.*$/m,'const current=()=>2')+src('app.mjs').replace(/^import .*$/m,'').replace(/let key=[\s\S]*?function edit/,()=>mock+'function edit').replace(/function login\(\)[\s\S]*?async function fit/,'async function fit').replace('if(key)load(show);else show()','show()').replace("+' / Exit'","+' / Demo'").replace(/localStorage.removeItem.*?reload\(\)/,'location.reload()')
export const html=src('index.html').replace(/<link .*head>/,'<style>'+src('style.css')+'</style></head>').replace(/<script.*script>/,()=>'<script>'+albumSearch+'\n'+app+'</script>').replace('/club.jpg',inline('public/club.jpg')).replace('/icon180.png',inline('public/icon180.png')).replace('</body>','<p><small>Fictional demo · Reload to reset</small></p></body>')
if(import.meta.main)writeFileSync('Preview.html',html)
