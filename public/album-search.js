(() => {
  'use strict'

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

  function albumSearchMarkup() {
    return `
      <section class="album-lookup" data-album-search aria-labelledby="album-lookup-title">
        <div class="album-lookup-heading">
          <strong id="album-lookup-title">Find a release</strong>
          <span>MusicBrainz · optional</span>
        </div>
        <label for="album-search-query">Search by artist or album title
          <span class="field-hint">Choose an edition to fill the fields and add its front cover. You can still edit or enter everything manually.</span>
          <span class="album-search-row">
            <input id="album-search-query" type="search" maxlength="160" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Artist or album">
            <button id="album-search-button" class="album-search-action" type="button">Search</button>
          </span>
        </label>
        <p id="album-search-status" class="album-search-status" role="status" aria-live="polite"></p>
        <div id="album-search-results" class="album-results" role="region" aria-label="MusicBrainz release results"></div>
      </section>`
  }

  function installAlbumSearch(root, { search, artwork, titleField, artistField, artField } = {}) {
    const queryField = root.querySelector('#album-search-query')
    const searchButton = root.querySelector('#album-search-button')
    const status = root.querySelector('#album-search-status')
    const resultsNode = root.querySelector('#album-search-results')
    const title = titleField ?? root.querySelector('[name="title"]')
    const artist = artistField ?? root.querySelector('[name="artist"]')
    const art = artField ?? root.querySelector('[name="art"]')
    if (!queryField || !searchButton || !status || !resultsNode || typeof search !== 'function') {
      throw Error('Album search needs its form fields and search adapter')
    }

    let results = []
    let selected = null
    let searchRun = 0
    let selectionRun = 0
    const artworkCache = new Map()

    const artworkFor = release => {
      if (!release?.id || release.hasFrontArt === false || typeof artwork !== 'function') {
        return Promise.resolve(null)
      }
      if (!artworkCache.has(release.id)) {
        artworkCache.set(release.id, Promise.resolve().then(() => artwork(release.id)))
      }
      return artworkCache.get(release.id)
    }

    const renderResults = () => {
      resultsNode.innerHTML = results.map((release, index) => {
        const details = editionLabel(release)
        const cover = release.hasFrontArt ? 'Front artwork available' : 'No front artwork listed'
        return `<button type="button" class="album-result" data-release-index="${index}" aria-pressed="false">
          <strong class="album-result-title">${esc(release.title)}</strong>
          <span class="album-result-artist">${esc(release.artist)}</span>
          ${details ? `<span class="album-result-edition">${esc(details)}</span>` : ''}
          <span class="album-result-cover">${cover}</span>
        </button>`
      }).join('')
    }

    const selectRelease = release => {
      selected = release
      selectionRun += 1
      const run = selectionRun
      title.value = release.title
      title.dispatchEvent(new Event('input', { bubbles: true }))
      title.dispatchEvent(new Event('change', { bubbles: true }))
      artist.value = release.artist
      artist.dispatchEvent(new Event('input', { bubbles: true }))
      artist.dispatchEvent(new Event('change', { bubbles: true }))
      title.focus({ preventScroll: true })
      title.scrollIntoView?.({ block: 'center' })
      for (const button of resultsNode.querySelectorAll('.album-result')) {
        button.setAttribute('aria-pressed', String(Number(button.dataset.releaseIndex) === results.indexOf(release)))
      }
      if (release.hasFrontArt === false) {
        status.textContent = `${release.title} by ${release.artist} filled from the release. No front artwork is listed for this edition; save without artwork or upload a cover.`
        return
      }
      if (typeof artwork !== 'function') {
        status.textContent = `${release.title} by ${release.artist} filled from the release.`
        return
      }
      status.textContent = `${release.title} by ${release.artist} filled from the release. Front artwork will be added when you save.`
      artworkFor(release).then(blob => {
        if (run !== selectionRun || !blob) return
        status.textContent = `${release.title} by ${release.artist} filled from the release. Front artwork is ready and will be added when you save.`
      }).catch(() => {
        if (run !== selectionRun) return
        status.textContent = `Album and artist filled. Front artwork is unavailable — save without it or upload a cover.`
      })
    }

    resultsNode.addEventListener('click', event => {
      const button = event.target.closest('.album-result')
      if (!button) return
      const release = results[Number(button.dataset.releaseIndex)]
      if (release) selectRelease(release)
    })

    const runSearch = async () => {
      const query = queryField.value.trim().replace(/\s+/g, ' ')
      if (query.length < 2) {
        status.textContent = 'Enter at least two characters to search.'
        queryField.focus()
        return
      }
      const run = ++searchRun
      selectionRun += 1
      selected = null
      results = []
      resultsNode.replaceChildren()
      searchButton.disabled = true
      searchButton.textContent = 'Searching…'
      status.textContent = 'Searching MusicBrainz…'
      root.querySelector('[data-album-search]')?.setAttribute('aria-busy', 'true')
      try {
        const payload = await search(query)
        if (run !== searchRun) return
        results = Array.isArray(payload) ? payload : Array.isArray(payload?.releases) ? payload.releases : []
        if (!results.length) {
          status.textContent = 'No matching releases. Check the spelling or enter the album manually.'
          return
        }
        renderResults()
        status.textContent = `${results.length} ${results.length === 1 ? 'release' : 'releases'} found. Choose an edition to fill the album and artist.`
      } catch (error) {
        if (run !== searchRun) return
        results = []
        resultsNode.replaceChildren()
        status.textContent = error?.message || 'Album search is unavailable. Enter the album manually.'
      } finally {
        if (run === searchRun) {
          searchButton.disabled = false
          searchButton.textContent = 'Search'
          root.querySelector('[data-album-search]')?.removeAttribute('aria-busy')
        }
      }
    }

    searchButton.addEventListener('click', runSearch)
    queryField.addEventListener('keydown', event => {
      if (event.key !== 'Enter') return
      event.preventDefault()
      runSearch()
    })
    art?.addEventListener('change', () => {
      if (!art.files?.length) return
      status.textContent = selected
        ? 'Manual cover selected. It will be used instead of automatic artwork when you save.'
        : 'Manual cover selected. It will be uploaded when you save.'
    })

    return {
      selected: () => selected,
      artworkBlob: () => selected ? artworkFor(selected) : Promise.resolve(null)
    }
  }

  globalThis.AlbumSearch = Object.freeze({ albumSearchMarkup, installAlbumSearch, editionLabel })
})()
