import {arrangeScene} from './gestures.mjs'
import {current, date, selector, themeFor, requestedClubId, chooseClub, visibleWeek, adjacentVisibleWeek, weekNavigationMarkup, weeksFor, historyClickNote, newRequestId, reportHistoryClick} from './data.mjs'

const $ = selectorText => document.querySelector(selectorText)
const historyUi = globalThis.AlbumHistory || {}
const {albumSearchMarkup, installAlbumSearch} = globalThis.AlbumSearch || {}
const releaseUi = globalThis.AlbumRelease || {}
const imageUi = globalThis.AlbumImageInput || {}
const draftsUi = globalThis.AlbumDrafts || {}
const app = $('#app')
const dialog = $('#form-card')
const form = $('#card-form')
const announcer = $('#announcer')

const esc = value => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')

const num = week => String(week).padStart(2, '0')

const state = {
  key: localStorage.getItem('clubKey') || '',
  screen: 'landing',
  entry: 'locked',
  entryMessage: '',
  entrySpeaker: '',
  entryStatus: '',
  listing: null,
  club: null,
  campaignId: null,
  week: null,
  notice: '',
  coverUrl: null,
  previousCoverUrl: null
}

let formSubmit = null
let returnFocus = null
let dialogueTimer = null
let previousCoverRequest = 0

function motionReduced() {
  return window.prototypeRuntime?.isReduced?.()
    ?? (document.documentElement.dataset.motion === 'reduced'
      || window.matchMedia('(prefers-reduced-motion: reduce)').matches)
}

function motionControlMarkup(extraClass = '') {
  const checked = motionReduced() ? ' checked' : ''
  return `
    <label class="motion-setting${extraClass ? ' ' + extraClass : ''}" data-motion-setting>
      <input id="motion-toggle" class="motion-input" type="checkbox" data-motion-toggle aria-label="Reduce motion"${checked}>
      <span class="motion-track" aria-hidden="true"><span class="motion-thumb"></span></span>
      <span class="motion-label">Reduce motion</span>
      <span class="motion-label-short" aria-hidden="true">Motion</span>
    </label>`
}

function clearSceneFallback() {
  delete app.dataset.artFallback
  delete app.dataset.norenMissing
  delete app.dataset.stageMissing
  delete app.dataset.bartenderMissing
  delete app.dataset.catMissing
  delete app.dataset.sleeveMissing
  delete app.dataset.sleeveClearMissing
}

function announce(message) {
  announcer.textContent = ''
  window.setTimeout(() => { announcer.textContent = message }, 20)
}

function currentWeek(club) {
  return visibleWeek(club, current(new Date(), club))
}

function previousVisibleWeek(club, week) {
  if (!Number.isInteger(week)) return null
  return adjacentVisibleWeek(club, week, -1)
}

async function request(path, {method = 'GET', body, key = state.key, campaign = state.campaignId ?? 1, requestId, revision} = {}) {
  const headers = {Authorization: 'Bearer ' + key, 'X-Campaign': String(campaign)}
  if (requestId) headers['X-Request-Id'] = requestId
  if (Number.isInteger(revision)) headers['If-Match'] = String(revision)
  let payload
  if (body instanceof Blob || body instanceof ArrayBuffer) {
    payload = body
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }
  const response = await fetch('/api/' + path, {method, headers, body: payload})
  if (response.status === 401) draftsUi.clearAll?.()
  if (!response.ok) {
    let message = 'The bar could not answer. Try again.'
    try {
      const data = await response.json()
      if (data?.error) message = data.error
    } catch {}
    const error = new Error(message)
    error.status = response.status
    throw error
  }
  const type = response.headers.get('content-type') || ''
  return type.includes('application/json') ? response.json() : response
}

function chooseCampaign(listing) {
  return chooseClub(listing?.campaigns, requestedClubId(location.href))
}

async function adoptSession(listing, key) {
  const chosen = chooseCampaign(listing)
  if (!chosen) {
    const error = new Error('This key is valid, but it isn’t on a club list yet.')
    error.code = 'empty'
    throw error
  }
  const club = await request('club', {key, campaign: chosen.id})
  const requestedWeek = Number(new URL(location.href).searchParams.get('week'))
  const week = requestedClubId(location.href) === chosen.id && weeksFor(club).includes(requestedWeek)
    ? requestedWeek
    : currentWeek(club)
  if (week == null) {
    state.week = null
    const error = new Error('This club has no weeks visible to this key yet.')
    error.code = 'empty'
    throw error
  }
  state.listing = listing
  state.key = key
  state.campaignId = chosen.id
  state.club = club
  state.week = week
}

function syncSessionLocation() {
  if (!state.campaignId || !Number.isSafeInteger(state.week) || !globalThis.history?.replaceState) return
  const url = new URL(location.href)
  url.searchParams.set('club', String(state.campaignId))
  url.searchParams.set('week', String(state.week))
  history.replaceState(null, '', url.pathname + url.search)
}

function revokeCover() {
  if (state.coverUrl) {
    URL.revokeObjectURL(state.coverUrl)
    state.coverUrl = null
  }
}

function revokePreviousCover() {
  previousCoverRequest += 1
  if (state.previousCoverUrl) {
    URL.revokeObjectURL(state.previousCoverUrl)
    state.previousCoverUrl = null
  }
}

// Short local paths keep the rain at the scale of the painted highlights.
// Vary the phase, speed and brightness, with a pause between each glint.
function rainStreak(kind, x, y, travel, duration, length, alpha) {
  const delay = -Math.random() * duration
  return '<i class="' + kind + '-drop" style="--x:' + x.toFixed(2) + '%;--y:' + y +
    '%;--fall:' + travel + 'cqh;--dur:' + duration.toFixed(2) + 's;--delay:' + delay.toFixed(2) +
    's;--len:' + length.toFixed(2) + 'cqw;--alpha:' + alpha.toFixed(2) + '"></i>'
}

function rainMarkup() {
  let drops = ''
  for (const [count, left, width, top, travel] of [
    [14, 38, 55, -2, 14], [20, 81, 13, 13, 58], [22, 2, 96, 69, 33]
  ]) {
    for (let i = 0; i < count; i++) {
      const x = left + width * (i + Math.random()) / count
      const depth = Math.random()
      drops += rainStreak('rain', x, top, travel, travel / 29 + Math.random() * .6,
        .6 + depth * 1.1, .18 + depth * .24)
    }
  }
  const rings = [[22, 77], [32, 84], [44, 74], [56, 81], [68, 86], [78, 77], [90, 75]]
    .map(([x, y]) => '<span class="puddle-ring" style="--x:' + x + '%;--y:' + y + '%"></span>').join('')
  return drops + rings
}

function windowRainMarkup() {
  let drops = ''
  for (let i = 0; i < 24; i++) {
    const x = (i % 2 ? 14.6 : 2) + Math.random() * 10
    drops += rainStreak('window', x, 16, 31, 2.7 + Math.random() * 2,
      .65 + Math.random() * 1.05, .19 + Math.random() * .23)
  }
  return drops
}

function norenMarkup() {
  return `
    <div id="noren-cloth" class="noren-rig" aria-hidden="true">
      <img class="noren-piece noren-left" src="/noren-left.png" alt="" draggable="false">
      <img class="noren-piece noren-center" src="/noren-center.png" alt="" draggable="false">
      <img class="noren-piece noren-right" src="/noren-right.png" alt="" draggable="false">
      <img class="noren-tabs" src="/noren-tabs.png" alt="" draggable="false">
    </div>`
}

