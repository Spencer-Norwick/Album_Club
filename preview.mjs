import {readFileSync as read,writeFileSync} from 'node:fs'
const src=f=>read('public/'+f,'utf8')
const inline=f=>'data:image/'+(f.endsWith('jpg')?'jpeg':'png')+';base64,'+read('public/'+f).toString('base64')
const mock=`
let key='A',w=1,club={me:0,members:['Listener A','Listener B','Listener C'],picks:[{week:1,title:'Sun Ritual',artist:'The Kiso Trio',note:'For the first train through the mountains.'}],reviews:[{week:1,member:1,reaction:'That long pause before the drums come back.',track:'First Light'}]}
async function api(action,data){
 if(action==='pick'){club.picks=club.picks.filter(p=>p.week!==w);club.picks.push({...data,owner:0})}
 if(action==='review'){club.reviews=club.reviews.filter(r=>r.week!==w||r.member!==0);club.reviews.push({...data,member:0})}
 return club
}
`
const app=src('data.mjs').replaceAll('export ','')+src('app.mjs').replace(/^import .*$/m,'').replace(/let key=[\s\S]*?function edit/,mock+'function edit').replace("+' / Exit'","+' / Demo'").replace(/localStorage.removeItem.*?reload\(\)/,'location.reload()').replace("if(pick)$('#review')","if(pick)$('#review')")
const html=src('index.html').replace(/<link .*head>/,'<style>'+src('style.css')+'</style></head>').replace('<body>','<body><small>Demo / Fictional entries · Reload to reset</small>').replace(/<script.*script>/,()=>'<script>'+app+'</script>').replace('/sun.jpg',inline('sun.jpg'))
writeFileSync('Preview.html',html)
