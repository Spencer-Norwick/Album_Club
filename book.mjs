import {spawn} from 'node:child_process'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December']
const monthShort = monthNames.map(name=>name.slice(0,3).toUpperCase())
const browserCandidates = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/opt/google/chrome/chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser'
].filter(Boolean)

const escapeHtml = value => String(value)
  .replaceAll('&','&amp;')
  .replaceAll('<','&lt;')
  .replaceAll('>','&gt;')
  .replaceAll('"','&quot;')
  .replaceAll("'",'&#39;')

function parseIsoDate(value) {
  if (typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [year,month,day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year,month-1,day))
  if (date.getUTCFullYear()!==year || date.getUTCMonth()!==month-1 || date.getUTCDate()!==day) return null
  return {iso:value,year,month,day,time:date.getTime()}
}

function addDays(iso, days) {
  const parsed = parseIsoDate(iso)
  if (!parsed) return null
  const date = new Date(parsed.time + days * 86400000)
  return parseIsoDate(date.toISOString().slice(0,10))
}

function longDate(date) {
  return monthNames[date.month-1]+' '+date.day+', '+date.year
}

function shortDate(date) {
  return monthShort[date.month-1]+' '+String(date.day).padStart(2,'0')
}

function timestampDate(value) {
  if (typeof value!=='string') return null
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return null
  return parseIsoDate(parsed.toISOString().slice(0,10))
}

function normalizeWeek(value, weeks) {
  let week
  if (typeof value==='number') week = value
  else if (typeof value==='string' && /^[+-]?\d+$/.test(value.trim())) week = Number(value.trim())
  else throw Error('Week must be an integer')
  if (!Number.isInteger(week)) throw Error('Week must be an integer')
  if (!Number.isInteger(weeks) || weeks<1 || weeks>52) throw Error('Invalid export weeks')
  if (week<1 || week>weeks) throw Error('Week must be between 1 and '+weeks)
  return week
}

function validArtwork(value) {
  if (typeof value!=='string' || value.length>2_000_000) return null
  const match = value.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/)
  if (!match) return null
  let bytes
  try { bytes = Buffer.from(match[2],'base64') } catch { return null }
  const valid = match[1]==='jpeg'
    ? bytes.length>=3 && bytes[0]===0xFF && bytes[1]===0xD8 && bytes[2]===0xFF
    : match[1]==='png'
      ? bytes.length>=8 && bytes.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A]))
      : bytes.length>=12 && bytes.subarray(0,4).toString('ascii')==='RIFF' && bytes.subarray(8,12).toString('ascii')==='WEBP'
  return valid ? value : null
}

const ringMarkup = (cx, cy, start, count, step, attributes) =>
  Array.from({length:count}, (_, index) =>
    `<circle cx="${cx}" cy="${cy}" r="${Number((start-index*step).toFixed(2))}" ${attributes}/>`
  ).join('')

const vinylGrooves = ringMarkup(120,120,110,21,3.9,'fill="none" stroke="#443047" stroke-width="1"')
const themeRings = ringMarkup(60,60,57,11,5.2,'fill="none" stroke="#29162a" stroke-width="1.85"')
const fallbackRings = ringMarkup(120,120,115,35,3.1,'fill="none" stroke="#513c4f" stroke-width="0.85"')

