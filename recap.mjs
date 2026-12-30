import {readFileSync, writeFileSync} from 'node:fs'
import {basename, dirname, extname, join, resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

export const RECAP_VERSION=1
const ISO_UTC=/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/
const DATE=/^\d{4}-\d\d-\d\d$/
const ACTIONS=['created','updated','removed','replaced','clicked']
const ENTITY_TYPES=['pick','release','reaction','artwork','media','assignment','theme','interaction']
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function invalid(message){
 throw new Error('Invalid recap export: '+message)
}

function plainObject(value){
 return Boolean(value)&&typeof value==='object'&&!Array.isArray(value)
}

function validCalendarDate(value){
 if(typeof value!=='string'||!DATE.test(value))return false
 const parsed=new Date(value+'T00:00:00.000Z')
 return !Number.isNaN(parsed.valueOf())&&parsed.toISOString().slice(0,10)===value
}

function addDays(date,days){
 return new Date(Date.parse(date+'T00:00:00.000Z')+days*86400000).toISOString().slice(0,10)
}

function assertTimezone(timezone){
 if(typeof timezone!=='string'||!timezone.trim())throw new Error('Choose a valid IANA timezone, such as UTC or Europe/London.')
 try{
  new Intl.DateTimeFormat('en-US',{timeZone:timezone}).format(0)
 }catch{
  throw new Error('Unknown timezone “'+timezone+'”. Choose an IANA timezone such as UTC or Europe/London.')
 }
 return timezone
}

function localClock(value,timezone,formatters){
 const parts=Object.fromEntries(formatters.formatToParts(new Date(value))
  .filter(part=>part.type!=='literal').map(part=>[part.type,part.value]))
 const date=`${parts.year}-${parts.month}-${parts.day}`
 const time=`${parts.hour}:${parts.minute}`
 return {date,month:date.slice(0,7),time,stamp:date+' '+time}
}

function compactRanges(values){
 const sorted=[...new Set(values)].sort((a,b)=>a-b),ranges=[]
 for(const value of sorted){
  const last=ranges.at(-1)
  if(last&&value===last[1]+1)last[1]=value
  else ranges.push([value,value])
 }
 return ranges
}

function formatRanges(ranges){
 return ranges.map(([from,to])=>from===to?String(from):`${from}–${to}`).join(', ')
}

function identityName(identities,members,id){
 if(id===null||id===undefined||id==='')return ''
 const key=String(id)
 if(identities.has(key))return identities.get(key)
 const index=Number(key)
 if(Number.isInteger(index)&&index>=0&&index<members.length&&members[index])return members[index]
 return `Member ${key}`
}

function validateSnapshot(snapshot){
 if(!plainObject(snapshot))invalid('expected a JSON object.')
 if(![2,3].includes(snapshot.version))invalid('expected an Album Club version 2 or version 3 export.')
 const id=snapshot.id??1
 if(!Number.isSafeInteger(id)||id<1)invalid('campaign id must be a positive integer.')
 const name=snapshot.name??'Album Club'
 if(typeof name!=='string'||!name.trim())invalid('campaign name is missing.')
 const start=snapshot.start??'2027-01-04'
 if(!validCalendarDate(start)||new Date(start+'T00:00:00.000Z').getUTCDay()!==1)invalid('campaign start must be a Monday in YYYY-MM-DD format.')
 const weeks=snapshot.weeks??52
 if(!Number.isInteger(weeks)||weeks<1||weeks>52)invalid('campaign weeks must be between 1 and 52.')
 const members=snapshot.members??[]
 if(!Array.isArray(members)||members.some(member=>typeof member!=='string'))invalid('members must be an array of names.')
 for(const key of ['picks','reviews','media','covers','releaseDetails']){
  if(snapshot[key]!==undefined&&!Array.isArray(snapshot[key]))invalid(`${key} must be an array.`)
 }
 const visibleRaw=snapshot.visibleWeeks
 let visible
 if(visibleRaw===undefined)visible=Array.from({length:weeks},(_,index)=>index+1)
 else{
  if(!Array.isArray(visibleRaw)||visibleRaw.some(week=>!Number.isInteger(week)||week<1||week>weeks))
   invalid('visibleWeeks must contain valid campaign week numbers.')
  visible=[...new Set(visibleRaw)].sort((a,b)=>a-b)
 }
 if(snapshot.version===2)return {id,name,start,weeks,members,visible}
 if(!Array.isArray(snapshot.events))invalid('version 3 export is missing events.')
 if(!plainObject(snapshot.historyCoverage))invalid('version 3 export is missing historyCoverage.')
 if(snapshot.identities!==undefined&&!Array.isArray(snapshot.identities))invalid('identities must be an array.')
 if(snapshot.pickIds!==undefined&&!Array.isArray(snapshot.pickIds))invalid('pickIds must be an array.')
 const revision=snapshot.revision??snapshot.events.length
 if(!Number.isInteger(revision)||revision<0)invalid('revision must be a non-negative integer.')
 const {coverageStart,unknownBefore}=snapshot.historyCoverage
 if(typeof unknownBefore!=='boolean')invalid('historyCoverage.unknownBefore must be a boolean.')
 if(coverageStart!==null&&(!ISO_UTC.test(coverageStart)||new Date(coverageStart).toISOString()!==coverageStart))
  invalid('historyCoverage.coverageStart must be a UTC timestamp or null.')
 const ids=new Set(),sequences=new Set()
 for(const event of snapshot.events){
  if(!plainObject(event))invalid('every event must be an object.')
  if(event.schemaVersion!==1)invalid('unsupported event schema version.')
  if(event.campaign!==id)invalid('event campaign does not match the export.')
  if(typeof event.id!=='string'||!event.id||ids.has(event.id))invalid('event IDs must be present and unique.')
  ids.add(event.id)
  if(!Number.isInteger(event.sequence)||event.sequence<1||sequences.has(event.sequence))
   invalid('event sequences must be positive unique integers.')
  sequences.add(event.sequence)
  if(typeof event.occurredAt!=='string'||!ISO_UTC.test(event.occurredAt)||
     new Date(event.occurredAt).toISOString()!==event.occurredAt)invalid('every event needs an exact UTC occurredAt timestamp.')
  if(event.week!==null&&(!Number.isInteger(event.week)||event.week<1||event.week>weeks))
   invalid('event week is outside this campaign.')
  if(!ACTIONS.includes(event.action))invalid('event action is not recognized.')
  if(!ENTITY_TYPES.includes(event.entityType))invalid('event entity type is not recognized.')
  if(!plainObject(event.actor)||!event.actor.id)invalid('event actor is missing.')
  if(!Array.isArray(event.changes))invalid('event changes must be an array.')
 }
 return {id,name,start,weeks,members,visible,revision,coverageStart,unknownBefore}
}

/**
 * Convert an exported Album Club snapshot into a small, privacy-preserving
 * model. Private prose, notes, reaction text, favorite labels, captions,
 * credits, provider URLs and cover bytes never enter the model.
 */
export function buildModel(snapshot,options={}){
 const checked=validateSnapshot(snapshot)
 const timezone=assertTimezone(options.timezone??'UTC')
 const {id,name,start,weeks,members,visible}=checked
 const visibleSet=new Set(visible)
 const identities=new Map()
 if(snapshot.version===3){
  for(const identity of snapshot.identities??[]){
   if(!plainObject(identity)||typeof identity.id!=='string'||typeof identity.name!=='string')
    invalid('identities need string IDs and names.')
   identities.set(identity.id,identity.name)
  }
 }
 const clock=new Intl.DateTimeFormat('en-CA',{
  timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',hourCycle:'h23'
 })

 const pickIds=new Map()
 for(const entry of snapshot.pickIds??[]){
  if(plainObject(entry)&&Number.isInteger(entry.week)&&typeof entry.id==='string')pickIds.set(entry.week,entry.id)
 }
 const picks=new Map()
 for(const row of snapshot.picks??[]){
  if(!plainObject(row)||!Number.isInteger(row.week)||row.week<1||row.week>weeks||!visibleSet.has(row.week))continue
  if(typeof row.title!=='string'||typeof row.artist!=='string')invalid('pick rows need title and artist strings.')
  picks.set(row.week,row)
 }
 const reviews=new Map()
 for(const row of snapshot.reviews??[]){
  if(!plainObject(row)||!Number.isInteger(row.week)||!visibleSet.has(row.week)||!picks.has(row.week))continue
  const key=`${row.week}:${row.member}`
  if(!reviews.has(key))reviews.set(key,row)
 }
 const mediaCounts=new Map()
 for(const row of snapshot.media??[]){
  if(!plainObject(row)||!Number.isInteger(row.week)||!visibleSet.has(row.week)||!picks.has(row.week))continue
  mediaCounts.set(row.week,(mediaCounts.get(row.week)??0)+1)
 }
 const coverCounts=new Map()
 for(const week of snapshot.covers??[]){
  if(visibleSet.has(week)&&picks.has(week))coverCounts.set(week,(coverCounts.get(week)??0)+1)
 }
 const countsByWeek=new Map()
 for(const row of reviews.values()){
  const entry=countsByWeek.get(row.week)??{reactions:0,favorites:0}
  entry.reactions++
  if(typeof row.track==='string'&&row.track.trim())entry.favorites++
  countsByWeek.set(row.week,entry)
 }
 const modelWeeks=[...picks.values()].sort((a,b)=>a.week-b.week).map(row=>{
  const date=addDays(start,(row.week-1)*7)
  const counts=countsByWeek.get(row.week)??{reactions:0,favorites:0}
  return {
   week:row.week,date,month:date.slice(0,7),pickId:pickIds.get(row.week)??null,
   title:row.title,artist:row.artist,owner:row.owner,
   ownerName:members[row.owner] || (row.owner == null ? '' : `Member ${row.owner}`),
   reactions:counts.reactions,favorites:counts.favorites,
   media:mediaCounts.get(row.week)??0,covers:coverCounts.get(row.week)??0
  }
 })

 const historyAvailable=snapshot.version===3
 const revision=historyAvailable?checked.revision:null
 const events=[]
 const clickLabels={album:'Album listening link',spotify:'Spotify link',appleMusic:'Apple Music link'}
 if(historyAvailable){
  const visibleMonths=new Set(visible.map(week=>addDays(start,(week-1)*7).slice(0,7)))
  for(const event of snapshot.events){
   if(event.scope==='month'?event.week!==null||!visibleMonths.has(event.entityId):!visibleSet.has(event.week))continue
   const local=localClock(event.occurredAt,timezone,clock)
   const click=event.entityType==='interaction'&&event.action==='clicked'
    ?event.changes.find(change=>change?.field==='link'&&(change.change==='clicked'||change.change===undefined))
    :null
   const target=Object.hasOwn(clickLabels,click?.target)?click.target:null
   const releaseChanges=event.changes.filter(change=>change&&typeof change.field==='string'&&change.field.startsWith('streaming.'))
   const trackLike=event.entityType==='reaction'
    ?event.changes.find(change=>change?.field==='trackLike'&&['added','removed'].includes(change.change))
    :null
   events.push({
    id:event.id,sequence:event.sequence,occurredAt:event.occurredAt,
    localDate:local.date,localMonth:local.month,localTime:local.time,localStamp:local.stamp,
    scope:event.scope,week:event.week,month:event.scope==='month'?event.entityId:null,
    pickId:event.pickId??null,replacesPickId:event.replacesPickId??null,
    entityType:event.entityType,entityId:event.entityId,action:event.action,
    trackLike:trackLike?.change??null,
    category:eventCategory(event.entityType,event.action,trackLike?.change??null),
    actorId:String(event.actor?.id??''),actorName:identityName(identities,members,event.actor?.id),
    contributorId:event.contributorId===null||event.contributorId===undefined?null:String(event.contributorId),
    contributorName:identityName(identities,members,event.contributorId),
    target,label:target?clickLabels[target]:'',
    releaseKind:releaseChanges.length?'streaming':event.entityType==='release'?'metadata':''
   })
  }
  events.sort((a,b)=>a.sequence-b.sequence)
 }

 const hiddenWeeks=Array.from({length:weeks},(_,index)=>index+1).filter(week=>!visibleSet.has(week))
 const restricted=hiddenWeeks.length>0
 const writeEvents=events.filter(event=>event.category!=='click').length
 const gaps=[]
 if(!historyAvailable){
  gaps.push({
   code:'legacy',severity:'warning',title:'Earlier activity is unavailable',
   detail:'This version 2 export contains current records only. Album Club did not record album history before version 3, so edits, removals, clicks and exact contribution timing cannot be reconstructed.'
  })
 }
 if(historyAvailable&&checked.unknownBefore){
  gaps.push({
   code:'unknown-before',severity:'warning',title:'History begins partway through the club',
   detail:checked.coverageStart
    ? `Changes before ${checked.coverageStart} were not captured. Counts include recorded events only.`
    : 'Earlier history was not captured. Counts include recorded events only.'
  })
 }
 if(restricted){
  const hiddenRanges=formatRanges(compactRanges(hiddenWeeks))
  const included=historyAvailable?` It contains ${events.length} included events (${writeEvents} write revisions) from a full export at revision ${revision}.`:''
  gaps.push({
   code:'restricted-export',severity:'warning',title:'Restricted export',
   detail:`This export includes ${visible.length} of ${weeks} readable weeks and omits hidden weeks ${hiddenRanges}.${included} Current totals and activity describe included weeks only.`
  })
 }
 if(historyAvailable&&revision>writeEvents&&!restricted){
  gaps.push({
   code:'missing-revisions',severity:'warning',title:'Incomplete event stream',
   detail:`This file includes ${writeEvents} of ${revision} recorded write revisions. Missing events are not reconstructed.`
  })
 }
 if(historyAvailable){
  const present=new Set(events.map(event=>event.sequence))
  const maxSequence=events.reduce((maximum,event)=>Math.max(maximum,event.sequence),0)
  const missing=Array.from({length:maxSequence},(_,index)=>index+1).filter(sequence=>!present.has(sequence))
  if(missing.length&&!restricted&&revision===writeEvents){
   gaps.push({
    code:'sequence-gaps',severity:'warning',title:'Event sequence has gaps',
    detail:`Sequences ${formatRanges(compactRanges(missing))} are absent from this export. Counts describe present events only.`
   })
  }
 }

 const initialAlbum=typeof options.album==='string'&&options.album.trim()?options.album.trim():''
 const initialWeek=options.week===undefined||options.week===null||options.week===''?null:Number(options.week)
 if(initialWeek!==null&&(!Number.isInteger(initialWeek)||initialWeek<1||initialWeek>weeks))
  throw new Error('Choose a week between 1 and '+weeks+'.')
 const initialFrom=options.from?String(options.from):''
 const initialTo=options.to?String(options.to):''
 for(const [label,value] of [['start',initialFrom],['end',initialTo]]){
  if(value&&!validCalendarDate(value))throw new Error(`Choose a valid ${label} date in YYYY-MM-DD format.`)
 }
 if(initialFrom&&initialTo&&initialFrom>initialTo)throw new Error('Recap date range starts after it ends.')

 return {
  recapVersion:RECAP_VERSION,
  exportedVersion:snapshot.version,
  timezone,
  club:{id,name,start,weeks,endDate:addDays(start,(weeks-1)*7)},
  weeks:modelWeeks,
  events,
  coverage:{
   historyAvailable,isRestricted:restricted,complete:historyAvailable&&gaps.length===0,
   unknownBefore:historyAvailable?checked.unknownBefore:true,
   coverageStart:historyAvailable?checked.coverageStart:null,
   revision,includedEvents:events.length,includedWriteEvents:writeEvents,visibleWeeks:visible,
   hiddenWeeks,hiddenWeekRanges:compactRanges(hiddenWeeks),gaps
  },
  initialFilters:{
   from:initialFrom,to:initialTo,
   album:initialWeek===null?initialAlbum:'',
   week:initialWeek
  }
 }
}

function eventCategory(entityType,action,trackLike=null){
 if(trackLike)return 'heart'
 if(action==='clicked')return 'click'
 if(action==='removed')return 'removal'
 if(action==='updated')return 'edit'
 if(action==='created')return 'contribution'
 if(action==='replaced')return entityType==='pick'?'contribution':'edit'
 return 'edit'
}

/**
 * Pure, deterministic report calculation. This function is also embedded into
 * each generated HTML file, so keep it self-contained and dependency-free.
 */
export function computeRecap(model,filters={}){
 const validDate=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value)&&
  new Date(value+'T00:00:00.000Z').toISOString().slice(0,10)===value
 const normalize=value=>String(value??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()
 const from=filters.from?String(filters.from):''
 const to=filters.to?String(filters.to):''
 if(from&&!validDate(from))throw new Error('Choose a valid start date in YYYY-MM-DD format.')
 if(to&&!validDate(to))throw new Error('Choose a valid end date in YYYY-MM-DD format.')
 if(from&&to&&from>to)throw new Error('Recap date range starts after it ends.')
 const album=normalize(filters.album)
 let week=null
 if(filters.week!==undefined&&filters.week!==null&&filters.week!=='')week=Number(filters.week)
 if(week!==null&&(!Number.isInteger(week)||week<1||week>model.club.weeks))
  throw new Error('Choose a week between 1 and '+model.club.weeks+'.')
 const inDates=date=>!from||date>=from?(!to||date<=to):false
 const matchesAlbum=entry=>!album||normalize(entry.title+' '+entry.artist).includes(album)
 const matchesWeek=entry=>week===null||entry.week===week
 const selectedWeeks=model.weeks.filter(entry=>matchesAlbum(entry)&&matchesWeek(entry)&&inDates(entry.date))
 const albumWeeks=new Set(model.weeks.filter(matchesAlbum).map(entry=>entry.week))
 const current={
  picks:selectedWeeks.length,
  reactions:selectedWeeks.reduce((sum,entry)=>sum+entry.reactions,0),
  favorites:selectedWeeks.reduce((sum,entry)=>sum+entry.favorites,0),
  media:selectedWeeks.reduce((sum,entry)=>sum+entry.media,0),
  covers:selectedWeeks.reduce((sum,entry)=>sum+entry.covers,0)
 }
 const historyAvailable=model.coverage.historyAvailable
 const eventMatches=event=>{
  if(!inDates(event.localDate))return false
  if(week!==null)return event.week===week
  if(album)return event.week!==null&&albumWeeks.has(event.week)
  return true
 }
 const selectedEvents=historyAvailable?model.events.filter(eventMatches):[]
 const categoryField=event=>event.category==='contribution'?'contributions':
  event.category==='edit'?'edits':event.category==='removal'?'removals':
   event.category==='heart'?'hearts':'clicks'
 const emptyTargets=()=>({album:0,spotify:0,appleMusic:0})
 const emptyRemovals=()=>({media:0,theme:0,artwork:0,reaction:0,pick:0,other:0})
 let activity
 if(!historyAvailable){
  activity={
   available:false,contributions:null,edits:null,removals:null,hearts:null,clicks:null,total:null,
   listens:null,clicksByTarget:null,heartsByAction:null,removalsByEntity:null
  }
 }else{
  const clicksByTarget=emptyTargets(),removalsByEntity=emptyRemovals()
  const heartsByAction={added:0,removed:0}
  let contributions=0,edits=0,removals=0,hearts=0,clicks=0
  for(const event of selectedEvents){
   if(event.category==='contribution')contributions++
   else if(event.category==='edit')edits++
   else if(event.category==='heart'){
    hearts++
    if(event.trackLike==='removed')heartsByAction.removed++
    else heartsByAction.added++
   }
   else if(event.category==='removal'){
    removals++
    const key=Object.hasOwn(removalsByEntity,event.entityType)?event.entityType:'other'
    removalsByEntity[key]++
   }else if(event.category==='click'){
    clicks++
    const key=Object.hasOwn(clicksByTarget,event.target)?event.target:'other'
    clicksByTarget[key]=(clicksByTarget[key]??0)+1
   }
  }
  activity={
   available:true,contributions,edits,removals,hearts,clicks,
   total:contributions+edits+removals+hearts+clicks,
   listens:null,clicksByTarget,heartsByAction,removalsByEntity
  }
 }
 const monthly=[]
 if(historyAvailable){
  const months=new Set(selectedWeeks.map(entry=>entry.month))
  for(const event of selectedEvents)months.add(event.localMonth)
  for(const month of [...months].sort()){
   const bucket={month,contributions:0,edits:0,removals:0,hearts:0,clicks:0,total:0}
   for(const event of selectedEvents){
    if(event.localMonth!==month)continue
    bucket[categoryField(event)]++
    bucket.total++
   }
   monthly.push(bucket)
  }
 }
 const byListener=[]
 if(historyAvailable){
  const listeners=new Map()
  for(const event of selectedEvents){
   const bucket=listeners.get(event.actorId)??{
    id:event.actorId,name:event.actorName||'Unknown listener',
    contributions:0,edits:0,removals:0,hearts:0,clicks:0,total:0
   }
   bucket[categoryField(event)]++
   bucket.total++
   listeners.set(event.actorId,bucket)
  }
  byListener.push(...[...listeners.values()].sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name)))
 }
 return {
  recapVersion:model.recapVersion,
  exportedVersion:model.exportedVersion,
  club:model.club,
  timezone:model.timezone,
  filters:{from,to,album:String(filters.album??'').trim(),week},
  current,
  activity,
  events:selectedEvents,
  weeks:selectedWeeks,
  coverage:model.coverage,
  charts:{
   current:[
    {key:'picks',label:'Picks',value:current.picks},
    {key:'reactions',label:'Reactions',value:current.reactions},
    {key:'favorites',label:'Favorite tracks',value:current.favorites},
    {key:'media',label:'Photo references',value:current.media},
    {key:'covers',label:'Cover images',value:current.covers}
   ],
   activityMix:historyAvailable?[
    {key:'contributions',label:'Contributions',value:activity.contributions},
    {key:'edits',label:'Edits',value:activity.edits},
    {key:'removals',label:'Removals',value:activity.removals},
    {key:'hearts',label:'Track hearts',value:activity.hearts},
    {key:'clicks',label:'Link clicks',value:activity.clicks}
   ]:[],
   monthly,
   byListener
  }
 }
}