function exteriorArtMarkup() {
  return `
    <div class="art-view">
      <img id="scene-art" class="scene-art" src="/prototype-exterior-base.png" alt="Rainy night outside the timber front door of Album Club, with a warm lantern, wet street reflections and an oxblood noren with a record-groove crest." draggable="false">
      <div class="landing-shade" aria-hidden="true"></div>
      <img class="lamp-fx exterior-lamp-fx" src="/prototype-exterior-base.png" alt="" aria-hidden="true" draggable="false">
      <div class="scene-fx rain-fx" aria-hidden="true" data-rain-count="56">${rainMarkup()}</div>
      ${norenMarkup()}
    </div>`
}

function landingSceneMarkup() {
  return `
    <div class="ambient" aria-hidden="true"></div>
    <main class="layout">
      <div class="art-frame">
        ${exteriorArtMarkup()}
      </div>
      <section class="overlay-column" id="dialogue-layer" aria-label="Album Club entry"></section>
      ${motionControlMarkup('landing-motion')}
      <h1 class="visually-hidden">Album Club · members-only listening bar</h1>
    </main>`
}

function dialogueMarkup() {
  let speaker = ''
  let text = ''
  let body = ''
  let extraClass = ''

  if (state.entry === 'checking') {
    speaker = 'Album Club'
    text = 'Unlocking the door…'
  } else if (state.entry === 'question') {
    speaker = 'Bartender'
    text = 'Good evening. Members only, I’m afraid. Do you have a key?'
    extraClass = ' dialogue-question'
    body = `
      <div class="dialogue-options" role="group" aria-label="Answer the bartender">
        <button type="button" class="dialogue-choice" id="has-key" style="--i:0"><span aria-hidden="true">▸</span> Yes, I have a key</button>
        <button type="button" class="dialogue-choice" id="no-key" style="--i:1"><span aria-hidden="true">▸</span> No</button>
      </div>`
  } else if (state.entry === 'key') {
    speaker = 'Bartender'
    text = 'Then let’s see it. Type or paste your key.'
    extraClass = ' dialogue-key'
    body = `
      <form id="key-form" class="dialogue-form" novalidate>
        <label class="visually-hidden" for="key-input">Private member key</label>
        <div class="dialogue-field-row">
          <span class="dialogue-prompt" aria-hidden="true">›</span>
          <input id="key-input" class="dialogue-input" name="key" type="password" required autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="Private member key">
        </div>
        <div class="dialogue-options dialogue-key-options" role="group" aria-label="Key actions">
          <button type="submit" class="dialogue-choice dialogue-primary" id="enter-bar" style="--i:1">Enter the bar</button>
          <button type="button" class="dialogue-choice" id="paste-key" style="--i:2">Paste key</button>
          <button type="button" class="dialogue-choice dialogue-quiet" id="back-to-door" style="--i:3">Back</button>
        </div>
        <p id="key-status" class="dialogue-status" role="status" aria-live="polite">${esc(state.entryStatus)}</p>
      </form>`
  } else if (state.entryMessage) {
    speaker = state.entrySpeaker
    text = state.entryMessage
    body = `
      <div class="dialogue-options" role="group" aria-label="Door">
        <button type="button" class="dialogue-choice" id="knock" style="--i:0"><span aria-hidden="true">▸</span> Enter</button>
      </div>`
  } else {
    body = `<button type="button" class="dialogue-enter" id="knock"><span class="dialogue-caret" aria-hidden="true">▶</span><span>Enter</span></button>`
  }

  return `
    <section class="dialogue-box${extraClass}${state.entry === 'locked' && !state.entryMessage ? ' dialogue-start' : ''}" id="dialogue-box" aria-label="At the door">
      ${speaker ? `<p class="dialogue-speaker">${esc(speaker)}</p>` : ''}
      ${text ? `<p class="dialogue-text">${esc(text)}</p>` : ''}
      ${body}
    </section>`
}

function renderLanding() {
  revokeCover()
  revokePreviousCover()
  delete app.dataset.viewedWeek
  const keepScene = app.dataset.screen === 'landing'
    && document.querySelector('#dialogue-layer')
    && document.querySelector('#noren-cloth')
    && document.querySelector('.scene-fx')
  app.dataset.screen = 'landing'
  app.dataset.scene = 'exterior'
  document.title = 'Album Club · The listening bar'
  if (!keepScene) {
    clearSceneFallback()
    app.innerHTML = landingSceneMarkup()
  }
  const layer = $('#dialogue-layer')
  if (dialogueTimer) window.clearTimeout(dialogueTimer)
  dialogueTimer = null
  layer.innerHTML = dialogueMarkup()
  bindDialogue()
}

function swapDialogue(focusSelector) {
  const layer = $('#dialogue-layer')
  if (!layer) return
  const current = layer.querySelector('.dialogue-box')
  const swap = () => {
    dialogueTimer = null
    if (state.screen !== 'landing' || !layer.isConnected) return
    layer.innerHTML = dialogueMarkup()
    bindDialogue()
    if (focusSelector) focusSoon(focusSelector)
  }
  if (dialogueTimer) window.clearTimeout(dialogueTimer)
  if (current && !motionReduced()) {
    current.classList.add('dialogue-leaving')
    dialogueTimer = window.setTimeout(swap, 170)
  } else {
    swap()
  }
}

function bindDialogue() {
  if (state.entry === 'checking') return
  if (state.entry === 'locked') {
    $('#knock').onclick = () => {
      state.entry = 'question'
      state.entryMessage = ''
      state.entrySpeaker = ''
      state.entryStatus = ''
      swapDialogue('#has-key')
      announce('The bartender looks up and asks if you have a key.')
    }
    return
  }
  if (state.entry === 'question') {
    $('#has-key').onclick = () => {
      state.entry = 'key'
      state.entryStatus = ''
      swapDialogue('#key-input')
    }
    $('#no-key').onclick = () => {
      state.entry = 'locked'
      state.entryMessage = 'No key, no entry tonight. Come back when you have one.'
      state.entrySpeaker = 'Bartender'
      state.entryStatus = ''
      swapDialogue('#knock')
      announce(state.entryMessage)
    }
    return
  }
  if (state.entry === 'key') {
    $('#back-to-door').onclick = () => {
      state.entry = 'question'
      state.entryStatus = ''
      swapDialogue('#has-key')
    }
    $('#paste-key').onclick = pasteKey
    $('#key-form').onsubmit = event => {
      event.preventDefault()
      signIn($('#key-input').value)
    }
  }
}

function focusSoon(selectorText) {
  window.requestAnimationFrame(() => $(selectorText)?.focus({preventScroll: true}))
}

async function pasteKey() {
  const input = $('#key-input')
  const status = $('#key-status')
  try {
    if (!navigator.clipboard?.readText) throw new Error('Clipboard unavailable')
    const text = await navigator.clipboard.readText()
    if (typeof text !== 'string' || !text.trim()) {
      input.focus()
      status.textContent = 'Clipboard is empty. Paste into the field instead.'
      return
    }
    input.value = text.trim()
    input.focus()
    status.textContent = 'Key pasted.'
  } catch {
    input.focus()
    status.textContent = 'Paste unavailable — type or paste your key into the field.'
  }
}

async function signIn(rawKey) {
  const key = rawKey.trim()
  const status = $('#key-status')
  const submit = $('#enter-bar')
  if (!key) {
    status.textContent = 'Enter your member key.'
    $('#key-input').focus()
    return
  }
  submit.disabled = true
  status.textContent = 'Checking the door…'
  try {
    const listing = await request('campaigns', {key})
    await adoptSession(listing, key)
    localStorage.setItem('clubKey', key)
    closeForm()
    state.screen = 'bar'
    state.entry = 'locked'
    state.entryMessage = ''
    state.entrySpeaker = ''
    state.entryStatus = ''
    state.notice = ''
    render()
    announce('Welcome back, ' + state.club.members[state.club.me] + '. What can I do for you?')
    focusSoon('#album-title')
  } catch (error) {
    submit.disabled = false
    if (error.status === 401 || error.status === 403) {
      status.textContent = 'That key doesn’t fit. Check it and try again.'
      $('#key-input').focus()
      $('#key-input').select()
    } else if (error.code === 'empty') {
      status.textContent = error.message
    } else {
      status.textContent = 'The bar could not answer. Try again in a moment.'
    }
  }
}