export function prepareSpread(snapshot, requestedWeek) {
  if (!snapshot || typeof snapshot!=='object' || Array.isArray(snapshot)) throw Error('Invalid export JSON')
  if (snapshot.version!==2) throw Error('Expected export version 2')
  if (!Array.isArray(snapshot.members) || !snapshot.members.length ||
      !snapshot.members.every(name=>typeof name==='string' && name.trim())) {
    throw Error('Invalid export members')
  }
  if (!Array.isArray(snapshot.picks)) throw Error('Invalid export picks')
  if (!Array.isArray(snapshot.reviews)) throw Error('Invalid export reviews')
  const week = normalizeWeek(requestedWeek, snapshot.weeks)
  const pick = snapshot.picks.find(item=>item?.week===week)
  if (!pick) throw Error('Week '+week+' has no pick in this export')
  if (typeof pick.title!=='string' || !pick.title.trim() || typeof pick.artist!=='string' || !pick.artist.trim()) {
    throw Error('Week '+week+' pick needs a title and artist')
  }

  const schedule = Array.isArray(snapshot.schedule)
    ? snapshot.schedule.find(entry=>entry?.week===week)
    : null
  let date = parseIsoDate(schedule?.date)
  if (!date && typeof snapshot.start==='string') date = addDays(snapshot.start,(week-1)*7)
  if (!date) throw Error('Export needs a weekly date in schedule or start')

  let selector = typeof schedule?.selector==='string' && schedule.selector.trim() ? schedule.selector.trim() : ''
  if (!selector && Array.isArray(snapshot.assignments)) {
    const assignment = snapshot.assignments.find(item=>item?.week===week)
    if (assignment && Number.isInteger(assignment.member)) selector = snapshot.members[assignment.member]?.trim() || ''
  }
  if (!selector) selector = snapshot.members[(week-1)%snapshot.members.length].trim()

  const month = date.iso.slice(0,7)
  const themeEntry = Array.isArray(snapshot.themes) ? snapshot.themes.find(item=>item?.month===month) : null
  const theme = typeof themeEntry?.theme==='string' ? themeEntry.theme.trim() : ''
  const note = typeof pick.note==='string' ? pick.note.trim() : ''
  const artwork = validArtwork(snapshot.artwork?.[String(week)] ?? snapshot.artwork?.[week])

  const reactions = snapshot.reviews
    .filter(review=>review?.week===week)
    .map(review=>{
      if (!Number.isInteger(review.member) || !snapshot.members[review.member] ||
          typeof review.reaction!=='string' || !review.reaction.trim()) {
        throw Error('Invalid reaction attribution for week '+week)
      }
      return {
        member: review.member,
        name: snapshot.members[review.member].trim(),
        reaction: review.reaction.trim(),
        track: typeof review.track==='string' ? review.track.trim() : '',
        date: timestampDate(review.updated)
      }
    })
    .sort((a,b)=>a.member-b.member)

  return {
    week,
    weekLabel: String(week).padStart(2,'0'),
    date,
    dateLabel: longDate(date),
    monthLabel: monthNames[date.month-1],
    year: date.year,
    title: pick.title.trim(),
    artist: pick.artist.trim(),
    selector,
    note,
    theme,
    artwork,
    reactions,
    campaign: typeof snapshot.name==='string' && snapshot.name.trim() ? snapshot.name.trim() : 'Album Club'
  }
}

function artworkMarkup(spread) {
  if (spread.artwork) {
    return '<div class="sleeve"><img src="'+spread.artwork+'" alt="'+escapeHtml(spread.title+' by '+spread.artist)+'"></div>'
  }
  return '<div class="sleeve artwork-fallback" role="img" aria-label="'+escapeHtml('Album Club placeholder artwork for '+spread.title)+'">'+
    '<span class="fallback-sun" aria-hidden="true"></span>'+
    '<svg class="fallback-rings" viewBox="0 0 240 240" aria-hidden="true">'+fallbackRings+'</svg>'+
    '<span class="fallback-orbit" aria-hidden="true"></span>'+
    '<span class="fallback-label"><span>Album</span><span>Club</span></span>'+
    '<small>No artwork in archive</small>'+
  '</div>'
}

function reactionsMarkup(reactions) {
  if (!reactions.length) {
    return '<p class="empty-reactions">No listener reactions were saved for this week.</p>'
  }
  return reactions.map((reaction,index)=>`
    <article class="reaction">
      <div class="reaction-who">
        <span class="reaction-index">${String(index+1).padStart(2,'0')}</span>
        <strong>${escapeHtml(reaction.name)}</strong>
        ${reaction.track ? `<p class="track" data-track><small>Favorite track</small><span>${escapeHtml(reaction.track)}</span></p>` : ''}
        ${reaction.date ? `<small class="reaction-date">${escapeHtml(shortDate(reaction.date))}</small>` : ''}
      </div>
      <p class="reaction-text" data-reaction-text>${escapeHtml(reaction.reaction)}</p>
    </article>`).join('')
}

