import {current,date,csv,rows,selector,themeFor,weeksFor,lineupFor,clubPhase,requestedClubId,chooseClub,visibleWeek,adjacentVisibleWeek,weekNavigationMarkup,historyClickNote,newRequestId,reportHistoryClick} from './data.mjs'
const $=s=>document.querySelector(s)
const historyUi=globalThis.AlbumHistory||{}
const {albumSearchMarkup,installAlbumSearch}=globalThis.AlbumSearch||{}
const releaseUi=globalThis.AlbumRelease||{}
const trackMarksUi=globalThis.AlbumTrackMarks||{}
const imageUi=globalThis.AlbumImageInput||{}
const draftsUi=globalThis.AlbumDrafts||{}
const main=$('main'),dialog=$('dialog'),form=$('form')
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const nameKey=value=>String(value??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()
const num=w=>String(w).padStart(2,'0')
const draftFields=kind=>kind==='album'
 ?['title','artist','link','note','manualSpotify','manualAppleMusic']
 :['reaction','track']
function draftValues(kind,source={}){
 return Object.fromEntries(draftFields(kind).map(field=>[field,String(source[field]??'')]))
}
function draftChanged(kind,start,current){
 return draftFields(kind).some(field=>String(start[field]??'')!==String(current[field]??''))
}
function draftWarning(kind,changed,omitted){
 const missing=[]
 if(omitted.includes('image'))missing.push('attached cover image')
 if(omitted.includes('edition'))missing.push('selected MusicBrainz edition')
 if(!missing.length)return ''
 const what=missing.join(' and ')
 return kind==='album'
  ? 'Switch views? '+(changed?'Your typed album details will be saved, but the ':'The ')+what+' won’t transfer. '+
    (omitted.includes('image')?'Reattach the image':'Choose the edition again')+
    (omitted.includes('edition')&&omitted.includes('image')?' and choose the edition again':'')+
    ' after switching. Choose Cancel to stay.'
  : 'Switch views? The '+what+' won’t transfer. '+
    (omitted.includes('image')?'Reattach the image':'Choose the edition again')+
    (omitted.includes('edition')&&omitted.includes('image')?' and choose the edition again':'')+
    ' after switching. Choose Cancel to stay.'
}
function registerDraft(provider){
 activeDraftProvider=provider
 draftsUi.register?.(provider)
}
function rememberSimpleLocation(){
 if(typeof campaignId==='undefined'||!club||!Number.isSafeInteger(campaignId)||!Number.isSafeInteger(w)||!globalThis.history?.replaceState)return
 const url=new URL(location.href)
 url.searchParams.set('club',String(campaignId))
 url.searchParams.set('week',String(w))
 history.replaceState(null,'',url.pathname+url.search)
}
function moveSimpleWeek(direction){
 if(!club||!Number.isSafeInteger(w)||dialog.open)return
 const target=adjacentVisibleWeek(club,w,direction)
 if(target==null)return
 w=target
 rememberSimpleLocation()
 const pick=club.picks.find(entry=>entry.week===w)
 $('#clubStatus').textContent='Week '+num(w)+(pick?' · '+pick.title:' · No album yet')
 show()
 scrollTo(0,0)
 const control=$(direction<0?'#week-previous':'#week-next')
 const focusTarget=control&&!control.disabled?control:$('#album-title')
 requestAnimationFrame(()=>{if(focusTarget?.isConnected)focusTarget.focus({preventScroll:true})})
}
let key=localStorage.clubKey||'',club,w=current()
draftsUi.installKeyGuard?.(()=>key)
let listing,campaignId
if(typeof window!=='undefined')import('./modes.mjs').then(({installSwitch})=>{
 installSwitch('bar',()=>({club:campaignId,week:club?w:null}))
})
const headers=()=>({Authorization:'Bearer '+key,'X-Campaign':String(campaignId??1)})
async function enter(){
 listing=await api('campaigns')
 campaignId=chooseClub(listing.campaigns,requestedClubId(location.href))?.id
 club=campaignId?await api():null
 const requested=Number(new URL(location.href).searchParams.get('week'))
 w=club&&campaignId===requestedClubId(location.href)&&weeksFor(club).includes(requested)
  ?requested:current(new Date(),club)
 rememberSimpleLocation()
 renderClubs()
}
function manageMembers(){
 const people=listing.directory.slice(1)
 let canConfirm=()=>false
 edit('Manage members',[],async data=>{
  const person=people[Number(data.person)]
  if(!person)throw Error('Choose a listener first.')
  if(!data.action)throw Error('Choose an action first.')
  if(data.action==='remove'&&data.confirmRemoval!=='yes')
   throw Error('Confirm that you want to remove '+person.name+' from '+club.name+'.')
  await api('membership',{listener:person.id,action:data.action,
   week:Number(data.week||1),history:data.history})
  club=await api()
  $('#membershipStatus').textContent=person.name+' · '+({add:'Added',remove:'Removed',access:'Access updated'})[data.action]
 },{},'',{afterSuccess:'#ownerToggle',canSubmit:()=>canConfirm()})
 const fields=$('#fields')
 if(!people.length){
  fields.innerHTML='<p>Issue a listener key before managing members.</p>'
  $('form .solid').disabled=true
  $('#cancel').focus()
  return
 }
 fields.innerHTML='<strong>'+esc(club.name)+'</strong><label>Listener<select name="person">'+people.map((m,i)=>{
  const entry=club.membership.find(x=>x.id===m.id)
  return '<option value="'+i+'">'+esc(m.name)+' · #'+(i+1)+' · '+(entry?.active?'Member':entry?'Former':'Outside club')+'</option>'
 }).join('')+'</select></label><div id="changes"></div>'
 const person=$('[name=person]')
 const submit=$('form .solid')
 let action
 let updateSubmit=()=>{submit.disabled=true}
 const sync=()=>{
  updateSubmit=()=>{submit.disabled=true}
  const entry=club.membership.find(x=>x.id===people[person.value].id)
  const name=people[person.value].name
  const selected=action?.value||''
  if(!selected){
   $('#policy').innerHTML='<p>Choose an action to review its effect. Nothing changes until you confirm below.</p>'
   submit.textContent='Save'
   submit.disabled=true
   return
  }
  const adding=selected==='add',editing=selected==='access',removing=selected==='remove'
  const first=adding?(entry?.periods.at(-1)[1]??0)+1:entry.periods.at(-1)[0]
  const choices=weeksFor(club).filter(n=>n>=first)
  const selectedWeek=Math.max(first,current(new Date(),club))
  $('#policy').innerHTML=(editing?'':choices.length?'<label>'+(adding?'First':'Last')+' week included<select required name="week">'+choices.map(n=>
   '<option value="'+n+'" '+(n===selectedWeek?'selected':'')+'>Week '+num(n)+' · '+date(n,club)+'</option>').join('')+'</select></label>':'<p>No weeks remain. Choose Change history access instead.</p>')+
   '<label>Key access<select name="history"><option value="joined">Only weeks as a member</option><option value="all">From week 1 through last member week</option>'+
   (!adding&&(!editing||!entry.active)?'<option value="revoke">Revoke all access to this club</option>':'')+'</select></label>'+
   (!adding&&(!editing||!entry.active)?'<p>Removal takes effect when you confirm below. Kept history is read-only. Other clubs are unaffected.</p>':'<p>Earlier history is read-only. Only member weeks count toward rotation.</p>')+
   (removing?'<label class="confirmChoice"><input type="checkbox" name="confirmRemoval" value="yes"> <span>Confirm removal of <strong>'+esc(name)+'</strong> from <strong>'+esc(club.name)+'</strong>. Their participation ends after the selected week. The key access setting controls which earlier weeks they can read.</span></label>':'')
  $('form .solid').textContent=adding?'Add '+name+' to club':removing?'Remove '+name+' from club':'Update '+name+'’s access'
  updateSubmit=()=>{submit.disabled=!editing&&!choices.length||removing&&!$('[name=confirmRemoval]')?.checked}
  updateSubmit()
  if(entry&&!adding)$('[name=history]').value=entry.history
 }
 person.onchange=()=>{
  const entry=club.membership.find(m=>m.id===people[person.value].id)
  const ranges=entry?.periods.map(([a,b])=>a+'–'+b).join(', ')
  $('#changes').innerHTML=(entry?'<p>Member weeks '+ranges+'</p>':'')+
   '<label>Action<select name="action"><option value="" disabled selected>Choose an action…</option>'+
   (entry?.active?'<option value="remove">Remove from club</option>':'<option value="add">Add to club</option>')+
   (entry?'<option value="access">Change history access</option>':'')+'</select></label><div id="policy"></div>'
  action=$('[name=action]')
  action.onchange=sync
  $('#policy').onchange=event=>{if(event.target.matches('[name=confirmRemoval]'))updateSubmit()}
  sync()
 }
 canConfirm=()=>{
  if(!action?.value)return false
  return action.value!=='remove'||Boolean($('[name=confirmRemoval]')?.checked)
 }
 person.onchange()
 person.focus({preventScroll:true})
}
async function copyKey(value,field,status){
 status.textContent=''
 try{
  await navigator.clipboard.writeText(value)
  if(field.closest('.slip'))field.hidden=true
  status.textContent='Copied to clipboard.'
  return
 }catch{}
 field.hidden=false
 let copied=false
 try{
  field.focus()
  field.select()
  field.setSelectionRange?.(0,value.length)
  copied=typeof document.execCommand==='function'&&document.execCommand('copy')
 }catch{}
 if(copied&&field.closest('.slip'))field.hidden=true
 status.textContent=copied?'Copied to clipboard.':'Selected — copy the key before continuing.'
}
function showKey(person,key,replacement=false){
 const slip=document.createElement('aside')
 slip.className='slip'
 slip.dataset.person=person.id
 slip.innerHTML=`
  <button type="button" class="copy-key">
   ${brassKey}
   <span><strong>${esc(person.name)}’s key</strong><span class="copyHint">Tap to copy</span></span>
   <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="8" y="8" width="13" height="13" rx="3"/><path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v9a1 1 0 0 0 1 1h1"/></svg>
  </button>
  <textarea hidden class="keyValue" rows="4" readonly aria-label="Member key"></textarea>
  <p class="copyStatus" role="status"></p>
  <p>${replacement
    ?'Replacement key. The old key no longer works. Same listener ID, club permissions and listening history.'
    :'New listener. No club access yet. Add them through Manage → Members, or include them in New club.'} Copy now and share privately. You can’t view this key again.</p>
  <button class="dismiss" type="button">Dismiss</button>`
 const field=slip.querySelector('textarea')
 field.value=key
 const button=slip.querySelector('.copy-key')
 button.onclick=()=>copyKey(key,field,slip.querySelector('[role=status]'))
 slip.querySelector('.dismiss').onclick=()=>slip.remove()
 $('#clubs').after(slip)
 requestAnimationFrame(()=>{
  if(!slip.isConnected)return
  button.focus({preventScroll:true})
  slip.scrollIntoView({block:'nearest'})
 })
}

async function openCabinet(){
 const heading='Owner’s Key Cabinet'
 $('#clubStatus').textContent=''
 main.innerHTML='<h2>'+heading+'</h2><p>Loading keys…</p>'
 $('#now').ariaCurrent=$('#archive').ariaCurrent='false'
 const pending=$('main p')
 let listeners
 try{({listeners}=await api('keys'))}
 catch(error){pending.textContent=error.message;return}
 if(!pending.isConnected)return
 const actions={
  suspend:['Suspend','Pause access to every club. Resume later with the same key.'],
  resume:['Resume','Restore access with the same key.'],
  revoke:['Revoke','Permanently disable this key across every club. Returning will require a new key.'],
  reissue:['Reissue','Activate a new key for the same listener ID. Club permissions and listening history stay intact, and the old key stops working. Copy the replacement before leaving this page.']
 }
 function render(){
  main.innerHTML='<h2>'+heading+'</h2><p>Key changes apply across all clubs. Reissue is for an existing listener who lost their key: it keeps the same listener ID, club permissions and listening history and retires the old key. Use Members to change access to one club.</p><section class="cabinet"></section>'
  for(const [index,person] of listeners.entries()){
   const card=document.createElement('article')
   card.className='keycard'
   const owner=person.id===0
   const clubs=person.clubs.map(c=>'<li>'+esc(c.name)+' · #'+c.id+(c.readOnly?' · Read only':'')+'</li>').join('')
   card.innerHTML=brassKey+'<small>'+ (owner?'Owner':('Listener #'+index))+' · '+person.status+'</small><h3>'+esc(person.name)+'</h3>'+
    (clubs?'<b>Club permissions</b><ul>'+clubs+'</ul>':'<p>No club permissions</p>')+
    (owner?'<p>Use the master key controls above to manage owner recovery.</p>':'<div class="actions"></div>')
   $('main section').append(card)
   if(owner)continue
   const choices=person.status==='revoked'?['reissue']:['reissue',person.status==='active'?'suspend':'resume','revoke']
   for(const action of choices){
    const [label,description]=actions[action]
    const button=document.createElement('button')
    button.textContent=label
    button.onclick=()=>{
     edit(label+' key?',[],async()=>{
      const result=await api('keys/change',{id:person.id,version:person.version,action})
      person.version=result.version
      person.status=result.status
      for(const slip of document.querySelectorAll('.slip'))if(slip.dataset.person===String(person.id))slip.remove()
      render()
      if(result.key)showKey(person,result.key,true)
      return false
     },{},'',{afterSuccess:()=>[...document.querySelectorAll('.keycard')].find(card=>
       card.querySelector('h3')?.textContent===person.name)?.querySelector('.actions button')||document.querySelector('#ownerToggle')})
     $('#fields').innerHTML='<strong>'+esc(person.name)+' · #'+index+'</strong><p>'+description+'</p><p>Same listener ID, club permissions and listening history stay intact.</p>'
     $('form .solid').textContent=label+' key'
    }
    card.querySelector('.actions').append(button)
   }
  }
 }
 render()
}
async function issueKey(){
 try{listing=await api('campaigns')}catch{}
 edit('Issue a new listener key',[['name','New listener’s name','text',true]],async data=>{
  const name=data.name.trim()
  const matches=nameMatches(name)
  if(matches.length&&data.allowDuplicate!=='yes')
   throw Error('Use Key Cabinet → Reissue for an existing listener, or confirm this is a different person with the same name.')
  const result=await api('keys',{name,allowDuplicate:matches.length>0})
  listing.directory.push({id:result.id,name})
  showKey({id:result.id,name},result.key)
 })
 const fields=$('#fields'),nameInput=$('[name=name]'),saveButton=$('form .solid')
 const nameMatches=value=>{
  const wanted=nameKey(value)
  return wanted?listing.directory.map((person,index)=>({person,index}))
   .filter(({person})=>nameKey(person.name)===wanted):[]
 }
 nameInput.setAttribute('aria-describedby','issueHelp issueMatchText')
 nameInput.setAttribute('autocomplete','off')
 fields.insertAdjacentHTML('afterbegin',
  '<p id="issueHelp" class="formHelp">Issue key is for a new person only. It creates a listener with no club access yet. For an existing listener who needs a replacement, cancel and use Key Cabinet → Reissue so their ID, club access and history stay intact.</p>')
 fields.insertAdjacentHTML('beforeend',
  '<div id="issueMatch" class="issueMatch" hidden>'+
  '<p id="issueMatchText" role="status" aria-live="polite"></p>'+
  '<label class="namesake"><input type="checkbox" name="allowDuplicate" value="yes"> This is a different person with the same name.</label>'+
  '<p class="namesakeNote">A namesake creates a separate listener identity with no copied clubs, reactions or access.</p></div>')
 const panel=$('#issueMatch'),message=$('#issueMatchText'),confirmInput=$('[name=allowDuplicate]')
 let lastMatch=''
 const sync=()=>{
  const matches=nameMatches(nameInput.value)
  const signature=matches.map(({index})=>index).join(',')
  if(signature!==lastMatch){confirmInput.checked=false;lastMatch=signature}
  panel.hidden=!matches.length
  if(!matches.length){
   message.textContent=''
   saveButton.disabled=false
   return
  }
  const labels=matches.map(({index})=>index===0?'Owner':'Listener #'+index)
  const who=labels.length===1?labels[0]:labels.slice(0,-1).join(', ')+' and '+labels.at(-1)
  const listener=matches.some(({index})=>index!==0)
  message.textContent=`This name already belongs to ${who}. `+
   (listener?'To replace that listener’s key, use Key Cabinet → Reissue so the same identity keeps their club access and history. ':'')+
   (matches.some(({index})=>index===0)?'The owner key is replaced through Master key settings or recovery. ':'')+
   'If this is a different person, confirm below.'
  saveButton.disabled=!confirmInput.checked
 }
 nameInput.addEventListener('input',sync)
 confirmInput.addEventListener('change',sync)
 $('form .solid').textContent='Issue key'
 sync()
}
function masterSetup(){
 const rotating=listing.masterReady
 const master='master-'+crypto.randomUUID()+crypto.randomUUID()
 const fields=rotating?[['previous','Current master key','password',true]]:[]
 fields.push(['confirm','Paste the new master key to confirm you saved it','password',true])
 edit(rotating?'Replace master key':'Set up master key',fields,async data=>{
  if(data.confirm.trim()!==master)throw Error('The saved copy doesn’t match the new master key.')
  await api('owner/master',{master,previous:data.previous?.trim()})
  listing.masterReady=true
  $('#master').textContent='Master key settings'
  $('#membershipStatus').textContent='Master key active. Keep your copy offline. Your everyday sign-in is unchanged.'
 },{},'',{afterSuccess:'#ownerToggle'})
 $('#fields').insertAdjacentHTML('afterbegin',brassKey+
  '<p>Save this in a password manager or offline. Anyone with it can replace your owner sign-in. You won’t see it again.</p>'+
  '<textarea id="generatedMaster" class="privateKey keyValue" rows="3" readonly aria-label="New master key"></textarea>'+
  '<div class="keyActions"><button type="button" id="copyMaster" class="copy-key">Copy master key</button></div>'+
  '<p id="masterStatus" class="copyStatus" role="status"></p>'+
  (rotating?'<p>Activating this key retires your previous master key.</p>':''))
 const masterField=$('#generatedMaster')
 masterField.value=master
 $('#copyMaster').onclick=()=>copyKey(master,masterField,$('#masterStatus'))
 for(const input of document.querySelectorAll('#fields input'))input.autocomplete='off'
 $('form .solid').textContent='Activate master key'
}

function recoverOwner(){
 edit('Recover owner access',[['master',brassKey+'Master key','password',true]],async data=>{
  const response=await fetch('/api/owner/recover',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({master:data.master.trim()})})
  const result=await response.json()
  if(!response.ok)throw Error(result.error)
  main.innerHTML='<article class="recovery">'+brassKey+'<h2>Your new owner key</h2>'+
   '<p>The old sign-in has been retired. Save this new everyday key now. Your offline master key still works for recovery.</p>'+
   '<textarea id="recoveredKey" class="privateKey keyValue" rows="3" readonly aria-label="New owner key"></textarea>'+
   '<div class="keyActions"><button type="button" id="copyRecovered" class="copy-key">Copy key</button></div>'+
   '<p id="recoveryStatus" class="copyStatus" role="status"></p>'+
   '<button id="saved" class="solid">I saved it · Sign in</button></article>'
  const recoveredField=$('#recoveredKey')
  recoveredField.value=result.key
  $('#copyRecovered').onclick=()=>copyKey(result.key,recoveredField,$('#recoveryStatus'))
  $('#saved').onclick=()=>{
   localStorage.clubKey=result.key
   location.reload()
  }
  return false
 },{},'',{afterSuccess:()=>document.querySelector('#copyRecovered')})
 $('#fields').insertAdjacentHTML('beforeend','<p>This immediately replaces your everyday owner key. Club memberships and listening history stay intact.</p><p>Lost both keys? Recovery requires access to your Cloudflare configuration.</p>')
 $('[name=master]').autocomplete='off'
 $('form .solid').textContent='Replace owner key'
}
function renderClubs(){
 const bar=$('#clubs')
 const selected=listing.campaigns.find(c=>c.id===campaignId)
 bar.innerHTML=selected?`<label class="clubPicker">
  <small aria-hidden="true">My clubs</small>
  <span class="clubName" aria-hidden="true">${esc(selected.name)}</span>
  <select id="switch" aria-label="My clubs">${listing.campaigns.map(c=>
   `<option value="${c.id}" ${c===selected?'selected':''}>${esc(c.name)} · ${clubPhase(c)} · ${c.start} · #${c.id}</option>`).join('')}</select>
 </label>`:''
 if(selected)$('#switch').onchange=e=>location.assign('/?view=simple&club='+e.target.value)
 if(!listing.directory)return
 bar.insertAdjacentHTML('beforeend',`
  <button id="ownerToggle" aria-expanded="false" aria-controls="ownerActions">Manage</button>
  <div id="ownerActions" role="group" aria-label="Owner controls" hidden>
   <button id="manage">Members</button><button id="create">+ New club</button>
   <button id="cabinet">Key Cabinet</button><button id="issue">Issue key</button>
   <button id="master"></button>
  </div>`)
 const toggle=$('#ownerToggle'),actions=$('#ownerActions')
 function expand(open){
  actions.hidden=!open
  toggle.setAttribute('aria-expanded',String(open))
 }
 toggle.onclick=()=>expand(actions.hidden)
 bar.onkeydown=e=>{
  if(e.key==='Escape'&&!actions.hidden){expand(false);toggle.focus()}
 }
 actions.addEventListener('click',e=>{
  if(e.target.closest('button')){expand(false);toggle.focus()}
 },true)
 $('#clubs').insertAdjacentHTML('afterend','<div role="status" id="membershipStatus"></div>')
 $('#manage').onclick=manageMembers
 $('#cabinet').onclick=openCabinet
 $('#master').textContent=listing.masterReady?'Master key settings':'Set up master key'
 $('#master').onclick=masterSetup
 $('#issue').onclick=issueKey
 $('#create').onclick=()=>{
  const people=listing.directory.slice(1)
  const next=new Date()
  next.setDate(next.getDate()+(8-next.getDay())%7)
  edit('New club',[['name','Club name or theme','text',true],['start','First Monday','date',true],['weeks','Weeks · 1–52','number',true]],async data=>{
   const members=people.filter((_,i)=>data['member'+i]).map(m=>m.id)
   const result=await api('campaigns',{name:data.name,start:data.start,weeks:Number(data.weeks),members})
   location.assign('/?view=simple&club='+result.id)
  },{start:next.toLocaleDateString('sv-SE'),weeks:52})
  $('#fields').insertAdjacentHTML('beforeend','<fieldset><legend>Listeners · you’re included</legend>'+people.map((m,i)=>'<label><input type="checkbox" name="member'+i+'"> '+esc(m.name)+' · #'+(i+1)+'</label>').join('')+'</fieldset>')
 }
}
async function api(action='club',body,signal){
 const payload=body?{
  ...body,
  requestId:body.requestId??newRequestId(),
  ...(body.revision===undefined&&Number.isInteger(club?.revision)?{revision:club.revision}:{})
 }:undefined
 const res=await fetch('/api/'+action,{method:payload?'POST':'GET',headers:headers(),body:JSON.stringify(payload),signal})
 if(res.status===401&&localStorage.clubKey===key){
  draftsUi.clearAll?.()
  localStorage.removeItem('clubKey')
  location.reload()
 }
 const data=await res.json()
 if(!res.ok){
  const error=Error(data.error)
  error.status=res.status
  throw error
 }
 return data
}
const brassKey='<svg class="brass" aria-hidden="true" viewBox="0 0 100 40"><path fill-rule="evenodd" d="M38 15A19 19 0 1 0 38 25H69V34H77V25H84V37H94V25H99V15ZM11 20a6 6 0 1 1 12 0a6 6 0 1 1-12 0"/></svg>'
let editAfterSuccess=null,editReturnFocus=null,editSucceeded=false
let editImageInput=null,activeDraftProvider=null,draftRestorePending=true
function editFailureMessage(error){
 if(!error?.status&&error instanceof TypeError)return 'Could not reach the club. Your entries are still here. Try again.'
 return error?.message||'Something went wrong. Try again.'
}
function edit(title,fields,save,values={},extra='',{afterSuccess=null,canSubmit=null}={}){
 editReturnFocus=document.activeElement instanceof HTMLElement?document.activeElement:null
 editAfterSuccess=typeof afterSuccess==='function'?afterSuccess:afterSuccess?()=>document.querySelector(afterSuccess):null
 editSucceeded=false
 editImageInput?.destroy?.();editImageInput=null
 const attempt={requestId:newRequestId(),coverRequestId:newRequestId(),revision:Number.isInteger(club?.revision)?club.revision:undefined}
 $('form .solid').disabled=false
 $('form .solid').textContent='Save'
 $('dialog h2').textContent=title
 $('#fields').innerHTML=fields.map(([name,label,type='text',required=false])=>{
  const attrs='name="'+name+'" '+(required?'required':'')+(name==='reaction'?' maxlength="4000"':'')
  if(type==='select')return '<label>'+label+'<select '+attrs+'>'+lineupFor(club,w).map(i=>'<option value="'+i+'" '+(i===values[name]?'selected':'')+'>'+esc(club.members[i])+'</option>').join('')+'</select></label>'
  if(type==='file')return imageUi.imageInputMarkup
   ?imageUi.imageInputMarkup({id:name+'-field',name,label})
   :'<label>'+label+'<input type="file" accept="image/*" '+attrs+'></label>'
  return '<label>'+label+(type==='area'?'<textarea '+attrs+'>'+esc(values[name])+'</textarea>':'<input '+attrs+' type="'+type+'" value="'+esc(values[name])+'">')+'</label>'
 }).join('')+extra
 const imageRoot=$('#fields [data-album-image-input]')
 if(imageRoot&&imageUi.enhance)editImageInput=imageUi.enhance(imageRoot,{dialog})
 $('[role=alert]').textContent=''
 form.onsubmit=async e=>{
  e.preventDefault()
  $('form .solid').disabled=true
  try{
   const redraw=await save(Object.fromEntries(new FormData(form)),attempt)
   if(activeDraftProvider)draftsUi.clear?.(activeDraftProvider.scope,activeDraftProvider.kind)
   editSucceeded=true
   const after=editAfterSuccess
   dialog.close()
   if(redraw!==false)show()
   const target=typeof after==='function'?after():null
   if(target?.isConnected){
    target.focus({preventScroll:true})
    requestAnimationFrame(()=>{
     if(!dialog.open&&target.isConnected&&document.activeElement===document.body)target.focus({preventScroll:true})
    })
   }
  }catch(e){$('[role=alert]').textContent=editFailureMessage(e)}
  finally{$('form .solid').disabled=typeof canSubmit==='function'?!canSubmit():false}
 }
 dialog.showModal()
}
$('#cancel').onclick=()=>{
 if(activeDraftProvider){
  draftsUi.clear?.(activeDraftProvider.scope,activeDraftProvider.kind)
  draftsUi.unregister?.(activeDraftProvider)
  activeDraftProvider=null
 }
 dialog.close()
}
dialog.onclose=()=>{
 if(dialog.open)return
 $('#fields').replaceChildren()
 form.onsubmit=null
 const succeeded=editSucceeded,returnFocus=editReturnFocus
 const provider=activeDraftProvider
 if(!succeeded&&provider)draftsUi.clear?.(provider.scope,provider.kind)
 draftsUi.unregister?.(provider)
 activeDraftProvider=null
 editImageInput?.destroy?.()
 editImageInput=null
 editSucceeded=false;editAfterSuccess=null;editReturnFocus=null
 if(succeeded)return
 const active=document.activeElement
 if(returnFocus?.isConnected&&(active===document.body||dialog.contains(active))){
  returnFocus.focus({preventScroll:true})
  requestAnimationFrame(()=>{
   if(!dialog.open&&returnFocus.isConnected&&document.activeElement===document.body)returnFocus.focus({preventScroll:true})
  })
 }
}
function login(){
 edit('Member key',[['key',brassKey+'Your private key','password',true]],async data=>{
 const old=key
 draftsUi.clearAll?.()
 key=data.key.trim()
 try{await enter();localStorage.clubKey=key}catch(e){key=old;throw e}
 },{},'',{afterSuccess:()=>document.querySelector('#ownerToggle')||document.querySelector('#now')})
 const keyInput=$('[name=key]')
 keyInput.autocomplete='off'
 keyInput.setAttribute('autocapitalize','none')
 keyInput.setAttribute('autocorrect','off')
 keyInput.setAttribute('spellcheck','false')
 $('#fields').insertAdjacentHTML('beforeend','<div class="keyActions"><button type="button" id="pasteKey">Paste key</button></div><p id="keyStatus" class="copyStatus" role="status"></p><button type="button" id="recover">Recover owner access</button>')
 $('#pasteKey').onclick=async()=>{
  const status=$('#keyStatus')
  let text
  try{
   const clipboard=navigator.clipboard
   if(!clipboard?.readText)throw Error('Clipboard unavailable')
   text=await clipboard.readText()
  }catch{
   keyInput.focus()
   status.textContent='Paste unavailable — press and hold the field and choose Paste.'
   return
  }
  if(typeof text!=='string'||!text.trim()){
   keyInput.focus()
   status.textContent='Clipboard is empty. Paste into the field instead.'
   return
  }
  keyInput.value=text.trim()
  keyInput.focus()
  status.textContent='Key pasted.'
 }
 $('#recover').onclick=recoverOwner
}
async function coverBlob(week){
 const res=await fetch('/api/cover/'+week,{headers:headers()})
 if(!res.ok)throw Error('Could not load cover')
 return res.blob()
}
async function upload(week,blob,requestId=newRequestId(),revision){
 const requestHeaders={...headers(),'X-Request-Id':requestId}
 if(Number.isInteger(revision))requestHeaders['If-Match']=String(revision)
 const res=await fetch('/api/cover/'+week,{method:'PUT',headers:requestHeaders,body:blob})
 if(!res.ok)throw Error('Cover upload failed. Please retry.')
}
async function albumArt(releaseId){
 const res=await fetch('/api/album-art/'+encodeURIComponent(releaseId),{headers:headers()})
 if(res.status===404)return null
 if(!res.ok){
  let message='Front artwork is unavailable.'
  try{const data=await res.json();if(data?.error)message=data.error}catch{}
  throw Error(message)
 }
 return res.blob()
}
async function albumGroupArt(releaseGroupId){
 const res=await fetch('/api/album-group-art/'+encodeURIComponent(releaseGroupId),{headers:headers()})
 if(res.status===404)return null
 if(!res.ok)throw Error('Cover thumbnail is unavailable.')
 return res.blob()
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
function addStreamingLink(provider){
 const label=provider==='spotify'?'Spotify':'Apple Music'
 edit('Add '+label+' link',[['url',label+' album link','url',true]],async (data,attempt)=>{
  const url=String(data.url||'').trim()
  if(!url)throw Error('Enter a complete album link.')
  await api('streaming-link',{week:w,provider,url,requestId:attempt.requestId,revision:attempt.revision})
  club=await api()
  $('#clubStatus').textContent=label+' link added.'
 },{},'',{afterSuccess:()=>document.querySelector('.album-art-block [data-streaming-provider="'+provider+'"]')||document.querySelector('#album-title')})
 const input=$('[name=url]')
 if(input){
  input.placeholder=provider==='spotify'?'https://open.spotify.com/album/…':'https://music.apple.com/…/album/…'
  input.autocomplete='off'
  input.spellcheck=false
 }
}
function show(){
 if(key&&!club){
  $('#clubStatus').textContent=''
  $('#account').textContent='Exit'
  main.textContent='Your key is ready. Your clubs will appear here once the owner includes you.'
  return
 }
 if(club){
  const allowed=weeksFor(club)
  if(!allowed.length){
   w=null
   $('#account').textContent=club.members[club.me]+' / Exit'
   $('#now').ariaCurrent='false'
   $('#archive').ariaCurrent='false'
   main.textContent='No weeks in this club are visible to your key yet.'
   return
  }
  if(!allowed.includes(w))w=visibleWeek(club,w)
  if(Number.isSafeInteger(w))rememberSimpleLocation()
 }
 $('#account').textContent=club?club.members[club.me]+' / Exit':'Member key'
 $('#now').ariaCurrent=String(w===current(new Date(),club))
 $('#archive').ariaCurrent='false'
 const owner=club?selector(club,w):0,admin=club?.me===0
 const pick=club?.picks.find(p=>p.week===w)
 const releaseDetails=club?.releaseDetails?.find(item=>item.week===w)
 const last=club?.picks.find(p=>p.week===w-1)
 const reviews=club?.reviews.filter(r=>r.week===w)||[]
 const mine=reviews.find(r=>r.member===club?.me)
 const editable=club&&(!club.editableWeeks||club.editableWeeks.includes(w))
 const manage=editable&&(admin||club.me===owner)
 const marks=club?trackMarksUi.marksFor?.(club,w,{editable:Boolean(pick&&editable)}):null
 const month=new Date(date(w,club)).toLocaleString('en-US',{month:'long',timeZone:'UTC'})
 const sleeve=n=>'<img data-week="'+n+'" src="/club.jpg" alt="'+(club?.covers.includes(n)?'Album cover':'Club artwork')+'">'
 const serviceLinks=pick&&releaseUi.streamingLinksMarkup?releaseUi.streamingLinksMarkup(releaseDetails,{canAddLinks:Boolean(editable),week:w}):''
 const canChangeCover=Boolean(pick&&reviews.length&&manage)
 const editingAlbum=Boolean(manage&&!(pick&&reviews.length))
 const hasClickDisclosure=Boolean(pick&&(pick.link||releaseUi.hasStreamingLinks?.(releaseDetails)))
 main.innerHTML=`<article class="sleeve">
 ${club?weekNavigationMarkup(club,w):''}
 <div class="art-column"><div class="album-art-block">
  <div class="art-frame"><div class="print">${sleeve(w)}</div>${serviceLinks}</div>
  ${canChangeCover?'<button id="change-cover" class="change-cover" type="button">Change cover</button>':''}
 </div></div><section class="info">
 ${club&&!editable?'<small>Read only</small>':''}
 <h2 id="album-title" tabindex="-1">${esc(pick?.title||(club?'Your next listen':'Album Club'))}</h2>
 <h3>${esc(pick?.artist||(club?'No album yet':'One record a week.'))}</h3>
 ${club?`<button id="assign" ${admin?'':'disabled'}>Selected by <b>${esc(club.members[owner])}</b> ${admin?'⌄':''}</button>`:'<button class="solid" id="enter">Enter club ↗</button>'}
 ${pick?.note?'<p>'+esc(pick.note)+'</p>':''}
 <div class="actions">
 ${pick?.link?'<a class="solid" data-history-link="album" data-history-week="'+w+'" rel="noreferrer" target="_blank" href="'+esc(pick.link)+'">▶ Listen</a>':''}
 ${editingAlbum?'<button id="pick" class="'+(pick?'':'solid')+'">'+(pick?'Edit album':'+ Add album')+'</button>':''}
 ${pick&&editable?'<button id="review">'+(mine?'Edit reaction':'+ React')+'</button>':''}</div>
 ${hasClickDisclosure?'<p class="history-click-note">'+historyClickNote+'</p>':''}
 ${pick&&releaseUi.releaseExtrasMarkup?releaseUi.releaseExtrasMarkup(releaseDetails,{marks}):''}
 <span class="history-click-status" data-history-click-status role="status" aria-live="polite"></span>
 ${reviews.length?'<details data-club-notes><summary>Reactions ('+reviews.length+')</summary>'+reviews.map(r=>'<aside><b>'+esc(club.members[r.member])+'</b><p class="simple-reaction-text">'+esc(r.reaction)+'</p>'+esc(r.track)+'</aside>').join('')+'</details>':''}
 ${pick&&historyUi.albumHistoryMarkup?historyUi.albumHistoryMarkup({week:w,hasPick:true,context:'simple'}):''}
 </section></article>
 ${club?`<div class="tiles"><button id="theme" ${admin?'':'disabled'}><small>${month} theme ${admin?' ↗':''}</small><strong>${esc(themeFor(club,w)||'Free choice')}</strong></button>
 ${last&&w===current(new Date(),club)?`<aside id="last" role="note" aria-label="Previous pick from Week ${num(w-1)}: ${esc(last.title)}">${sleeve(w-1)}<span><small>Previous pick</small><strong>${esc(last.title)}</strong>${esc(last.artist)}</span></aside>`:''}</div>`:''}`
 if(!club){$('#enter').onclick=login;return}
 if($('#week-previous'))$('#week-previous').onclick=()=>moveSimpleWeek(-1)
 if($('#week-next'))$('#week-next').onclick=()=>moveSimpleWeek(1)
 for(const button of document.querySelectorAll('[data-add-streaming-link]'))button.onclick=()=>addStreamingLink(button.dataset.addStreamingLink)
 for(const link of document.querySelectorAll('[data-history-link]')){
  link.addEventListener('click',()=>reportHistoryClick({
   week:Number(link.dataset.historyWeek||w),target:link.dataset.historyLink,key,campaign:campaignId
  },{
   onRecorded:()=>{$('[data-history-click-status]').textContent='Listening link click added to shared Activity.'},
   onIncomplete:()=>{$('[data-history-click-status]').textContent='Listening link opened, but this click was not added to Activity. Activity coverage is incomplete.'}
  }))
 }
 for(const img of document.querySelectorAll('[data-week]')){
  const n=Number(img.dataset.week)
  if(club.covers.includes(n))coverBlob(n).then(blob=>{
   if(!img.isConnected)return
   const url=URL.createObjectURL(blob)
   img.onload=img.onerror=()=>URL.revokeObjectURL(url);img.src=url
  }).catch(()=>{img.alt='Cover unavailable'})
  else{
   const details=club.releaseDetails?.find(item=>item.week===n)
   const paths=releaseUi.savedArtworkPaths(details)
   if(!paths.length)continue
   const load=async()=>{
    for(const path of paths){
     const group=path.startsWith('album-group-art/')
     const getArt=group?albumGroupArt:albumArt
     const blob=await getArt(decodeURIComponent(path.slice(path.indexOf('/')+1))).catch(()=>null)
     if(!img.isConnected)return
     if(!blob)continue
     const url=URL.createObjectURL(blob)
     img.onload=img.onerror=()=>URL.revokeObjectURL(url);img.src=url;img.alt='Album cover'
     return
    }
   }
   load()
  }
 }
 const save=action=>async(data,attempt={})=>{
  const result=await api(action,{week:w,...data,requestId:attempt.requestId,revision:attempt.revision})
  club=await api()
  return result
 }
 if(admin){
  $('#assign').onclick=()=>edit('Choose selector',[['member','Week '+num(w),'select']],(data,attempt)=>save('assign')({member:Number(data.member)},attempt),{member:owner},'',{afterSuccess:'#assign'})
  $('#theme').onclick=()=>edit(month+' theme',[['theme','Leave blank for free choice']],(data,attempt)=>save('theme')(data,attempt),{theme:themeFor(club,w)},'',{afterSuccess:'#theme'})
 }
 const draftScope=Number.isSafeInteger(campaignId)&&Number.isSafeInteger(club?.me)&&Number.isSafeInteger(w)
  ?{campaign:campaignId,user:club.me,week:w}:null
 let openAlbumEditor=null,openReactionEditor=null
 if(manage)openAlbumEditor=(draft=null)=>{
  let lookup=null
  const existingDetails=releaseDetails
  const locked=reviews.length>0
  const seed=draft?.values||{}
  const savedSpotify=existingDetails?.streaming?.spotify?.source==='manual'?existingDetails.streaming.spotify.url||'':''
  const savedAppleMusic=existingDetails?.streaming?.appleMusic?.source==='manual'?existingDetails.streaming.appleMusic.url||'':''
  const baselineValues=draftValues('album',{...pick,manualSpotify:savedSpotify,manualAppleMusic:savedAppleMusic})
  const initial={
   ...pick,
   title:seed.title??pick?.title??'',
   artist:seed.artist??pick?.artist??'',
   link:seed.link??pick?.link??'',
   note:seed.note??pick?.note??'',
   manualSpotify:seed.manualSpotify??savedSpotify,
   manualAppleMusic:seed.manualAppleMusic??savedAppleMusic
  }
  const legacyLink=initial.link||pick?.link||''
  edit(locked?'Change cover':'Week '+num(w),[
  ...locked?[]:[...(legacyLink?[['link','Listening link · existing','url']]:[]),['note','Why this one? · optional','area']],
  ['art',locked?'Cover artwork · optional · manual upload takes precedence':'Cover · square center crop, 800 px','file',false]],async ({art,manualSpotify='',manualAppleMusic='',...data},attempt)=>{
  const manualFile=editImageInput?await editImageInput.getFile():art
  const manual=await fit(manualFile)
  let result=null
  if(!locked)result=await save('pick')({...data,link:legacyLink?String(data.link??'').trim():'',releaseId:lookup?.releaseId?.()??'',catalogEnrichment:Boolean(lookup?.selected()),manualSpotify,manualAppleMusic},attempt)
  let cover=manual
  if(!cover&&!manualFile&&lookup?.selected()&&(locked||!club.covers.includes(w))){
   try{
    const original=await lookup?.artworkBlob()
    if(original)cover=await fit(original)
   }catch{}
  }
  if(!cover&&locked)throw Error(lookup?.selected()
   ?'Cover Art Archive artwork is unavailable for that edition. Choose another edition or upload a cover.'
   :'Choose a cover image to upload, or select a MusicBrainz edition with Cover Art Archive artwork.')
  if(cover){await upload(w,cover,attempt.coverRequestId,club?.revision);club=await api()}
  if(locked)$('#clubStatus').textContent='Cover updated.'
  else $('#clubStatus').textContent=result?.metadataStatus==='unavailable'
   ?'Album saved. MusicBrainz tracklist and streaming links were unavailable; edit the album to retry or type a favorite track.'
   :cover?'Album and cover saved.':'Album saved.'
  },initial,!locked&&releaseUi.manualLinksMarkup?releaseUi.manualLinksMarkup(existingDetails):'',{afterSuccess:locked?'#change-cover':'#pick'})
  $('#fields').insertAdjacentHTML('afterbegin',albumSearchMarkup({
   title:initial.title,artist:initial.artist,required:!locked,
   ...(locked?{
    heading:'Find Cover Art Archive artwork',provider:'MusicBrainz · Cover Art Archive',
    hint:'Search MusicBrainz only. Nothing changes until you select an edition and confirm Save cover. A manual upload takes precedence.'
   }:{})
  }))
  if(draft){
   for(const field of ['manualSpotify','manualAppleMusic']){
    const input=$('[name="'+field+'"]')
    if(input)input.value=initial[field]||''
   }
   $('#fields').insertAdjacentHTML('afterbegin',draftsUi.restoreNotice?.(draft)||'')
  }
  lookup=installAlbumSearch($('#fields'),{
   search:({artist,title})=>{
    const params=new URLSearchParams()
    if(artist)params.set('artist',artist)
    if(title)params.set('title',title)
    return api('album-search?'+params)
   },
   artwork:albumArt,
   groupArtwork:albumGroupArt,
   releaseLookup:(releaseId,{mode,signal})=>api('album-release/'+encodeURIComponent(releaseId)+'?catalog='+mode,undefined,signal),
   initialReleaseId:existingDetails?.releaseId||'',
   initialAlbum:pick,
   restoredSelection:draft?.selection||null,
   titleField:$('#album-title-field'),
   artistField:$('#album-artist-field'),
   artField:$('[name=art]'),
   musicBrainzOnly:locked,
   previewTracks:!locked,
   artworkAction:locked?'replace':'add'
  })
  if(draftScope&&draftsUi.register){
   if(locked){
    registerDraft({
     scope:draftScope,kind:'cover',
     inspect(){
      const omitted=[]
      if(editImageInput?.hasSelection?.())omitted.push('image')
      if(lookup?.selected?.())omitted.push('edition')
      return {handled:true,save:false,scope:draftScope,kind:'cover',values:{},omitted,warning:draftWarning('cover',false,omitted)}
     }
    })
   }else{
    registerDraft({
     scope:draftScope,kind:'album',
     inspect(){
      const current=draftValues('album',{
       title:$('[name=title]')?.value,
       artist:$('[name=artist]')?.value,
       link:$('[name=link]')?.value,
       note:$('[name=note]')?.value,
       manualSpotify:$('[name=manualSpotify]')?.value,
       manualAppleMusic:$('[name=manualAppleMusic]')?.value
      })
      const changed=draftChanged('album',baselineValues,current)
      const omitted=[]
      const selection=lookup?.selection?.()||null
      if(editImageInput?.hasSelection?.())omitted.push('image')
      if(lookup?.selected?.()&&!selection)omitted.push('edition')
      return {handled:true,save:changed||Boolean(selection),scope:draftScope,kind:'album',values:current,omitted,selection,
       warning:draftWarning('album',changed,omitted)}
     }
    })
   }
  }
  if(locked){$('form .solid').textContent='Save cover';$('[name=art]').focus()}
  else $('[name=title]').focus()
 }
 if($('#pick'))$('#pick').onclick=()=>openAlbumEditor()
 if($('#change-cover'))$('#change-cover').onclick=()=>openAlbumEditor()
 if(pick&&editable)openReactionEditor=(draft=null,preselectedTrack='')=>{
  const existing=Boolean(mine)
  const seed=draft?.values||{}
  const originalValues=draftValues('reaction',mine)
  const display={...mine,reaction:seed.reaction??mine?.reaction??'',track:seed.track??mine?.track??preselectedTrack}
  const saveReaction=async(data,attempt)=>{
   const reaction=String(data.reaction??'').trim()
   if(!reaction)throw Error('Write a reaction first.')
   if(reaction.length>4000)throw Error('Reaction can be up to 4000 characters.')
   const track=String(data.track??'').trim()
   if(track.length>180)throw Error('Favorite track can be up to 180 characters.')
   const result=await save('review')({...data,reaction,track},attempt)
   $('#clubStatus').textContent=existing?'Reaction updated.':'Reaction saved.'
   return result
  }
  edit('Your reaction',[['reaction','Your reaction','area',true]],saveReaction,display,
   releaseUi.favoriteTrackMarkup?releaseUi.favoriteTrackMarkup(display,releaseDetails):'',{afterSuccess:'#review'})
  releaseUi.installFavoritePicker?.($('#fields'))
  if(draft)$('#fields').insertAdjacentHTML('afterbegin',draftsUi.restoreNotice?.(draft)||'')
  if(draftScope&&draftsUi.register)registerDraft({
   scope:draftScope,kind:'reaction',
   inspect(){
    const current=draftValues('reaction',{
     reaction:$('[name=reaction]')?.value,
     track:$('[name=track]')?.value
    })
    const changed=draftChanged('reaction',originalValues,current)
    return {handled:true,save:changed,scope:draftScope,kind:'reaction',values:current,omitted:[],warning:''}
   }
  })
 }
 if(pick&&editable)$('#review').onclick=()=>openReactionEditor()
 historyUi.installAlbumHistory?.(main,{fetchPage:({week:historyWeek,before,limit})=>{
  const params=new URLSearchParams({week:String(historyWeek),limit:String(limit)})
  if(before)params.set('before',String(before))
  return api('history?'+params)
 }})
 trackMarksUi.installTrackMarks?.(main,{
  getClub:()=>club,
  submitLike:body=>api('track-like',body),
  submitFavorite:body=>api('review',body),
  chooseFavorite:({trackLabel})=>openReactionEditor?.(null,trackLabel),
  onChange:({type})=>{
   if(type!=='favorite')return
   const notes=$('details[data-club-notes]')
   if(!notes)return
   const currentReviews=club.reviews.filter(review=>review.week===w)
   notes.innerHTML='<summary>Reactions ('+currentReviews.length+')</summary>'+currentReviews.map(review=>
    '<aside><b>'+esc(club.members[review.member])+'</b><p class="simple-reaction-text">'+esc(review.reaction)+'</p>'+esc(review.track)+'</aside>').join('')
  }
 })
 if(draftRestorePending){
  draftRestorePending=false
  if(draftScope&&draftsUi.newest){
   const allowed=[]
   if(manage&&!reviews.length)allowed.push('album')
   if(pick&&editable)allowed.push('reaction')
   const draft=draftsUi.newest(draftScope,{to:'simple',kinds:allowed})
   if(draft?.kind==='album')openAlbumEditor?.(draft)
   else if(draft?.kind==='reaction')openReactionEditor?.(draft)
  }
 }
}
function download(ext,text){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([text],{type:ext==='csv'?'text/csv':'application/json'}))
 a.download='album-club-'+(club.id??2027)+'.'+ext;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
function archive(){
 $('#clubStatus').textContent=''
 $('#archive').ariaCurrent='true';$('#now').ariaCurrent='false'
 main.innerHTML='<h2>Archive</h2><button class="solid" id="json">Export JSON</button><button id="csv">Export CSV</button><label>Filter by album, artist, selector or month<input type="search" placeholder="Search the year"></label><section></section>'
 $('#json').onclick=async()=>{
 const btn=$('#json');btn.disabled=true;btn.textContent='Preparing…'
 try{
 const snapshot=await api()
 const artwork={}
 for(const n of snapshot.covers){
  if(btn.isConnected===false)return
  const blob=await coverBlob(n)
  artwork[n]=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob)})
 }
 if(btn.isConnected===false)return
 const {membership,...data}=snapshot
 const policies=membership?.map(({id,...policy})=>policy)
 download('json',JSON.stringify({...data,policies,artwork,schedule:weeksFor(snapshot).map(week=>({date:date(week,snapshot),week,selector:snapshot.members[selector(snapshot,week)]}))},null,2))
 btn.textContent='Export JSON'
 }catch{btn.textContent='Export failed · retry'}finally{btn.disabled=false}
 }
 $('#csv').onclick=async()=>{
  const btn=$('#csv')
  try{download('csv',csv(await api()))}catch{btn.textContent='Export failed · retry'}
 }
 const filter=$('input[type=search]')
 filter.oninput=()=>{
 const list=$('main section');list.replaceChildren()
 for(const i of weeksFor(club)){
 const pick=club.picks.find(p=>p.week===i)
 const month=new Date(date(i,club)).toLocaleString('en-US',{month:'long',timeZone:'UTC'})
 const label=pick?pick.title+' / '+pick.artist:'Open slot'
 const name=club.members[selector(club,i)]
 if(!(month+' '+label+' '+name+' '+date(i,club)).toLowerCase().includes(filter.value.toLowerCase()))continue
 const b=document.createElement('button');b.className='entry'
 b.innerHTML='<span>'+date(i,club).slice(5)+'</span><span>'+esc(label)+'</span><small>'+esc(name)+'</small>'
 b.onclick=()=>{w=i;rememberSimpleLocation();show();scrollTo(0,0)};list.append(b)
 }
 if(!list.children.length)list.textContent='No matches'
 }
 filter.oninput()
}
async function load(view){
 if(!key)return login()
 try{if(!club)await enter();else club=await api();club?view():show()}catch(e){main.textContent=e.message+' — try again.'}
}
$('#account').onclick=()=>{if(!key)return login();draftsUi.clearAll?.();localStorage.removeItem('clubKey');location.reload()}
$('#now').onclick=()=>{$('#clubStatus').textContent='';w=current(new Date(),club);rememberSimpleLocation();load(show)}
$('#archive').onclick=()=>load(archive)
if(key)load(show);else show()