function coverWeekIds(club) {
  return new Set(club?.covers || [])
}

function safeSavedPreviewId(club, week) {
  const releaseId = club?.releaseDetails?.find(item => item.week === week)?.releaseId || ''
  return /^deezer:\d{1,15}$/i.test(releaseId) ? releaseId : ''
}

async function safeSavedPreviewArtwork(club, week) {
  const releaseId = safeSavedPreviewId(club, week)
  if (!releaseId) return null
  const response = await fetch('/api/album-art/' + encodeURIComponent(releaseId), {
    headers: {Authorization: 'Bearer ' + state.key, 'X-Campaign': String(club.id)}
  })
  return response.ok ? response.blob() : null
}

function notesMarkup(club, reviews, emptyText) {
  return reviews.length
    ? `<ul class="notes-list">${reviews.map(reaction => `
        <li class="note-item">
          <div class="note-meta"><strong>${esc(club.members[reaction.member] || 'Club member')}</strong>${reaction.member === club.me ? ' · You' : ''}</div>
          <p class="note-text">${esc(reaction.reaction)}</p>
          ${reaction.track ? `<p class="note-track">Favorite track · ${esc(reaction.track)}</p>` : ''}
        </li>`).join('')}</ul>`
    : `<p>${esc(emptyText)}</p>`
}

