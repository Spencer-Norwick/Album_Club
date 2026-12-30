import trackMarks from './public/track-marks.js'

export const HISTORY_SCHEMA_VERSION=1
export const HISTORY_SCOPES=['pick','week','month','campaign']
export const HISTORY_ENTITY_TYPES=['pick','release','reaction','artwork','media','assignment','theme','interaction']
export const HISTORY_ACTIONS=['created','updated','removed','replaced','clicked']
export const PRIVATE_HISTORY_FIELDS=new Set(['note','reaction','favoriteTrack'])
const CHANGE_FIELDS=new Set([
  'title','artist','link','note','releaseId','tracks','releaseStatus',
  'streaming.spotify','streaming.appleMusic','reaction','favoriteTrack',
  'trackLike','artwork','media','selector','theme'
])
const CLICK_TARGETS=new Set(['album','spotify','appleMusic'])
const CLICK_KEYS=new Set(['field','change','target','label'])
const SELECTOR_KEYS=new Set(['field','change','from','to'])
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isUuid=value=>typeof value==='string'&&UUID.test(value)
export const isoUtc=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)&&
 new Date(value).toISOString()===value
export const blankHistoryValue=value=>value===null||value===undefined||value===''

export function changeKind(from,to){
 if(blankHistoryValue(from))return blankHistoryValue(to)?null:'added'
 if(blankHistoryValue(to))return 'removed'
 return from===to?null:'changed'
}

export function publicChange(field,from,to){
 if(PRIVATE_HISTORY_FIELDS.has(field)){
  const change=changeKind(from,to)
  return change?{field,change,visibility:'private'}:null
 }
 const change=changeKind(from,to)
 if(!change)return null
 return {field,change,...(blankHistoryValue(from)?{}:{from}),...(blankHistoryValue(to)?{}:{to})}
}

export function linkChange(from,to){
 const change=changeKind(from,to)
 if(!change)return null
 let label=null
 if(to){
  try{label=new URL(to).hostname.toLowerCase()}catch{}
 }
 return {field:'link',change,...(label?{label}:{})}
}

export async function sha256(value){
 const bytes=value instanceof Uint8Array?value:new TextEncoder().encode(String(value))
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('')
}

export async function requestHash(parts){
 return sha256(JSON.stringify(parts))
}

export function eventView(row){
 return {
  id:row.id,
  schemaVersion:row.schema_version,
  campaign:row.campaign,
  scope:row.scope,
  week:row.week,
  pickId:row.pick_id,
  replacesPickId:row.replaces_pick_id,
  sequence:row.sequence,
  occurredAt:row.occurred_at,
  actor:{type:row.actor_type,id:row.actor_id},
  contributorId:row.contributor_id,
  entityType:row.entity_type,
  entityId:row.entity_id,
  action:row.action,
  requestId:row.request_id,
  requestHash:row.request_hash,
  changes:JSON.parse(row.changes)
 }
}

export function validateChanges(changes,event=null){
 if(!Array.isArray(changes)||changes.length>64)throw Error('Invalid history changes')
 const clickEvent=event?.entityType==='interaction'&&event?.action==='clicked'
 const assignmentEvent=event?.entityType==='assignment'&&event?.action==='updated'
 const clickChange=change=>change?.field==='link'&&
  (change.change==='clicked'||clickEvent&&!Object.hasOwn(change,'change'))
 if(clickEvent&&(changes.length!==1||!clickChange(changes[0])))
  throw Error('Invalid history click')
 if(assignmentEvent&&(changes.length!==1||changes[0]?.field!=='selector'))
  throw Error('Invalid selector change')
 for(const change of changes){
  if(!change||typeof change!=='object'||Array.isArray(change)||!CHANGE_FIELDS.has(change.field))
   throw Error('Invalid history change field')
  if(PRIVATE_HISTORY_FIELDS.has(change.field)){
   if(Object.keys(change).some(key=>!['field','change','visibility'].includes(key))||
      change.visibility!=='private'||Object.hasOwn(change,'from')||Object.hasOwn(change,'to')||
      !['added','changed','removed'].includes(change.change))
    throw Error('Invalid private history change')
   continue
  }
  if(change.field==='link'&&(change.change==='clicked'||clickEvent&&!Object.hasOwn(change,'change'))){
   if(event&&!clickEvent||Object.keys(change).some(key=>!CLICK_KEYS.has(key))||
      !CLICK_TARGETS.has(change.target)||
      (Object.hasOwn(change,'label')&&(typeof change.label!=='string'||!change.label||change.label.length>40)))
    throw Error('Invalid history click')
   continue
  }
  if(change.field==='selector'){
   if(event&&!assignmentEvent||Object.keys(change).some(key=>!SELECTOR_KEYS.has(key))||
      (Object.hasOwn(change,'change')&&change.change!=='changed')||
      typeof change.from!=='string'||!change.from||typeof change.to!=='string'||!change.to||
      change.from===change.to)
    throw Error('Invalid selector change')
   continue
  }
  if(change.field==='trackLike'){
   if(Object.keys(change).some(key=>!['field','change','ref'].includes(key))||
      !['added','removed'].includes(change.change)||!trackMarks.validTrackKey(change.ref))
    throw Error('Invalid track like change')
   continue
  }
  if(typeof change.change!=='string'||!['added','changed','removed','replaced'].includes(change.change))
   throw Error('Invalid history change')
  for(const key of Object.keys(change)){
   if(!['field','change','from','to','label','provider','source','previousSource','ref','week','count'].includes(key))
    throw Error('Invalid history change value')
  }
  for(const key of ['label','provider','source','previousSource','ref']){
   if(Object.hasOwn(change,key)&&typeof change[key]!=='string')throw Error('Invalid history change value')
  }
  for(const key of ['from','to']){
   if(Object.hasOwn(change,key)&&change[key]!==null&&typeof change[key]!=='string')
    throw Error('Invalid history change value')
  }
  for(const key of ['week','count']){
   if(Object.hasOwn(change,key)&&(!Number.isInteger(change[key])||change[key]<0))
    throw Error('Invalid history change value')
  }
 }
}

