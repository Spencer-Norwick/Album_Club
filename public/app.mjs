import {current,date,csv,rows} from './data.mjs'
const $=s=>document.querySelector(s)
const main=$('main'),dialog=$('dialog'),form=$('form')
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const num=w=>String(w).padStart(2,'0')
let key=localStorage.clubKey||'',club,w=current()
async function api(action='club',body){
 const res=await fetch('/api/'+action,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+key},body:JSON.stringify(body)})
 const data=await res.json()
 if(!res.ok)throw Error(data.error)
 return data
}
function edit(title,fields,save,values={}){
 $('dialog h2').textContent=title
 $('#fields').innerHTML=fields.map(([name,label,type='text',required=false])=>{
  const attrs='name="'+name+'" '+(required?'required':'')
  return '<label>'+label+(type==='area'?'<textarea '+attrs+'>'+esc(values[name])+'</textarea>':'<input '+attrs+' type="'+type+'" value="'+esc(values[name])+'">')+'</label>'
 }).join('')
 $('[role=alert]').textContent=''
 form.onsubmit=async e=>{
  e.preventDefault()
  $('form .solid').disabled=true
  try{await save(Object.fromEntries(new FormData(form)));dialog.close();show()}
  catch(e){$('[role=alert]').textContent=e.message}
  finally{$('form .solid').disabled=false}
 }
 dialog.showModal()
}
$('#cancel').onclick=()=>dialog.close()
function login(){
 edit('Member key',[['key','Your private key','password',true]],async data=>{
 const old=key
 key=data.key.trim()
 try{club=await api();localStorage.clubKey=key}catch(e){key=old;throw e}
 })
}
function show(){
 $('#account').textContent=club?club.members[club.me]+' / Exit':'Member key'
 $('#now').ariaCurrent=String(w===current())
 $('#archive').ariaCurrent='false'
 const owner=club?(w-1)%club.members.length:0
 const pick=club?.picks.find(p=>p.week===w)
 const reviews=club?.reviews.filter(r=>r.week===w)||[]
 const mine=reviews.find(r=>r.member===club?.me)
 const canPick=club?.me===owner&&!reviews.length
 main.innerHTML=`<article><img src="/sun.jpg" alt="Club print of a rising sun over a mountain ridge"><section>
 <div class="row"><span>Week ${num(w)} / ${date(w).slice(5).replace('-','·')}</span><span>${club?'Selector / '+esc(club.members[owner]):'Vol. 01'}</span></div>
 <h2>${esc(pick?.title||(club?'Open slot':'Side A'))}</h2><h3>${esc(pick?.artist||(club?'Waiting for a selection':'One record a week.'))}</h3>
 <p>${esc(pick?.note)}</p>
 ${!club?'<button class="solid" id="enter">Enter the club ↗</button>':''}
 ${pick?.link?'<a class="solid" rel="noreferrer" target="_blank" href="'+esc(pick.link)+'">▶ Listen</a>':''}
 ${canPick?'<button class="solid" id="pick">'+(pick?'Edit pick':'Choose an album')+'</button>':''}
 ${pick?'<button class="solid" id="review">'+(mine?'Edit my reaction':'Add reaction')+'</button>':''}
 ${club?'<div class="row">Reactions ('+reviews.length+')</div>':''}
 ${reviews.map(r=>'<aside><small>'+esc(club.members[r.member])+'</small><div><p>'+esc(r.reaction)+'</p>'+(r.track?'<small>Track / '+esc(r.track)+'</small>':'')+'</div></aside>').join('')}
 </section></article>`
 if(!club){$('#enter').onclick=login;return}
 const save=action=>async data=>{await api(action,{week:w,...data});club=await api()}
 if(canPick)$('#pick').onclick=()=>edit('Week '+num(w),[['title','Album','text',true],['artist','Artist','text',true],['link','Listening link · optional','url'],['note','Why this one? · optional','area']],save('pick'),pick)
 if(pick)$('#review').onclick=()=>edit('Your reaction',[['reaction','What stayed with you?','area',true],['track','Favorite track · optional']],save('review'),mine)
}
function download(ext,text){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([text],{type:ext==='csv'?'text/csv':'application/json'}))
 a.download='album-club-2027.'+ext;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
function archive(){
 $('#archive').ariaCurrent='true';$('#now').ariaCurrent='false'
 main.innerHTML='<h2>Archive</h2><button class="solid" id="json">Export JSON</button><button id="csv">Export CSV</button><label>Filter by album, artist, selector or month<input type="search" placeholder="Search the year"></label><section></section>'
 $('#json').onclick=()=>download('json',JSON.stringify({...club,schedule:rows(club).filter((_,i)=>i%club.members.length===0).map(([date,week,selector])=>({date,week,selector}))},null,2))
 $('#csv').onclick=()=>download('csv',csv(club))
 const filter=$('input[type=search]')
 filter.oninput=()=>{
 const list=$('main section');list.replaceChildren()
 for(let i=1;i<=52;i++){
 const pick=club.picks.find(p=>p.week===i)
 const month=new Date(date(i)).toLocaleString('en-US',{month:'long',timeZone:'UTC'})
 const label=pick?pick.title+' / '+pick.artist:'Open slot'
 const name=club.members[(i-1)%club.members.length]
 if(!(month+' '+label+' '+name+' '+date(i)).toLowerCase().includes(filter.value.toLowerCase()))continue
 const b=document.createElement('button');b.className='entry'
 b.innerHTML='<span>'+date(i).slice(5)+'</span><span>'+esc(label)+'</span><small>'+esc(name)+'</small>'
 b.onclick=()=>{w=i;show();scrollTo(0,0)};list.append(b)
 }
 if(!list.children.length)list.textContent='No matches'
 }
 filter.oninput()
}
async function load(view){
 if(!key)return login()
 try{club=await api();view()}catch(e){main.textContent=e.message+' — try again.'}
}
$('#account').onclick=()=>{if(!key)return login();localStorage.removeItem('clubKey');location.reload()}
$('#now').onclick=()=>{w=current();load(show)}
$('#archive').onclick=()=>load(archive)
if(key)load(show);else show()