export function buildRecap(snapshot,options={}){
 const model=buildModel(snapshot,options)
 return computeRecap(model,model.initialFilters)
}

function escapeHtml(value){
 return String(value??'').replace(/[&<>"']/g,character=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
 })[character])
}

function safeJson(value){
 return JSON.stringify(value)
  .replace(/&/g,'\\u0026').replace(/</g,'\\u003c').replace(/>/g,'\\u003e')
  .replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029')
}

function clientRuntime(computeRecap){
 const model=JSON.parse(document.getElementById('recap-model').textContent)
 const output=document.getElementById('recap-output')
 const albumControl=document.getElementById('recap-album')
 const fromControl=document.getElementById('recap-from')
 const toControl=document.getElementById('recap-to')
 const filterForm=document.getElementById('recap-filters')
 const status=document.getElementById('recap-status')
 const reset=document.getElementById('recap-reset')
 const esc=value=>String(value??'').replace(/[&<>"']/g,character=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
 })[character])
 const fmt=value=>value===null||value===undefined?'Unknown':new Intl.NumberFormat('en-US').format(value)
 const monthLabel=month=>new Date(month+'-01T00:00:00.000Z').toLocaleDateString('en-US',{
  month:'short',year:'numeric',timeZone:'UTC'
 })
 const shortDate=date=>new Date(date+'T00:00:00.000Z').toLocaleDateString('en-US',{
  day:'numeric',month:'short',year:'numeric',timeZone:'UTC'
 })
 const categoryLabel={contribution:'Contribution',edit:'Edit',removal:'Removal',heart:'Track heart',click:'Click'}
 const bar=(label,value,max,tone='forest')=>{
  const width=max>0?Math.max(2,Math.round(value/max*100)):0
  return `<li class="bar-row"><span class="bar-label">${esc(label)}</span><span class="bar-track" aria-hidden="true"><span class="bar-fill tone-${tone}" style="width:${width}%"></span></span><span class="bar-value">${fmt(value)}</span></li>`
 }
 const metric=(key,label,value,help='',tone='')=>`<article class="metric-card ${tone}" data-metric="${esc(key)}"><span class="metric-label">${esc(label)}</span><strong class="metric-value">${typeof value==='string'?esc(value):fmt(value)}</strong>${help?`<span class="metric-help">${esc(help)}</span>`:''}</article>`
 const summaryFor=event=>{
  if(event.trackLike==='added')return 'Track heart added'
  if(event.trackLike==='removed')return 'Track heart removed'
  if(event.entityType==='interaction')return `${event.label||'Listening link'} clicked — not a play`
  if(event.entityType==='pick'){
   if(event.action==='created')return 'Pick added'
   if(event.action==='replaced')return 'Pick replaced by a new occurrence'
   return 'Pick details edited'
  }
  if(event.entityType==='reaction'){
   if(event.action==='created')return 'Reaction contributed · private prose omitted'
   return 'Reaction or favorite edited · private prose omitted'
  }
  if(event.entityType==='artwork')return event.action==='created'?'Cover artwork added':'Cover artwork replaced'
  if(event.entityType==='media')return event.action==='removed'?'Photo reference removed':'Photo reference added'
  if(event.entityType==='assignment')return 'Weekly selector changed'
  if(event.entityType==='theme')return event.action==='removed'?'Monthly theme removed':event.action==='created'?'Monthly theme added':'Monthly theme edited'
  if(event.entityType==='release')return event.releaseKind==='streaming'?'Streaming link updated':'Release details updated'
  return 'Album activity recorded'
 }
 const eventPlace=event=>{
  if(event.week!==null&&event.week!==undefined)return `Week ${event.week}${event.entityType==='assignment'?' selector':''}`
  if(event.entityType==='theme'&&event.month)return `Club theme · ${event.month}`
  return 'Club-wide activity'
 }
 const attribution=event=>{
  if(event.contributorName&&event.contributorId!==event.actorId)
   return `${event.actorName||'Club member'} acted for ${event.contributorName}'s contribution`
  return event.actorName||'Club member'
 }
 const renderCharts=report=>{
  const maxCurrent=Math.max(1,...report.charts.current.map(item=>item.value))
  const currentBars=report.charts.current.map(item=>bar(item.label,item.value,maxCurrent)).join('')
  if(!report.activity.available){
   return `<section class="panel chart-panel" aria-labelledby="charts-heading">
    <div class="section-heading"><div><p class="eyebrow">Charts</p><h2 id="charts-heading">Current picture</h2></div></div>
    <div class="chart-card chart-wide"><h3>Current contributions by kind</h3><ul class="bar-list">${currentBars}</ul></div>
    <div class="empty-state"><strong>Activity charts are unavailable for this legacy export.</strong><p>The saved rows above are real current state. Edits, removals and clicks were never captured in a version 2 file, so this recap leaves them unknown.</p></div>
   </section>`
  }
  const maxMix=Math.max(1,...report.charts.activityMix.map(item=>item.value))
  const tones={contributions:'forest',edits:'gold',removals:'coral',hearts:'rose',clicks:'teal'}
  const mixBars=report.charts.activityMix.map(item=>bar(item.label,item.value,maxMix,tones[item.key])).join('')
  const maxMonth=Math.max(1,...report.charts.monthly.map(item=>item.total))
  const monthBars=report.charts.monthly.map(item=>{
   const segments=[
    ['contributions','forest'],['edits','gold'],['removals','coral'],['hearts','rose'],['clicks','teal']
   ].filter(([key])=>item[key]>0).map(([key,tone])=>
    `<span class="segment tone-${tone}" style="width:${item[key]/maxMonth*100}%"></span>`).join('')
   const detail=`${monthLabel(item.month)}: ${item.total} recorded events. ${item.contributions} contributions, ${item.edits} edits, ${item.removals} removals, ${item.hearts} track hearts, ${item.clicks} link clicks.`
   return `<li class="bar-row month-row"><span class="bar-label">${esc(monthLabel(item.month))}</span><span class="bar-track stacked" role="img" aria-label="${esc(detail)}">${segments}</span><span class="bar-value">${fmt(item.total)}</span></li>`
  }).join('')
  const maxListener=Math.max(1,...report.charts.byListener.map(item=>item.total))
  const listenerBars=report.charts.byListener.length
   ? report.charts.byListener.map(item=>bar(item.name,item.total,maxListener,'teal')).join('')
   : '<li class="chart-empty">No recorded activity by listeners in this view.</li>'
  return `<section class="panel chart-panel" aria-labelledby="charts-heading">
   <div class="section-heading"><div><p class="eyebrow">Charts</p><h2 id="charts-heading">Current state and recorded activity</h2></div>
   <p>Bars use the current album and date filters. Track hearts and link clicks stay separate from contributions, edits and removals.</p></div>
   <div class="chart-grid">
    <article class="chart-card"><h3>Current contributions</h3><p class="chart-note">Saved rows in the export for this view.</p><ul class="bar-list">${currentBars}</ul></article>
    <article class="chart-card"><h3>Activity mix</h3><p class="chart-note">Each event counts once; no inferred listens.</p><ul class="bar-list">${mixBars}</ul></article>
    <article class="chart-card chart-wide"><h3>Recorded activity by month</h3><p class="chart-note">Months with current picks or recorded events in this view.</p><ul class="bar-list month-list">${monthBars||'<li class="chart-empty">No recorded events in this view.</li>'}</ul>
     <div class="legend" aria-label="Monthly chart legend"><span><i class="dot tone-forest"></i>Contributions</span><span><i class="dot tone-gold"></i>Edits</span><span><i class="dot tone-coral"></i>Removals</span><span><i class="dot tone-rose"></i>Track hearts</span><span><i class="dot tone-teal"></i>Clicks</span></div>
    </article>
    <article class="chart-card chart-wide"><h3>Recorded activity by listener</h3><p class="chart-note">Based on event actors, including explicit link clicks.</p><ul class="bar-list">${listenerBars}</ul></article>
   </div>
  </section>`
 }
 const renderPickLedger=report=>{
  if(!report.weeks.length)return '<section class="panel pick-panel" aria-labelledby="pick-heading"><h2 id="pick-heading">Current contributions by album</h2><div class="empty-state"><strong>No saved album picks match this view.</strong><p>Clear an album filter or widen the dates to see current contributions.</p></div></section>'
  const count=(value,singular,plural)=>`<span><strong>${value}</strong> ${value===1?singular:plural}</span>`
  const cards=report.weeks.map(entry=>`<li class="pick-card">
   <div class="pick-week"><span>Week ${entry.week}</span><time datetime="${esc(entry.date)}">${esc(shortDate(entry.date))}</time></div>
   <div class="pick-title"><h3>${esc(entry.title)}</h3><p>${esc(entry.artist)}</p></div>
   <div class="pick-counts" aria-label="Current contributions for week ${entry.week}">
    ${count(entry.reactions,'reaction','reactions')}${count(entry.favorites,'favorite','favorites')}
    ${count(entry.media,'photo','photos')}${count(entry.covers,'cover','covers')}
   </div>
  </li>`).join('')
  return `<section class="panel pick-panel" aria-labelledby="pick-heading">
   <div class="section-heading"><div><p class="eyebrow">Current records</p><h2 id="pick-heading">Current contributions by album</h2></div>
   <p>One card per pick occurrence. A repeated album in another week stays separate; these are saved records, not event counts.</p></div>
   <ol class="pick-grid">${cards}</ol>
  </section>`
 }
 const renderLedger=report=>{
  if(!report.activity.available){
   return `<section class="panel ledger-panel" aria-labelledby="ledger-heading"><div class="section-heading"><div><p class="eyebrow">Activity ledger</p><h2 id="ledger-heading">No recorded event history</h2></div></div><div class="empty-state"><strong>This version 2 export cannot show an activity ledger.</strong><p>Current picks and reactions remain available above. Earlier edits, removals and clicks are unknown.</p></div></section>`
  }
  const rows=[...report.events].reverse().map(event=>`<li class="activity-event category-${esc(event.category)}">
   <div class="event-when"><time datetime="${esc(event.occurredAt)}">${esc(event.localStamp)}</time><span>${esc(report.timezone)} · #${event.sequence}</span></div>
   <div class="event-main"><strong>${esc(summaryFor(event))}</strong><span>${esc(eventPlace(event))}</span></div>
   <div class="event-who"><span class="event-badge badge-${esc(event.category)}">${esc(categoryLabel[event.category])}</span><span>${esc(attribution(event))}</span></div>
  </li>`).join('')
  return `<section class="panel ledger-panel" aria-labelledby="ledger-heading">
   <details class="ledger" ${report.events.length<=12?'open':''}>
    <summary><span><span class="eyebrow">Activity ledger</span><h2 class="ledger-title" id="ledger-heading">${report.events.length} recorded ${report.events.length===1?'event':'events'}</h2></span><span class="ledger-toggle">Show event ledger</span></summary>
    ${report.events.length?`<ol class="activity-list">${rows}</ol>`:'<div class="empty-state"><strong>No recorded events match this view.</strong><p>Adjust the filters or check the coverage notes above.</p></div>'}
   </details>
  </section>`
 }
 const render=()=>{
  const selected=albumControl.value
  const filters={from:fromControl.value,to:toControl.value}
  if(selected.startsWith('week:'))filters.week=Number(selected.slice(5))
  else if(selected.startsWith('query:'))filters.album=selected.slice(6)
  else if(selected.startsWith('album:')){
   const value=selected.slice(6),split=value.indexOf('|||')
   filters.album=split>=0?value.slice(0,split):value
  }
  let report
  try{report=computeRecap(model,filters)}
  catch(error){
   status.innerHTML=`<span class="status-error">${esc(error.message)}</span>`
   return
  }
  const coverage=report.coverage
  const coverageMarkup=coverage.gaps.length
   ? `<section class="coverage" aria-labelledby="coverage-heading"><div class="coverage-heading"><span class="coverage-mark" aria-hidden="true">!</span><div><p class="eyebrow">Read with care</p><h2 id="coverage-heading">Coverage notes</h2></div></div><ul>${coverage.gaps.map(gap=>`<li class="coverage-gap"><strong>${esc(gap.title)}</strong><span>${esc(gap.detail)}</span></li>`).join('')}</ul></section>`
   : `<section class="coverage coverage-complete" aria-labelledby="coverage-heading"><div class="coverage-heading"><span class="coverage-mark" aria-hidden="true">✓</span><div><p class="eyebrow">Coverage</p><h2 id="coverage-heading">Complete recorded history</h2></div></div><p class="coverage-detail">This export includes every scheduled week and ${report.activity.total} recorded ${report.activity.total===1?'event':'events'} in the full export.</p></section>`
  const activityHelp=report.activity.available
   ? 'Each recorded event counts once. Track hearts are shared likes and unlikes, separate from private reaction edits. Clicks are shared link opens and are never counted as listens or plays.'
   : 'This version 2 export predates recorded activity, so edits, track hearts, removals and clicks are unknown.'
  const activityCards=report.activity.available
   ? metric('recorded-contributions','Recorded contributions',report.activity.contributions,'Created or replaced', 'forest')+
     metric('edits','Edits',report.activity.edits,'Updates after creation','gold')+
     metric('removals','Removals',report.activity.removals,'Removed refs or records','coral')+
     metric('track-hearts','Track hearts',report.activity.hearts,
      report.activity.heartsByAction.added+' added · '+report.activity.heartsByAction.removed+' removed','rose')+
     metric('clicks','Link clicks',report.activity.clicks,'Clicks, never plays','teal')+
     metric('listens','Listens','Not tracked','Clicks do not prove a play','neutral')
   : metric('recorded-contributions','Recorded contributions','Unknown','Legacy file','neutral')+
     metric('edits','Edits','Unknown','Legacy file','neutral')+
     metric('removals','Removals','Unknown','Legacy file','neutral')+
     metric('track-hearts','Track hearts','Unknown','Legacy file','neutral')+
     metric('clicks','Link clicks','Unknown','Legacy file','neutral')+
     metric('listens','Listens','Not tracked','Never inferred','neutral')
  output.innerHTML=`
   ${coverageMarkup}
   <section class="panel metrics-panel" aria-labelledby="current-heading">
    <div class="section-heading"><div><p class="eyebrow">Current snapshot</p><h2 id="current-heading">Current contributions</h2></div>
    <p>These are saved rows from the export for the selected weeks. They are not reconstructed from event history.</p></div>
    <div class="metric-grid">
     ${metric('current-picks','Album picks',report.current.picks,'Pick occurrences','forest')}
     ${metric('current-reactions','Reactions',report.current.reactions,'Current saved reactions','gold')}
     ${metric('current-favorites','Favorite tracks',report.current.favorites,'Nonempty current favorites','coral')}
     ${metric('current-media','Photo references',report.current.media,'Currently linked references','teal')}
     ${metric('current-covers','Cover images',report.current.covers,'Current cover records','forest')}
    </div>
   </section>
   <section class="panel metrics-panel activity-panel" aria-labelledby="activity-heading">
    <div class="section-heading"><div><p class="eyebrow">Recorded history</p><h2 id="activity-heading">Activity, kept separate from current state</h2></div>
    <p>${esc(activityHelp)}</p></div>
    <div class="metric-grid activity-grid">${activityCards}</div>
   </section>
   ${renderCharts(report)}
   ${renderPickLedger(report)}
   ${renderLedger(report)}
  `
  const selectedLabel=report.filters.week!==null
   ? `Week ${report.filters.week}`
   : report.filters.album?`Album contains “${report.filters.album}”`:'All albums'
  const dateLabel=report.filters.from||report.filters.to
   ? `${report.filters.from||'first recorded date'} to ${report.filters.to||'latest date'}`
   : 'all dates'
  status.textContent=`Showing ${selectedLabel}, ${dateLabel}. ${report.current.picks} current pick ${report.current.picks===1?'occurrence':'occurrences'} and ${report.activity.available?report.activity.total+' recorded events':'unknown historical activity'}.`
  document.documentElement.dataset.recapReady='true'
 }
 const initial=model.initialFilters
 if(initial.week!==null)albumControl.value='week:'+initial.week
 else if(initial.album){
  let found=false
  for(const option of albumControl.options)if(option.value==='query:'+initial.album)found=true
  if(!found){
   const option=document.createElement('option')
   option.value='query:'+initial.album
   option.textContent=`Album contains “${initial.album}”`
   albumControl.append(option)
  }
  albumControl.value='query:'+initial.album
 }else albumControl.value='all'
 fromControl.value=initial.from||''
 toControl.value=initial.to||''
 albumControl.addEventListener('change',render)
 fromControl.addEventListener('change',render)
 toControl.addEventListener('change',render)
 filterForm.addEventListener('submit',event=>{
  event.preventDefault()
  render()
 })
 reset.addEventListener('click',()=>{
  albumControl.value='all'
  fromControl.value=''
  toControl.value=''
  render()
  albumControl.focus()
 })
 render()
}