function renderBar() {
  const club = state.club
  const week = state.week
  const owner = selector(club, week)
  const pick = club.picks.find(entry => entry.week === week)
  const releaseDetails = club.releaseDetails?.find(item => item.week === week)
  const reviews = club.reviews.filter(entry => entry.week === week)
  const mine = reviews.find(entry => entry.member === club.me)
  const admin = club.me === 0
  const editable = Boolean(club.editableWeeks?.includes(week))
  const canManage = editable && (admin || club.me === owner)
  const canReact = Boolean(pick && editable)
  const canEditAlbum = canManage && !reviews.length
  const canChangeCover = canManage && Boolean(pick) && reviews.length > 0
  const theme = themeFor(club, week)
  const viewer = club.members[club.me] || 'member'
  const selectorName = club.members[owner] || 'a club member'
  const earlierWeek = previousVisibleWeek(club, week)
  const earlierPick = earlierWeek == null ? null : club.picks.find(entry => entry.week === earlierWeek) ?? null
  let earlier = null
  if (earlierPick) {
    const earlierOwner = selector(club, earlierPick.week)
    const earlierIso = date(earlierPick.week, club)
    const earlierStamp = new Date(earlierIso + 'T00:00:00Z').toLocaleDateString('en-US', {
      month: 'short', day: 'numeric', timeZone: 'UTC'
    })
    const earlierReviews = club.reviews.filter(entry => entry.week === earlierPick.week)
    const earlierTheme = themeFor(club, earlierPick.week)
    earlier = {
      pick: earlierPick,
      iso: earlierIso,
      stamp: earlierStamp,
      selectorName: club.members[earlierOwner] || 'a club member',
      theme: earlierTheme,
      reviews: earlierReviews,
      notes: notesMarkup(club, earlierReviews, 'No notes from that week yet.'),
      releaseDetails: club.releaseDetails?.find(item => item.week === earlierPick.week)
    }
  }

  app.dataset.screen = 'bar'
  app.dataset.scene = 'interior'
  app.dataset.viewedWeek = String(week)
  document.title = 'Album Club · At the bar'

  const campaigns = state.listing?.campaigns || []
  const clubControl = campaigns.length > 1
    ? `<label class="club-picker"><span>Choose a club</span><select id="club-select" aria-label="Choose a club">${campaigns.map(campaign =>
        `<option value="${campaign.id}" ${campaign.id === club.id ? 'selected' : ''}>${esc(campaign.name)}</option>`).join('')}</select></label>`
    : ''

  const noteCount = `${reviews.length} ${reviews.length === 1 ? 'note' : 'notes'}`
  const notesBody = notesMarkup(club, reviews, 'No reactions yet.')

  const note = pick?.note ? `<p class="album-note">${esc(pick.note)}</p>` : ''
  const selectorNote = pick?.note && (pick.note.length > 100 || pick.note.includes('\n'))
    ? `<details><summary>Selector’s note</summary>${note}</details>`
    : note
  const weekNavigation = weekNavigationMarkup(club, week)
  const previousTrigger = earlier
    ? `<button id="previous-pick" type="button" aria-haspopup="dialog" aria-controls="previous-record" aria-label="View previous pick from week ${num(earlier.pick.week)}: ${esc(earlier.pick.title)}">Previous pick</button>`
    : ''
  const themeLine = `<p class="theme"><span>Theme</span> ${esc(theme || 'Free choice')}</p>`
  const record = pick
    ? `<div class="record">
         <img id="album-cover" src="/club.jpg" alt="Club artwork for this record">
         <h1 id="album-title" tabindex="-1" class="${pick.title.length > 45 ? 'long-title' : ''}">${esc(pick.title)}</h1>
         <p class="artist">${esc(pick.artist)}</p>
         <p class="selector-line">Selected by <strong>${esc(selectorName)}</strong></p>
         ${themeLine}
       </div>
       ${selectorNote}
       ${pick.link || canReact ? `<div class="record-actions">
         ${pick.link ? `<a id="listen" data-history-link="album" data-history-week="${week}" href="${esc(pick.link)}" target="_blank" rel="noreferrer">Listen ↗</a>` : ''}
         ${canReact ? `<button id="${mine ? 'edit-review' : 'write-review'}">${mine ? 'Edit reaction' : 'Write a reaction'}</button>` : ''}
       </div>` : ''}
       <div class="record-links">
         <button id="club-notes" aria-haspopup="dialog">Club notes <span class="note-count">${noteCount}</span> <span aria-hidden="true">▸</span></button>
         ${previousTrigger}
         ${canEditAlbum ? '<button id="edit-album">Edit album</button>' : ''}
         ${canChangeCover ? '<button id="change-cover">Change cover</button>' : ''}
       </div>
       ${pick.link ? `<p class="history-click-note">${historyClickNote}</p>` : ''}
       <span class="history-click-status" data-history-click-status role="status" aria-live="polite"></span>
       ${releaseUi.releaseExtrasMarkup ? releaseUi.releaseExtrasMarkup(releaseDetails, {canAddLinks: canReact}) : ''}
       ${historyUi.albumHistoryMarkup ? historyUi.albumHistoryMarkup({week,hasPick:true,context:'bar'}) : ''}`
    : `<h1 id="album-title" tabindex="-1">No record on the turntable yet</h1>
       ${themeLine}
       <p class="waiting">${canManage && owner === club.me
         ? 'It’s your turn to choose. Add a record for the club.'
         : `${esc(selectorName)} picks this week. ${canManage ? 'You can add the record as club owner.' : 'Come back here to listen and read the club’s notes once the record is up.'}`}</p>
       ${canManage ? '<div class="record-actions"><button id="add-album">Add album</button></div>' : ''}
       ${previousTrigger ? `<div class="record-links">${previousTrigger}</div>` : ''}`
  const earlierNote = earlier?.pick.note ? `<p class="album-note">${esc(earlier.pick.note)}</p>` : ''
  const earlierSelectorNote = earlier?.pick.note && (earlier.pick.note.length > 100 || earlier.pick.note.includes('\n'))
    ? `<details class="previous-selector-note"><summary>Selector’s note</summary>${earlierNote}</details>`
    : earlierNote
  const earlierCount = earlier
    ? `${earlier.reviews.length} ${earlier.reviews.length === 1 ? 'note' : 'notes'}`
    : ''
  const previousDialog = earlier
    ? `<dialog id="previous-record" class="bar-frame previous-pick-dialog" data-week="${earlier.pick.week}" aria-labelledby="previous-title" aria-describedby="previous-week">
        <div class="bar-heading previous-heading">
          <h2 id="previous-title">Previous pick</h2>
          <button id="back-to-current" type="button" autofocus aria-label="Back to this week’s record">‹ Back to this week</button>
        </div>
        <p class="previous-week" id="previous-week">Week ${num(earlier.pick.week)} · <time datetime="${earlier.iso}">${esc(earlier.stamp)}, ${earlier.iso.slice(0, 4)}</time></p>
        <div class="previous-record">
          <img id="previous-cover" src="/club.jpg" alt="Club artwork for the previous pick">
          <h3 id="previous-album-title" class="previous-album-title${earlier.pick.title.length > 45 ? ' long-title' : ''}">${esc(earlier.pick.title)}</h3>
          <p class="artist">${esc(earlier.pick.artist)}</p>
          <p class="selector-line">Selected by <strong>${esc(earlier.selectorName)}</strong></p>
          <p class="theme"><span>Theme</span> ${esc(earlier.theme || 'Free choice')}</p>
        </div>
        ${earlierSelectorNote}
        ${earlier.pick.link ? `<div class="record-actions previous-actions">
          <a id="previous-listen" data-history-link="album" data-history-week="${earlier.pick.week}" href="${esc(earlier.pick.link)}" target="_blank" rel="noreferrer" aria-label="Listen to ${esc(earlier.pick.title)} ↗">Listen ↗</a>
        </div>` : ''}
        ${earlier.pick.link ? `<p class="history-click-note">${historyClickNote}</p>
          <span class="history-click-status" data-history-click-status role="status" aria-live="polite"></span>` : ''}
        <div class="record-links">
          <a id="previous-simple" data-switch data-week="${earlier.pick.week}" href="/?view=simple&amp;club=${club.id}&amp;week=${earlier.pick.week}">Open Week ${num(earlier.pick.week)} in Simple ↗</a>
        </div>
        ${releaseUi.releaseExtrasMarkup ? releaseUi.releaseExtrasMarkup(earlier.releaseDetails) : ''}
        ${historyUi.albumHistoryMarkup ? historyUi.albumHistoryMarkup({week:earlier.pick.week,hasPick:true,context:'bar-previous'}) : ''}
        <section class="previous-notes" aria-labelledby="previous-notes-title">
          <h3 id="previous-notes-title" class="previous-notes-title">Club notes <span class="note-count">${earlierCount}</span></h3>
          ${earlier.notes}
        </section>
      </dialog>`
    : ''

  revokeCover()
  revokePreviousCover()
  clearSceneFallback()
  app.innerHTML = `
    <main class="bar">
      <div class="art-view">
        <div class="room">
          <img id="scene-art" src="/prototype-interior.png" alt="Inside Album Club: a warm wooden listening bar with a bartender polishing a glass, a turntable, record shelves, paper lanterns and rain at the left window.">
          <img id="sleeve-clear" class="sleeve-clear" src="/bar-sleeve-clear.png" alt="" aria-hidden="true" draggable="false">
          <img id="bar-empty-stage" class="bar-empty-stage" src="/bar-stage-empty.png" alt="" aria-hidden="true" draggable="false">
          <div class="window-rain motion-layer" aria-hidden="true" data-window-rain-count="24">${windowRainMarkup()}</div>
          <img class="lamp-fx interior-lamp-fx motion-layer" src="/prototype-interior.png" alt="" aria-hidden="true" draggable="false">
          <div class="bartender-stage" aria-hidden="true">
            <div class="bartender-sprite"></div>
          </div>
          <div class="counter-shadow" aria-hidden="true"></div>
          <img id="album-sleeve" class="album-sleeve" src="/bar-album-sleeve.png" alt="" aria-hidden="true" draggable="false">
          <div class="cat-stage" aria-hidden="true">
            <div class="cat-sprite"></div>
          </div>
          <img class="sprite-probe" id="bartender-sheet-probe" src="/bar-bartender-sheet.png" alt="" aria-hidden="true">
          <img class="sprite-probe" id="cat-sheet-probe" src="/bar-cat-sheet.png" alt="" aria-hidden="true">
        </div>
      </div>
      <header class="bar-toolbar">
        <div>
          <strong class="brand-mark">Album Club</strong>
          ${state.notice
            ? `<p class="notice" role="status">${esc(state.notice)}</p>`
            : `<p class="greeting">Welcome back, ${esc(viewer)}.${pick ? '' : ' What can I do for you?'}</p>`}
        </div>
        <div class="bar-toolbar-tools">
          ${motionControlMarkup()}
          <button id="bar-menu" aria-haspopup="dialog">Menu <span aria-hidden="true">▾</span></button>
        </div>
      </header>
      <article class="bar-frame" data-week="${week}" aria-labelledby="album-title">
        ${weekNavigation}
        ${record}
      </article>
      ${previousDialog}
      <dialog id="notes" class="bar-frame" aria-labelledby="notes-title">
        <div class="bar-heading">
          <h2 id="notes-title">Club notes</h2>
          <button id="back-to-bar" autofocus>‹ Back to bar</button>
        </div>
        ${notesBody}
      </dialog>
      <dialog id="account" class="bar-frame" aria-labelledby="account-title">
        <div class="bar-heading">
          <h2 id="account-title">Bar menu</h2>
          <button id="close-menu" autofocus>‹ Back to bar</button>
        </div>
        <p>Signed in as <strong>${esc(viewer)}</strong></p>
        <p>Club · <strong>${esc(club.name)}</strong></p>
        ${clubControl}
        <div class="record-links">
          <a id="full-controls" data-switch href="/?view=simple&amp;club=${club.id}&amp;week=${week}">Switch view · Simple (Full controls ↗)</a>
          ${club.tools?.includes('wrapped') ? '<a id="wrapped-demo" href="/wrapped">Wrapped Demo ↗</a>' : ''}
          <button id="exit">Sign out</button>
        </div>
      </dialog>
    </main>`

  function bindPanel(trigger, panel, back) {
    trigger.onclick = () => {
      trigger.focus({preventScroll: true})
      panel.showModal()
      panel.scrollTop = 0
    }
    back.onclick = () => panel.close()
  }
  bindPanel($('#bar-menu'), $('#account'), $('#close-menu'))
  if (pick) bindPanel($('#club-notes'), $('#notes'), $('#back-to-bar'))
  if (earlier) {
    const previousTriggerButton = $('#previous-pick')
    const previousDialogNode = $('#previous-record')
    previousTriggerButton.onclick = () => {
      previousTriggerButton.focus({preventScroll: true})
      revokePreviousCover()
      previousDialogNode.showModal()
      previousDialogNode.scrollTop = 0
      hydratePreviousCover(club, earlier.pick.week)
    }
    $('#back-to-current').onclick = () => previousDialogNode.close()
    previousDialogNode.addEventListener('close', () => {
      if (previousDialogNode.open || state.club !== club || !previousDialogNode.isConnected) return
      revokePreviousCover()
      const image = $('#previous-cover')
      if (image) {
        image.src = '/club.jpg'
        image.alt = 'Club artwork for the previous pick'
      }
      if (state.screen === 'bar' && previousTriggerButton.isConnected) {
        previousTriggerButton.focus({preventScroll: true})
      }
    })
  }

  hydrateCover()

  $('#exit').onclick = () => {
    closeForm()
    draftsUi.clearAll?.()
    localStorage.removeItem('clubKey')
    revokeCover()
    state.key = ''
    state.listing = null
    state.club = null
    state.campaignId = null
    state.week = null
    state.notice = ''
    state.screen = 'landing'
    state.entry = 'locked'
    state.entryMessage = 'You step back outside. The rain keeps falling.'
    state.entrySpeaker = 'Outside'
    state.entryStatus = ''
    render()
    focusSoon('#knock')
    announce('You step back outside into the rain.')
  }
  if ($('#club-select')) $('#club-select').onchange = event => changeClub(Number(event.target.value))
  if ($('#week-previous')) $('#week-previous').onclick = () => moveWeek(-1)
  if ($('#week-next')) $('#week-next').onclick = () => moveWeek(1)
  if ($('#write-review')) $('#write-review').onclick = () => openReviewForm()
  if ($('#edit-review')) $('#edit-review').onclick = () => openReviewForm(mine)
  if ($('#add-album')) $('#add-album').onclick = () => openAlbumForm()
  if ($('#edit-album')) $('#edit-album').onclick = () => openAlbumForm(pick)
  if ($('#change-cover')) $('#change-cover').onclick = () => openCoverForm()
  for (const button of document.querySelectorAll('[data-add-streaming-link]')) {
    button.onclick = () => openStreamingLinkForm(button.dataset.addStreamingLink)
  }
  for (const link of app.querySelectorAll('[data-history-link]')) {
    link.addEventListener('click', () => {
      const status = link.closest('dialog')?.querySelector('[data-history-click-status]') || document.querySelector('[data-history-click-status]')
      const announceClick = message => {
        if (status) status.textContent = message
        announce(message)
      }
      reportHistoryClick({
        week: Number(link.dataset.historyWeek || week),
        target: link.dataset.historyLink,
        key: state.key,
        campaign: club.id
      }, {
        onRecorded: () => announceClick('Listening link click added to shared History.'),
        onIncomplete: () => announceClick('Listening link opened, but this click was not added to History. Activity coverage is incomplete.')
      })
    })
  }
  historyUi.installAlbumHistory?.(app,{fetchPage:({week:historyWeek,before,limit})=>{
   const params=new URLSearchParams({week:String(historyWeek),limit:String(limit)})
   if(before)params.set('before',String(before))
   return request('history?'+params)
  }})
}