const spreadStyles = String.raw`
:root{
  --paper:#f4f0e6;
  --ink:#29162a;
  --butter:#ffdf74;
  --tomato:#ff643d;
  --cream:#fffdf6;
  --muted:#665765;
  --display:Georgia,"Times New Roman",serif;
  --sans:"Helvetica Neue",Helvetica,Arial,sans-serif;
  --mono:"SFMono-Regular","SF Mono",ui-monospace,Menlo,Consolas,monospace;
}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#d8d2c5}
body{color:var(--ink);font-family:var(--sans);-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sheet{
  position:relative;width:297mm;height:210mm;overflow:hidden;background:var(--paper);color:var(--ink);
  padding:10.5mm 13mm 8.5mm;display:grid;grid-template-rows:auto minmax(0,1fr) auto;gap:4.8mm;
}
.sheet-ornaments{position:absolute;inset:0;z-index:0;width:100%;height:100%;pointer-events:none}
.masthead,.spread,.footer{position:relative;z-index:1}
.masthead{display:flex;align-items:flex-end;justify-content:space-between;gap:8mm;padding-bottom:3mm;border-bottom:.32mm solid var(--ink)}
.brand{display:flex;align-items:center;gap:3mm;min-width:0}
.disc-mark{display:block;width:8.2mm;height:8.2mm;flex:0 0 auto}
.brand-name{margin:0;font:bold italic 22pt/.9 var(--display);letter-spacing:-.035em;white-space:nowrap}
.masthead-note{font:600 7pt/1.35 var(--mono);letter-spacing:.13em;text-transform:uppercase;text-align:right;max-width:90mm}
.masthead-note span{display:block;color:var(--muted);letter-spacing:.10em}
.spread{min-height:0;display:grid;grid-template-columns:124mm minmax(0,1fr);gap:9.5mm;align-items:stretch}
.visual-column{min-width:0;min-height:0;display:flex;flex-direction:column;gap:3.2mm}
.art-stage{position:relative;width:124mm;height:128mm;flex:0 0 auto}
.vinyl{position:absolute;right:-1mm;top:11mm;width:108mm;height:108mm}
.sleeve-shadow{
  position:absolute;left:2.2mm;top:4.8mm;width:117mm;height:117mm;z-index:0;background:#dad4ce;
  transform:rotate(-2deg);transform-origin:50% 50%;
}
.sleeve{
  position:absolute;left:0;top:2mm;width:117mm;height:117mm;z-index:1;overflow:hidden;background:var(--butter);
  transform:rotate(-2deg);transform-origin:50% 50%;
  outline:.18mm solid rgba(41,22,42,.18);
}
.sleeve img{display:block;width:100%;height:100%;object-fit:cover}
.artwork-fallback{display:flex;align-items:center;justify-content:center;color:var(--ink);background:var(--butter)}
.fallback-sun{position:absolute;left:-17mm;top:-18mm;width:96mm;height:96mm;border-radius:50%;background:var(--tomato)}
.fallback-rings{position:absolute;right:-38mm;bottom:-38mm;width:118mm;height:118mm}
.fallback-orbit{position:absolute;left:35mm;top:27mm;width:61mm;height:61mm;border-radius:50%;border:.45mm solid rgba(41,22,42,.28);z-index:1}
.fallback-label{position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;justify-content:center;width:47mm;height:47mm;border-radius:50%;background:var(--cream);outline:.35mm solid #ddd4c5;font:bold 20pt/.86 var(--display);letter-spacing:-.055em;text-transform:uppercase}
.fallback-label span:last-child{margin-top:1.8mm}
.artwork-fallback small{position:absolute;z-index:2;left:5mm;bottom:4.5mm;font:700 6.2pt/1.2 var(--mono);letter-spacing:.1em;text-transform:uppercase}
.theme-card{
  position:relative;min-height:23mm;height:23mm;overflow:hidden;display:flex;align-items:center;
  padding:3.4mm 33mm 3.4mm 5mm;border-radius:4.2mm;background:var(--tomato);color:var(--ink);
}
.theme-rings{position:absolute;right:-8mm;top:50%;width:35mm;height:35mm;transform:translateY(-50%)}
.theme-copy{position:relative;z-index:1;min-width:0}
.theme-copy small{display:block;font:700 6.8pt/1.2 var(--mono);letter-spacing:.10em;text-transform:uppercase;margin-bottom:1.2mm}
.theme-name{margin:0;font:bold italic var(--theme-size,22pt)/.98 var(--display);letter-spacing:-.035em;overflow-wrap:anywhere}
.editorial{
  --fit:1;min-width:0;min-height:0;height:100%;overflow:hidden;display:flex;flex-direction:column;
}
.issue-line{
  display:flex;align-items:flex-end;justify-content:space-between;gap:5mm;padding-bottom:2.4mm;
  border-bottom:.28mm solid var(--ink);font-family:var(--mono);
}
.issue-left{display:flex;align-items:baseline;gap:2.4mm;min-width:0}
.week-lockup{font:700 9.2pt/1 var(--mono);letter-spacing:.11em;text-transform:uppercase;white-space:nowrap}
.issue-slash{font:500 7.4pt/1 var(--mono);color:var(--muted)}
.issue-date{font:600 7.8pt/1.15 var(--mono);letter-spacing:.05em;text-transform:uppercase;white-space:nowrap}
.selector{min-width:0;max-width:48%;text-align:right;font-size:7pt;line-height:1.25;letter-spacing:.085em;text-transform:uppercase;color:var(--muted)}
.selector strong{display:block;margin-top:.7mm;color:var(--ink);font:700 9.2pt/1.15 var(--sans);letter-spacing:.015em;text-transform:none;overflow-wrap:anywhere}
.title-block{padding-top:4mm;min-width:0}
.title{
  margin:0;font:bold calc(57pt * var(--fit))/.91 var(--display);letter-spacing:-.058em;
  text-wrap:balance;overflow-wrap:anywhere;hyphens:auto;
}
.artist{margin:2mm 0 0;font:500 calc(18pt * var(--fit))/1.15 var(--sans);letter-spacing:-.025em;overflow-wrap:anywhere}
.note-block{
  position:relative;margin-top:4.2mm;padding:3.1mm 4.2mm 3.1mm 5mm;background:var(--cream);
  border-left:1mm solid var(--tomato);outline:.16mm solid #e4dccd;min-width:0;
}
.note-block small{display:block;margin-bottom:1.2mm;font:700 6.8pt/1.2 var(--mono);letter-spacing:.11em;text-transform:uppercase;color:var(--muted)}
.selection-note{margin:0;font:italic calc(12pt * var(--fit))/1.37 var(--display);white-space:pre-wrap;overflow-wrap:anywhere}
.selection-note.empty{color:var(--muted);font-style:normal}
.reactions-section{margin-top:4.2mm;min-width:0;min-height:0}
.reactions-heading{display:flex;align-items:center;justify-content:space-between;gap:4mm;margin:0;padding-bottom:1.8mm;border-bottom:.28mm solid var(--ink)}
.reactions-heading small{font:700 7.1pt/1.2 var(--mono);letter-spacing:.12em;text-transform:uppercase}
.reactions-count{font:600 6.9pt/1.2 var(--mono);letter-spacing:.075em;text-transform:uppercase;color:var(--muted)}
.reaction{
  display:grid;grid-template-columns:31mm minmax(0,1fr);gap:4.2mm;padding:calc(2.3mm * var(--fit)) 0;
  border-bottom:.22mm solid rgba(41,22,42,.22);min-width:0;
}
.reaction:last-child{border-bottom:0}
.reaction-who{min-width:0;padding-top:.25mm}
.reaction-index{display:block;margin-bottom:1mm;font:600 6.5pt/1 var(--mono);letter-spacing:.11em;color:var(--muted)}
.reaction-who strong{display:block;font:700 calc(9.4pt * var(--fit))/1.18 var(--sans);letter-spacing:-.005em;overflow-wrap:anywhere}
.track{margin:1.35mm 0 0;min-width:0}
.track small{display:block;font:700 6.2pt/1.15 var(--mono);letter-spacing:.09em;text-transform:uppercase;color:var(--muted);margin-bottom:.45mm}
.track span{display:block;font:600 calc(8.1pt * var(--fit))/1.25 var(--sans);overflow-wrap:anywhere}
.reaction-date{display:block;margin-top:1.25mm;font:600 6.2pt/1.15 var(--mono);letter-spacing:.085em;color:var(--muted)}
.reaction-text{margin:0;font:calc(11.6pt * var(--fit))/1.37 var(--display);overflow-wrap:anywhere;hyphens:auto}
.empty-reactions{margin:4mm 0 0;font:italic 11pt/1.4 var(--display);color:var(--muted)}
.footer{display:flex;align-items:center;justify-content:space-between;gap:6mm;padding-top:2.3mm;border-top:.22mm solid rgba(41,22,42,.5);font:600 6.2pt/1.2 var(--mono);letter-spacing:.105em;text-transform:uppercase;color:var(--muted)}
.footer strong{color:var(--ink)}
@page{size:297mm 210mm;margin:0}
@media print{html,body{background:var(--paper)}.sheet{break-after:avoid;page-break-after:avoid}}
`