function styles(){
 return `
:root{color-scheme:light;--paper:#f2eee2;--paper-2:#fbf8ef;--card:#fffdf7;--ink:#172520;--muted:#56645e;--line:#d4cbbb;--forest:#174d42;--forest-2:#0e352e;--gold:#b77813;--coral:#b54830;--teal:#176c69;--cream:#fff7e8;--shadow:0 16px 44px rgba(31,47,40,.09);--radius:20px}
*{box-sizing:border-box}
html{scroll-behavior:smooth;background:var(--paper)}
body{margin:0;color:var(--ink);background:radial-gradient(circle at 10% 0,rgba(221,176,94,.18),transparent 32rem),var(--paper);font:16px/1.55 ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
button,input,select{font:inherit}
button{cursor:pointer}
a{color:inherit}
.skip-link{position:fixed;z-index:20;left:16px;top:-80px;padding:12px 18px;border-radius:999px;background:var(--cream);color:var(--forest-2);font-weight:800;box-shadow:var(--shadow)}
.skip-link:focus{top:12px}
.site-header{position:relative;overflow:hidden;color:var(--cream);background:linear-gradient(135deg,var(--forest-2) 0%,var(--forest) 58%,#2e6758 100%)}
.site-header::before,.site-header::after{content:"";position:absolute;border-radius:50%;pointer-events:none}
.site-header::before{width:440px;height:440px;right:-110px;top:-230px;border:1px solid rgba(255,247,232,.2);box-shadow:0 0 0 46px rgba(255,247,232,.035),0 0 0 92px rgba(255,247,232,.025)}
.site-header::after{width:230px;height:230px;left:-130px;bottom:-160px;background:rgba(211,154,58,.18)}
.header-inner{position:relative;z-index:1;max-width:1160px;margin:0 auto;padding:52px 28px 44px;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:34px;align-items:end}
.eyebrow{margin:0 0 7px;color:inherit;font-size:.73rem;font-weight:850;letter-spacing:.13em;text-transform:uppercase}
.site-header .eyebrow{color:#efc974}
h1{max-width:700px;margin:0;font:700 clamp(2.35rem,5vw,4.8rem)/.98 Georgia,"Times New Roman",serif;letter-spacing:-.045em}
.hero-club{margin:14px 0 0;font-size:1.08rem;font-weight:750;color:#f7e5bd}
.hero-copy{max-width:610px;margin:12px 0 0;color:#dcebe3;font-size:1rem}
.header-meta{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;max-width:390px}
.header-meta span{display:inline-flex;align-items:center;min-height:34px;padding:6px 11px;border:1px solid rgba(255,247,232,.22);border-radius:999px;background:rgba(8,40,34,.28);color:#e8f2ed;font-size:.76rem;font-weight:700}
.page{max-width:1160px;margin:0 auto;padding:26px 28px 60px}
.filter-panel{position:relative;z-index:2;margin-top:-22px;background:var(--card);border:1px solid rgba(83,71,51,.15);border-radius:var(--radius);padding:22px;box-shadow:var(--shadow)}
.filter-heading{display:flex;gap:18px;align-items:baseline;justify-content:space-between;margin-bottom:15px}
.filter-heading h2{margin:0;font:700 1.45rem/1.2 Georgia,serif}
.filter-heading p{max-width:560px;margin:0;color:var(--muted);font-size:.9rem}
.filter-grid{display:grid;grid-template-columns:minmax(220px,1.45fr) repeat(2,minmax(155px,.72fr)) auto;gap:12px;align-items:end}
.field{display:grid;gap:6px;min-width:0}
.field label{font-size:.78rem;font-weight:800;letter-spacing:.025em;color:#2a3933}
input,select{width:100%;min-height:46px;padding:10px 12px;border:1px solid #bdb4a3;border-radius:12px;background:#fffefb;color:var(--ink)}
input[type=search]{appearance:none}
input:hover,select:hover{border-color:#7c8a82}
input:focus-visible,select:focus-visible,button:focus-visible,summary:focus-visible,a:focus-visible{outline:3px solid #d69a2f;outline-offset:2px}
.reset{min-height:46px;padding:10px 18px;border:1px solid var(--forest);border-radius:12px;background:var(--forest);color:#fffdf5;font-weight:800}
.reset:hover{background:var(--forest-2)}
#recap-status{min-height:1.5em;margin:14px 2px 0;color:var(--muted);font-size:.87rem}
.status-error{color:#9c2f20;font-weight:750}
#recap-output{display:grid;gap:22px;margin-top:24px}
.panel,.coverage{border:1px solid rgba(83,71,51,.14);border-radius:var(--radius);background:rgba(255,253,247,.9);box-shadow:0 8px 30px rgba(45,57,49,.045)}
.panel{padding:26px}
.section-heading{display:flex;justify-content:space-between;gap:28px;align-items:end;margin-bottom:18px}
.section-heading h2,.coverage h2{margin:0;font:700 clamp(1.45rem,2.2vw,2rem)/1.15 Georgia,serif;letter-spacing:-.018em}
.section-heading>p{max-width:550px;margin:0;color:var(--muted);font-size:.9rem;text-align:right}
.coverage{display:grid;gap:14px;padding:22px 25px;border-color:#d6a653;background:linear-gradient(105deg,#fff8e8,#fffdf7)}
.coverage-complete{border-color:#9bbdb0;background:linear-gradient(105deg,#eef8f3,#fffdf7)}
.coverage-heading{display:flex;align-items:center;gap:13px}
.coverage-mark{display:grid;place-items:center;flex:0 0 38px;width:38px;height:38px;border-radius:50%;background:var(--gold);color:white;font-weight:900}
.coverage-complete .coverage-mark{background:var(--teal)}
.coverage .eyebrow,.coverage-complete .eyebrow{color:var(--muted)}
.coverage h2{font-size:1.35rem}
.coverage ul{display:grid;gap:10px;margin:0;padding:0;list-style:none}
.coverage-gap{display:grid;gap:3px;padding-left:51px}
.coverage-gap strong,.coverage-detail{margin:0;font-weight:750}
.coverage-gap span,.coverage-detail{color:#46544d;font-size:.92rem}
.coverage-detail{padding-left:51px}
.metric-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px}
.metric-card{position:relative;display:flex;min-width:0;min-height:142px;flex-direction:column;justify-content:space-between;padding:17px 16px 15px;border:1px solid var(--line);border-radius:16px;background:var(--paper-2);overflow:hidden}
.metric-card::before{content:"";position:absolute;left:0;right:0;top:0;height:4px;background:#7d9187}
.metric-card.forest::before{background:var(--forest)}
.metric-card.gold::before{background:var(--gold)}
.metric-card.coral::before{background:var(--coral)}
.metric-card.rose::before{background:#9b3e68}
.metric-card.teal::before{background:var(--teal)}
.metric-label{font-size:.78rem;font-weight:800;color:#45534d}
.metric-value{display:block;font:700 clamp(1.7rem,2.6vw,2.3rem)/1 Georgia,serif;letter-spacing:-.025em;overflow-wrap:normal}
.metric-card.neutral .metric-value{font-size:clamp(1.38rem,2.2vw,1.9rem);letter-spacing:-.012em}
.metric-help{margin-top:4px;color:var(--muted);font-size:.7rem;line-height:1.3}
.activity-panel{background:linear-gradient(160deg,#fffdf7,#f7f2e5)}
.activity-grid{grid-template-columns:repeat(6,minmax(0,1fr))}
.activity-grid .metric-card{background:#fffdf8}
.chart-panel .section-heading{margin-bottom:20px}
.chart-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.chart-card{min-width:0;padding:20px;border:1px solid var(--line);border-radius:17px;background:#fffef9}
.chart-card h3{margin:0;font:700 1.13rem/1.25 Georgia,serif}
.chart-note{margin:4px 0 17px;color:var(--muted);font-size:.8rem}
.chart-wide{grid-column:1/-1}
.bar-list{display:grid;gap:10px;margin:0;padding:0;list-style:none}
.bar-row{display:grid;grid-template-columns:minmax(92px,170px) minmax(60px,1fr) 48px;gap:10px;align-items:center;min-width:0}
.bar-label{font-size:.83rem;font-weight:700;overflow-wrap:anywhere}
.bar-track{display:flex;height:12px;border-radius:999px;background:#ebe5d8;overflow:hidden}
.bar-fill{display:block;height:100%;border-radius:inherit;min-width:3px}
.tone-forest,.bar-fill.tone-forest{background:var(--forest)}
.tone-gold,.bar-fill.tone-gold{background:var(--gold)}
.tone-coral,.bar-fill.tone-coral{background:var(--coral)}
.tone-rose,.bar-fill.tone-rose{background:#9b3e68}
.tone-teal,.bar-fill.tone-teal{background:var(--teal)}
.tone-neutral,.bar-fill.tone-neutral{background:#71817a}
.bar-value{font-variant-numeric:tabular-nums;font-size:.84rem;font-weight:850;text-align:right}
.stacked{height:14px;border-radius:5px}
.segment{display:block;height:100%;min-width:2px}
.legend{display:flex;flex-wrap:wrap;gap:13px;margin-top:16px;color:var(--muted);font-size:.75rem}
.legend span{display:inline-flex;align-items:center;gap:5px}
.dot{display:inline-block;width:9px;height:9px;border-radius:50%}
.chart-empty{padding:13px 0;color:var(--muted);font-size:.88rem}
.pick-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:0;padding:0;list-style:none}
.pick-card{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 16px;min-width:0;padding:17px;border:1px solid var(--line);border-radius:16px;background:#fffef9}
.pick-week{display:flex;grid-column:1/-1;justify-content:space-between;gap:12px;color:var(--muted);font-size:.73rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase}
.pick-title{min-width:0}
.pick-title h3{margin:0;font:700 1.2rem/1.18 Georgia,serif;overflow-wrap:anywhere}
.pick-title p{margin:4px 0 0;color:var(--muted);font-size:.88rem;overflow-wrap:anywhere}
.pick-counts{display:flex;flex-wrap:wrap;justify-content:flex-end;align-content:start;gap:6px;max-width:270px}
.pick-counts span{display:inline-flex;gap:4px;padding:4px 8px;border-radius:999px;background:var(--paper);color:#3d4a44;font-size:.7rem;white-space:nowrap}
.pick-counts strong{color:var(--ink)}
.ledger-panel{padding:0;overflow:hidden}
.ledger summary{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:24px 26px;cursor:pointer;list-style:none;background:#fffdf7}
.ledger summary::-webkit-details-marker{display:none}
.ledger summary>span:first-child{display:grid}
.ledger-title{margin:0;font:700 1.5rem/1.2 Georgia,serif}
.ledger-toggle{flex:0 0 auto;padding:8px 12px;border:1px solid var(--line);border-radius:999px;color:var(--muted);font-size:.78rem;font-weight:750}
.ledger[open] .ledger-toggle{font-size:0}
.ledger[open] .ledger-toggle::after{content:"Hide event ledger";font-size:.78rem}
.activity-list{display:grid;margin:0;padding:0;list-style:none;border-top:1px solid var(--line)}
.activity-event{display:grid;grid-template-columns:minmax(145px,.8fr) minmax(220px,1.5fr) minmax(155px,1fr);gap:18px;align-items:center;padding:14px 26px;border-bottom:1px solid #e4ded0;border-left:4px solid #8b9992;background:#fffef9}
.activity-event:last-child{border-bottom:0}
.activity-event.category-contribution{border-left-color:var(--forest)}
.activity-event.category-edit{border-left-color:var(--gold)}
.activity-event.category-removal{border-left-color:var(--coral)}
.activity-event.category-heart{border-left-color:#9b3e68}
.activity-event.category-click{border-left-color:var(--teal)}
.event-when,.event-who{display:grid;gap:2px;min-width:0;font-size:.78rem}
.event-when time{font-weight:800}
.event-when span,.event-who>span:last-child{color:var(--muted);overflow-wrap:anywhere}
.event-main{display:grid;gap:2px;min-width:0}
.event-main strong{font-size:.9rem;line-height:1.35;overflow-wrap:anywhere}
.event-main span{color:var(--muted);font-size:.78rem}
.event-who{justify-items:start}
.event-badge{display:inline-flex;padding:3px 8px;border-radius:999px;color:#fff;font-size:.67rem;font-weight:850;letter-spacing:.04em;text-transform:uppercase}
.badge-contribution{background:var(--forest)}
.badge-edit{background:#93610e}
.badge-removal{background:var(--coral)}
.badge-heart{background:#9b3e68}
.badge-click{background:var(--teal)}
.empty-state{display:grid;gap:5px;padding:22px;border:1px dashed #b8ad9b;border-radius:15px;background:rgba(255,255,255,.4)}
.empty-state strong{font-family:Georgia,serif;font-size:1.1rem}
.empty-state p{margin:0;color:var(--muted);font-size:.9rem}
.site-footer{max-width:1160px;margin:0 auto;padding:0 28px 44px;color:var(--muted);font-size:.8rem}
.site-footer strong{color:var(--ink)}
.loading{padding:30px;color:var(--muted)}
@media(max-width:900px){
 .header-inner{grid-template-columns:1fr}.header-meta{justify-content:flex-start;max-width:none}
 .filter-grid{grid-template-columns:1fr 1fr}.field:first-child{grid-column:1/-1}.reset{grid-column:1/-1}
 .metric-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
 .section-heading{align-items:start;flex-direction:column;gap:7px}.section-heading>p{text-align:left}
 .activity-event{grid-template-columns:minmax(130px,.7fr) minmax(0,1.6fr)}.event-who{grid-column:2}
}
@media(max-width:620px){
 .header-inner{padding:38px 18px 34px}h1{font-size:2.45rem}
 .page{padding:20px 14px 44px}.filter-panel{padding:18px 15px}.filter-grid{grid-template-columns:1fr}
 .field:first-child,.reset{grid-column:auto}.filter-heading{display:block}.filter-heading p{margin-top:6px}
 .panel{padding:19px 15px}.metric-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.activity-grid .metric-card:last-child{grid-column:1/-1}
 .metric-card{min-height:132px;padding:15px 13px}.chart-grid{grid-template-columns:1fr}.chart-wide{grid-column:auto}
 .chart-card{padding:17px 13px}.pick-grid{grid-template-columns:1fr}.pick-card{grid-template-columns:1fr}.pick-counts{justify-content:flex-start;max-width:none}
 .bar-row{grid-template-columns:minmax(82px,108px) minmax(45px,1fr) 38px;gap:7px}
 .coverage{padding:19px 16px}.coverage-gap,.coverage-detail{padding-left:0}
 .ledger summary{padding:20px 16px;align-items:flex-start;flex-direction:column}.ledger-toggle{font-size:.75rem}
 .activity-event{grid-template-columns:1fr;gap:8px;padding:14px 15px}.event-who{grid-column:auto;grid-template-columns:auto 1fr;align-items:center;gap:8px}
 .site-footer{padding:0 18px 34px}
}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*,*::before,*::after{transition:none!important;animation:none!important}}
@media print{.site-header{background:#fff;color:#111}.site-header .eyebrow,.hero-club,.hero-copy,.header-meta span{color:#111}.header-meta span{border-color:#888;background:#fff}.site-header::before,.site-header::after,.filter-panel,.skip-link,.ledger-toggle{display:none}body{background:#fff}.page{max-width:none;padding:16px}.panel,.coverage,.chart-card{box-shadow:none;break-inside:avoid}.activity-list{display:block}.activity-event{break-inside:avoid}}
`
}

