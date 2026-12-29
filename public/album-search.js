(() => {
  'use strict'

  const MAX_VISIBLE_GROUPS = 8
  const esc = value => String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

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

  function albumSearchMarkup({ title = '', artist = '' } = {}) {
    return `
      <section class="album-lookup" data-album-search aria-labelledby="album-lookup-title">
        <div class="album-lookup-heading">
          <strong id="album-lookup-title">Find a release</strong>
          <span>MusicBrainz · optional</span>
        </div>
        <div class="album-search-fields">
          <label for="album-artist-field">Artist
            <input id="album-artist-field" name="artist" type="text" maxlength="180" value="${esc(artist)}" placeholder="Who made it?" required>
          </label>
          <label for="album-title-field">Album
            <input id="album-title-field" name="title" type="text" maxlength="180" value="${esc(title)}" placeholder="Title of the record" required>
          </label>
        </div>
        <div class="album-search-actions">
          <span class="album-search-hint">Type an artist, an album, or both. Selecting a release fills this same form, and your edits are kept if search is unavailable.</span>
          <button id="album-search-button" class="album-search-action" type="button">Search</button>
        </div>
        <p id="album-search-status" class="album-search-status" role="status" aria-live="polite"></p>
        <div id="album-release-preview" class="release-preview" aria-live="polite" hidden></div>
        <div id="album-search-results" class="album-results" role="region" aria-label="MusicBrainz album results"></div>
      </section>`
  }

  function installAlbumSearch(root, { search, artwork, groupArtwork, releaseLookup, initialReleaseId = '', titleField, artistField, artField } = {}) {
    const searchButton = root.querySelector('#album-search-button')
    const status = root.querySelector('#album-search-status')
    const resultsNode = root.querySelector('#album-search-results')
    const previewNode = root.querySelector('#album-release-preview')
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
    let searching = false
    let applying = false
    let searchStarted = false
    let manualMismatch = false
    let thumbnailUrls = []
    const selections = new Map()
    const releaseArtworkCache = new Map()
    const groupArtworkCache = new Map()
    const coverCache = new Map()
    const norm = value => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ')
    const initial = {
      id: typeof initialReleaseId === 'string' ? initialReleaseId : '',
      title: norm(title.value),
      artist: norm(artist.value)
    }
    const stillInitial = () => Boolean(initial.id) &&
      norm(title.value) === initial.title &&
      norm(artist.value) === initial.artist
    const stillMatches = (selectedTitle, selectedArtist, currentTitle, currentArtist) =>
      currentTitle.includes(selectedTitle) || selectedTitle.includes(currentTitle) ||
      currentArtist === selectedArtist

    const hidePreview = () => {
      if (!previewNode) return
      previewNode.hidden = true
      previewNode.replaceChildren()
      delete previewNode.dataset.state
    }

    const renderPreview = details => {
      if (!previewNode) return
      const tracks = Array.isArray(details?.tracks) ? details.tracks : []
      const discs = new Set(tracks.map(track => track.discNumber || 1)).size
      const albumRelease = globalThis.AlbumRelease
      const tracklist = tracks.length
        ? '<div class="tracklist-scroll">' + (albumRelease?.tracklistMarkup?.(tracks) ?? tracks.map(track =>
            '<p>' + esc(track.title) + '</p>').join('')) + '</div>'
        : details?.status === 'unavailable'
          ? '<p class="tracklist-unavailable">Tracklist unavailable right now. You can still save; retry by editing the album later.</p>'
          : '<p class="tracklist-unavailable">No tracks are listed on this MusicBrainz release. Free-text favorites still work.</p>'
      previewNode.dataset.state = 'ready'
      previewNode.innerHTML = `
        <div class="release-preview-heading">
          <strong>${esc(details?.title || 'Selected edition')}</strong>
          <span>${tracks.length ? tracks.length + (tracks.length === 1 ? ' track' : ' tracks') + ' · ' + discs + (discs === 1 ? ' disc' : ' discs') : 'Tracklist not available'}</span>
        </div>
        ${tracklist}
        ${albumRelease?.streamingLinksMarkup?.(details) ?? ''}`
    }

    const loadPreview = edition => {
      if (!previewNode || typeof releaseLookup !== 'function') return
      const run = ++previewRun
      previewNode.hidden = false
      previewNode.dataset.state = 'loading'
      previewNode.innerHTML = '<p class="release-preview-loading">Loading tracklist and streaming links…</p>'
      Promise.resolve()
        .then(() => releaseLookup(edition.id))
        .then(details => {
          if (run !== previewRun || selected?.id !== edition.id) return
          renderPreview(details)
        })
        .catch(error => {
          if (run !== previewRun || selected?.id !== edition.id) return
          previewNode.dataset.state = 'unavailable'
          previewNode.innerHTML = '<p class="tracklist-unavailable">' + esc(error?.message || 'Tracklist and streaming links are unavailable right now. You can still save and retry later.') + '</p>'
        })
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

    const setPressed = groupIndex => {
      for (const button of resultsNode.querySelectorAll('.album-result')) {
        button.setAttribute('aria-pressed', String(Number(button.dataset.groupIndex) === groupIndex))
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

    const selectEdition = (groupIndex, editionIndex, { focus = true } = {}) => {
      const group = groups[groupIndex]
      const edition = group?.editions?.[editionIndex]
      if (!group || !edition) return
      selections.set(groupIndex, editionIndex)
      selected = { ...edition, groupIndex, editionIndex }
      const run = ++selectionRun
      applying = true
      title.value = edition.title
      title.dispatchEvent(new Event('input', { bubbles: true }))
      title.dispatchEvent(new Event('change', { bubbles: true }))
      artist.value = edition.artist
      artist.dispatchEvent(new Event('input', { bubbles: true }))
      artist.dispatchEvent(new Event('change', { bubbles: true }))
      applying = false
      setPressed(groupIndex)
      updateCard(groupIndex, group, edition)
      loadPreview(edition)
      if (focus) {
        title.focus({ preventScroll: true })
        title.scrollIntoView?.({ block: 'center' })
      }
      status.dataset.kind = 'checking'
      status.textContent = edition.title + ' by ' + edition.artist + ' filled into this form. Checking for front artwork…'
      coverFor(edition).then(({ blob }) => {
        if (run !== selectionRun) return
        if (blob) {
          status.dataset.kind = 'ready'
          status.textContent = edition.title + ' by ' + edition.artist + ' is ready. Front artwork will be added when you save.'
        } else {
          status.dataset.kind = 'no-art'
          status.textContent = edition.title + ' by ' + edition.artist + ' is ready. No front artwork was found for this edition. Save without artwork or upload a cover.'
        }
      }).catch(error => {
        if (run !== selectionRun) return
        status.dataset.kind = 'art-error'
        status.textContent = error?.message || 'Front artwork is unavailable. Your edits are still here. Save without artwork or upload a cover.'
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
            <button type="button" class="album-result" data-group-index="${groupIndex}" aria-pressed="${selected?.groupIndex === groupIndex}">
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
        </article>`
      }).join('')
      loadThumbnails(token)
    }

    resultsNode.addEventListener('click', event => {
      const button = event.target.closest('.album-result')
      if (!button) return
      const groupIndex = Number(button.dataset.groupIndex)
      selectEdition(groupIndex, selections.get(groupIndex) ?? 0)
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
          status.dataset.kind = 'edited'
          status.textContent = 'Your edits are kept. Automatic artwork from the selected release will still be used unless you upload a cover or Search again.'
        } else {
          selected = null
          selectionRun += 1
          previewRun += 1
          manualMismatch = true
          hidePreview()
          for (const button of resultsNode.querySelectorAll('.album-result')) button.setAttribute('aria-pressed', 'false')
          status.dataset.kind = 'edited'
          status.textContent = 'Your changes are kept as manual entry. Choose Search to select a release and automatic artwork.'
        }
      } else if (initial.id) {
        const currentTitle = norm(title.value)
        const currentArtist = norm(artist.value)
        if (!stillMatches(initial.title, initial.artist, currentTitle, currentArtist)) {
          manualMismatch = true
          previewRun += 1
          hidePreview()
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
      searching = true
      searchStarted = true
      manualMismatch = false
      selectionRun += 1
      previewRun += 1
      selected = null
      hidePreview()
      groups = []
      selections.clear()
      revokeThumbnails()
      resultsNode.replaceChildren()
      searchButton.textContent = 'Searching…'
      root.querySelector('[data-album-search]')?.setAttribute('aria-busy', 'true')
      status.dataset.kind = 'searching'
      status.textContent = 'Searching MusicBrainz…'
      try {
        const payload = await search({ artist: artistQuery, title: titleQuery })
        if (run !== searchRun) return
        groups = Array.isArray(payload?.groups) ? payload.groups : []
        if (!groups.length) {
          status.dataset.kind = 'no-results'
          status.textContent = 'No matching albums. Check the spelling, change a field, or save this manual entry.'
          return
        }
        renderResults(run)
        const shown = Math.min(groups.length, MAX_VISIBLE_GROUPS)
        status.dataset.kind = 'results'
        status.textContent = groups.length > shown
          ? 'Showing the top ' + shown + ' of ' + groups.length + ' matching albums. Choose one to fill this form, then open Other editions if needed.'
          : groups.length + (groups.length === 1 ? ' album found' : ' albums found') + '. Choose one to fill this form, then open Other editions if needed.'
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
    art?.addEventListener('change', () => {
      if (!art.files?.length) return
      selectionRun += 1
      status.dataset.kind = 'manual-art'
      status.textContent = selected
        ? 'Manual cover selected. It will be used instead of automatic artwork when you save.'
        : 'Manual cover selected. It will be uploaded when you save.'
    })
    const dialog = root.closest?.('dialog')
    dialog?.addEventListener('close', revokeThumbnails, { once: true })

    return {
      selected: () => selected,
      releaseId: () => selected?.id || (stillInitial() || (!searchStarted && !manualMismatch) ? initial.id : ''),
      artworkBlob: () => selected ? coverFor(selected).then(result => result.blob) : Promise.resolve(null)
    }
  }

  globalThis.AlbumSearch = Object.freeze({ albumSearchMarkup, installAlbumSearch, editionLabel })
})()
