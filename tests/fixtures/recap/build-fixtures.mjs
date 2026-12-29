import {mkdirSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

// Deterministic, entirely fictional offline recap fixtures. No real people,
// albums, artwork, member prose, credentials or provider URLs are used.
const here=fileURLToPath(new URL('../../../fixtures/recap/',import.meta.url))
const start='2027-01-04'
const weeks=52
const members=['Avery Quill','Briar Moss','Cedar Vale']
const uuid=prefix=>n=>`${prefix}0000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const pickUuid=uuid('1')
const eventUuid=uuid('2')
const mediaUuid=uuid('3')
const iso=value=>new Date(value).toISOString()
const addDays=(date,days)=>new Date(Date.parse(date+'T00:00:00.000Z')+days*86400000).toISOString().slice(0,10)
const weekDate=week=>addDays(start,(week-1)*7)

const albumRows=[
 {week:1,title:'Glass Orchard',artist:'Paper Satellites',owner:0,created:'2027-01-06T10:00:00Z'},
 {week:5,title:'Copper Meridian',artist:'Fictional Four',owner:1,created:'2027-02-02T09:00:00Z'},
 {week:9,title:'Glass Orchard',artist:'Paper Satellites',owner:2,created:'2027-03-02T09:00:00Z'},
 {week:14,title:'Night Bus to Vela',artist:'Quiet Arcade',owner:1,created:'2027-04-06T09:00:00Z'},
 {week:18,title:'Salt & Static',artist:'Mirage Assembly',owner:2,created:'2027-05-04T09:00:00Z'},
 {week:22,title:'Copper Meridian',artist:'Fictional Four',owner:0,created:'2027-05-31T09:00:00Z'},
 {week:27,title:'Harbor of Small Hours',artist:'Moth Radio',owner:2,created:'2027-07-06T09:00:00Z'},
 {week:31,title:'Tangerine Transit',artist:'Velvet Lift',owner:1,created:'2027-08-03T09:00:00Z'},
 {week:36,title:'Winter Kites',artist:'Slow Comets',owner:2,created:'2027-09-07T09:00:00Z'},
 {week:40,title:'Maps for Underwater',artist:'Cobalt Choir',owner:0,created:'2027-10-05T09:00:00Z'},
 {week:45,title:'Paper Moonshine',artist:'Junebug Cinema',owner:2,created:'2027-11-09T09:00:00Z'},
 {week:49,title:'The Last Arcade',artist:'Northbound Signal',owner:0,created:'2027-12-07T09:00:00Z'}
]
const pickIdForWeek=new Map(albumRows.map((row,index)=>[row.week,pickUuid(index+1)]))
const pickRow=week=>albumRows.find(row=>row.week===week)

const reviewRows=[
 {week:1,member:0,track:'1. Orchard Gate',updated:'2027-01-15T09:00:00Z'},
 {week:1,member:1,track:'2. Glass Hours',updated:'2027-02-12T09:00:00Z'},
 {week:1,member:2,track:'',updated:'2027-01-10T09:00:00Z'},
 {week:5,member:0,track:'3. Copper Sky',updated:'2027-02-05T09:00:00Z'},
 {week:5,member:1,track:'',updated:'2027-02-06T09:00:00Z'},
 {week:9,member:1,track:'1. Orchard Gate',updated:'2027-03-03T09:00:00Z'},
 {week:14,member:0,track:'',updated:'2027-04-07T09:00:00Z'},
 {week:14,member:2,track:'4. Last Bus',updated:'2027-04-12T09:00:00Z'},
 {week:18,member:0,track:'1. Salt',updated:'2027-05-05T09:00:00Z'},
 {week:18,member:1,track:'2. Static',updated:'2027-05-06T09:00:00Z'},
 {week:18,member:2,track:'',updated:'2027-05-07T09:00:00Z'},
 {week:22,member:0,track:'',updated:'2027-06-02T09:00:00Z'},
 {week:27,member:0,track:'1. Lantern Pier',updated:'2027-07-07T09:00:00Z'},
 {week:27,member:2,track:'5. Small Hours',updated:'2027-07-08T09:00:00Z'},
 {week:31,member:1,track:'',updated:'2027-08-05T09:00:00Z'},
 {week:31,member:2,track:'2. Platform Nine',updated:'2027-08-06T09:00:00Z'},
 {week:36,member:0,track:'1. First Frost',updated:'2027-09-08T09:00:00Z'},
 {week:36,member:1,track:'',updated:'2027-09-09T09:00:00Z'},
 {week:36,member:2,track:'3. Red Kite',updated:'2027-09-10T09:00:00Z'},
 {week:40,member:1,track:'2. Depth Mark',updated:'2027-10-06T09:00:00Z'},
 {week:45,member:0,track:'1. Cinema Light',updated:'2027-11-10T09:00:00Z'},
 {week:45,member:1,track:'4. Paper Moon',updated:'2027-11-11T09:00:00Z'},
 {week:49,member:0,track:'',updated:'2027-12-08T09:00:00Z'},
 {week:49,member:1,track:'2. High Score',updated:'2027-12-09T09:00:00Z'},
 {week:49,member:2,track:'4. Final Continue',updated:'2027-12-10T09:00:00Z'}
]
const currentReview=(week,member)=>{
 const row=reviewRows.find(item=>item.week===week&&item.member===member)
 return row?{week,member,reaction:`Fictional private reflection for week ${week}, member ${member}.`,track:row.track,updated:row.updated}:null
}
const reactionId=(week,member)=>`${pickIdForWeek.get(week)}:${member}`
const removedRefs={
 week9:mediaUuid(1),
 week14:mediaUuid(2)
}
const keptMedia=[
 {id:mediaUuid(3),week:1,caption:'Private caption token one.',credit:'Fictional credit one.'},
 {id:mediaUuid(4),week:5,caption:'Private caption token two.',credit:'Fictional credit two.'},
 {id:mediaUuid(5),week:18,caption:'Private caption token three.',credit:'Fictional credit three.'},
 {id:mediaUuid(6),week:27,caption:'Private caption token four.',credit:'Fictional credit four.'},
 {id:mediaUuid(7),week:40,caption:'Private caption token five.',credit:'Fictional credit five.'}
]
const coverWeeks=[1,5,9,14,18,27,40,49]
const requestHash=n=>String(n).padStart(64,'0').slice(-64)
const specs=[]
const add=(occurredAt,fields)=>specs.push({occurredAt:iso(occurredAt),...fields})
const pickChanges=row=>[
 {field:'title',change:'added',to:row.title},
 {field:'artist',change:'added',to:row.artist},
 {field:'link',change:'added',label:'links.example.test'},
 {field:'note',change:'added',visibility:'private'}
]
const privateReaction=(kind,track=false)=>[
 ...(track?[]:[{field:'reaction',change:kind,visibility:'private'}]),
 ...(track?[{field:'favoriteTrack',change:kind,visibility:'private'}]:[])
]
const pickCreated=(row,time)=>add(time,{
 scope:'pick',week:row.week,pickId:pickIdForWeek.get(row.week),entityType:'pick',
 entityId:pickIdForWeek.get(row.week),action:'created',actorId:String(row.owner),contributorId:String(row.owner),
 changes:pickChanges(row)
})
const reactionCreated=(week,member,time,track=false)=>add(time,{
 scope:'pick',week,pickId:pickIdForWeek.get(week),entityType:'reaction',entityId:reactionId(week,member),
 action:'created',actorId:String(member),contributorId:String(member),
 changes:[{field:'reaction',change:'added',visibility:'private'},...(track?[{field:'favoriteTrack',change:'added',visibility:'private'}]:[])]
})
const reactionUpdated=(week,member,time,{trackOnly=false}={})=>add(time,{
 scope:'pick',week,pickId:pickIdForWeek.get(week),entityType:'reaction',entityId:reactionId(week,member),
 action:'updated',actorId:String(member),contributorId:String(member),
 changes:trackOnly?privateReaction('changed',true):privateReaction('changed')
})
const mediaAdded=(week,id,time)=>add(time,{
 scope:'pick',week,pickId:pickIdForWeek.get(week),entityType:'media',entityId:id,action:'created',
 actorId:'0',contributorId:String(pickRow(week).owner),changes:[{field:'media',change:'added',ref:id,week}]
})
const mediaRemoved=(week,id,time)=>add(time,{
 scope:'pick',week,pickId:pickIdForWeek.get(week),entityType:'media',entityId:id,action:'removed',
 actorId:'0',contributorId:String(pickRow(week).owner),changes:[{field:'media',change:'removed',ref:id,week}]
})
const artworkAdded=(week,time)=>add(time,{
 scope:'pick',week,pickId:pickIdForWeek.get(week),entityType:'artwork',entityId:pickIdForWeek.get(week),
 action:'created',actorId:String(pickRow(week).owner),contributorId:String(pickRow(week).owner),
 changes:[{field:'artwork',change:'added',ref:'/api/cover/'+week}]
})
const clicked=(week,target,actor,time)=>{
 const label={album:'Album listening link',spotify:'Spotify link',appleMusic:'Apple Music link'}[target]
 add(time,{
  scope:'pick',week,pickId:pickIdForWeek.get(week),entityType:'interaction',
  entityId:`${pickIdForWeek.get(week)}:${target}`,action:'clicked',actorId:String(actor),
  contributorId:String(pickRow(week).owner),changes:[{field:'link',change:'clicked',target,label}]
 })
}
const themeAdded=time=>add(time,{
 scope:'month',week:null,pickId:null,entityType:'theme',entityId:'2027-01',action:'created',
 actorId:'0',contributorId:null,changes:[{field:'theme',change:'added',from:null,to:'Glass & Glow'}]
})
const themeUpdated=(time,from,to)=>add(time,{
 scope:'month',week:null,pickId:null,entityType:'theme',entityId:'2027-01',action:'updated',
 actorId:'0',contributorId:null,changes:[{field:'theme',change:'changed',from,to}]
})
const themeRemoved=time=>add(time,{
 scope:'month',week:null,pickId:null,entityType:'theme',entityId:'2027-01',action:'removed',
 actorId:'0',contributorId:null,changes:[{field:'theme',change:'removed',from:'Signals & Static',to:null}]
})

pickCreated(albumRows[0],'2027-01-06T10:00:00Z')
themeAdded('2027-01-06T11:00:00Z')
reactionCreated(1,0,'2027-01-08T09:00:00Z',true)
reactionCreated(1,1,'2027-01-09T09:00:00Z',true)
reactionCreated(1,2,'2027-01-10T09:00:00Z')
reactionUpdated(1,0,'2027-01-12T09:00:00Z')
reactionUpdated(1,0,'2027-01-15T09:00:00Z')
mediaAdded(1,keptMedia[0].id,'2027-01-20T09:00:00Z')
artworkAdded(1,'2027-01-21T09:00:00Z')
clicked(1,'album',0,'2027-01-22T09:00:00Z')
clicked(1,'album',1,'2027-01-23T09:00:00Z')

pickCreated(albumRows[1],'2027-02-02T09:00:00Z')
reactionCreated(5,0,'2027-02-05T09:00:00Z',true)
reactionCreated(5,1,'2027-02-06T09:00:00Z')
mediaAdded(5,keptMedia[1].id,'2027-02-08T09:00:00Z')
artworkAdded(5,'2027-02-09T09:00:00Z')
reactionUpdated(1,1,'2027-02-12T09:00:00Z',{trackOnly:true})

pickCreated(albumRows[2],'2027-03-02T09:00:00Z')
reactionCreated(9,1,'2027-03-03T09:00:00Z',true)
themeUpdated('2027-03-05T09:00:00Z','Glass & Glow','Copper & Glass')
mediaAdded(9,removedRefs.week9,'2027-03-10T09:00:00Z')
artworkAdded(9,'2027-03-12T09:00:00Z')
mediaRemoved(9,removedRefs.week9,'2027-03-15T09:00:00Z')

pickCreated(albumRows[3],'2027-04-06T09:00:00Z')
reactionCreated(14,0,'2027-04-07T09:00:00Z')
reactionCreated(14,2,'2027-04-08T09:00:00Z',true)
reactionUpdated(14,2,'2027-04-12T09:00:00Z')
mediaAdded(14,removedRefs.week14,'2027-04-20T09:00:00Z')
mediaRemoved(14,removedRefs.week14,'2027-04-21T09:00:00Z')
artworkAdded(14,'2027-04-22T09:00:00Z')
clicked(14,'spotify',1,'2027-04-25T09:00:00Z')

pickCreated(albumRows[4],'2027-05-04T09:00:00Z')
reactionCreated(18,0,'2027-05-05T09:00:00Z',true)
reactionCreated(18,1,'2027-05-06T09:00:00Z',true)
reactionCreated(18,2,'2027-05-07T09:00:00Z')
add('2027-05-20T09:00:00Z',{
 scope:'week',week:31,pickId:null,entityType:'assignment',entityId:'31',action:'updated',
 actorId:'0',contributorId:'1',changes:[{field:'selector',from:'0',to:'1'}]
})
mediaAdded(18,keptMedia[2].id,'2027-05-21T09:00:00Z')
artworkAdded(18,'2027-05-22T09:00:00Z')
add('2027-05-25T09:00:00Z',{
 scope:'pick',week:18,pickId:pickIdForWeek.get(18),entityType:'pick',entityId:pickIdForWeek.get(18),
 action:'updated',actorId:'2',contributorId:'2',
 changes:[{field:'title',change:'changed',from:'Salt and Static',to:'Salt & Static'}]
})
pickCreated(albumRows[5],'2027-05-31T09:00:00Z')
reactionCreated(22,0,'2027-06-02T09:00:00Z')
clicked(18,'appleMusic',2,'2027-06-20T09:00:00Z')
clicked(22,'album',0,'2027-06-30T23:30:00Z')

pickCreated(albumRows[6],'2027-07-06T09:00:00Z')
reactionCreated(27,0,'2027-07-07T09:00:00Z',true)
reactionCreated(27,2,'2027-07-08T09:00:00Z',true)
mediaAdded(27,keptMedia[3].id,'2027-07-10T09:00:00Z')
artworkAdded(27,'2027-07-11T09:00:00Z')
themeUpdated('2027-07-15T09:00:00Z','Copper & Glass','Signals & Static')

pickCreated(albumRows[7],'2027-08-03T09:00:00Z')
reactionCreated(31,1,'2027-08-05T09:00:00Z')
reactionCreated(31,2,'2027-08-06T09:00:00Z',true)
clicked(31,'spotify',2,'2027-08-10T09:00:00Z')

pickCreated(albumRows[8],'2027-09-07T09:00:00Z')
reactionCreated(36,0,'2027-09-08T09:00:00Z',true)
reactionCreated(36,1,'2027-09-09T09:00:00Z')
reactionCreated(36,2,'2027-09-10T09:00:00Z',true)

pickCreated(albumRows[9],'2027-10-05T09:00:00Z')
reactionCreated(40,1,'2027-10-06T09:00:00Z',true)
artworkAdded(40,'2027-10-07T09:00:00Z')
add('2027-10-08T09:00:00Z',{
 scope:'pick',week:40,pickId:pickIdForWeek.get(40),entityType:'pick',entityId:pickIdForWeek.get(40),
 action:'updated',actorId:'0',contributorId:'0',
 changes:[{field:'artist',change:'changed',from:'Cobalt Chorus',to:'Cobalt Choir'}]
})
mediaAdded(40,keptMedia[4].id,'2027-10-09T09:00:00Z')
add('2027-10-12T09:00:00Z',{
 scope:'pick',week:40,pickId:pickIdForWeek.get(40),entityType:'release',entityId:pickIdForWeek.get(40),
 action:'updated',actorId:'1',contributorId:'0',
 changes:[{field:'streaming.spotify',change:'added',provider:'spotify',source:'manual',previousSource:'cleared'}]
})

pickCreated(albumRows[10],'2027-11-09T09:00:00Z')
reactionCreated(45,0,'2027-11-10T09:00:00Z',true)
reactionCreated(45,1,'2027-11-11T09:00:00Z',true)

pickCreated(albumRows[11],'2027-12-07T09:00:00Z')
reactionCreated(49,0,'2027-12-08T09:00:00Z')
reactionCreated(49,1,'2027-12-09T09:00:00Z',true)
reactionCreated(49,2,'2027-12-10T09:00:00Z',true)
artworkAdded(49,'2027-12-11T09:00:00Z')
clicked(49,'album',1,'2027-12-12T09:00:00Z')
themeRemoved('2027-12-15T09:00:00Z')

specs.sort((left,right)=>left.occurredAt.localeCompare(right.occurredAt))
const events=specs.map((spec,index)=>({
 id:eventUuid(index+1),
 schemaVersion:1,
 campaign:9,
 scope:spec.scope,
 week:spec.week,
 pickId:spec.pickId??null,
 replacesPickId:null,
 sequence:index+1,
 occurredAt:spec.occurredAt,
 actor:{type:'person',id:spec.actorId},
 contributorId:spec.contributorId,
 entityType:spec.entityType,
 entityId:spec.entityId,
 action:spec.action,
 requestId:`fictional-request-${String(index+1).padStart(3,'0')}`,
 requestHash:requestHash(index+1),
 changes:spec.changes
}))
if(events.length!==73)throw Error(`Expected 73 fixture events, found ${events.length}`)
if(events[9].entityType!=='interaction'||events[10].entityType!=='interaction')throw Error('Expected week 1 clicks at sequences 10 and 11')
const midyearRevision=events.filter(event=>event.occurredAt<='2027-06-30T23:30:00.000Z').length
if(midyearRevision!==43)throw Error(`Expected 43 midyear events, found ${midyearRevision}`)
const writeRevision=events.filter(event=>event.action!=='clicked').length
const midyearWriteRevision=events.filter(event=>event.occurredAt<='2027-06-30T23:30:00.000Z'&&event.action!=='clicked').length
if(writeRevision!==66||midyearWriteRevision!==38)throw Error(`Unexpected write revisions: ${writeRevision}/${midyearWriteRevision}`)

const pickRows=week=>albumRows.filter(row=>row.week<=week).map(row=>{
 const updated=row.week===18?'2027-05-25T09:00:00.000Z':row.week===40?'2027-10-08T09:00:00.000Z':row.created
 return {
  week:row.week,title:row.title,artist:row.artist,link:`https://links.example.test/${row.week}?token=private-note-token`,
  note:`Private fictional note for ${row.title}; do not embed.`,owner:row.owner,updated:iso(updated)
 }
})
const identities=members.map((name,id)=>({id:String(id),name}))
const pickIds=limit=>albumRows.filter(row=>row.week<=limit).map(row=>({week:row.week,id:pickIdForWeek.get(row.week)}))
const participants=Object.fromEntries(Array.from({length:weeks},(_,index)=>[index+1,[0,1,2]]))
const releaseDetailsFor=limit=>{
 const details=[]
 for(const row of albumRows.filter(row=>row.week<=limit)){
  const spotify=row.week===40
  details.push({
   week:row.week,releaseId:'',status:'manual',tracks:[],
   streaming:{
    spotify:{url:spotify?'https://open.spotify.com/album/FictionalRecap00040':'',source:spotify?'manual':''},
    appleMusic:{url:'',source:''}
   },
   updated:row.created.replace('Z','.000Z')
  })
 }
 return details
}
const base=({limit=52,eventLimit=events.length,revision=writeRevision,visible=Array.from({length:weeks},(_,i)=>i+1),restrictedExport=false})=>{
 const included=new Set(visible)
 const includedMonths=new Set(visible.map(week=>weekDate(week).slice(0,7)))
 const includedEvents=events.slice(0,eventLimit).filter(event=>
  event.week===null?restrictedExport?includedMonths.has(event.entityId):true:included.has(event.week)
 )
 const referenced=new Set(includedEvents.flatMap(event=>[
  ...(event.actor.type==='person'?[event.actor.id]:[]),...(event.contributorId?[event.contributorId]:[])
 ]))
 return {
  version:3,id:9,name:'The Fictional Foghorn Club',start,weeks,members,
  covers:coverWeeks.filter(week=>included.has(week)),artwork:{},
  picks:pickRows(limit).filter(row=>included.has(row.week)),
  reviews:reviewRows.filter(row=>row.week<=limit&&included.has(row.week)).map(row=>currentReview(row.week,row.member)).filter(Boolean),
  assignments:[{week:31,member:1}].filter(row=>included.has(row.week)),
  themes:[],media:keptMedia.filter(row=>row.week<=limit&&included.has(row.week)),
  tools:[],releaseDetails:releaseDetailsFor(limit).filter(row=>included.has(row.week)),
  revision,historyCoverage:{coverageStart:'2027-01-06T10:00:00.000Z',unknownBefore:false},
  identities:restrictedExport?identities.filter(identity=>referenced.has(identity.id)):identities,
  pickIds:pickIds(limit).filter(row=>included.has(row.week)),
  events:includedEvents,visibleWeeks:visible,participants,
  editableWeeks:[],me:{id:'0',name:members[0]},members
 }
}

const full=base({})
const mid=base({limit:22,eventLimit:midyearRevision,revision:midyearWriteRevision})
const restrictedWeeks=[5,9,14,18]
const restricted=base({visible:restrictedWeeks,revision:writeRevision,restrictedExport:true})
const legacy=structuredClone(mid)
legacy.version=2
delete legacy.events
delete legacy.identities
delete legacy.pickIds
delete legacy.historyCoverage
delete legacy.revision

mkdirSync(here,{recursive:true})
for(const [name,value] of Object.entries({'full-year':full,midyear:mid,restricted,'legacy-v2':legacy})){
 writeFileSync(join(here,name+'.json'),JSON.stringify(value,null,2)+'\n')
}
console.log(`Wrote fictional recap fixtures: full-year (73 events, ${writeRevision} write revisions), midyear (43 events, ${midyearWriteRevision} write revisions), restricted (26 included events), legacy-v2.`)