function clientMarkup(snapshotModel,initialReport,timezone){
 const optionItems=snapshotModel.weeks.map(entry=>
  `<option value="week:${entry.week}">Week ${entry.week} · ${escapeHtml(entry.title)} — ${escapeHtml(entry.artist)}</option>`).join('')
 const initialAlbum=snapshotModel.initialFilters.week!==null?'week:'+snapshotModel.initialFilters.week:
  snapshotModel.initialFilters.album?'query:'+snapshotModel.initialFilters.album:'all'
 const missingWeek=snapshotModel.initialFilters.week!==null&&!snapshotModel.weeks.some(entry=>entry.week===snapshotModel.initialFilters.week)
  ?`<option value="week:${snapshotModel.initialFilters.week}" selected>Week ${snapshotModel.initialFilters.week} · no saved pick</option>`:''
 const albumOptions=snapshotModel.initialFilters.album
  ?`<option value="query:${escapeHtml(snapshotModel.initialFilters.album)}">Album contains “${escapeHtml(snapshotModel.initialFilters.album)}”</option>`:''
 const initializedOptions=missingWeek+albumOptions+optionItems
 const selectedForOption=value=>value===initialAlbum?' selected':''
 const allSelected=initialAlbum==='all'?' selected':''
 return `
 <a class="skip-link" href="#recap-main">Skip to recap</a>
 <header class="site-header">
  <div class="header-inner">
   <div>
    <p class="eyebrow">Offline export recap</p>
    <h1>Offline club recap</h1>
    <p class="hero-club">${escapeHtml(snapshotModel.club.name)}</p>
    <p class="hero-copy">Built locally from exported Album Club JSON. Filter by album or date. Nothing is uploaded, hosted or fetched from another service.</p>
   </div>
   <div class="header-meta" aria-label="Export details">
    <span>Version ${snapshotModel.exportedVersion} export</span>
    <span>${snapshotModel.club.weeks} scheduled weeks</span>
    <span>Times in ${escapeHtml(timezone)}</span>
   </div>
  </div>
 </header>
 <main class="page" id="recap-main">
  <section class="filter-panel" aria-labelledby="filter-heading">
   <div class="filter-heading"><h2 id="filter-heading">Shape this recap</h2><p>Changes update every report and chart in this local file. Album choices name each pick occurrence; repeated albums are never merged.</p></div>
   <form class="filter-grid" id="recap-filters" autocomplete="off">
    <div class="field"><label for="recap-album">Album or pick occurrence</label><select id="recap-album"><option value="all"${allSelected}>All albums</option>${initializedOptions}</select></div>
    <div class="field"><label for="recap-from">From date</label><input id="recap-from" type="date" value="${escapeHtml(snapshotModel.initialFilters.from)}"></div>
    <div class="field"><label for="recap-to">To date</label><input id="recap-to" type="date" value="${escapeHtml(snapshotModel.initialFilters.to)}"></div>
    <button class="reset" id="recap-reset" type="button">Reset filters</button>
   </form>
   <p id="recap-status" role="status" aria-live="polite">Building recap locally…</p>
  </section>
  <noscript><section class="panel"><h2>JavaScript is off</h2><p>This file is already offline, but its interactive filters need inline JavaScript. The embedded snapshot contains ${initialReport.current.picks} current pick ${initialReport.current.picks===1?'occurrence':'occurrences'} in the initial view. Reopen the local file with JavaScript enabled to render the full recap.</p></section></noscript>
  <div id="recap-output"><p class="loading">Building recap locally…</p></div>
 </main>
 <footer class="site-footer"><p><strong>Offline by design.</strong> No hosting account, upload, third-party script, external font or network request is required. Private notes, reactions, favorite labels, photo captions and streaming destinations are not copied into this file.</p></footer>`
}

