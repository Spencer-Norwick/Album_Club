(function(root,factory){
  'use strict'
  const api=factory(root)
  if(typeof module==='object'&&module.exports)module.exports=api
  else root.AlbumTrackMarks=api
})(typeof globalThis!=='undefined'?globalThis:this,root=>{
  'use strict'

  const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
  const TRACK_KEY=/^(?:recording:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|fallback:[1-9]\d{0,5}:[1-9]\d{0,5}:[0-9a-f]{16})(?:~[1-9]\d{0,2})?$/

  function normalized(value){
    return String(value??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()
  }

  function hash32(text,seed){
    let hash=seed>>>0
    for(let index=0;index<text.length;index++){
      hash^=text.charCodeAt(index)
      hash=Math.imul(hash,0x01000193)>>>0
    }
    return hash
  }

  function fallbackSignature(track,index){
    const disc=Number.isInteger(track?.discNumber)&&track.discNumber>0?track.discNumber:1
    const position=Number.isInteger(track?.position)&&track.position>0?track.position:index+1
    const identity=normalized(track?.number)+'\u0000'+normalized(track?.title)
    const first=hash32(identity,0x811c9dc5).toString(16).padStart(8,'0')
    const second=hash32(identity,0x9e3779b9).toString(16).padStart(8,'0')
    return `fallback:${disc}:${position}:${first}${second}`
  }

  function rawTrackKey(track,index){
    const recordingId=normalized(track?.recordingId)
    return UUID.test(recordingId)?'recording:'+recordingId:fallbackSignature(track,index)
  }

  function stableTrackKeys(tracks=[]){
    return (Array.isArray(tracks)?tracks:[]).map((track,index)=>rawTrackKey(track,index))
  }

  const validTrackKey=value=>typeof value==='string'&&value.length<=80&&TRACK_KEY.test(value)

  function trackLabel(track,tracks=[]){
    const multiDisc=new Set((Array.isArray(tracks)?tracks:[]).map(item=>item?.discNumber||1)).size>1
    const number=String(track?.number||track?.position||'').trim()
    return (multiDisc?'Disc '+(track?.discNumber||1)+' · ':'')+
      (number?number+'. ':'')+String(track?.title||'').trim()
  }

  function memberName(members,member){
    const name=Array.isArray(members)?members[member]:''
    return String(name??'').trim()||'Member '+(Number(member)+1)
  }

  function memberInitials(members,member){
    const words=normalized(memberName(members,member)).split(' ').filter(Boolean)
    let letters=''
    if(words.length>=2){
      letters=Array.from(words[0])[0]+Array.from(words.at(-1))[0]
    }else if(words[0]){
      letters=Array.from(words[0]).slice(0,2).join('')
    }
    return (letters||'M'+(Number(member)+1)).toLocaleUpperCase('en-US')
  }

  const memberHue=member=>Math.round((38+Math.max(0,Number(member)||0)*137.508)%360)

  function marksFor(club,week,{editable=false}={}){
    const pickId=(Array.isArray(club?.pickIds)?club.pickIds:[]).find(row=>row?.week===week)?.id??null
    return {
      week:Number(week),
      pickId,
      editable:Boolean(editable),
      viewer:Number.isInteger(club?.me)?club.me:null,
      members:Array.isArray(club?.members)?[...club.members]:[],
      likes:(Array.isArray(club?.trackLikes)?club.trackLikes:[])
        .filter(row=>row?.week===week&&(!pickId||!row.pickId||row.pickId===pickId))
        .map(row=>({...row})),
      reactions:(Array.isArray(club?.reviews)?club.reviews:[])
        .filter(row=>row?.week===week)
        .map(row=>({...row}))
    }
  }

  function requestId(){
    return root.crypto?.randomUUID?.()??'track-mark-'+Date.now()+'-'+Math.random()
  }

  function errorMessage(error){
    if(error?.status===409)return error.message||'Album changed. Refresh and try again.'
    if(error?.status===403)return 'You don’t have permission to change track marks.'
    if(!error?.status&&error instanceof TypeError)return 'Could not reach the club. Your track marks were not changed. Try again.'
    return error?.message||'That track mark was not saved. Try again.'
  }

  function installTrackMarks(scope,{club,getClub,submitLike,submitFavorite,chooseFavorite,onChange}={}){
    if(!scope?.querySelectorAll||typeof submitLike!=='function'||typeof submitFavorite!=='function')return
    const currentClub=()=>typeof getClub==='function'?getClub():club
    for(const rootNode of scope.querySelectorAll('.release-extras[data-release-week]')){
      if(rootNode.dataset.trackMarksReady==='true')continue
      rootNode.dataset.trackMarksReady='true'
      rootNode.dataset.trackMarksBusy='false'
      rootNode.addEventListener('click',async event=>{
        const button=event.target?.closest?.('[data-track-mark]')
        if(!button||!rootNode.contains(button)||rootNode.dataset.trackMarksEditable!=='true')return
        if(rootNode.dataset.trackMarksBusy==='true')return
        const activeClub=currentClub()
        const week=Number(rootNode.dataset.releaseWeek)
        const viewer=activeClub?.me
        if(!activeClub||!Number.isInteger(week)||!Number.isInteger(viewer))return
        const trackId=button.dataset.trackId
        const label=button.dataset.trackLabel||'track'
        const action=button.dataset.trackMark
        if(!['like','favorite'].includes(action))return
        const status=rootNode.querySelector('[data-track-mark-status]')
        const reaction=(activeClub.reviews??[]).find(row=>row.week===week&&row.member===viewer)
        if(action==='favorite'&&!reaction){
          chooseFavorite?.({week,trackId,trackLabel:label})
          return
        }
        rootNode.dataset.trackMarksBusy='true'
        rootNode.setAttribute('aria-busy','true')
        for(const control of rootNode.querySelectorAll('[data-track-mark]'))control.disabled=true
        if(status){
          status.textContent='Saving…'
          status.dataset.state='saving'
        }
        const revision=Number.isInteger(activeClub.revision)?activeClub.revision:undefined
        const pickId=button.dataset.pickId
          ||(Array.isArray(activeClub.pickIds)?activeClub.pickIds:[]).find(row=>row?.week===week)?.id
          ||undefined
        try{
          let result,message
          if(action==='like'){
            const likes=activeClub.trackLikes??=[]
            const existing=likes.findIndex(row=>row.week===week&&row.member===viewer&&row.trackId===trackId
              &&(!pickId||!row.pickId||row.pickId===pickId))
            const liked=existing<0
            result=await submitLike({week,pickId,trackId,liked,requestId:requestId(),revision})
            activeClub.trackLikes=likes
            if(liked){
              if(existing<0)likes.push({
                week,pickId:result?.pickId??pickId,trackId,label:button.dataset.trackLabel||result?.label||'',
                member:viewer,updated:result?.updated??''
              })
              message='Liked '+label+'.'
            }else{
              if(existing>=0)likes.splice(existing,1)
              message='Removed your like from '+label+'.'
            }
          }else{
            const track=String(reaction.track??'')===label?'':label
            result=await submitFavorite({week,reaction:reaction.reaction,track,requestId:requestId(),revision})
            reaction.track=track
            if(result?.updated)reaction.updated=result.updated
            message=track?'Favorite track saved: '+label+'.':'Favorite track removed.'
          }
          if(Number.isInteger(result?.revision))activeClub.revision=result.revision
          try{
            onChange?.({type:action,week,viewer,track:action==='favorite'?reaction.track:undefined})
          }catch{}
          const details=(activeClub.releaseDetails??[]).find(item=>item.week===week)
          const content=rootNode.querySelector('[data-track-marks-content]')
          const render=rootNode.ownerDocument?.defaultView?.AlbumRelease?.trackMarksContentMarkup
          if(content&&details&&typeof render==='function'){
            const scrollTop=content.querySelector('.tracklist-scroll')?.scrollTop??0
            content.innerHTML=render(details.tracks,{marks:marksFor(activeClub,week,{editable:true})})
            const scroll=content.querySelector('.tracklist-scroll')
            if(scroll)scroll.scrollTop=scrollTop
          }
          rootNode.dataset.trackMarksBusy='false'
          rootNode.setAttribute('aria-busy','false')
          if(status){
            status.textContent=message
            status.dataset.state='saved'
          }
          const focused=Array.from(rootNode.querySelectorAll('[data-track-mark]'))
            .find(control=>control.dataset.trackMark===action&&control.dataset.trackId===trackId)
          const nextFocus=focused||rootNode.querySelector('[data-track-mark]')
          nextFocus?.focus?.({preventScroll:true})
        }catch(error){
          rootNode.dataset.trackMarksBusy='false'
          rootNode.setAttribute('aria-busy','false')
          for(const control of rootNode.querySelectorAll('[data-track-mark]'))control.disabled=false
          if(status){
            status.textContent=errorMessage(error)
            status.dataset.state='error'
          }
          button.focus?.({preventScroll:true})
        }
      })
    }
  }

  return Object.freeze({
    stableTrackKeys,
    validTrackKey,
    memberName,
    memberInitials,
    memberHue,
    trackLabel,
    marksFor,
    installTrackMarks
  })
})