async function hydrateCover() {
  const club = state.club
  const week = state.week
  const image = $('#album-cover')
  if (!club || !image) return
  try {
    let blob = null
    if (coverWeekIds(club).has(week)) {
      const response = await fetch('/api/cover/' + week, {
        headers: {Authorization: 'Bearer ' + state.key, 'X-Campaign': String(club.id)}
      })
      if (!response.ok) return
      blob = await response.blob()
    } else {
      blob = await safeSavedPreviewArtwork(club, week)
      if (!blob) return
    }
    if (state.screen !== 'bar' || state.club !== club || state.week !== week || !image.isConnected) return
    state.coverUrl = URL.createObjectURL(blob)
    image.src = state.coverUrl
    image.alt = 'Album cover'
  } catch {}
}

async function hydratePreviousCover(club, week) {
  const image = $('#previous-cover')
  const previousDialogNode = $('#previous-record')
  if (!club || !image || !previousDialogNode) return
  const requestId = previousCoverRequest
  try {
    let blob = null
    if (coverWeekIds(club).has(week)) {
      const response = await fetch('/api/cover/' + week, {
        headers: {Authorization: 'Bearer ' + state.key, 'X-Campaign': String(club.id)}
      })
      if (!response.ok) return
      blob = await response.blob()
    } else {
      blob = await safeSavedPreviewArtwork(club, week)
      if (!blob) return
    }
    if (requestId !== previousCoverRequest || state.screen !== 'bar' || state.club !== club
      || state.campaignId !== club.id || !image.isConnected || !previousDialogNode.open) return
    state.previousCoverUrl = URL.createObjectURL(blob)
    image.src = state.previousCoverUrl
    image.alt = 'Album cover for the previous pick'
  } catch {}
}

async function changeClub(id) {
  if (id === state.campaignId) return
  const account = $('#account')
  try {
    const club = await request('club', {campaign: id})
    const week = currentWeek(club)
    if (!account.isConnected) return
    if (week == null) throw new Error('That club has no weeks visible to this key yet.')
    state.campaignId = id
    state.club = club
    state.week = week
    state.notice = ''
    history.replaceState(null, '', '?club=' + id)
    announce('Now at ' + club.name + '.')
  } catch (error) {
    if (!account.isConnected) return
    state.notice = error.status === 401 ? 'Your key no longer opens the door.' : 'Could not switch clubs. ' + error.message
    announce(state.notice)
  }
  render()
  focusSoon('#bar-menu')
}

async function refreshClub(message) {
  const club = await request('club', {campaign: state.campaignId})
  const week = weeksFor(club).includes(state.week) ? state.week : currentWeek(club)
  if (week == null) throw new Error('This club has no weeks visible to this key yet.')
  state.club = club
  state.week = week
  state.notice = message
  syncSessionLocation()
  render()
  announce(message)
}

function moveWeek(direction) {
  if (!state.club || !Number.isInteger(state.week)) return
  const openDialog = dialog.open ? dialog : app.querySelector('dialog[open]')
  if (openDialog || formSubmitting) {
    announce('Close the open dialog before changing weeks.')
    return
  }
  const target = adjacentVisibleWeek(state.club, state.week, direction)
  if (target == null) return
  state.week = target
  state.notice = ''
  syncSessionLocation()
  render()
  const button = direction < 0 ? $('#week-previous') : $('#week-next')
  const focusTarget = button && !button.disabled ? button : $('#album-title')
  focusSoon(focusTarget?.id ? '#' + focusTarget.id : '#album-title')
  const pick = state.club.picks.find(entry => entry.week === target)
  announce('Week ' + num(target) + (pick ? ', ' + pick.title + '.' : ', no album yet.'))
}

function render() {
  $('#switch-simple').hidden = state.screen === 'bar'
  if (state.screen === 'bar' && state.club) renderBar()
  else renderLanding()
  arrangeScene(app.querySelector('main'))
  window.prototypeRuntime?.sync()
  window.prototypeRuntime?.scanArt()
}

let formSubmitting = false
let formAfterSuccess = null
let formLabel = 'Save'
let formSaved = false
let formImageInput = null
let activeDraftProvider = null
const draftFields = kind => kind === 'album'
  ? ['title', 'artist', 'link', 'note', 'manualSpotify', 'manualAppleMusic']
  : ['reaction', 'track']
function draftValues(kind, source = {}) {
  return Object.fromEntries(draftFields(kind).map(field => [field, String(source[field] ?? '')]))
}
function draftChanged(kind, start, current) {
  return draftFields(kind).some(field => String(start[field] ?? '') !== String(current[field] ?? ''))
}
function draftWarning(kind, changed, omitted) {
  const missing = []
  if (omitted.includes('image')) missing.push('attached cover image')
  if (omitted.includes('edition')) missing.push('selected MusicBrainz edition')
  if (!missing.length) return ''
  const what = missing.join(' and ')
  return kind === 'album'
    ? 'Switch views? ' + (changed ? 'Your typed album details will be saved, but the ' : 'The ') + what +
      ' won’t transfer. ' +
      (omitted.includes('image') ? 'Reattach the image' : 'Choose the edition again') +
      (omitted.includes('edition') && omitted.includes('image') ? ' and choose the edition again' : '') +
      ' after switching. Choose Cancel to stay.'
    : 'Switch views? The ' + what + ' won’t transfer. ' +
      (omitted.includes('image') ? 'Reattach the image' : 'Choose the edition again') +
      (omitted.includes('edition') && omitted.includes('image') ? ' and choose the edition again' : '') +
      ' after switching. Choose Cancel to stay.'
}
function draftScope() {
  if (!Number.isSafeInteger(state.campaignId) || !Number.isSafeInteger(state.club?.me) || !Number.isInteger(state.week)) return null
  return {campaign: state.campaignId, user: state.club.me, week: state.week}
}
function registerDraft(provider) {
  activeDraftProvider = provider
  draftsUi.register?.(provider)
}