export function renderRecap(snapshot,options={}){
 const model=buildModel(snapshot,options)
 const initial=computeRecap(model,model.initialFilters)
 const runtime=`(${clientRuntime.toString()})(${computeRecap.toString()});`
 return `<!doctype html>
<html lang="en" data-recap-version="${RECAP_VERSION}">
<head>
 <meta charset="utf-8">
 <meta name="viewport" content="width=device-width,initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'none'; font-src 'none'; connect-src 'none'; media-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
 <meta name="description" content="A private, self-contained offline recap of an Album Club JSON export.">
 <title>Offline club recap · ${escapeHtml(model.club.name)}</title>
 <style>${styles()}</style>
</head>
<body>
${clientMarkup(model,initial,model.timezone)}
<script id="recap-model" type="application/json">${safeJson(model)}</script>
<script>${runtime}</script>
</body>
</html>
`
}

const USAGE=`Usage: node recap.mjs <export.json> [options]

Generate a private, self-contained HTML recap without hosting, uploads or
third-party dependencies. Open the output file directly in a browser.

Options:
  --out <file>          Output HTML path (default: <export>-recap.html)
  --from <YYYY-MM-DD>   Initial inclusive start date
  --to <YYYY-MM-DD>     Initial inclusive end date
  --album <text>        Initial album or artist contains filter
  --week <1-52>         Initial pick occurrence by week
  --timezone <IANA>     Date-boundary timezone (default: UTC)
  --help                Show this help
`

