import {current, date, selector, themeFor} from './data.mjs'

const $ = selectorText => document.querySelector(selectorText)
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
const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const state = {
  key: localStorage.getItem('clubKey') || '',
  screen: 'landing',
  entry: 'locked',
  entryMessage: '',
  entryStatus: '',
  listing: null,
  club: null,
  campaignId: null,
  week: 1,
  notice: '',
  coverUrl: null
}

let formSubmit = null
let returnFocus = null

function announce(message) {
  announcer.textContent = ''
  window.setTimeout(() => { announcer.textContent = message }, 20)
}

function phase(campaign) {
  const today = new Date().toLocaleDateString('sv-SE')
  return today < campaign.start ? 'Upcoming' : today >= date(campaign.weeks + 1, campaign) ? 'Past' : 'Active'
}

function currentWeek(club) {
  const allowed = Array.isArray(club.visibleWeeks)
    ? club.visibleWeeks
    : Array.from({length: club.weeks ?? 52}, (_, index) => index + 1)
  if (!allowed.length) return 1
  let week = Math.max(1, Math.min(club.weeks ?? 52, current(new Date(), club)))
  if (!allowed.includes(week)) week = allowed.filter(entry => entry <= week).at(-1) ?? allowed[0]
  return week
}

async function request(path, {method = 'GET', body, key = state.key, campaign = state.campaignId ?? 1} = {}) {
  const headers = {Authorization: 'Bearer ' + key, 'X-Campaign': String(campaign)}
  let payload
  if (body instanceof Blob || body instanceof ArrayBuffer) {
    payload = body
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }
  const response = await fetch('/api/' + path, {method, headers, body: payload})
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
  const campaigns = listing.campaigns || []
  const requested = Number(new URL(location.href).searchParams.get('club'))
  return campaigns.find(campaign => campaign.id === requested)
    ?? campaigns.find(campaign => phase(campaign) === 'Active')
    ?? campaigns[0]
    ?? null
}

async function adoptSession(listing, key) {
  const chosen = chooseCampaign(listing)
  if (!chosen) {
    const error = new Error('This key is valid, but it isn’t on a club list yet.')
    error.code = 'empty'
    throw error
  }
  const club = await request('club', {key, campaign: chosen.id})
  state.listing = listing
  state.key = key
  state.campaignId = chosen.id
  state.club = club
  state.week = currentWeek(club)
}

function revokeCover() {
  if (state.coverUrl) {
    URL.revokeObjectURL(state.coverUrl)
    state.coverUrl = null
  }
}

