(() => {
  'use strict'

  const MAX_VISIBLE_GROUPS = 8
  const SEARCH_CACHE_PREFIX = 'albumClub.search.v3:'
  const SEARCH_CACHE_LIMIT = 12
  const SEARCH_CACHE_TTL_MS = 30 * 60 * 1000
  const FALLBACK_NOTICE_MS = 2600
  const esc = value => String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

  function cacheKey(artist, title) {
    const normalized = value => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase()
    const value = normalized(artist) + '|' + normalized(title)
    let hash = 2166136261
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index)
      hash = Math.imul(hash, 16777619)
    }
    return SEARCH_CACHE_PREFIX + (hash >>> 0).toString(36)
  }

  function cacheStorage() {
    try {
      return globalThis.localStorage || null
    } catch {
      return null
    }
  }

  function readCachedSearch(artist, title) {
    const storage = cacheStorage()
    if (!storage) return null
    const key = cacheKey(artist, title)
    try {
      const entry = JSON.parse(storage.getItem(key) || 'null')
      if (!entry || !Number.isFinite(entry.expires) || entry.expires <= Date.now() ||
          entry.payload?.degraded === true || !Array.isArray(entry.payload?.groups)) {
        if (entry) storage.removeItem(key)
        return null
      }
      return entry.payload
    } catch {
      try { storage.removeItem(key) } catch {}
      return null
    }
  }

  function writeCachedSearch(artist, title, payload) {
    const storage = cacheStorage()
    if (!storage || payload?.degraded === true || !Array.isArray(payload?.groups) || !payload.groups.length) return
    const key = cacheKey(artist, title)
    try {
      const entries = []
      for (let index = 0; index < storage.length; index += 1) {
        const stored = storage.key(index)
        if (!stored?.startsWith(SEARCH_CACHE_PREFIX)) continue
        try {
          const parsed = JSON.parse(storage.getItem(stored) || 'null')
          if (!parsed || parsed.expires <= Date.now()) storage.removeItem(stored)
          else entries.push({ key: stored, expires: parsed.expires })
        } catch {
          storage.removeItem(stored)
        }
      }
      entries.sort((left, right) => left.expires - right.expires)
      while (entries.length >= SEARCH_CACHE_LIMIT) storage.removeItem(entries.shift().key)
      storage.setItem(key, JSON.stringify({
        expires: Date.now() + SEARCH_CACHE_TTL_MS,
        payload: {
          groups: payload.groups.slice(0, MAX_VISIBLE_GROUPS),
          provider: payload.provider || 'musicbrainz',
          fallback: Boolean(payload.fallback)
        }
      }))
    } catch {}
  }

  function editionLabel(release) {
    const label = [release.label, release.catalogNumber].filter(Boolean).join(' · ')
    return [
      release.date,
      release.country,
      release.formats?.join(' / '),
      label,
      release.disambiguation
    ].filter(Boolean).join(' · ')
  }

  function editionOptionLabel(release) {
    const trackCount = release.trackCount
      ? release.trackCount + (release.trackCount === 1 ? ' track' : ' tracks')
      : ''
    return [
      release.year || release.date,
      release.country,
      release.formats?.join(' / '),
      trackCount,
      [release.label, release.catalogNumber].filter(Boolean).join(' ')
    ].filter(Boolean).join(' · ')
  }

  function groupMeta(group, edition) {
    const trackCount = edition.trackCount
      ? edition.trackCount + (edition.trackCount === 1 ? ' track' : ' tracks')
      : ''
    return [
      group.year || edition.year,
      group.primaryType || edition.primaryType,
      trackCount
    ].filter(Boolean).join(' · ')
  }

  function albumSearchMarkup({
    title = '',
    artist = '',
    required = true,
    heading = 'Find a release',
    provider = 'MusicBrainz · optional',
    hint = 'Type an artist, an album, or both. Selecting a release fills this same form, and your edits are kept if search is unavailable.'
  } = {}) {
    return `
      <section class="album-lookup" data-album-search aria-labelledby="album-lookup-title">
        <div class="album-lookup-heading">
          <strong id="album-lookup-title">${esc(heading)}</strong>
          <span>${esc(provider)}</span>
        </div>
        <div class="album-search-fields">
          <label for="album-artist-field">Artist
            <input id="album-artist-field" name="artist" type="text" maxlength="180" value="${esc(artist)}" placeholder="Who made it?"${required ? ' required' : ''}>
          </label>
          <label for="album-title-field">Album
            <input id="album-title-field" name="title" type="text" maxlength="180" value="${esc(title)}" placeholder="Title of the record"${required ? ' required' : ''}>
          </label>
        </div>
        <div class="album-search-actions">
          <span class="album-search-hint">${esc(hint)}</span>
          <button id="album-search-button" class="album-search-action" type="button">Search</button>
        </div>
        <p id="album-search-status" class="album-search-status" role="status" aria-live="polite"></p>
        <div id="album-search-results" class="album-results" role="region" aria-label="MusicBrainz album results"></div>
      </section>`
  }

  function installAlbumSearch(root, {
    search,
    artwork,
    groupArtwork,
    releaseLookup,
    initialReleaseId = '',
    initialAlbum = null,
    restoredSelection = null,
    titleField,
    artistField,
    artField,
    musicBrainzOnly = false,
    previewTracks = true,
    artworkAction = 'add'
  } = {}) {
    const searchButton = root.querySelector('#album-search-button')
    const status = root.querySelector('#album-search-status')
    const resultsNode = root.querySelector('#album-search-results')
    const title = titleField ?? root.querySelector('[name="title"]')
    const artist = artistField ?? root.querySelector('[name="artist"]')
    const art = artField ?? root.querySelector('[name="art"]')
    if (!searchButton || !status || !resultsNode || !title || !artist || typeof search !== 'function') {
      throw Error('Album search needs its artist, album, status and result controls')
    }

    let groups = []
    let selected = null
    let searchRun = 0
    let selectionRun = 0
    let previewRun = 0
    let noticeTimer = null
    let searching = false
    let applying = false
    let searchStarted = false
    let manualMismatch = false
    let thumbnailUrls = []
    const expandable = Boolean(previewTracks && typeof releaseLookup === 'function')
    const selections = new Map()
    const releaseArtworkCache = new Map()
    const groupArtworkCache = new Map()
    const coverCache = new Map()
    const norm = value => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ')
    const initial = {
      id: typeof initialReleaseId === 'string' ? initialReleaseId : '',
      title: norm(initialAlbum?.title ?? title.value),
      artist: norm(initialAlbum?.artist ?? artist.value)
    }
    const stillInitial = () => Boolean(initial.id) &&
      norm(title.value) === initial.title &&
      norm(artist.value) === initial.artist
    const related = (original, edited) => Boolean(original && edited) &&
      (' ' + edited + ' ').includes(' ' + original + ' ')
    const stillMatches = (selectedTitle, selectedArtist, currentTitle, currentArtist) =>
      (currentArtist === selectedArtist && related(selectedTitle, currentTitle)) ||
      (currentTitle === selectedTitle && related(selectedArtist, currentArtist))

    let activePreview = null
    let previewRequest = null
    const previewPanel = groupIndex => resultsNode.querySelector('#album-release-preview-' + groupIndex)
    const clearPreviewPanel = panel => {
      if (!panel) return
      panel.hidden = true
      if (panel.parentElement?.matches?.('[data-release-preview-slot]')) panel.parentElement.hidden = true
      panel.replaceChildren()
      delete panel.dataset.state
      delete panel.dataset.groupIndex
      delete panel.dataset.editionId
      panel.removeAttribute('aria-busy')
      panel.removeAttribute('aria-labelledby')
    }
    const hidePreviews = () => {
      previewRequest?.abort()
      previewRequest = null
      for (const panel of resultsNode.querySelectorAll('.release-preview')) clearPreviewPanel(panel)
      activePreview = null
    }

    const renderPreview = (details, target, panel, checking = false) => {
      if (!panel || !target || selected !== target || activePreview !== panel) return
      const tracks = Array.isArray(details?.tracks) ? details.tracks : []
      const discs = new Set(tracks.map(track => track.discNumber || 1)).size
      const albumRelease = globalThis.AlbumRelease
      const catalogName = target.provider === 'deezer' ? 'Deezer' : target.provider === 'itunes' ? 'Apple iTunes' : 'MusicBrainz'
      const tracklist = tracks.length
        ? '<div class="tracklist-scroll">' + (albumRelease?.tracklistMarkup?.(tracks) ?? tracks.map(track =>
            '<p>' + esc(track.title) + '</p>').join('')) + '</div>'
        : details?.status === 'unavailable'
          ? '<p class="tracklist-unavailable">Tracklist unavailable right now. You can still save; retry by editing the album later.</p>'
          : '<p class="tracklist-unavailable">' + (checking
            ? 'Checking other catalogs for tracks…'
            : details?.enrichment ? 'No compatible tracklist found. Free-text favorites still work.'
              : 'No tracks are listed by ' + catalogName + '. Free-text favorites still work.') + '</p>'
      const focused = panel.contains(document.activeElement) ? document.activeElement.dataset.streamingProvider : null
      panel.dataset.state = checking ? 'enriching' : 'ready'
      panel.dataset.groupIndex = String(target.groupIndex)
      panel.dataset.editionId = target.id
      panel.setAttribute('aria-busy', String(checking))
      panel.innerHTML = `
        <div class="release-preview-heading">
          <strong>${esc(details?.title || 'Selected edition')}</strong>
          <span>${tracks.length ? tracks.length + (tracks.length === 1 ? ' track' : ' tracks') + ' · ' + discs + (discs === 1 ? ' disc' : ' discs') : 'Tracklist not available'}</span>
        </div>
        ${tracklist}
        ${albumRelease?.streamingLinksMarkup?.(details, {context: 'preview', checking}) ?? ''}
        ${checking ? '<p class="release-preview-loading" role="status">Checking other catalogs for missing album details…</p>' : ''}
        ${details?.enrichment?.unavailable?.length ? '<p class="tracklist-unavailable">Some catalogs are unavailable. You can save these details or retry by reopening this release.</p>' : ''}`
      if (focused) panel.querySelector('a[data-streaming-provider="' + focused + '"]')?.focus({preventScroll: true})
    }

    const loadPreview = async target => {
      const panel = target ? previewPanel(target.groupIndex) : null
      if (!panel || !expandable || !target) {
        hidePreviews()
        return
      }
      const run = ++previewRun
      activePreview = panel
      if (panel.parentElement?.matches?.('[data-release-preview-slot]')) panel.parentElement.hidden = false
      panel.hidden = false
      panel.dataset.state = 'loading'
      panel.dataset.groupIndex = String(target.groupIndex)
      panel.dataset.editionId = target.id
      panel.setAttribute('aria-busy', 'true')
      panel.setAttribute('aria-labelledby', 'album-result-' + target.groupIndex)
      panel.innerHTML = '<p class="release-preview-loading">Loading tracklist…</p>' +
        (globalThis.AlbumRelease?.streamingLinksLoadingMarkup?.() ?? '<p class="release-preview-loading">Checking streaming links…</p>')
      const controller = new AbortController()
      previewRequest = controller
      const active = () => run === previewRun && selected === target && activePreview === panel &&
        panel.isConnected && !controller.signal.aborted
      let details
      try {
        details = await releaseLookup(target.id, {mode: 'primary', signal: controller.signal})
        if (!active()) return
        let checkGaps = details?.catalogPrimary && (
          !details.streaming?.spotify || !details.streaming?.appleMusic ||
          !details.tracks?.length || details.tracks.length < details.trackCount ||
          !details.hasFrontArt || target.provider === 'itunes'
        )
        renderPreview(details, target, panel, checkGaps)
        if (details?.catalogPrimary && !checkGaps) {
          const cover = await coverFor(target).catch(() => null)
          if (!active()) return
          checkGaps = !cover?.blob
          if (checkGaps) renderPreview(details, target, panel, true)
        }
        if (!checkGaps) return
        const enriched = await releaseLookup(target.id, {mode: 'enriched', signal: controller.signal})
        if (!active()) return
        if (enriched?.id !== target.id || !enriched.enrichment) throw Error('Album details could not be checked.')
        renderPreview(enriched, target, panel)
        const artworkRef = enriched.provenance?.artwork
        if (artworkRef && artworkRef.releaseId !== target.id && !art?.files?.length && art?.dataset.imageSelected !== 'true' &&
            (status.dataset.kind === 'no-art' || status.dataset.kind === 'preview-no-art' ||
              status.dataset.kind === 'art-error' || target.provider === 'itunes')) {
          status.dataset.kind = 'catalog-art'
          status.textContent = 'A compatible cover was found. It will appear on the saved album unless you upload a cover.'
        }
      } catch (error) {
        if (!active()) return
        if (details) {
          renderPreview({...details, enrichment: {unavailable: ['catalog']}}, target, panel)
        } else {
          panel.dataset.state = 'unavailable'
          panel.setAttribute('aria-busy', 'false')
          panel.textContent = error?.message || 'Tracklist and streaming links are unavailable right now. You can still save and retry later.'
        }
      } finally {
        if (previewRequest === controller) previewRequest = null
      }
    }

    const revokeThumbnails = () => {
      for (const url of thumbnailUrls) URL.revokeObjectURL(url)
      thumbnailUrls = []
    }

    const releaseArtworkFor = release => {
      if (!release?.id || typeof artwork !== 'function') return Promise.resolve(null)
      if (!releaseArtworkCache.has(release.id)) {
        releaseArtworkCache.set(release.id, Promise.resolve().then(() => artwork(release.id)))
      }
      return releaseArtworkCache.get(release.id)
    }

    const groupArtworkFor = releaseGroupId => {
      if (!releaseGroupId || typeof groupArtwork !== 'function') return Promise.resolve(null)
      if (!groupArtworkCache.has(releaseGroupId)) {
        groupArtworkCache.set(releaseGroupId, Promise.resolve().then(() => groupArtwork(releaseGroupId)))
      }
      return groupArtworkCache.get(releaseGroupId)
    }

    const coverFor = release => {
      if (!release?.id || typeof artwork !== 'function') return Promise.resolve({ blob: null, source: null })
      if (!coverCache.has(release.id)) {
        coverCache.set(release.id, (async () => {
          let ownError = null
          try {
            const own = await releaseArtworkFor(release)
            if (own) return { blob: own, source: 'release' }
          } catch (error) {
            ownError = error
          }
          if (release.releaseGroupId) {
            try {
              const canonical = await groupArtworkFor(release.releaseGroupId)
              if (canonical) return { blob: canonical, source: 'release-group' }
            } catch (error) {
              if (!ownError) ownError = error
            }
          }
          if (ownError) throw ownError
          return { blob: null, source: null }
        })())
      }
      return coverCache.get(release.id)
    }

    const thumbnailFor = group => {
      const preferred = group.editions?.[0]
      if (group.releaseGroupId && typeof groupArtwork === 'function') {
        return groupArtworkFor(group.releaseGroupId)
          .then(blob => blob || releaseArtworkFor(preferred))
          .catch(() => releaseArtworkFor(preferred))
      }
      return releaseArtworkFor(preferred)
    }

    const setPressed = (groupIndex, expandedIndex = groupIndex) => {
      for (const button of resultsNode.querySelectorAll('.album-result')) {
        const buttonGroup = Number(button.dataset.groupIndex)
        const active = buttonGroup === groupIndex
        button.setAttribute('aria-pressed', String(active))
        if (expandable) button.setAttribute('aria-expanded', String(active && buttonGroup === expandedIndex))
      }
    }

    const updateCard = (groupIndex, group, edition) => {
      const card = resultsNode.querySelector('.album-group[data-group-index="' + groupIndex + '"]')
      if (!card) return
      const button = card.querySelector('.album-result')
      button.setAttribute('aria-pressed', 'true')
      button.querySelector('.album-result-artist').textContent = edition.artist || group.artist
      button.querySelector('.album-result-meta').textContent = groupMeta(group, edition)
      button.querySelector('.album-result-edition').textContent = editionLabel(edition)
    }

    const selectEdition = (groupIndex, editionIndex, { toggle = false } = {}) => {
      const group = groups[groupIndex]
      const edition = group?.editions?.[editionIndex]
      if (!group || !edition) return
      const alreadySelected = selected?.groupIndex === groupIndex && selected?.editionIndex === editionIndex
      if (toggle && alreadySelected && activePreview && !activePreview.hidden) {
        previewRun += 1
        hidePreviews()
        setPressed(groupIndex, -1)
        return
      }
      selections.set(groupIndex, editionIndex)
      const target = { ...edition, groupIndex, editionIndex }
      selected = target
      const run = ++selectionRun
      applying = true
      title.value = edition.title
      title.dispatchEvent(new Event('input', { bubbles: true }))
      title.dispatchEvent(new Event('change', { bubbles: true }))
      artist.value = edition.artist
      artist.dispatchEvent(new Event('input', { bubbles: true }))
      artist.dispatchEvent(new Event('change', { bubbles: true }))
      applying = false
      hidePreviews()
      setPressed(groupIndex, expandable ? groupIndex : -1)
      updateCard(groupIndex, group, edition)
      if (expandable) loadPreview(target)
      status.dataset.kind = 'checking'
      status.textContent = edition.title + ' by ' + edition.artist + ' filled into this form. Checking for front artwork…'
      const fallbackEdition = Boolean(edition.provider && edition.provider !== 'musicbrainz')
      const providerName = edition.provider === 'deezer' ? 'Deezer' : 'Apple iTunes'
      coverFor(edition).then(({ blob }) => {
        if (run !== selectionRun) return
        if (blob) {
          status.dataset.kind = fallbackEdition ? 'preview-art' : 'ready'
          status.textContent = fallbackEdition
            ? edition.title + ' by ' + edition.artist + ' preview artwork is ready from ' + providerName + '. Artwork is not copied on save; its available tracklist and provider link will be saved.'
            : artworkAction === 'replace'
              ? edition.title + ' by ' + edition.artist + ' is ready. Its Cover Art Archive image will replace this cover when you save.'
              : edition.title + ' by ' + edition.artist + ' is ready. Front artwork will be added when you save.'
        } else {
          status.dataset.kind = fallbackEdition ? 'preview-no-art' : 'no-art'
          status.textContent = fallbackEdition
            ? edition.title + ' by ' + edition.artist + ' is ready from ' + providerName + '. No preview artwork was found. Its available tracklist and provider link will be saved; upload a cover if needed.'
            : artworkAction === 'replace'
              ? edition.title + ' by ' + edition.artist + ' has no Cover Art Archive image. Choose another edition or upload a cover.'
              : edition.title + ' by ' + edition.artist + ' is ready. No front artwork was found for this edition. Save without artwork or upload a cover.'
        }
      }).catch(error => {
        if (run !== selectionRun) return
        status.dataset.kind = 'art-error'
        status.textContent = fallbackEdition
          ? 'Artwork preview is unavailable. Your edits are still here; the available tracklist and Apple Music link can still be saved.'
          : artworkAction === 'replace'
            ? 'Cover Art Archive artwork is unavailable for that edition. Choose another edition or upload a cover.'
            : error?.message || 'Front artwork is unavailable. Your edits are still here. Save without artwork or upload a cover.'
      })
    }

    const loadThumbnails = token => {
      for (const [groupIndex, group] of groups.slice(0, MAX_VISIBLE_GROUPS).entries()) {
        const slot = resultsNode.querySelector('.album-thumbnail[data-group-index="' + groupIndex + '"]')
        if (!slot) continue
        thumbnailFor(group).then(blob => {
          if (token !== searchRun || !slot.isConnected) return
          const fallback = slot.querySelector('.album-thumbnail-fallback')
          const image = slot.querySelector('.album-thumbnail-image')
          if (!blob) {
            fallback.textContent = 'No cover'
            slot.dataset.cover = 'missing'
            return
          }
          const url = URL.createObjectURL(blob)
          thumbnailUrls.push(url)
          image.src = url
          image.hidden = false
          fallback.hidden = true
          slot.dataset.cover = 'ready'
        }).catch(() => {
          if (token !== searchRun || !slot.isConnected) return
          slot.querySelector('.album-thumbnail-fallback').textContent = 'No cover'
          slot.dataset.cover = 'missing'
        })
      }
    }

    const renderResults = token => {
      const visibleGroups = groups.slice(0, MAX_VISIBLE_GROUPS)
      resultsNode.innerHTML = visibleGroups.map((group, groupIndex) => {
        const editionIndex = selections.get(groupIndex) ?? 0
        const edition = group.editions[editionIndex] || group.editions[0]
        const options = group.editions.map((item, index) =>
          '<option value="' + index + '"' + (index === editionIndex ? ' selected' : '') + '>' +
          esc(editionOptionLabel(item)) + '</option>'
        ).join('')
        const editionCount = group.editions.length
        return `<article class="album-group" data-group-index="${groupIndex}">
          <span class="album-thumbnail" data-group-index="${groupIndex}" data-cover="loading" aria-hidden="true">
            <span class="album-thumbnail-fallback">Cover</span>
            <img class="album-thumbnail-image" alt="" hidden>
          </span>
          <div class="album-group-body">
            <button type="button" class="album-result" id="album-result-${groupIndex}" data-group-index="${groupIndex}" aria-pressed="false"${expandable ? ` aria-expanded="false" aria-controls="album-release-preview-${groupIndex}"` : ''}>
              <strong class="album-result-title">${esc(group.title)}</strong>
              <span class="album-result-artist">${esc(edition.artist || group.artist)}</span>
              <span class="album-result-meta">${esc(groupMeta(group, edition))}</span>
              <span class="album-result-edition">${esc(editionLabel(edition))}</span>
            </button>
          </div>
          ${editionCount > 1 ? `<label class="album-edition-picker" for="album-editions-${groupIndex}">Other editions
            <span>${editionCount} editions</span>
            <select id="album-editions-${groupIndex}" class="album-edition-select" data-edition-select="${groupIndex}" aria-label="Other editions for ${esc(group.title)}">${options}</select>
          </label>` : ''}
          <div class="album-preview-slot" data-release-preview-slot="${groupIndex}" hidden>
            <div id="album-release-preview-${groupIndex}" class="release-preview" data-release-preview="${groupIndex}" aria-live="polite" hidden></div>
          </div>
        </article>`
      }).join('')
      loadThumbnails(token)
    }

    resultsNode.addEventListener('click', event => {
      const button = event.target.closest('.album-result')
      if (!button) return
      const groupIndex = Number(button.dataset.groupIndex)
      selectEdition(groupIndex, selections.get(groupIndex) ?? 0, {toggle: true})
    })
    resultsNode.addEventListener('change', event => {
      const picker = event.target.closest('[data-edition-select]')
      if (!picker) return
      const groupIndex = Number(picker.dataset.editionSelect)
      selectEdition(groupIndex, Number(picker.value))
    })

    const onManualEdit = () => {
      if (applying) return
      if (searching) {
        searchRun += 1
        searching = false
        searchButton.textContent = 'Search'
        root.querySelector('[data-album-search]')?.removeAttribute('aria-busy')
        status.dataset.kind = 'edited'
        status.textContent = 'Your edits are kept. Choose Search to refresh the matching releases.'
      } else if (selected) {
        const currentTitle = norm(title.value)
        const currentArtist = norm(artist.value)
        const selectedTitle = norm(selected.title)
        const selectedArtist = norm(selected.artist)
        if (stillMatches(selectedTitle, selectedArtist, currentTitle, currentArtist)) {
          if (previewRequest && (currentTitle !== selectedTitle || currentArtist !== selectedArtist)) {
            hidePreviews()
            setPressed(selected.groupIndex, -1)
          }
          status.dataset.kind = 'edited'
          status.textContent = 'Your edits are kept. Automatic artwork from the selected release will still be used unless you upload a cover or Search again.'
        } else {
          selected = null
          selectionRun += 1
          previewRun += 1
          manualMismatch = true
          hidePreviews()
          setPressed(-1, -1)
          status.dataset.kind = 'edited'
          status.textContent = 'Your changes are kept as manual entry. Choose Search to select a release and automatic artwork.'
        }
      } else if (initial.id) {
        const currentTitle = norm(title.value)
        const currentArtist = norm(artist.value)
        if (!stillMatches(initial.title, initial.artist, currentTitle, currentArtist)) {
          manualMismatch = true
          previewRun += 1
          hidePreviews()
        }
      }
    }
    title.addEventListener('input', onManualEdit)
    artist.addEventListener('input', onManualEdit)

    const runSearch = async () => {
      const titleQuery = title.value.trim().replace(/\s+/g, ' ')
      const artistQuery = artist.value.trim().replace(/\s+/g, ' ')
      if (!titleQuery && !artistQuery) {
        status.dataset.kind = 'validation'
        status.textContent = 'Enter an artist, an album, or both to search.'
        artist.focus()
        return
      }
      const run = ++searchRun
      if (noticeTimer) {
        clearTimeout(noticeTimer)
        noticeTimer = null
      }
      searching = true
      searchStarted = true
      manualMismatch = false
      selectionRun += 1
      previewRun += 1
      selected = null
      hidePreviews()
      groups = []
      selections.clear()
      revokeThumbnails()
      resultsNode.replaceChildren()
      searchButton.textContent = 'Searching…'
      root.querySelector('[data-album-search]')?.setAttribute('aria-busy', 'true')
      status.dataset.kind = 'searching'
      status.textContent = 'Searching MusicBrainz…'
      try {
        let payload = musicBrainzOnly ? null : readCachedSearch(artistQuery, titleQuery)
        const fromCache = Boolean(payload)
        if (!payload) {
          noticeTimer = setTimeout(() => {
            if (run !== searchRun || !searching) return
            status.dataset.kind = 'searching'
            status.textContent = musicBrainzOnly
              ? 'MusicBrainz is slow. Still searching for Cover Art Archive results…'
              : 'MusicBrainz is slow. Keeping this search open for a free backup catalog…'
          }, FALLBACK_NOTICE_MS)
          try {
            payload = await search({ artist: artistQuery, title: titleQuery })
          } finally {
            if (noticeTimer) {
              clearTimeout(noticeTimer)
              noticeTimer = null
            }
          }
          if (!musicBrainzOnly && Array.isArray(payload?.groups) && payload.groups.length) {
            writeCachedSearch(artistQuery, titleQuery, payload)
          }
        }
        if (run !== searchRun) return
        if (musicBrainzOnly && (payload?.fallback === true || Boolean(payload?.provider && payload.provider !== 'musicbrainz'))) {
          groups = []
          selections.clear()
          revokeThumbnails()
          resultsNode.replaceChildren()
          status.dataset.kind = 'unavailable'
          status.textContent = 'MusicBrainz results are unavailable right now. Nothing was changed. Try Search again or upload a cover.'
          return
        }
        groups = Array.isArray(payload?.groups) ? payload.groups : []
        if (!groups.length) {
          status.dataset.kind = 'no-results'
          status.textContent = 'No matching albums. Check the spelling, change a field, or save this manual entry.'
          return
        }
        renderResults(run)
        const shown = Math.min(groups.length, MAX_VISIBLE_GROUPS)
        const alternate = payload?.fallback === true || Boolean(payload?.provider && payload.provider !== 'musicbrainz')
        status.dataset.kind = alternate ? 'fallback-results' : 'results'
        const summary = groups.length > shown
          ? 'Showing the top ' + shown + ' of ' + groups.length + ' matching albums.'
          : groups.length + (groups.length === 1 ? ' album found' : ' albums found') + '.'
        status.textContent = (alternate
          ? 'MusicBrainz was slow or unavailable. A free backup catalog returned results. ' + summary + ' Choose one to preview its tracklist and save its available provider link.'
          : summary + ' Choose one to fill this form' + (groups.some(group => (group.editions?.length || 0) > 1) ? ', then open Other editions if needed.' : '.'))
          + (fromCache ? ' Loaded from this browser’s saved catalog cache.' : '')
      } catch (error) {
        if (run !== searchRun) return
        groups = []
        selections.clear()
        revokeThumbnails()
        resultsNode.replaceChildren()
        status.dataset.kind = 'error'
        status.textContent = error?.message || 'MusicBrainz is busy. Your artist and album are still here. Try Search again, or save manually.'
      } finally {
        if (run === searchRun) {
          searching = false
          searchButton.textContent = 'Search'
          root.querySelector('[data-album-search]')?.removeAttribute('aria-busy')
        }
      }
    }

    searchButton.addEventListener('click', runSearch)
    for (const field of [artist, title]) {
      field.addEventListener('keydown', event => {
        if (event.key !== 'Enter') return
        event.preventDefault()
        runSearch()
      })
    }
    const manualArtStatus = manual => {
      if (!manual) {
        if (status.dataset.kind === 'manual-art') {
          delete status.dataset.kind
          status.textContent = ''
        }
        return
      }
      selectionRun += 1
      status.dataset.kind = 'manual-art'
      status.textContent = selected
        ? musicBrainzOnly
          ? 'Manual cover selected. It will replace the selected MusicBrainz image when you save.'
          : 'Manual cover selected. It will be used instead of automatic artwork when you save.'
        : 'Manual cover selected. It will be uploaded when you save.'
    }
    art?.addEventListener('change', () => {
      manualArtStatus(Boolean(art.files?.length || art.dataset.imageSelected === 'true'))
    })
    art?.addEventListener('album-image-change', event => {
      manualArtStatus(event.detail?.selected ?? Boolean(art.files?.length || art.dataset.imageSelected === 'true'))
    })
    const dialog = root.closest?.('dialog')
    const cancelPreview = () => previewRequest?.abort()
    window.addEventListener('pagehide', cancelPreview, {once: true})
    dialog?.addEventListener('close', () => {
      window.removeEventListener('pagehide', cancelPreview)
      hidePreviews()
      revokeThumbnails()
    }, { once: true })

    if (restoredSelection?.id && restoredSelection?.title && restoredSelection?.artist &&
        stillMatches(norm(restoredSelection.title), norm(restoredSelection.artist), norm(title.value), norm(artist.value))) {
      selected = {...restoredSelection, groupIndex: 0, editionIndex: 0}
      groups = [{...restoredSelection, editions: [restoredSelection]}]
      searchStarted = true
      status.dataset.kind = 'restored'
      status.textContent = restoredSelection.title + ' by ' + restoredSelection.artist + ' was restored with this draft.'
      renderResults(searchRun)
      setPressed(0, expandable ? 0 : -1)
      if (expandable) loadPreview(selected)
    }

    return {
      selected: () => selected,
      selection: () => selected ? {
        id: selected.id,
        title: selected.title,
        artist: selected.artist,
        releaseGroupId: selected.releaseGroupId || '',
        provider: selected.provider || 'musicbrainz',
        date: selected.date || '',
        year: selected.year || '',
        country: selected.country || '',
        formats: Array.isArray(selected.formats) ? selected.formats.slice(0, 8) : [],
        disambiguation: selected.disambiguation || '',
        primaryType: selected.primaryType || '',
        trackCount: Number.isInteger(selected.trackCount) ? selected.trackCount : 0,
        label: selected.label || '',
        catalogNumber: selected.catalogNumber || ''
      } : null,
      releaseId: () => selected?.id || (stillInitial() || (!searchStarted && !manualMismatch && stillMatches(initial.title, initial.artist, norm(title.value), norm(artist.value))) ? initial.id : ''),
      artworkBlob: () => selected && (!selected.provider || selected.provider === 'musicbrainz')
        ? coverFor(selected).then(result => result.blob)
        : Promise.resolve(null)
    }
  }

  globalThis.AlbumSearch = Object.freeze({ albumSearchMarkup, installAlbumSearch, editionLabel })
})()