export function validateEvent(event,campaign,weeks,identities,validPickIds){
 const validWeek=value=>Number.isInteger(value)&&value>=1&&value<=weeks
 const pickKnown=value=>validPickIds instanceof Map?validPickIds.has(value):validPickIds.has(value)
 const pickWeek=value=>validPickIds instanceof Map?validPickIds.get(value):null
 if(!event||typeof event!=='object'||Array.isArray(event))throw Error('Invalid history event')
 if(!isUuid(event.id))throw Error('Invalid event ID')
 if(event.schemaVersion!==HISTORY_SCHEMA_VERSION)throw Error('Unsupported event version')
 if(event.campaign!==campaign)throw Error('Invalid event campaign')
 if(!HISTORY_SCOPES.includes(event.scope))throw Error('Invalid event scope')
 if(event.scope==='month'?event.week!==null:!validWeek(event.week))throw Error('Invalid event week')
 if(event.pickId!==null&&event.pickId!==undefined&&!isUuid(event.pickId))throw Error('Invalid pick reference')
 const legacyArtworkPickId=event.scope==='pick'&&event.entityType==='artwork'&&!event.pickId&&isUuid(event.entityId)
  ?event.entityId:null
 if(event.scope==='pick'&&!event.pickId&&!legacyArtworkPickId)throw Error('Missing pick reference')
 if(event.replacesPickId!==null&&event.replacesPickId!==undefined&&
    !(event.entityType==='pick'&&event.action==='replaced'))throw Error('Invalid replacement pick event')
 if(event.replacesPickId!==null&&event.replacesPickId!==undefined){
  if(!isUuid(event.replacesPickId)||event.replacesPickId===event.pickId)throw Error('Invalid replacement pick reference')
  if(!pickKnown(event.replacesPickId))throw Error('Unknown replacement pick reference')
  if(validPickIds instanceof Map&&pickWeek(event.replacesPickId)!==event.week)
   throw Error('Replacement pick belongs to another week')
 }
 const referencedPickId=event.pickId??legacyArtworkPickId
 if(referencedPickId&&!pickKnown(referencedPickId))throw Error('Unknown pick reference')
 if(referencedPickId&&validPickIds instanceof Map&&pickWeek(referencedPickId)!==event.week)
  throw Error('Pick reference belongs to another week')
 if(!Number.isInteger(event.sequence)||event.sequence<1)throw Error('Invalid event sequence')
 if(!isoUtc(event.occurredAt))throw Error('Invalid event time')
 if(!event.actor||typeof event.actor!=='object'||Array.isArray(event.actor)||
    !['person','system'].includes(event.actor.type)||typeof event.actor.id!=='string'||!event.actor.id)
  throw Error('Invalid event actor')
 if(event.actor.type==='person'&&!identities.has(event.actor.id))throw Error('Unknown event actor identity')
 if(event.actor.type==='system'&&event.actor.id!=='system')throw Error('Invalid system actor')
 if(event.contributorId!==null&&event.contributorId!==undefined&&
    (typeof event.contributorId!=='string'||!identities.has(event.contributorId)))
  throw Error('Unknown contributor identity')
 if(!HISTORY_ENTITY_TYPES.includes(event.entityType))throw Error('Invalid event entity type')
 if(!HISTORY_ACTIONS.includes(event.action))throw Error('Invalid event action')
 if(typeof event.entityId!=='string'||!event.entityId||event.entityId.length>180)throw Error('Invalid event entity')
 if(typeof event.requestId!=='string'||!event.requestId||event.requestId.length>128)throw Error('Invalid event request ID')
 if(typeof event.requestHash!=='string'||!/^[0-9a-f]{64}$/.test(event.requestHash))throw Error('Invalid event request hash')
 validateChanges(event.changes,event)
}