export function runCli(argv=process.argv.slice(2)){
 if(argv.includes('--help')||argv.includes('-h'))return {help:USAGE}
 if(!argv.length)throw new Error('Choose an exported JSON file.\n\n'+USAGE)
 const input=argv[0]
 if(input.startsWith('-'))throw new Error('Put the exported JSON file first.\n\n'+USAGE)
 let out=null
 const options={timezone:'UTC'}
 const take=(index,name)=>{
  const value=argv[index+1]
  if(value===undefined||value.startsWith('--'))throw new Error(`Missing value for ${name}.`)
  return value
 }
 for(let index=1;index<argv.length;index++){
  const flag=argv[index]
  if(flag==='--out'){out=take(index,flag);index++}
  else if(flag==='--from'){options.from=take(index,flag);index++}
  else if(flag==='--to'){options.to=take(index,flag);index++}
  else if(flag==='--album'){options.album=take(index,flag);index++}
  else if(flag==='--week'){options.week=take(index,flag);index++}
  else if(flag==='--timezone'){options.timezone=take(index,flag);index++}
  else throw new Error(`Unknown option: ${flag}\n\n${USAGE}`)
 }
 let snapshot
 try{snapshot=JSON.parse(readFileSync(input,'utf8'))}
 catch(error){throw new Error(`Could not read ${input}: ${error.message}`)}
 const html=renderRecap(snapshot,options)
 const extension=extname(input)
 const target=out??join(dirname(input),basename(input,extension)+'-recap.html')
 writeFileSync(target,html,'utf8')
 return {output:resolve(target),html,report:buildRecap(snapshot,options)}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const result=runCli()
  if(result.help)console.log(result.help)
  else console.log(`Wrote ${result.output}`)
 }catch(error){
  console.error('Recap failed: '+error.message)
  process.exitCode=1
 }
}