const fitScript = String.raw`
(async()=>{
  try{
    if (document.fonts?.ready) await document.fonts.ready
    await Promise.all([...document.images].map(image=>image.complete ? Promise.resolve() : new Promise(resolve=>{
      image.addEventListener('load',resolve,{once:true})
      image.addEventListener('error',resolve,{once:true})
    })))
    const editorial=document.querySelector('.editorial')
    const fits=()=>editorial.scrollHeight<=editorial.clientHeight+1
    if(!fits()){
      let low=.52,high=1
      for(let i=0;i<13;i++){
        const mid=(low+high)/2
        editorial.style.setProperty('--fit',String(mid))
        if(fits())low=mid;else high=mid
      }
      editorial.style.setProperty('--fit',String(low))
    }
    const theme=document.querySelector('.theme-card')
    let size=22
    while(theme && theme.scrollHeight>theme.clientHeight+1 && size>11){
      size-=.5
      theme.style.setProperty('--theme-size',size+'pt')
    }
    window.__bookReady=true
  }catch(error){
    window.__bookError=error?.message||String(error)
    window.__bookReady=true
  }
})()
`

export function renderSpreadHtml(snapshot, requestedWeek) {
  const spread = prepareSpread(snapshot,requestedWeek)
  const themeLabel = spread.monthLabel+' monthly theme'
  const noteMarkup = spread.note
    ? `<p class="selection-note">${escapeHtml(spread.note)}</p>`
    : '<p class="selection-note empty">No selection note was saved for this week.</p>'
  const reactionCount = spread.reactions.length
  const reactionLabel = reactionCount===1 ? '1 response' : reactionCount+' responses'
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(spread.title)} · Week ${spread.weekLabel} · Album Club</title>
<style>${spreadStyles}</style>
</head>
<body>
<main class="sheet">
  <svg class="sheet-ornaments" viewBox="0 0 297 210" aria-hidden="true">
    <circle cx="0" cy="0" r="20" fill="#f7eccd"/>
    <circle cx="297" cy="210" r="17" fill="#f5e2d5"/>
    <circle cx="297" cy="210" r="24.2" fill="none" stroke="#e9e4dc" stroke-width=".25"/>
  </svg>
  <header class="masthead">
    <div class="brand">
      <svg class="disc-mark" viewBox="0 0 32 32" aria-hidden="true">
        <circle cx="16" cy="16" r="15" fill="#29162a"/>
        <circle cx="16" cy="16" r="12.9" fill="none" stroke="#5a4057" stroke-width=".9"/>
        <circle cx="16" cy="16" r="11.2" fill="none" stroke="#5a4057" stroke-width=".7"/>
        <circle cx="16" cy="16" r="7.9" fill="#ff643d" stroke="#29162a" stroke-width=".9"/>
        <circle cx="16" cy="16" r="2.2" fill="#ffdf74"/>
      </svg>
      <h1 class="brand-name">Album Club</h1>
    </div>
    <div class="masthead-note">Private listening journal<span>${spread.year} annual archive · Week ${spread.weekLabel}</span></div>
  </header>
  <section class="spread">
    <div class="visual-column">
      <div class="art-stage">
        <svg class="vinyl" viewBox="0 0 240 240" aria-hidden="true">
          <circle cx="120" cy="120" r="118" fill="#1c0e20"/>
          ${vinylGrooves}
          <path d="M35 78 A100 100 0 0 1 166 25" fill="none" stroke="#38253a" stroke-width="8" stroke-linecap="round"/>
          <circle cx="120" cy="120" r="51" fill="#ff643d" stroke="#ffdf74" stroke-width="2.3"/>
          <circle cx="120" cy="120" r="40" fill="none" stroke="#e94f2c" stroke-width="7"/>
          <circle cx="120" cy="120" r="6" fill="#ffdf74"/>
        </svg>
        <div class="sleeve-shadow" aria-hidden="true"></div>
        ${artworkMarkup(spread)}
      </div>
      <aside class="theme-card">
        <svg class="theme-rings" viewBox="0 0 120 120" aria-hidden="true">${themeRings}</svg>
        <div class="theme-copy">
          <small>${escapeHtml(themeLabel)}</small>
          <p class="theme-name">${escapeHtml(spread.theme || 'No theme set')}</p>
        </div>
      </aside>
    </div>
    <section class="editorial">
      <div class="issue-line">
        <div class="issue-left">
          <span class="week-lockup">Week ${spread.weekLabel}</span>
          <span class="issue-slash" aria-hidden="true">/</span>
          <time class="issue-date" datetime="${spread.date.iso}">${escapeHtml(spread.dateLabel)}</time>
        </div>
        <div class="selector">Selected by<strong>${escapeHtml(spread.selector)}</strong></div>
      </div>
      <div class="title-block">
        <h2 class="title">${escapeHtml(spread.title)}</h2>
        <p class="artist">${escapeHtml(spread.artist)}</p>
      </div>
      <div class="note-block">
        <small>Selector's note</small>
        ${noteMarkup}
      </div>
      <div class="reactions-section">
        <div class="reactions-heading"><small>Listener reactions</small><span class="reactions-count">${escapeHtml(reactionLabel)}</span></div>
        ${reactionsMarkup(spread.reactions)}
      </div>
    </section>
  </section>
  <footer class="footer">
    <span><strong>${escapeHtml(spread.campaign)}</strong></span>
    <span>Week ${spread.weekLabel} · ${escapeHtml(spread.title)}</span>
  </footer>
