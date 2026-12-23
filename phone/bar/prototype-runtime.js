// Runs synchronously before first paint; loaded as a classic script without imports.
(() => {
  'use strict'

  const root = document.documentElement
  const storageKey = 'sampleBarMotion'
  const observedApps = new WeakSet()
  const media = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null
  let preference = readPreference()

  function readPreference() {
    try {
      const value = window.localStorage.getItem(storageKey)
      return value === 'reduced' || value === 'full' ? value : null
    } catch {
      return null
    }
  }

  function systemReduced() {
    return Boolean(media && media.matches)
  }

  function reduced() {
    return systemReduced() || preference === 'reduced'
  }

  function announce(message) {
    const status = document.getElementById('motion-status')
    if (!status) return
    status.textContent = ''
    window.setTimeout(() => {
      if (status.isConnected) status.textContent = message
    }, 20)
  }

  function syncControls() {
    const effective = reduced()
    const system = systemReduced()
    root.dataset.motion = effective ? 'reduced' : 'full'
    root.dataset.motionPreference = preference || 'auto'
    root.dataset.motionSystem = system ? 'reduced' : 'full'
    for (const input of document.querySelectorAll('input[data-motion-toggle]')) {
      input.checked = effective
      input.disabled = system
      input.setAttribute('aria-label', system ? 'Reduce motion — reduced by device' : 'Reduce motion')
      input.title = system ? 'Your device currently requests reduced motion.' : 'Reduce ambient motion.'
      const setting = input.closest('.motion-setting')
      if (setting) {
        setting.dataset.system = system ? 'true' : 'false'
        setting.title = system ? 'Your device currently requests reduced motion.' : 'Reduce ambient motion.'
      }
    }
  }

  function onMediaChange() {
    const previous = root.dataset.motion
    syncControls()
    if (previous && previous !== root.dataset.motion) {
      announce(root.dataset.motion === 'reduced' ? 'Reduced motion by device.' : 'Ambient motion on.')
    }
  }

  function markBroken(img) {
    const app = document.getElementById('app')
    if (!img || img.tagName !== 'IMG' || !app || !app.contains(img)) return
    if (img.id === 'scene-art') {
      img.hidden = true
      app.dataset.artFallback = 'true'
    } else if (img.id === 'noren-cloth') {
      img.hidden = true
      app.dataset.norenMissing = 'true'
    }
  }

  function scanArt() {
    for (const img of document.querySelectorAll('#app #scene-art, #app #noren-cloth')) {
      if (img.complete && img.naturalWidth === 0) markBroken(img)
    }
  }

  function ready() {
    syncControls()
    scanArt()
    const app = document.getElementById('app')
    if (app && !observedApps.has(app) && typeof MutationObserver === 'function') {
      observedApps.add(app)
      new MutationObserver(() => {
        syncControls()
        scanArt()
      }).observe(app, {childList: true, subtree: true})
    }
  }

  syncControls()

  if (media) {
    if (typeof media.addEventListener === 'function') media.addEventListener('change', onMediaChange)
    else if (typeof media.addListener === 'function') media.addListener(onMediaChange)
  }

  document.addEventListener('change', event => {
    const input = event.target
    if (!input || input.tagName !== 'INPUT' || !input.matches('input[data-motion-toggle]')) return
    if (systemReduced()) {
      syncControls()
      return
    }
    preference = input.checked ? 'reduced' : 'full'
    let saved = true
    try {
      window.localStorage.setItem(storageKey, preference)
    } catch {
      saved = false
    }
    root.dataset.motionSaved = saved ? 'true' : 'false'
    syncControls()
    if (saved) {
      announce(preference === 'reduced' ? 'Reduced motion on.' : 'Ambient motion on.')
    } else {
      announce(`Motion ${preference === 'reduced' ? 'reduced' : 'allowed'} for this visit. This browser could not save the setting.`)
    }
  })

  window.addEventListener('storage', event => {
    if (event.key !== storageKey) return
    preference = readPreference()
    syncControls()
  })

  document.addEventListener('error', event => {
    const target = event.target
    if (target && target.tagName === 'IMG' && (target.id === 'scene-art' || target.id === 'noren-cloth')) markBroken(target)
  }, true)

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, {once: true})
  else ready()

  window.prototypeRuntime = Object.freeze({
    isReduced: reduced,
    sync: syncControls,
    scanArt
  })
})()
