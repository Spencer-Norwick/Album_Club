(() => {
  'use strict'

  const PREFIX = 'albumClub.draft.v1:'
  const VERSION = 1
  const DEFAULT_TTL = 30 * 60 * 1000
  const OMITTED = new Set(['image', 'edition'])
  const FIELDS = Object.freeze({
    album: Object.freeze({
      title: 180,
      artist: 180,
      link: 1000,
      note: 2000,
      manualSpotify: 1000,
      manualAppleMusic: 1000
    }),
    reaction: Object.freeze({
      reaction: 4000,
      track: 180
    })
  })

  let activeProvider = null
  let pendingSwitch = null

  function storage() {
    try {
      return globalThis.sessionStorage || null
    } catch {
      return null
    }
  }

  function validScope(scope) {
    return scope &&
      Number.isSafeInteger(scope.campaign) && scope.campaign > 0 &&
      Number.isSafeInteger(scope.user) && scope.user >= 0 &&
      Number.isSafeInteger(scope.week) && scope.week > 0
  }

  function validKind(kind) {
    return Object.prototype.hasOwnProperty.call(FIELDS, kind)
  }

  function keyFor(scope, kind) {
    if (!validScope(scope) || !validKind(kind)) return ''
    return PREFIX + scope.campaign + ':' + scope.user + ':' + scope.week + ':' + kind
  }

  function sanitize(kind, values) {
    const limits = FIELDS[kind]
    if (!limits || !values || typeof values !== 'object' || Array.isArray(values)) return null
    const clean = {}
    for (const [field, limit] of Object.entries(limits)) {
      const value = values[field] === undefined || values[field] === null ? '' : String(values[field])
      if (value.length > limit) return null
      clean[field] = value
    }
    return clean
  }

  function sanitizeOmitted(values) {
    if (!Array.isArray(values)) return []
    return [...new Set(values.filter(value => OMITTED.has(value)))]
  }

  function sanitizeSelection(selection) {
    if (!selection || typeof selection !== 'object' || Array.isArray(selection)) return null
    const id = String(selection.id || '').trim()
    const provider = String(selection.provider || 'musicbrainz').toLowerCase()
    if (!/^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?:itunes|deezer):\d{1,15})$/i.test(id) ||
        !['musicbrainz', 'itunes', 'deezer'].includes(provider)) return null
    const text = (value, limit) => {
      const clean = String(value ?? '')
      return clean.length <= limit ? clean : null
    }
    const title = text(selection.title, 180)
    const artist = text(selection.artist, 180)
    const releaseGroupId = text(selection.releaseGroupId || '', 64)
    if (!title || !artist || releaseGroupId === null) return null
    const formats = Array.isArray(selection.formats)
      ? selection.formats.slice(0, 8).map(value => text(value, 60))
      : []
    if (formats.some(value => value === null)) return null
    return {
      id,
      title,
      artist,
      releaseGroupId,
      provider,
      date: text(selection.date, 10) || '',
      year: text(selection.year, 4) || '',
      country: text(selection.country, 8) || '',
      formats,
      disambiguation: text(selection.disambiguation, 240) || '',
      primaryType: text(selection.primaryType, 64) || '',
      trackCount: Number.isSafeInteger(selection.trackCount) && selection.trackCount >= 0 && selection.trackCount <= 1000
        ? selection.trackCount
        : 0,
      label: text(selection.label, 180) || '',
      catalogNumber: text(selection.catalogNumber, 120) || ''
    }
  }

  function write(scope, kind, values, {to, omitted = [], selection = null, now = Date.now(), ttl = DEFAULT_TTL} = {}) {
    const store = storage()
    const key = keyFor(scope, kind)
    const clean = sanitize(kind, values)
    const cleanSelection = kind === 'album' && selection ? sanitizeSelection(selection) : null
    if ((kind === 'album' && selection && !cleanSelection) ||
        !store || !key || !clean || (to !== 'bar' && to !== 'simple') || !Number.isFinite(now) || !Number.isFinite(ttl) || ttl <= 0) {
      return false
    }
    const expires = now + Math.min(ttl, DEFAULT_TTL)
    const payload = {
      version: VERSION,
      kind,
      campaign: scope.campaign,
      user: scope.user,
      week: scope.week,
      to,
      savedAt: now,
      expires,
      values: clean,
      omitted: sanitizeOmitted(omitted),
      ...(cleanSelection ? {selection: cleanSelection} : {})
    }
    try {
      store.setItem(key, JSON.stringify(payload))
      return true
    } catch {
      return false
    }
  }

  function read(scope, kind, {to, now = Date.now()} = {}) {
    const store = storage()
    const key = keyFor(scope, kind)
    if (!store || !key || (to !== 'bar' && to !== 'simple')) return null
    let payload
    try {
      payload = JSON.parse(store.getItem(key) || 'null')
    } catch {
      try { store.removeItem(key) } catch {}
      return null
    }
    if (!payload) return null
    const clean = sanitize(kind, payload.values)
    const cleanSelection = kind === 'album' && payload.selection ? sanitizeSelection(payload.selection) : null
    const valid = payload.version === VERSION &&
      payload.kind === kind &&
      payload.campaign === scope.campaign &&
      payload.user === scope.user &&
      payload.week === scope.week &&
      payload.to === to &&
      Number.isFinite(payload.savedAt) &&
      Number.isFinite(payload.expires) &&
      payload.expires > payload.savedAt &&
      payload.expires - payload.savedAt <= DEFAULT_TTL &&
      payload.expires > now &&
      clean &&
      !(kind === 'album' && payload.selection && !cleanSelection)
    if (!valid) {
      try { store.removeItem(key) } catch {}
      return null
    }
    return {
      kind,
      campaign: payload.campaign,
      user: payload.user,
      week: payload.week,
      to: payload.to,
      savedAt: payload.savedAt,
      expires: payload.expires,
      values: clean,
      omitted: sanitizeOmitted(payload.omitted),
      selection: cleanSelection
    }
  }

  function newest(scope, {to, kinds = [], now = Date.now()} = {}) {
    if (!validScope(scope)) return null
    let best = null
    for (const kind of kinds) {
      if (!validKind(kind)) continue
      const draft = read(scope, kind, {to, now})
      if (draft && (!best || draft.savedAt > best.savedAt)) best = draft
    }
    return best
  }

  function clear(scope, kind) {
    const store = storage()
    const key = keyFor(scope, kind)
    if (!store || !key) return false
    try {
      store.removeItem(key)
      return true
    } catch {
      return false
    }
  }

  function clearAll() {
    const store = storage()
    if (!store) return
    try {
      const keys = []
      for (let index = 0; index < store.length; index += 1) {
        const key = store.key(index)
        if (key?.startsWith(PREFIX)) keys.push(key)
      }
      for (const key of keys) store.removeItem(key)
    } catch {}
  }

  function register(provider) {
    activeProvider = provider && typeof provider.inspect === 'function' ? provider : null
    pendingSwitch = null
  }

  function unregister(provider) {
    if (provider && activeProvider !== provider) return
    activeProvider = null
    pendingSwitch = null
  }

  function inspectSwitch(to) {
    pendingSwitch = null
    if (!activeProvider || (to !== 'bar' && to !== 'simple')) return {handled: false, warning: ''}
    let info
    try {
      info = activeProvider.inspect(to)
    } catch {
      info = null
    }
    if (!info?.handled) return {handled: false, warning: ''}
    pendingSwitch = {provider: activeProvider, to, info}
    return {handled: true, warning: String(info.warning || '')}
  }

  function commitSwitch(to) {
    if (!pendingSwitch || pendingSwitch.to !== to || pendingSwitch.provider !== activeProvider) {
      pendingSwitch = null
      return false
    }
    const {info} = pendingSwitch
    pendingSwitch = null
    if (!info.save) {
      if (validScope(info.scope) && validKind(info.kind)) clear(info.scope, info.kind)
      return true
    }
    return write(info.scope, info.kind, info.values, {
      to,
      omitted: info.omitted,
      selection: info.selection,
      now: Date.now()
    })
  }

  function cancelSwitch() {
    pendingSwitch = null
  }

  // A different tab can replace or remove the shared sign-in key while this
  // tab still has an editor open. Never keep that editor available afterward.
  function installKeyGuard(getKey) {
    if (typeof window === 'undefined' || typeof getKey !== 'function') return
    let locked = false
    const lock = () => {
      clearAll()
      if (locked) return
      locked = true
      const dialog = document.createElement('dialog')
      dialog.dataset.sessionLocked = ''
      dialog.setAttribute('aria-labelledby', 'session-locked-title')
      dialog.innerHTML = '<h2 id="session-locked-title">Session changed</h2>' +
        '<p>Your sign-in changed in another tab. This editor is locked and its drafts were cleared.</p>' +
        '<button type="button" class="solid">Reload sign-in</button>'
      dialog.addEventListener('cancel', event => event.preventDefault())
      dialog.querySelector('button').addEventListener('click', () => location.reload())
      document.body.append(dialog)
      dialog.showModal()
    }
    const check = () => {
      let stored
      try { stored = localStorage.getItem('clubKey') } catch { return }
      if (getKey() && stored !== getKey()) lock()
    }
    window.addEventListener('storage', event => {
      if (event.key !== 'clubKey' && event.key !== null) return
      clearAll()
      check()
    })
    window.addEventListener('pageshow', event => { if (event.persisted) check() })
  }

  function restoreNotice(draft) {
    if (!draft) return ''
    const source = draft.to === 'bar' ? 'Simple' : 'Bar'
    const missing = []
    if (draft.omitted?.includes('image')) missing.push('The cover image wasn’t carried across views — attach it again.')
    if (draft.omitted?.includes('edition')) missing.push('The selected MusicBrainz edition wasn’t carried across views — choose it again.')
    return `<p class="draft-restored-note" role="status">Draft restored from ${source}.${missing.length ? ' ' + missing.join(' ') : ''}</p>`
  }

  globalThis.AlbumDrafts = Object.freeze({
    PREFIX,
    DEFAULT_TTL,
    keyFor,
    write,
    read,
    newest,
    clear,
    clearAll,
    installKeyGuard,
    register,
    unregister,
    inspectSwitch,
    commitSwitch,
    cancelSwitch,
    restoreNotice
  })
})()