function closeForm() {
  if (dialog.open) dialog.close()
}

function formFailureMessage(error) {
  if (error?.status === 401) return 'Your key no longer opens the door. Exit and sign in again.'
  if (error?.status === 403) return 'You don’t have permission for that.'
  if (!error?.status && error instanceof TypeError) return 'The bar could not answer. Your entries are still here. Try again.'
  return error?.message || 'Something went wrong. Try again.'
}

function openForm({title, eyebrow, submitLabel, fields, onSubmit, afterSuccess, initialFocus}) {
  formImageInput?.destroy?.()
  formImageInput = null
  $('#form-title').textContent = title
  $('#form-eyebrow').textContent = eyebrow
  $('#form-fields').innerHTML = fields
  const imageRoot = $('#form-fields [data-album-image-input]')
  if (imageRoot && imageUi.enhance) formImageInput = imageUi.enhance(imageRoot, {dialog})
  $('#form-error').textContent = ''
  $('#form-submit').textContent = submitLabel
  $('#form-submit').disabled = false
  $('#form-cancel').disabled = false
  formLabel = submitLabel
  formSubmitting = false
  formAfterSuccess = afterSuccess || null
  formSaved = false
  form.setAttribute('aria-busy', 'false')
  formSubmit = onSubmit
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  dialog.showModal()
  const first = initialFocus
    ? dialog.querySelector(initialFocus)
    : dialog.querySelector('input:not([type="file"]), textarea, select, input[type="file"]')
  first?.focus()
}

form.onsubmit = async event => {
  event.preventDefault()
  if (!formSubmit || formSubmitting) return
  const values = Object.fromEntries(new FormData(form))
  const submit = $('#form-submit')
  const cancel = $('#form-cancel')
  const errorLine = $('#form-error')
  formSubmitting = true
  submit.disabled = true
  cancel.disabled = true
  submit.textContent = 'Saving…'
  form.setAttribute('aria-busy', 'true')
  errorLine.textContent = ''
  let shouldClose = false
  try {
    shouldClose = (await formSubmit(values)) !== false
  } catch (error) {
    if (dialog.open) errorLine.textContent = formFailureMessage(error)
  } finally {
    formSubmitting = false
    form.setAttribute('aria-busy', 'false')
    submit.disabled = false
    cancel.disabled = false
    submit.textContent = formLabel
  }
  if (shouldClose) {
    if (activeDraftProvider) draftsUi.clear?.(activeDraftProvider.scope, activeDraftProvider.kind)
    formSaved = true
    if (dialog.open) dialog.close()
  }
}

$('#form-cancel').onclick = () => {
  if (formSubmitting) return
  if (activeDraftProvider) {
    draftsUi.clear?.(activeDraftProvider.scope, activeDraftProvider.kind)
    draftsUi.unregister?.(activeDraftProvider)
    activeDraftProvider = null
  }
  dialog.close()
}
dialog.addEventListener('cancel', event => {
  if (formSubmitting) event.preventDefault()
})
dialog.addEventListener('close', () => {
  // A queued close may belong to the previous use of this shared dialog.
  if (dialog.open) return
  const successTarget = formAfterSuccess ? $(formAfterSuccess) : null
  $('#form-fields').replaceChildren()
  $('#form-error').textContent = ''
  const provider = activeDraftProvider
  if (!formSaved && provider) draftsUi.clear?.(provider.scope, provider.kind)
  draftsUi.unregister?.(provider)
  activeDraftProvider = null
  formImageInput?.destroy?.()
  formImageInput = null
  formSubmit = null
  formSubmitting = false
  formAfterSuccess = null
  const target = formSaved && successTarget?.isConnected
    ? successTarget
    : returnFocus?.isConnected
      ? returnFocus
      : successTarget?.isConnected
        ? successTarget
        : $('#edit-review') || $('#write-review') || $('#change-cover') || $('#edit-album') || $('#album-title')
  formSaved = false
  returnFocus = null
  // The queued close can arrive after the listener has already moved on.
  const restore = () => {
    const active = document.activeElement
    if (!dialog.open && target?.isConnected && (active === document.body || dialog.contains(active))) {
      target.focus({preventScroll: true})
    }
  }
  restore()
  requestAnimationFrame(restore)
  setTimeout(restore, 0)
})

function checkLength(value, max, label) {
  if (value.length > max) throw new Error(label + ' can be up to ' + max + ' characters.')
}

function validLink(value) {
  if (!value) return ''
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:') throw new Error('Protocol')
    return value
  } catch {
    throw new Error('Listening link must be a full https:// address.')
  }
}

async function fitImage(file) {
  if (!file?.size) return null
  if (file.size > 20000000) throw new Error('Choose a photo under 20 MB.')
  let image
  try {
    image = await createImageBitmap(file)
  } catch {
    throw new Error('Could not read that image. Choose another JPEG, PNG or WebP file.')
  }
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 800
  const context = canvas.getContext('2d')
  const side = Math.min(image.width, image.height)
  context.fillStyle = '#fff'
  context.fillRect(0, 0, 800, 800)
  context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 800, 800)
  image.close()
  for (const quality of [.91, .82, .72, .6, .48]) {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (blob && blob.size <= 409600) return blob
  }
  throw new Error('Try a smaller image.')
}