function renderLanding() {
  revokeCover()
  app.dataset.screen = 'landing'
  app.dataset.scene = 'exterior'
  document.title = 'Album Club · The listening bar'

  let heading = 'Album Club'
  let eyebrow = 'Members-only listening bar'
  let copy = 'A quiet room for one record a week. The rain is falling on the door.'
  let content = ''

  if (state.entry === 'checking') {
    copy = 'Unlocking the door…'
  } else if (state.entry === 'question') {
    eyebrow = 'At the door · a quiet welcome'
    heading = 'Good evening.'
    copy = 'Members only, I’m afraid. Do you have a key?'
    content = `
      <div class="entry-actions">
        <button type="button" class="btn primary" id="has-key">Yes, I have a key</button>
        <button type="button" class="btn" id="no-key">No</button>
      </div>`
  } else if (state.entry === 'key') {
    eyebrow = 'Members-only listening bar'
    heading = 'Your key'
    copy = 'Slide your private member key across the counter.'
    content = `
      <form id="key-form" class="entry-form" novalidate>
        <label for="key-input">Private member key
          <input id="key-input" name="key" type="password" required autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="Paste or type your key">
        </label>
        <div class="key-entry-actions card-actions">
          <button type="submit" class="btn primary" id="enter-bar">Enter the bar</button>
          <button type="button" class="btn" id="paste-key">Paste key</button>
          <button type="button" class="btn quiet" id="back-to-door">Back</button>
        </div>
        <p id="key-status" class="entry-message" role="status" aria-live="polite">${esc(state.entryStatus)}</p>
      </form>`
  } else {
    content = `
      <div class="entry-actions">
        <button type="button" class="btn primary" id="knock">${state.entryMessage ? 'Knock again' : 'Knock on the door'}</button>
      </div>`
  }

  app.innerHTML = `
    <div class="ambient" aria-hidden="true"></div>
    <main class="layout">
      <div class="art-frame">
        <img id="scene-art" class="scene-art" src="/prototype-exterior.png" alt="Rainy night outside the timber front door of Album Club, with a warm lantern glowing through the rain.">
      </div>
      <section class="overlay-column" aria-label="Album Club entry">
        <article class="card entry-card${state.entry === 'question' ? ' entry-question' : ''}">
          <p class="eyebrow">${esc(eyebrow)}</p>
          <h1 id="entry-title" tabindex="-1">${esc(heading)}</h1>
          <p class="entry-copy">${esc(copy)}</p>
          ${state.entry === 'locked' && state.entryMessage ? `<p class="entry-message" role="status">${esc(state.entryMessage)}</p>` : ''}
          ${content}
        </article>
      </section>
    </main>`

  if (state.entry === 'checking') return
  if (state.entry === 'locked') {
    $('#knock').onclick = () => {
      state.entry = 'question'
      state.entryMessage = ''
      state.entryStatus = ''
      renderLanding()
      focusSoon('#has-key')
      announce('The bartender looks up and asks if you have a key.')
    }
    return
  }
  if (state.entry === 'question') {
    $('#has-key').onclick = () => {
      state.entry = 'key'
      state.entryStatus = ''
      renderLanding()
      focusSoon('#key-input')
    }
    $('#no-key').onclick = () => {
      state.entry = 'locked'
      state.entryMessage = 'No key, no entry tonight. The bartender wishes you a dry walk home.'
      state.entryStatus = ''
      renderLanding()
      focusSoon('#knock')
      announce(state.entryMessage)
    }
    return
  }
  if (state.entry === 'key') {
    $('#back-to-door').onclick = () => {
      state.entry = 'question'
      state.entryStatus = ''
      renderLanding()
      focusSoon('#has-key')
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

function renderBar() {
  const club = state.club
  const week = state.week
  const owner = selector(club, week)
  const pick = club.picks.find(entry => entry.week === week)
  const reviews = club.reviews.filter(entry => entry.week === week)
  const mine = reviews.find(entry => entry.member === club.me)
  const admin = club.me === 0
  const editable = Boolean(club.editableWeeks?.includes(week))
  const canManage = editable && (admin || club.me === owner)
  const canReact = Boolean(pick && editable)
  const canEditAlbum = canManage && !reviews.length
  const canChangeCover = canManage && Boolean(pick) && reviews.length > 0
  const theme = themeFor(club, week)
  const iso = date(week, club)
  const stamp = new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC'})
  const month = new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', {month: 'long', timeZone: 'UTC'})
  const viewer = club.members[club.me] || 'member'
  const selectorName = club.members[owner] || 'a club member'
  const isCurrent = week === current(new Date(), club)

  app.dataset.screen = 'bar'
  app.dataset.scene = 'interior'
  document.title = 'Album Club · At the bar'

  const campaigns = state.listing?.campaigns || []
  const clubControl = campaigns.length > 1
    ? `<label class="club-picker"><span class="visually-hidden">Choose a club</span><select id="club-select" aria-label="Choose a club">${campaigns.map(campaign =>
        `<option value="${campaign.id}" ${campaign.id === club.id ? 'selected' : ''}>${esc(campaign.name)}</option>`).join('')}</select></label>`
    : `<span class="club-pill" title="${esc(club.name)}">${esc(club.name)}</span>`

  const albumActions = [
    pick?.link ? `<a class="btn primary" id="listen" href="${esc(pick.link)}" target="_blank" rel="noreferrer">Listen ↗</a>` : '',
    canReact ? `<button type="button" class="btn${pick?.link ? '' : ' primary'}" id="${mine ? 'edit-review' : 'write-review'}">${mine ? 'Edit reaction' : 'Write a reaction'}</button>` : '',
    canEditAlbum ? `<button type="button" class="btn${pick ? '' : ' primary'}" id="${pick ? 'edit-album' : 'add-album'}">${pick ? 'Edit album' : 'Add album'}</button>` : '',
    canChangeCover ? '<button type="button" class="btn" id="change-cover">Change cover</button>' : ''
  ].filter(Boolean).join('')

  const albumBody = pick
    ? `<p class="selector-line">Selected by <strong>${esc(selectorName)}</strong></p>
       <h1 id="album-title" tabindex="-1">${esc(pick.title)}</h1>
       <p class="artist">${esc(pick.artist)}</p>
       ${pick.note ? `<p class="album-note">${esc(pick.note)}</p>` : ''}
       <div class="pills">
         <span class="pill">${esc(month)} theme · ${esc(theme || 'Free choice')}</span>
       </div>`
    : `<p class="selector-line">Selected by <strong>${esc(selectorName)}</strong></p>
       <h1 id="album-title" tabindex="-1">No record on the turntable yet</h1>
       <p class="artist">The next listen is waiting.</p>
       <div class="pills">
         <span class="pill">${esc(month)} theme · ${esc(theme || 'Free choice')}</span>
       </div>`

  const notesBody = reviews.length
    ? `<div class="notes-scroll" tabindex="0" role="region" aria-label="Club notes"><ul class="notes-list">${reviews.map(reaction => `
        <li class="note-item">
          <div class="note-meta"><strong>${esc(club.members[reaction.member] || 'Club member')}</strong>${reaction.member === club.me ? '<span class="you">You</span>' : ''}</div>
          <p class="note-text">${esc(reaction.reaction)}</p>
          ${reaction.track ? `<p class="note-track">Favorite track · ${esc(reaction.track)}</p>` : ''}
        </li>`).join('')}</ul></div>`
    : `<p class="empty-notes">No notes yet. Once a record is on, leave a sentence about what stayed with you.</p>`

  revokeCover()
  app.innerHTML = `
    <div class="ambient" aria-hidden="true"></div>
    <main class="layout">
      <div class="art-frame">
        <img id="scene-art" class="scene-art" src="/prototype-interior.png" alt="Inside Album Club: a warm wooden listening bar with a bartender polishing a glass, a turntable, record shelves, paper lanterns and rain at the left window.">
      </div>
      <section class="overlay-column" aria-label="At the bar">
        <header class="bar-toolbar">
          <div class="toolbar-brand"><span class="brand-mark">Album Club</span>${clubControl}</div>
          <div class="toolbar-actions">
            <button type="button" class="tool-btn" id="exit">Exit</button>
            <a class="tool-link" id="full-controls" href="/?club=${encodeURIComponent(club.id)}">Full controls ↗</a>
          </div>
        </header>
        <p class="greeting">Welcome back, <strong>${esc(viewer)}</strong>. <span>What can I do for you?</span></p>
        ${state.notice ? `<p class="notice" role="status">${esc(state.notice)}</p>` : ''}
        <article class="card album-card" aria-labelledby="album-title">
          <div class="album-head">
            <span class="eyebrow">${isCurrent ? 'Tonight at the bar' : 'On the turntable'} · Week ${num(week)}</span>
            <span class="date">${esc(stamp)}, ${esc(iso.slice(0, 4))}</span>
          </div>
          <div class="album-main">
            <img id="album-cover" class="cover" src="/club.jpg" alt="${pick ? 'Club artwork for this record' : 'Album Club record sleeve placeholder'}">
            <div class="album-copy">${albumBody}</div>
          </div>
          ${albumActions ? `<div class="card-actions">${albumActions}</div>` : ''}
        </article>
        <section class="card notes-card" aria-labelledby="notes-title">
          <div class="notes-head">
            <div><p class="eyebrow">From the members</p><h2 id="notes-title">Club notes</h2></div>
            <span class="note-count">${reviews.length} ${reviews.length === 1 ? 'note' : 'notes'}</span>
          </div>
          ${notesBody}
        </section>
      </section>
    </main>`

  hydrateCover()

  $('#exit').onclick = () => {
    closeForm()
    localStorage.removeItem('clubKey')
    revokeCover()
    state.key = ''
    state.listing = null
    state.club = null
    state.campaignId = null
    state.notice = ''
    state.screen = 'landing'
    state.entry = 'locked'
    state.entryMessage = 'You step back outside. The rain keeps falling.'
    state.entryStatus = ''
    render()
    focusSoon('#knock')
    announce('You step back outside into the rain.')
  }
  if ($('#club-select')) $('#club-select').onchange = event => changeClub(Number(event.target.value))
  if ($('#write-review')) $('#write-review').onclick = () => openReviewForm()
  if ($('#edit-review')) $('#edit-review').onclick = () => openReviewForm(mine)
  if ($('#add-album')) $('#add-album').onclick = () => openAlbumForm()
  if ($('#edit-album')) $('#edit-album').onclick = () => openAlbumForm(pick)
  if ($('#change-cover')) $('#change-cover').onclick = () => openCoverForm()
}

async function hydrateCover() {
  const club = state.club
  const week = state.week
  const image = $('#album-cover')
  if (!club || !image || !coverWeekIds(club).has(week)) return
  try {
    const response = await fetch('/api/cover/' + week, {
      headers: {Authorization: 'Bearer ' + state.key, 'X-Campaign': String(club.id)}
    })
    if (!response.ok) return
    const blob = await response.blob()
    if (state.screen !== 'bar' || state.club !== club || state.week !== week || !image.isConnected) return
    state.coverUrl = URL.createObjectURL(blob)
    image.src = state.coverUrl
    image.alt = 'Album cover'
  } catch {}
}

async function changeClub(id) {
  if (id === state.campaignId) return
  try {
    const club = await request('club', {campaign: id})
    state.campaignId = id
    state.club = club
    state.week = currentWeek(club)
    state.notice = ''
    history.replaceState(null, '', '?club=' + id)
    render()
    announce('Now at ' + club.name + '.')
  } catch (error) {
    state.notice = error.status === 401 ? 'Your key no longer opens the door.' : 'Could not switch clubs. ' + error.message
    render()
  }
}

async function refreshClub(message) {
  const club = await request('club', {campaign: state.campaignId})
  state.club = club
  state.week = currentWeek(club)
  state.notice = message
  render()
  announce(message)
}

function render() {
  if (state.screen === 'bar' && state.club) renderBar()
  else renderLanding()
}

function closeForm() {
  if (dialog.open) dialog.close()
}

function openForm({title, eyebrow, submitLabel, fields, onSubmit}) {
  $('#form-title').textContent = title
  $('#form-eyebrow').textContent = eyebrow
  $('#form-fields').innerHTML = fields
  $('#form-error').textContent = ''
  $('#form-submit').textContent = submitLabel
  $('#form-submit').disabled = false
  formSubmit = onSubmit
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  dialog.showModal()
  const first = dialog.querySelector('input:not([type="file"]), textarea, select, input[type="file"]')
  window.requestAnimationFrame(() => first?.focus())
}

form.onsubmit = async event => {
  event.preventDefault()
  if (!formSubmit || $('#form-submit').disabled) return
  const values = Object.fromEntries(new FormData(form))
  const submit = $('#form-submit')
  const errorLine = $('#form-error')
  submit.disabled = true
  errorLine.textContent = ''
  try {
    const shouldClose = await formSubmit(values)
    if (shouldClose !== false) dialog.close()
  } catch (error) {
    errorLine.textContent = error.status === 401
      ? 'Your key no longer opens the door. Exit and sign in again.'
      : error.status === 403
        ? 'You don’t have permission for that.'
        : error.message || 'Something went wrong. Try again.'
  } finally {
    submit.disabled = false
  }
}

$('#form-cancel').onclick = () => dialog.close()
dialog.addEventListener('close', () => {
  $('#form-fields').replaceChildren()
  $('#form-error').textContent = ''
  formSubmit = null
  const target = returnFocus?.isConnected
    ? returnFocus
    : $('#write-review') || $('#edit-review') || $('#add-album') || $('#edit-album') || $('#change-cover') || $('#album-title')
  returnFocus = null
  window.requestAnimationFrame(() => target?.focus({preventScroll: true}))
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
  const image = await createImageBitmap(file)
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

function openAlbumForm(pick) {
  const editing = Boolean(pick)
  openForm({
    eyebrow: 'Week ' + num(state.week) + ' · ' + date(state.week, state.club),
    title: editing ? 'Edit album' : 'Put a record on',
    submitLabel: editing ? 'Save album' : 'Add album',
    fields: `
      <label for="album-title-field">Album
        <input id="album-title-field" name="title" type="text" maxlength="180" value="${esc(pick?.title || '')}" placeholder="Title of the record" required>
      </label>
      <label for="album-artist-field">Artist
        <input id="album-artist-field" name="artist" type="text" maxlength="180" value="${esc(pick?.artist || '')}" placeholder="Who made it?" required>
      </label>
      <label for="album-link-field">Listening link <span class="field-hint">Optional · must be an https:// address</span>
        <input id="album-link-field" name="link" type="url" maxlength="1000" value="${esc(pick?.link || '')}" placeholder="https://…">
      </label>
      <label for="album-note-field">Why this one? <span class="field-hint">Optional</span>
        <textarea id="album-note-field" name="note" maxlength="2000" placeholder="A line to set the scene.">${esc(pick?.note || '')}</textarea>
      </label>
      <label for="album-art-field">Cover artwork <span class="field-hint">Optional · square center crop, saved at 800 px under 400 KiB</span>
        <input id="album-art-field" name="art" type="file" accept="image/*">
      </label>`,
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
      const image = await fitImage(values.art)
      await request('pick', {method: 'POST', body: {week: state.week, title, artist, link: href, note}, campaign: state.campaignId})
      if (image) await request('cover/' + state.week, {method: 'PUT', body: image, campaign: state.campaignId})
      await refreshClub(image ? 'Album and cover saved.' : editing ? 'Album updated.' : 'Album added.')
      return true
    }
  })
}

function openCoverForm() {
  openForm({
    eyebrow: 'Week ' + num(state.week) + ' · ' + date(state.week, state.club),
    title: 'Change cover',
    submitLabel: 'Save cover',
    fields: `
      <p class="field-hint" style="margin-top:0">This record already has notes, so its album details are locked. You can still replace the artwork.</p>
      <label for="cover-art-field">Cover artwork <span class="field-hint">Square center crop, saved at 800 px under 400 KiB</span>
        <input id="cover-art-field" name="art" type="file" accept="image/*" required>
      </label>`,
    async onSubmit(values) {
      if (!values.art?.size) throw new Error('Choose a cover image first.')
      const image = await fitImage(values.art)
      await request('cover/' + state.week, {method: 'PUT', body: image, campaign: state.campaignId})
      await refreshClub('Cover updated.')
      return true
    }
  })
}

function openReviewForm(review) {
  const editing = Boolean(review)
  openForm({
    eyebrow: state.club.picks.find(entry => entry.week === state.week)?.title
      ? 'On ' + state.club.picks.find(entry => entry.week === state.week).title
      : 'Club notes',
    title: editing ? 'Edit your reaction' : 'What stayed with you?',
    submitLabel: editing ? 'Save reaction' : 'Leave reaction',
    fields: `
      <label for="reaction-field">Your reaction
        <textarea id="reaction-field" name="reaction" maxlength="4000" placeholder="A sentence is plenty." required>${esc(review?.reaction || '')}</textarea>
      </label>
      <label for="track-field">Favorite track <span class="field-hint">Optional</span>
        <input id="track-field" name="track" type="text" maxlength="180" value="${esc(review?.track || '')}" placeholder="What should we play again?">
      </label>`,
    async onSubmit(values) {
      const reaction = String(values.reaction || '').trim()
      const track = String(values.track || '').trim()
      if (!reaction) throw new Error('Write a reaction first.')
      checkLength(reaction, 4000, 'Reaction')
      checkLength(track, 180, 'Favorite track')
      await request('review', {method: 'POST', body: {week: state.week, reaction, track}, campaign: state.campaignId})
      await refreshClub(editing ? 'Reaction updated.' : 'Reaction saved.')
      return true
    }
  })
}

async function boot() {
  state.screen = 'landing'
  state.entry = state.key ? 'checking' : 'locked'
  render()
  if (!state.key) {
    return
  }
  try {
    const listing = await request('campaigns', {key: state.key})
    await adoptSession(listing, state.key)
    state.screen = 'bar'
    state.entry = 'locked'
    state.entryMessage = ''
    state.notice = ''
    render()
    announce('Welcome back, ' + state.club.members[state.club.me] + '. What can I do for you?')
  } catch (error) {
    if (error.status === 401 || error.status === 403 || error.code === 'empty') {
      localStorage.removeItem('clubKey')
      state.key = ''
      state.entryMessage = error.code === 'empty'
        ? error.message
        : 'That key no longer opens the door. Knock again.'
    } else {
      state.entryMessage = 'The bar is quiet right now. Knock again in a moment.'
    }
    state.entry = 'locked'
    render()
  }
}

boot()
