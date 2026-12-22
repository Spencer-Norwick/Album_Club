import {current,date,csv,rows,selector,themeFor} from './data.mjs'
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
  if(type==='select')return '<label>'+label+'<select '+attrs+'>'+club.members.map((m,i)=>'<option value="'+i+'" '+(i===values[name]?'selected':'')+'>'+esc(m)+'</option>').join('')+'</select></label>'
  if(type==='file')return '<label>'+label+'<input type="file" accept="image/*" '+attrs+'></label>'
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
async function coverBlob(week){
 const res=await fetch('/api/cover/'+week,{headers:{Authorization:'Bearer '+key}})
 if(!res.ok)throw Error('Could not load cover')
 return res.blob()
}
async function upload(week,blob){
 const res=await fetch('/api/cover/'+week,{method:'PUT',headers:{Authorization:'Bearer '+key},body:blob})
 if(!res.ok)throw Error('Cover upload failed. Please retry.')
}
async function fit(file){
 if(!file?.size)return
 if(file.size>20000000)throw Error('Choose a photo under 20 MB')
 const img=await createImageBitmap(file)
 const canvas=document.createElement('canvas')
 canvas.width=canvas.height=800
 const ctx=canvas.getContext('2d'),s=Math.min(img.width,img.height)
 ctx.fillStyle='#fff';ctx.fillRect(0,0,800,800)
 ctx.drawImage(img,(img.width-s)/2,(img.height-s)/2,s,s,0,0,800,800)
 img.close()
 for(const q of [.91,.82,.72,.6,.48]){
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',q))
  if(blob&&blob.size<=409600)return blob
 }
 throw Error('Try a smaller image')
}
function show(){
 $('#account').textContent=club?club.members[club.me]+' / Exit':'Member key'
 $('#now').ariaCurrent=String(w===current())
 $('#archive').ariaCurrent='false'
 const owner=club?selector(club,w):0,admin=club?.me===0
 const pick=club?.picks.find(p=>p.week===w)
 const last=club?.picks.find(p=>p.week===w-1)
 const reviews=club?.reviews.filter(r=>r.week===w)||[]
 const mine=reviews.find(r=>r.member===club?.me)
 const manage=admin||club?.me===owner
 const month=new Date(date(w)).toLocaleString('en-US',{month:'long',timeZone:'UTC'})
 const stamp=new Date(date(w)).toLocaleString('en-US',{month:'short',day:'numeric',timeZone:'UTC'})
 const sleeve=n=>'<img data-week="'+n+'" src="/club.jpg" alt="'+(club?.covers.includes(n)?'Album cover':'Club artwork')+'">'
 main.innerHTML=`<article class="sleeve">
 <div class="print">${sleeve(w)}</div><section class="info">
 <small>Week ${num(w)} · ${stamp}, 2027</small>
 <h2>${esc(pick?.title||(club?'Your next listen':'Album Club'))}</h2>
 <h3>${esc(pick?.artist||(club?'No album yet':'One record a week.'))}</h3>
 ${club?`<button id="assign" ${admin?'':'disabled'}>Selected by <b>${esc(club.members[owner])}</b> ${admin?'⌄':''}</button>`:'<button class="solid" id="enter">Enter club ↗</button>'}
 ${pick?.note?'<p>'+esc(pick.note)+'</p>':''}
 <div class="actions">
 ${pick?.link?'<a class="solid" rel="noreferrer" target="_blank" href="'+esc(pick.link)+'">▶ Listen</a>':''}
 ${manage?'<button id="pick" class="'+(pick?'':'solid')+'">'+(pick?(reviews.length?'Change art':'Edit album'):'+ Add album')+'</button>':''}
 ${pick?'<button id="review">'+(mine?'Edit reaction':'+ React')+'</button>':''}</div>
 ${reviews.length?'<details><summary>Club notes ('+reviews.length+')</summary>'+reviews.map(r=>'<aside><b>'+esc(club.members[r.member])+'</b><p>'+esc(r.reaction)+'</p>'+esc(r.track)+'</aside>').join('')+'</details>':''}
 </section></article>
 ${club?`<div class="tiles"><button id="theme" ${admin?'':'disabled'}><small>${month} theme ${admin?' ↗':''}</small><strong>${esc(themeFor(club,w)||'Free choice')}</strong></button>
 ${last&&w===current()?`<button id="last">${sleeve(w-1)}<span><small>Last week ↗</small><strong>${esc(last.title)}</strong>${esc(last.artist)}</span></button>`:''}</div>`:''}`
 if(!club){$('#enter').onclick=login;return}
 for(const img of document.querySelectorAll('[data-week]')){
  const n=Number(img.dataset.week)
  if(club.covers.includes(n))coverBlob(n).then(blob=>{
   if(!img.isConnected)return
   const url=URL.createObjectURL(blob)
   img.onload=img.onerror=()=>URL.revokeObjectURL(url);img.src=url
  }).catch(()=>{img.alt='Cover unavailable'})
 }
 const save=action=>async data=>{await api(action,{week:w,...data});club=await api()}
 if($('#last'))$('#last').onclick=()=>{w--;show();scrollTo(0,0)}
 if(admin){
  $('#assign').onclick=()=>edit('Choose selector',[['member','Week '+num(w),'select']],data=>save('assign')({member:Number(data.member)}),{member:owner})
  $('#theme').onclick=()=>edit(month+' theme',[['theme','Leave blank for free choice']],save('theme'),{theme:themeFor(club,w)})
 }
 if(manage)$('#pick').onclick=()=>edit('Week '+num(w),[
 ...reviews.length?[]:[['title','Album','text',true],['artist','Artist','text',true],['link','Listening link · optional','url'],['note','Why this one? · optional','area']],
 ['art','Cover · square center crop, 800 px','file',!!reviews.length]],async ({art,...data})=>{
 const image=await fit(art)
 if(!reviews.length)await save('pick')(data)
 if(image){await upload(w,image);club=await api()}
 },pick)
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
 $('#json').onclick=async()=>{
 const btn=$('#json');btn.disabled=true;btn.textContent='Preparing…'
 try{
 const artwork={}
 for(const n of club.covers){
  const blob=await coverBlob(n)
  artwork[n]=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob)})
 }
 download('json',JSON.stringify({...club,artwork,schedule:rows(club).filter((_,i)=>i%club.members.length===0).map(([date,week,selector])=>({date,week,selector}))},null,2))
 btn.textContent='Export JSON'
 }catch{btn.textContent='Export failed · retry'}finally{btn.disabled=false}
 }
 $('#csv').onclick=()=>download('csv',csv(club))
 const filter=$('input[type=search]')
 filter.oninput=()=>{
 const list=$('main section');list.replaceChildren()
 for(let i=1;i<=52;i++){
 const pick=club.picks.find(p=>p.week===i)
 const month=new Date(date(i)).toLocaleString('en-US',{month:'long',timeZone:'UTC'})
 const label=pick?pick.title+' / '+pick.artist:'Open slot'
 const name=club.members[selector(club,i)]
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