function openAlbumForm(pick, draft = null) {
  const editing = Boolean(pick)
  let lookup = null
  const details = state.club.releaseDetails?.find(item => item.week === state.week)
  const requestId = newRequestId()
  const coverRequestId = newRequestId()
  const revision = state.club.revision
  const seed = draft?.values || {}
  const savedSpotify = details?.streaming?.spotify?.source === 'manual' ? details.streaming.spotify.url || '' : ''
  const savedAppleMusic = details?.streaming?.appleMusic?.source === 'manual' ? details.streaming.appleMusic.url || '' : ''
  const baselineValues = draftValues('album', {
    ...pick,
    manualSpotify: savedSpotify,
    manualAppleMusic: savedAppleMusic
  })
  const initial = {
    title: seed.title ?? pick?.title ?? '',
    artist: seed.artist ?? pick?.artist ?? '',
    link: seed.link ?? pick?.link ?? '',
    note: seed.note ?? pick?.note ?? '',
    manualSpotify: seed.manualSpotify ?? savedSpotify,
    manualAppleMusic: seed.manualAppleMusic ?? savedAppleMusic
  }
  const coverField = imageUi.imageInputMarkup
    ? imageUi.imageInputMarkup({
        id: 'album-art-field',
        name: 'art',
        label: 'Cover artwork',
        hint: 'Optional · square center crop, saved at 800 px under 400 KiB'
      })
    : `<label for="album-art-field">Cover artwork <span class="field-hint">Optional · square center crop, saved at 800 px under 400 KiB</span>
        <input id="album-art-field" name="art" type="file" accept="image/*">
      </label>`
  openForm({
    eyebrow: 'Week ' + num(state.week) + ' · ' + date(state.week, state.club),
    title: editing ? 'Edit album' : 'Put a record on',
    submitLabel: editing ? 'Save album' : 'Add album',
    afterSuccess: '#edit-album',
    initialFocus: '#album-title-field',
    fields: albumSearchMarkup({title: initial.title, artist: initial.artist}) + `
      <label for="album-link-field">Listening link <span class="field-hint">Optional · must be an https:// address</span>
        <input id="album-link-field" name="link" type="url" maxlength="1000" value="${esc(initial.link)}" placeholder="https://…">
      </label>
      <label for="album-note-field">Why this one? <span class="field-hint">Optional</span>
        <textarea id="album-note-field" name="note" maxlength="2000" placeholder="A line to set the scene.">${esc(initial.note)}</textarea>
      </label>
      ${releaseUi.manualLinksMarkup ? releaseUi.manualLinksMarkup(details) : ''}
      ${coverField}`,
    async onSubmit(values) {
      const title = String(values.title || '').trim()
      const artist = String(values.artist || '').trim()
      const link = String(values.link || '').trim()
      const note = String(values.note || '').trim()
      if (!title || !artist) throw new Error('Album and artist are required.')
      checkLength(title, 180, 'Album')
      checkLength(artist, 180, 'Artist')
      checkLength(note, 2000, 'Note')
      const href = validLink(link)
      const manualFile = formImageInput ? await formImageInput.getFile() : values.art
      const image = await fitImage(manualFile)
      const response = await request('pick', {method: 'POST', body: {
        week: state.week, title, artist, link: href, note,
        releaseId: lookup?.releaseId?.() ?? '',
        manualSpotify: String(values.manualSpotify || '').trim(),
        manualAppleMusic: String(values.manualAppleMusic || '').trim(),
        requestId, revision
      }, campaign: state.campaignId})
      let cover = image
      let artworkUnavailable = false
      if (!cover && !manualFile && lookup?.selected()) {
        try {
          const original = await lookup?.artworkBlob()
          if (original) cover = await fitImage(original)
          else if (lookup?.selected()) artworkUnavailable = true
        } catch {
          artworkUnavailable = true
        }
      }
      if (cover) {
        const savedClub = await request('club', {campaign: state.campaignId})
        await request('cover/' + state.week, {
          method: 'PUT', body: cover, campaign: state.campaignId,
          requestId: coverRequestId, revision: savedClub.revision
        })
      }
      const metadataUnavailable = response?.metadataStatus === 'unavailable'
      await refreshClub(cover
        ? 'Album and cover saved.'
        : metadataUnavailable
          ? 'Album saved. MusicBrainz tracklist and streaming links were unavailable; edit the album to retry or type a favorite track.'
          : artworkUnavailable
            ? (editing ? 'Album updated. Automatic artwork was unavailable.' : 'Album added. Automatic artwork was unavailable — you can upload a cover later.')
            : editing ? 'Album updated.' : 'Album added.')
      return true
    }
  })
  if (draft) {
    for (const field of ['manualSpotify', 'manualAppleMusic']) {
      const input = $('#form-fields [name="' + field + '"]')
      if (input) input.value = initial[field] || ''
    }
    $('#form-fields').insertAdjacentHTML('afterbegin', draftsUi.restoreNotice?.(draft) || '')
  }
  lookup = installAlbumSearch($('#form-fields'), {
    search: ({artist, title}) => {
      const params = new URLSearchParams()
      if (artist) params.set('artist', artist)
      if (title) params.set('title', title)
      return request('album-search?' + params)
    },
    artwork: async releaseId => {
      try {
        const response = await request('album-art/' + encodeURIComponent(releaseId))
        return response.blob()
      } catch (error) {
        if (error.status === 404) return null
        throw error
      }
    },
    groupArtwork: async releaseGroupId => {
      try {
        const response = await request('album-group-art/' + encodeURIComponent(releaseGroupId))
        return response.blob()
      } catch (error) {
        if (error.status === 404) return null
        throw error
      }
    },
    releaseLookup: releaseId => request('album-release/' + encodeURIComponent(releaseId)),
    initialReleaseId: details?.releaseId || '',
    restoredSelection: draft?.selection || null,
    titleField: $('#album-title-field'),
    artistField: $('#album-artist-field'),
    artField: $('#album-art-field')
  })
  const scope = draftScope()
  if (scope && draftsUi.register) registerDraft({
    scope, kind: 'album',
    inspect() {
      const current = draftValues('album', {
        title: $('#album-title-field')?.value,
        artist: $('#album-artist-field')?.value,
        link: $('#album-link-field')?.value,
        note: $('#album-note-field')?.value,
        manualSpotify: $('[name="manualSpotify"]')?.value,
        manualAppleMusic: $('[name="manualAppleMusic"]')?.value
      })
      const changed = draftChanged('album', baselineValues, current)
      const omitted = []
      const selection = lookup?.selection?.() || null
      if (formImageInput?.hasSelection?.()) omitted.push('image')
      if (lookup?.selected?.() && !selection) omitted.push('edition')
      return {handled: true, save: changed || Boolean(selection), scope, kind: 'album', values: current, omitted, selection,
        warning: draftWarning('album', changed, omitted)}
    }
  })
}

function openStreamingLinkForm(provider) {
  const label = provider === 'spotify' ? 'Spotify' : 'Apple Music'
  const requestId = newRequestId()
  const revision = state.club.revision
  openForm({
    eyebrow: 'Week ' + num(state.week) + ' · ' + date(state.week, state.club),
    title: 'Add ' + label + ' link',
    submitLabel: 'Add link',
    afterSuccess: '#album-title',
    initialFocus: '#streaming-link-url',
    fields: `
      <p class="form-note">Anyone with writing access for this week can add a missing ${label} link. This fills only the empty ${label} slot and does not change the album or reactions.</p>
      <label for="streaming-link-url">${label} album link
        <input id="streaming-link-url" name="url" type="url" maxlength="1000" required inputmode="url" autocomplete="off" spellcheck="false" placeholder="${provider === 'spotify' ? 'https://open.spotify.com/album/…' : 'https://music.apple.com/…/album/…'}">
      </label>`,
    async onSubmit(values) {
      const url = String(values.url || '').trim()
      if (!url) throw new Error('Enter a complete album link.')
      await request('streaming-link', {
        method: 'POST',
        body: {week: state.week, provider, url, requestId, revision},
        campaign: state.campaignId
      })
      await refreshClub(label + ' link added.')
      return true
    }
  })
}