</main>
<script>${fitScript}</script>
</body>
</html>`
}

function chromeBinary() {
  return browserCandidates.find(path=>existsSync(path)) || null
}

async function chromeSession(chromePath, profile) {
  const chrome = spawn(chromePath,[
    '--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--no-first-run',
    '--no-default-browser-check','--disable-background-networking','--disable-gpu','--disable-extensions',
    ...(process.platform==='linux'?['--no-sandbox','--disable-dev-shm-usage']:[]),'about:blank'
  ],{stdio:['ignore','ignore','pipe']})
  let spawnError
  chrome.on('error',error=>{spawnError=error})
  let stderr=''
  chrome.stderr.on('data',chunk=>{stderr+=chunk})
  let ws
  const terminate=async()=>{
    try{ws?.close()}catch{}
    if(chrome.exitCode===null){
      await new Promise(resolve=>{
        const timer=setTimeout(()=>{chrome.kill('SIGKILL');resolve()},3000)
        timer.unref()
        chrome.once('exit',()=>{clearTimeout(timer);resolve()})
        chrome.kill()
      })
    }
  }
  try{
    let devtools
    for(let i=0;i<240&&!devtools;i++){
      if(spawnError) throw Error('Could not start Chrome: '+spawnError.message)
      if(chrome.exitCode!==null) throw Error('Chrome exited before rendering: '+stderr.trim())
      devtools=stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1]
      if(!devtools) await new Promise(resolve=>setTimeout(resolve,75))
    }
    if(!devtools) throw Error('Chrome did not start for PDF rendering')
    ws = new WebSocket(devtools)
    await new Promise((resolve,reject)=>{
      ws.addEventListener('open',resolve,{once:true})
      ws.addEventListener('error',()=>reject(Error('Chrome DevTools connection failed')),{once:true})
    })
    let sequence=0
    const pending=new Map()
    ws.addEventListener('message',event=>{
      const message=JSON.parse(event.data)
      if(!message.id || !pending.has(message.id)) return
      const {resolve,reject}=pending.get(message.id)
      pending.delete(message.id)
      message.error ? reject(Error(message.error.message||JSON.stringify(message.error))) : resolve(message.result)
    })
    const sendRaw=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
      const id=++sequence
      pending.set(id,{resolve,reject})
      ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}))
    })
    const {targetId}=await sendRaw('Target.createTarget',{url:'about:blank'})
    const {sessionId}=await sendRaw('Target.attachToTarget',{targetId,flatten:true})
    const send=(method,params={})=>sendRaw(method,params,sessionId)
    const evaluate=async expression=>{
      const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})
      if(result.exceptionDetails) throw Error(result.exceptionDetails.text||'Page evaluation failed')
      return result.result.value
    }
    return {send,evaluate,close:terminate}
  }catch(error){
    await terminate()
    throw error
  }
}

export async function writeSpreadPdf(snapshot, requestedWeek, outputPath) {
  const chromePath = chromeBinary()
  if (!chromePath) throw Error('Chrome not found; set CHROME_PATH to render PDFs')
  if (typeof outputPath!=='string' || !outputPath.trim()) throw Error('PDF output path is required')
  const html = renderSpreadHtml(snapshot,requestedWeek)
  const work = mkdtempSync(join(tmpdir(),'album-book-render-'))
  const profile = join(work,'chrome')
  const htmlPath = join(work,'spread.html')
  let session
  try{
    mkdirSync(profile,{recursive:true})
    writeFileSync(htmlPath,html)
    session = await chromeSession(chromePath,profile)
    await session.send('Page.enable')
    await session.send('Page.navigate',{url:pathToFileURL(htmlPath).href})
    let ready=false
    for(let i=0;i<200;i++){
      const state = await session.evaluate('({ready:window.__bookReady===true,error:window.__bookError||""})')
      if(state.error) throw Error('Could not lay out spread: '+state.error)
      if(state.ready){ready=true;break}
      await new Promise(resolve=>setTimeout(resolve,50))
    }
    if(!ready) throw Error('Spread layout timed out')
    const printed = await session.send('Page.printToPDF',{
      landscape:false,
      displayHeaderFooter:false,
      printBackground:true,
      preferCSSPageSize:true,
      scale:1,
      paperWidth:297/25.4,
      paperHeight:210/25.4,
      marginTop:0,
      marginBottom:0,
      marginLeft:0,
      marginRight:0
    })
    mkdirSync(dirname(resolve(outputPath)),{recursive:true})
    writeFileSync(outputPath,Buffer.from(printed.data,'base64'))
  } finally {
    try{await session?.close()}catch{}
    try{rmSync(work,{recursive:true,force:true,maxRetries:3,retryDelay:100})}catch{}
  }
}

function readExport(path) {
  let text
  try{text=readFileSync(path,'utf8')}
  catch{throw Error('Could not read export file: '+path)}
  try{return JSON.parse(text)}
  catch(error){throw Error('Invalid export JSON: '+error.message)}
}

async function main() {
  const [input, weekArg, output] = process.argv.slice(2)
  if(!input || !weekArg || !output) throw Error('Usage: node book.mjs <export.json> <week> <output.pdf>')
  if(resolve(input)===resolve(output)) throw Error('Output must not overwrite the export')
  const snapshot = readExport(input)
  const spread = prepareSpread(snapshot,weekArg)
  await writeSpreadPdf(snapshot,weekArg,output)
  console.log('Rendered week '+spread.weekLabel+': '+spread.title+' by '+spread.artist+' to '+output)
}

if (import.meta.main) {
  main().catch(error=>{
    console.error(error.message)
    process.exit(1)
  })
}
