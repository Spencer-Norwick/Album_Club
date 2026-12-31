(function(root){
 'use strict'

 const FIELD_LABELS={
  title:'Title',artist:'Artist',link:'Listening link',note:'Note',releaseId:'Release edition',
  tracks:'Tracklist',releaseStatus:'Tracklist status',reaction:'Reaction',favoriteTrack:'Favorite track',
  trackLike:'Track like',artwork:'Cover',media:'Club photo reference',selector:'Selector',theme:'Theme'
 }
 const STREAMING_LABELS={spotify:'Spotify',appleMusic:'Apple Music'}
 const PRIVATE_FIELDS=new Set(['note','reaction','favoriteTrack'])
 const PRIVACY_NOTE='Notes, reactions, and favorite text stay private. Activity records edits, link clicks, and shared track hearts.'
 const PAGE_SIZE=6

 const esc=value=>String(value??'')
  .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')

 function namesFor(identities){
  if(identities instanceof Map)return identities
  return new Map(Object.entries(identities??{}).map(([id,name])=>[String(id),String(name??'')]))
 }

 function personName(names,id){
  if(id===null||id===undefined||id==='')return ''
  return names.get(String(id))||'Unknown member'
 }

 function timeFormat(){
  return new Intl.DateTimeFormat('en-US',{
   year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit',
   timeZoneName:'short'
  })
 }

 function localTime(value){
  const parsed=new Date(value)
  if(Number.isNaN(parsed.getTime()))return String(value??'')
  return timeFormat().format(parsed)
 }

 function monthLabel(value){
  const match=/^(\d{4})-(\d{2})$/.exec(String(value??''))
  if(!match)return 'monthly'
  return new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'})
   .format(new Date(Date.UTC(Number(match[1]),Number(match[2])-1,15)))
 }

 function quote(value){
  return value===null||value===undefined||value===''?'empty':'“'+String(value)+'”'
 }

 function shortId(value){
  const text=String(value??'')
  return text?text.slice(0,8)+'…':'empty'
 }

 function sourceLabel(value){
  if(value==='manual')return 'manual'
  if(value==='musicbrainz'||value==='imported')return 'imported'
  if(value==='cleared'||!value)return 'cleared'
  return String(value)
 }

 function statusLabel(value){
  if(value==='manual')return 'manual only'
  return value?String(value):'empty'
}

 function trackCount(value){
  const count=Number.isInteger(value)&&value>=0?value:0
  return count+' track'+(count===1?'':'s')
 }

 function privateChange(label,change){
  if(change==='added')return label+' added'
  if(change==='removed')return label+' removed'
  return label+' changed'
 }

 function describeChange(change,names){
  if(!change||typeof change!=='object')return ''
  const field=String(change.field??'')
  const label=FIELD_LABELS[field]||field||'Change'
  if(PRIVATE_FIELDS.has(field))return privateChange(label,change.change)
  if(field==='trackLike'){
   return change.change==='removed'?'Track heart removed':'Track liked'
  }
  if(field==='link'){
   if(change.change==='clicked'||change.action==='clicked'||change.target)return 'Recorded as a click, not a play'
   if(change.change==='added')return 'Listening link added'+(change.label?' · '+change.label:'')
   if(change.change==='removed')return 'Listening link removed'
   return 'Listening link changed'+(change.label?' · '+change.label:'')
  }
  if(field==='selector'){
   if(!change.from&&!change.to&&!change.change)return 'Selector updated'
   const from=personName(names,change.from)||'unknown selector'
   const to=personName(names,change.to)||'unknown selector'
   if(change.change==='changed'||(!change.change&&change.from&&change.to))return 'Selector changed from '+from+' to '+to
   if(change.change==='added')return 'Selector set to '+to
   if(change.change==='removed')return 'Selector removed · was '+from
   return 'Selector replaced from '+from+' to '+to
  }
  if(field==='releaseId'){
   if(change.change==='added')return 'Release edition selected · '+shortId(change.to)
   if(change.change==='removed')return 'Release edition cleared · was '+shortId(change.from)
   return 'Release edition changed from '+shortId(change.from)+' to '+shortId(change.to)
  }
  if(field==='releaseStatus'){
   if(change.change==='added')return 'Tracklist status set to '+statusLabel(change.to)
   if(change.change==='removed')return 'Tracklist status removed · was '+statusLabel(change.from)
   return 'Tracklist status changed from '+statusLabel(change.from)+' to '+statusLabel(change.to)
  }
  if(field==='tracks'){
   if(change.change==='added')return 'Tracklist added · '+trackCount(change.count)
   if(change.change==='removed')return 'Tracklist removed'
   if(change.change==='replaced')return 'Tracklist replaced · '+trackCount(change.count)
   return 'Tracklist changed · '+trackCount(change.count)
  }
  if(field==='streaming.spotify'||field==='streaming.appleMusic'){
   const provider=STREAMING_LABELS[field.split('.')[1]]||'Streaming'
   const source=sourceLabel(change.source)
   if(change.change==='added')return provider+' link added · '+source
   if(change.change==='removed')return provider+' link removed · source cleared'
   const previous=sourceLabel(change.previousSource)
   return provider+' link changed · '+source+(previous!==source?' (before: '+previous+')':'')
  }
  if(field==='artwork'){
   if(change.change==='added')return 'Cover added'
   if(change.change==='removed')return 'Cover removed'
   if(change.change==='replaced')return 'Cover replaced'
   return 'Cover changed'
  }
  if(field==='media'){
   const verb=change.change==='added'?'added':change.change==='removed'?'removed':'changed'
   return 'Club photo reference '+verb+' · Caption and credit are private and not kept'
  }
  if(change.change==='added')return label+' added'+(change.to!==undefined?': '+quote(change.to):'')
  if(change.change==='removed')return label+' removed'+(change.from?': was '+quote(change.from):'')
  if(change.change==='replaced')return label+' replaced'+(change.to!==undefined?' with '+quote(change.to):'')
  return label+' changed from '+quote(change.from)+' to '+quote(change.to)
 }

 function pickReference(actorId,contributorId,names){
  if(!contributorId)return 'the album'
  if(String(actorId)===String(contributorId))return 'their own pick'
  return personName(names,contributorId)+'’s pick'
 }

 function summaryFor(event,names){
  const actor=event.actor?.type==='system'?'Album Club':personName(names,event.actor?.id)||'Unknown member'
  const contributor=event.contributorId?personName(names,event.contributorId):''
  const own=event.contributorId&&String(event.actor?.id)===String(event.contributorId)
  const pick=pickReference(event.actor?.id,event.contributorId,names)
  switch(event.entityType){
   case 'pick':
    if(event.action==='created')return actor+' added '+pick+'.'
    if(event.action==='replaced')return actor+' replaced '+pick+'.'
    if(event.action==='removed')return actor+' removed '+pick+'.'
    return actor+' corrected '+pick+'.'
   case 'release':return actor+' updated release details on '+pick+'.'
   case 'reaction':
    if((event.changes||[]).some(change=>change.field==='trackLike')){
     const like=(event.changes||[]).find(change=>change.field==='trackLike')
     if(like?.change==='removed'&&!own&&contributor)return actor+' removed '+contributor+'’s track heart.'
     return actor+(like?.change==='removed'?' removed a heart from a track.':' liked a track on the album.')
    }
    if(event.action==='created')return actor+' added '+(own?'their own reaction':contributor+'’s reaction')+'.'
    if(event.action==='removed')return actor+' removed '+(own?'their own reaction':contributor+'’s reaction')+'.'
    return actor+' edited '+(own?'their own reaction':contributor+'’s reaction')+'.'
   case 'artwork':
    if(event.action==='created')return actor+' added a cover to '+pick+'.'
    if(event.action==='removed')return actor+' removed the cover from '+pick+'.'
    return actor+' replaced the cover on '+pick+'.'
   case 'media':
    if(event.action==='created')return actor+' added a club photo reference to '+pick+'.'
    if(event.action==='removed')return actor+' removed a club photo reference from '+pick+'.'
    return actor+' updated a club photo reference on '+pick+'.'
   case 'assignment':{
    const selector=(event.changes||[]).find(change=>change.field==='selector')
    if(selector?.from&&selector?.to){
     return actor+' changed the selector from '+personName(names,selector.from)+' to '+personName(names,selector.to)+'.'
    }
    return actor+' changed the selector for '+(contributor?contributor+'’s turn':'this week')+'.'
   }
   case 'theme':{
    const month=monthLabel(event.entityId)
    if(event.action==='created')return actor+' set the '+month+' theme.'
    if(event.action==='removed')return actor+' cleared the '+month+' theme.'
    return actor+' changed the '+month+' theme.'
   }
   case 'interaction':{
    const clicked=(event.changes||[]).find(change=>change.change==='clicked'||change.action==='clicked'||change.target)
    const targetLabels={album:'album listening link',spotify:'Spotify link',appleMusic:'Apple Music link'}
    const label=targetLabels[clicked?.target]||(clicked?.label||'listening link').replace(/^Album /,'album ')
    return actor+' clicked the '+label+' on '+pick+'.'
   }
   default:return actor+' '+(event.action||'updated')+' '+pick+'.'
  }
 }

 function formatHistoryEvent(event,identities){
  const names=namesFor(identities)
  return {
   occurredAt:String(event.occurredAt??''),
   sequence:Number(event.sequence)||0,
   summary:summaryFor(event,names),
   details:(Array.isArray(event.changes)?event.changes:[]).map(change=>describeChange(change,names)).filter(Boolean)
  }
 }

 function coverageMessage(coverage,{eventCount=0,hasPick=true}={}){
  const unknown=coverage?.unknownBefore!==false
  const start=coverage?.coverageStart?localTime(coverage.coverageStart):''
  if(!eventCount){
   if(!hasPick)return unknown?'No recorded changes. Earlier activity is unknown.':'No album has been added for this week yet.'
   if(unknown)return start
    ?'No recorded changes for this album. Earlier activity before '+start+' is unknown.'
    :'No recorded changes for this album. Earlier activity is unknown.'
   return 'No recorded changes for this album yet.'
  }
  if(unknown)return start
   ?'Earlier activity before '+start+' is unknown. New changes are recorded from then on.'
   :'Earlier activity is unknown. New changes are recorded from then on.'
  return ''
 }

 function itemMarkup(formatted,actor){
  const changes=formatted.details.length
   ?'<ul class="history-changes">'+formatted.details.map(detail=>'<li class="history-change">'+esc(detail)+'</li>').join('')+'</ul>'
   :''
  const summary=actor&&formatted.summary.startsWith(actor)
   ?`<span class="history-actor">${esc(actor)}</span>${esc(formatted.summary.slice(actor.length))}`
   :esc(formatted.summary)
  return `<li class="history-item" data-history-sequence="${formatted.sequence}" tabindex="-1">
   <div class="history-heading"><p class="history-summary">${summary}</p>
   <time class="history-when" datetime="${esc(formatted.occurredAt)}">${esc(localTime(formatted.occurredAt))}</time></div>${changes}
  </li>`
 }

 function renderHistoryEvent(event,identities){
  const actor=event.actor?.type==='system'?'Album Club':personName(namesFor(identities),event.actor?.id)||'Unknown member'
  return itemMarkup(formatHistoryEvent(event,identities),actor)
 }

 function albumHistoryMarkup({week,hasPick=true,context=''}={}){
  const suffix=(context?context+'-':'')+String(week)
  return `<details class="album-history" data-history-week="${Number(week)}"${hasPick?'':' data-history-empty'}>
   <summary>Activity</summary>
   <div class="history-panel">
    <p class="history-privacy">${esc(PRIVACY_NOTE)}</p>
    <div class="history-feed" data-history-feed aria-busy="false">
     <p class="history-status" id="history-status-${esc(suffix)}" data-history-status role="status" aria-live="polite" tabindex="-1"></p>
     <ol class="history-list" data-history-list aria-label="Album activity, newest first" hidden></ol>
     <p class="history-note" data-history-note hidden></p>
     <button class="history-older" data-history-older type="button" hidden>Load older</button>
    </div>
   </div>
  </details>`
 }

 function installAlbumHistory(scope=root.document,{fetchPage,onAccessLost}={}){
  if(!scope?.querySelectorAll||typeof fetchPage!=='function')return
  for(const details of scope.querySelectorAll('details.album-history')){
   if(details.dataset.historyReady==='true')continue
   details.dataset.historyReady='true'
   const week=Number(details.dataset.historyWeek)
   const hasPick=!details.hasAttribute('data-history-empty')
   const feed=details.querySelector('[data-history-feed]')
   const status=details.querySelector('[data-history-status]')
   const list=details.querySelector('[data-history-list]')
   const note=details.querySelector('[data-history-note]')
   const older=details.querySelector('[data-history-older]')
   const state={loaded:false,loading:false,accessLost:false,events:[],identities:new Map(),coverage:null,nextBefore:null}
   const modalOpen=()=>Boolean(root.document?.querySelector('dialog[open]'))

   function updateCoverage(){
    const message=coverageMessage(state.coverage,{eventCount:state.events.length,hasPick})
    note.textContent=message
    note.hidden=!message
   }

   async function load(initial){
    if(state.loading||state.accessLost)return
    if(!initial&&!state.nextBefore)return
    const before=initial?null:state.nextBefore
    const wasFocused=root.document?.activeElement===older
    state.loading=true
    feed.setAttribute('aria-busy','true')
    status.classList.remove('is-complete')
    status.removeAttribute('role')
    status.textContent=initial?'Loading activity…':'Loading older activity…'
    older.setAttribute('aria-disabled','true')
    try{
     const page=await fetchPage({week,before,limit:PAGE_SIZE})
     if(!details.isConnected)return
     const pageView=scope.ownerDocument?.defaultView??root
     const scrollX=Number(pageView?.scrollX)||0
     const scrollY=Number(pageView?.scrollY)||0
     const restoreReadingPosition=()=>{
      if(typeof pageView?.scrollTo==='function')pageView.scrollTo(scrollX,scrollY)
     }
     const fresh=Array.isArray(page?.events)?page.events:[]
     for(const identity of Array.isArray(page?.identities)?page.identities:[]){
      if(identity&&identity.id!==undefined&&identity.id!==null)
       state.identities.set(String(identity.id),String(identity.name??''))
     }
     if(initial){
      state.events=[]
      list.replaceChildren()
     }
     if(fresh.length){
      state.events.push(...fresh)
      list.insertAdjacentHTML('beforeend',fresh.map(event=>renderHistoryEvent(event,state.identities)).join(''))
      list.hidden=false
     }
     state.loaded=true
     state.coverage=page?.historyCoverage??null
     state.nextBefore=Number.isInteger(page?.nextBefore)&&page.nextBefore>0?page.nextBefore:null
     updateCoverage()
     status.textContent=fresh.length
      ?'Loaded '+fresh.length+(initial?' recent event':' older event')+(fresh.length===1?'':'s')+'.'
      :''
     status.setAttribute('role','status')
     status.classList.add('is-complete')
     older.setAttribute('aria-disabled','false')
     if(state.nextBefore){
      older.hidden=false
      older.textContent='Load older'
     }else{
      older.hidden=true
      older.textContent='Load older'
      if(wasFocused&&fresh.length&&!modalOpen())list.lastElementChild?.focus({preventScroll:true})
     }
     restoreReadingPosition()
     pageView?.requestAnimationFrame?.(restoreReadingPosition)
    }catch(error){
     if(!details.isConnected)return
     const code=Number(error?.status)
     if(code===401||code===403){
      state.events=[]
      state.identities.clear()
      state.nextBefore=null
      state.loaded=true
      state.accessLost=true
      list.replaceChildren()
      list.hidden=true
      note.textContent=''
      note.hidden=true
      older.hidden=true
      older.setAttribute('aria-disabled','false')
      status.setAttribute('role','alert')
      status.textContent='Activity is unavailable. Access to this album may have changed.'
      if(wasFocused&&!modalOpen())status.focus({preventScroll:true})
      onAccessLost?.(error)
     }else{
      const retryInitial=!state.loaded
      status.setAttribute('role','alert')
      status.textContent=retryInitial
       ?'Activity could not be loaded. Check your connection and try again.'
       :'Could not load older activity. Your place is preserved.'
      older.hidden=false
      older.textContent=retryInitial?'Retry':'Retry older'
      older.setAttribute('aria-disabled','false')
      if((wasFocused||retryInitial)&&!modalOpen())older.focus({preventScroll:true})
     }
    }finally{
     state.loading=false
     feed.setAttribute('aria-busy','false')
    }
   }

   details.addEventListener('toggle',()=>{
    if(details.open&&!state.loaded&&!state.loading)load(true)
   })
   older.addEventListener('click',()=>{
    if(state.loading||state.accessLost)return
    load(!state.loaded)
   })
   if(details.open)load(true)
  }
 }

 root.AlbumHistory={
  PRIVACY_NOTE,PAGE_SIZE,localTime,coverageMessage,formatHistoryEvent,renderHistoryEvent,albumHistoryMarkup,installAlbumHistory
 }
})(globalThis)