function openCoverForm() {
  const pick = state.club.picks.find(entry => entry.week === state.week)
  const details = state.club.releaseDetails?.find(item => item.week === state.week)
  const requestId = newRequestId()
  const revision = state.club.revision
  let lookup = null
  const coverField = imageUi.imageInputMarkup
    ? imageUi.imageInputMarkup({
        id: 'cover-art-field',
        name: 'art',
        label: 'Cover artwork',
        hint: 'Optional · manual upload takes precedence · square center crop, 800 px under 400 KiB'
      })
    : `<label for="cover-art-field">Cover artwork <span class="field-hint">Optional · manual upload takes precedence · square center crop, 800 px under 400 KiB</span>
        <input id="cover-art-field" name="art" type="file" accept="image/*">
      </label>`
  openForm({
    eyebrow: 'Week ' + num(state.week) + ' · ' + date(state.week, state.club),
    title: 'Change cover',
    submitLabel: 'Save cover',
    afterSuccess: '#change-cover',
    initialFocus: '#cover-art-field',
    fields: `
      <p class="form-note">This record already has notes, so its album details are locked and reactions stay unchanged. Search and explicitly select a MusicBrainz edition to recover its Cover Art Archive image, then choose Save cover. Search never changes the album. A manual upload still works and takes precedence.</p>
      ${albumSearchMarkup({
        title: pick?.title || '',
        artist: pick?.artist || '',
        required: false,
        heading: 'Find Cover Art Archive artwork',
        provider: 'MusicBrainz · Cover Art Archive',
        hint: 'Search MusicBrainz only. Nothing changes until you select an edition and confirm Save cover.'
      })}
      ${coverField}`,
    async onSubmit(values) {
      const manualFile = formImageInput ? await formImageInput.getFile() : values.art
      let image = await fitImage(manualFile)
      if (!image && lookup?.selected()) {
        try {
          const original = await lookup?.artworkBlob()
          if (original) image = await fitImage(original)
        } catch {}
      }
      if (!image) {
        throw new Error(lookup?.selected()
          ? 'Cover Art Archive artwork is unavailable for that edition. Choose another edition or upload a cover.'
          : 'Choose a cover image to upload, or select a MusicBrainz edition with Cover Art Archive artwork.')
      }
      await request('cover/' + state.week, {method: 'PUT', body: image, campaign: state.campaignId, requestId, revision})
      await refreshClub('Cover updated.')
      return true
    }
  })
  lookup = installAlbumSearch($('#form-fields'), {
    search: ({artist, title}) => {
      const params = new URLSearchParams()
      if (artist) params.set('artist', artist)
      if (title) params.set('title', title)
      return request('album-search?' + params)
    },
    artwork: async releaseId => {
      try {
        const response = await request('album-art/' + encodeURIComponent(releaseId))
        return response.blob()
      } catch (error) {
        if (error.status === 404) return null
        throw error
      }
    },
    groupArtwork: async releaseGroupId => {
      try {
        const response = await request('album-group-art/' + encodeURIComponent(releaseGroupId))
        return response.blob()
      } catch (error) {
        if (error.status === 404) return null
        throw error
      }
    },
    releaseLookup: releaseId => request('album-release/' + encodeURIComponent(releaseId)),
    initialReleaseId: details?.releaseId || '',
    titleField: $('#album-title-field'),
    artistField: $('#album-artist-field'),
    artField: $('#cover-art-field'),
    musicBrainzOnly: true,
    previewTracks: false,
    artworkAction: 'replace'
  })
  const scope = draftScope()
  if (scope && draftsUi.register) registerDraft({
    scope, kind: 'cover',
    inspect() {
      const omitted = []
      if (formImageInput?.hasSelection?.()) omitted.push('image')
      if (lookup?.selected?.()) omitted.push('edition')
      return {handled: true, save: false, scope, kind: 'cover', values: {}, omitted,
        warning: draftWarning('cover', false, omitted)}
    }
  })
}

function openReviewForm(review, draft = null) {
  const editing = Boolean(review)
  const details = state.club.releaseDetails?.find(item => item.week === state.week)
  const requestId = newRequestId()
  const revision = state.club.revision
  const seed = draft?.values || {}
  const originalValues = draftValues('reaction', review)
  const display = {
    ...review,
    reaction: seed.reaction ?? review?.reaction ?? '',
    track: seed.track ?? review?.track ?? ''
  }
  openForm({
    eyebrow: state.club.picks.find(entry => entry.week === state.week)?.title
      ? 'On ' + state.club.picks.find(entry => entry.week === state.week).title
      : 'Club notes',
    title: editing ? 'Edit your reaction' : 'Your reaction',
    submitLabel: editing ? 'Save reaction' : 'Leave reaction',
    afterSuccess: '#edit-review',
    fields: `
      <label for="reaction-field">Your reaction
        <textarea id="reaction-field" name="reaction" maxlength="4000" required>${esc(display.reaction)}</textarea>
      </label>
      ${releaseUi.favoriteTrackMarkup ? releaseUi.favoriteTrackMarkup(display, details) : `
      <label for="track-field">Favorite track <span class="field-hint">Optional</span>
        <input id="track-field" name="track" type="text" maxlength="180" value="${esc(display.track)}" placeholder="What should we play again?">
      </label>`}`,
    async onSubmit(values) {
      const reaction = String(values.reaction || '').trim()
      const track = String(values.track || '').trim()
      if (!reaction) throw new Error('Write a reaction first.')
      checkLength(reaction, 4000, 'Reaction')
      checkLength(track, 180, 'Favorite track')
      await request('review', {method: 'POST', body: {week: state.week, reaction, track, requestId, revision}, campaign: state.campaignId})
      await refreshClub(editing ? 'Reaction updated.' : 'Reaction saved.')
      return true
    }
  })
  releaseUi.installFavoritePicker?.($('#form-fields'))
  if (draft) $('#form-fields').insertAdjacentHTML('afterbegin', draftsUi.restoreNotice?.(draft) || '')
  const scope = draftScope()
  if (scope && draftsUi.register) registerDraft({
    scope, kind: 'reaction',
    inspect() {
      const current = draftValues('reaction', {
        reaction: $('[name="reaction"]')?.value,
        track: $('[name="track"]')?.value
      })
      const changed = draftChanged('reaction', originalValues, current)
      return {handled: true, save: changed, scope, kind: 'reaction', values: current, omitted: [], warning: ''}
    }
  })
}

function restorePendingDraft() {
  const scope = draftScope()
  if (!scope || !draftsUi.newest) return
  const club = state.club
  const week = state.week
  const pick = club.picks.find(entry => entry.week === week)
  const reviews = club.reviews.filter(entry => entry.week === week)
  const editable = Boolean(club.editableWeeks?.includes(week))
  const owner = selector(club, week)
  const canManage = editable && (club.me === 0 || club.me === owner)
  const canEditAlbum = canManage && !reviews.length
  const allowed = []
  if (canEditAlbum) allowed.push('album')
  if (pick && editable) allowed.push('reaction')
  const draft = draftsUi.newest(scope, {to: 'bar', kinds: allowed})
  if (!draft) return
  if (draft.kind === 'album') openAlbumForm(pick, draft)
  else if (draft.kind === 'reaction') openReviewForm(reviews.find(entry => entry.member === club.me), draft)
}

document.addEventListener('visibilitychange', () => {
  const room = $('.room')
  room?.toggleAttribute('data-away', document.hidden)
  room?.dispatchEvent(new Event('scene-reset'))
})

async function boot() {
  const {installSwitch} = await import('./modes.mjs')
  installSwitch('simple', () => ({
    club: state.campaignId || requestedClubId(location.href),
    week: state.week
  }))
  state.screen = 'landing'
  state.entry = state.key ? 'checking' : 'locked'
  render()
  if (!state.key) {
    focusSoon('#knock')
    return
  }
  try {
    const listing = await request('campaigns', {key: state.key})
    await adoptSession(listing, state.key)
    state.screen = 'bar'
    state.entry = 'locked'
    state.entryMessage = ''
    state.entrySpeaker = ''
    state.notice = ''
    render()
    restorePendingDraft()
    announce('Welcome back, ' + state.club.members[state.club.me] + '. What can I do for you?')
  } catch (error) {
    if (error.status === 401 || error.status === 403 || error.code === 'empty') {
      draftsUi.clearAll?.()
      if (error.status === 401 && localStorage.getItem('clubKey') === state.key) localStorage.removeItem('clubKey')
      state.key = ''
      state.entryMessage = error.code === 'empty'
        ? error.message
        : 'That key no longer opens the door. Enter when you have another.'
      state.entrySpeaker = 'Outside'
    } else {
      state.entryMessage = 'The bar is quiet right now. Enter again in a moment.'
      state.entrySpeaker = 'Outside'
    }
    state.entry = 'locked'
    render()
    focusSoon('#knock')
  }
}

boot()
