(() => {
  'use strict'

  const esc = value => String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

  const trackCount = tracks => tracks.length + (tracks.length === 1 ? ' track' : ' tracks')
  const discCount = tracks => new Set(tracks.map(track => track.discNumber || 1)).size

  function trackLabel(track, tracks = []) {
    const multiDisc = new Set(tracks.map(item => item.discNumber || 1)).size > 1
    const number = String(track.number || track.position || '').trim()
    return (multiDisc ? 'Disc ' + (track.discNumber || 1) + ' · ' : '') +
      (number ? number + '. ' : '') + String(track.title || '').trim()
  }

  function duration(milliseconds) {
    if (!Number.isInteger(milliseconds) || milliseconds < 0) return ''
    const seconds = Math.round(milliseconds / 1000)
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
  }

  function tracklistMarkup(tracks = []) {
    if (!tracks.length) return ''
    const groups = new Map()
    for (const track of tracks) {
      const disc = track.discNumber || 1
      if (!groups.has(disc)) groups.set(disc, [])
      groups.get(disc).push(track)
    }
    const multiDisc = groups.size > 1
    return [...groups.entries()].map(([disc, items]) => `
      <section class="track-disc" data-disc="${esc(disc)}">
        ${multiDisc ? `<h4>Disc ${esc(disc)}</h4>` : ''}
        <ol class="track-list">
          ${items.map(track => `<li>
            <span class="track-number">${esc(track.number || track.position || '')}</span>
            <span class="track-title">${esc(track.title)}</span>
            <span class="track-length">${esc(duration(track.lengthMs))}</span>
          </li>`).join('')}
        </ol>
      </section>`).join('')
  }

  function streamingLinksMarkup(details, {canAddLinks = false} = {}) {
    let hasLink = false
    const link = (provider, label) => {
      const item = details?.streaming?.[provider]
      const url = typeof item === 'string' ? item : item?.url || ''
      if (url) {
        hasLink = true
        return `<div class="streaming-provider" data-streaming-row="${provider}">
          <span class="streaming-provider-status"><strong>${label}</strong> · available</span>
          <a class="streaming-link" data-streaming-provider="${provider}" data-history-link="${provider}" data-history-week="${esc(details?.week ?? '')}" href="${esc(url)}" target="_blank" rel="noreferrer" aria-label="Open ${label} album in a new tab">Open ↗</a>
        </div>`
      }
      const reason = details?.status === 'ready'
        ? 'not linked on MusicBrainz'
        : details?.status === 'unavailable'
          ? 'MusicBrainz unavailable'
          : 'link not added yet'
      const action = canAddLinks
        ? `<button type="button" class="streaming-add-button" data-add-streaming-link="${provider}" aria-label="Add ${label} link">Add link</button>`
        : ''
      return `<div class="streaming-provider" data-streaming-row="${provider}">
        <span class="streaming-provider-status streaming-missing" data-streaming-provider="${provider}"><strong>${label}</strong> · ${reason}</span>
        ${action}
      </div>`
    }
    const providers = link('spotify', 'Spotify') + link('appleMusic', 'Apple Music')
    return `<div class="streaming-links" role="group" aria-label="Streaming links">
      <strong>Streaming</strong>
      ${hasLink ? '<p class="history-click-note">Opening a listening link records a shared click for this album. It is not a play count.</p>' : ''}
      <div class="streaming-provider-list">${providers}</div>
    </div>`
  }

  function releaseExtrasMarkup(details, options = {}) {
    const tracks = Array.isArray(details?.tracks) ? details.tracks : []
    const missingTracklist = details?.status === 'unavailable'
      ? '<p class="tracklist-unavailable">Tracklist unavailable from MusicBrainz right now. Free-text favorites still work.</p>'
      : details?.status === 'ready' && !tracks.length
        ? '<p class="tracklist-unavailable">This release has no tracks listed on MusicBrainz. Free-text favorites still work.</p>'
        : ''
    const tracklist = tracks.length
      ? `<details class="tracklist-panel" open>
          <summary>Tracklist <span>${trackCount(tracks)} · ${discCount(tracks)} ${discCount(tracks) === 1 ? 'disc' : 'discs'}</span></summary>
          <div class="tracklist-scroll">${tracklistMarkup(tracks)}</div>
        </details>`
      : missingTracklist
    return `<section class="release-extras" aria-label="Tracklist and streaming links">
      ${streamingLinksMarkup(details, options)}
      ${tracklist}
    </section>`
  }

  function manualLinkField(provider, label, hint, existing) {
    const id = provider === 'spotify' ? 'manualSpotify' : 'manualAppleMusic'
    const helpId = id + '-help'
    const value = existing?.source === 'manual' ? existing.url || '' : ''
    const automatic = existing?.source === 'musicbrainz' && existing.url ? existing.url : ''
    const automaticHint = automatic
      ? ` Found on MusicBrainz: <a href="${esc(automatic)}" target="_blank" rel="noreferrer">open ${label}</a>. Leave blank to keep it, or enter another link to override it.`
      : ''
    return `<label for="${id}">${label} link <span class="field-hint">Optional · album link</span>
        <input id="${id}" name="${id}" type="url" maxlength="1000" inputmode="url" autocomplete="off" spellcheck="false" value="${esc(value)}" placeholder="${provider === 'spotify' ? 'https://open.spotify.com/album/…' : 'https://music.apple.com/…/album/…'}" aria-describedby="${helpId}">
      </label>
      <p class="streaming-field-help" id="${helpId}">${hint}${automaticHint}</p>`
  }

  function manualLinksMarkup(details) {
    const streaming = details?.streaming || {}
    const baseHint = details?.status === 'unavailable'
      ? ' MusicBrainz was unavailable. You can enter a link manually or leave it blank and retry later.'
      : details?.status === 'ready'
        ? ' Not found in the selected release’s MusicBrainz relationships. You can add the album link manually.'
        : ' Only the selector or owner can add streaming links, before the first reaction locks album details.'
    return `<section class="streaming-fields" aria-labelledby="streaming-fields-title">
      <h3 id="streaming-fields-title">Streaming links</h3>
      ${manualLinkField('spotify', 'Spotify', baseHint, streaming.spotify)}
      ${manualLinkField('appleMusic', 'Apple Music', baseHint, streaming.appleMusic)}
    </section>`
  }

  function favoriteTrackMarkup(review, details) {
    const current = String(review?.track || '')
    const tracks = Array.isArray(details?.tracks) ? details.tracks : []
    const labels = [...new Set(tracks.map(track => trackLabel(track, tracks)).filter(Boolean))]
      .filter(label => label.length <= 180)
    const picker = labels.length
      ? `<label for="favorite-track-choice">Choose from this tracklist <span class="field-hint">Optional</span>
          <select id="favorite-track-choice" name="favoriteChoice">
            <option value="">No tracklist choice</option>
            ${labels.map(label => `<option value="${esc(label)}"${label === current ? ' selected' : ''}>${esc(label)}</option>`).join('')}
          </select>
        </label>`
      : ''
    const hint = labels.length
      ? 'Pick a track from the selected edition or type any favorite below. Editing the text keeps it as a free-text favorite.'
      : details?.status === 'unavailable'
        ? 'The tracklist is unavailable right now. Free-text favorites still save and can be edited later.'
        : 'Type any favorite track. This album has no imported MusicBrainz tracklist.'
    return `<div class="favorite-track-fields" data-favorite-track-fields>
      ${picker}
      <label for="track-field">Favorite track <span class="field-hint">Optional</span>
        <input id="track-field" name="track" type="text" maxlength="180" value="${esc(current)}" placeholder="What should we play again?">
      </label>
      <p class="favorite-track-hint">${hint}</p>
    </div>`
  }

  function installFavoritePicker(root) {
    const select = root?.querySelector?.('#favorite-track-choice')
    const input = root?.querySelector?.('#track-field')
    if (!select || !input) return
    input.dataset.fromPicker = select.value ? 'true' : 'false'
    select.addEventListener('change', () => {
      if (select.value) input.value = select.value
      else if (input.dataset.fromPicker === 'true') input.value = ''
      input.dataset.fromPicker = select.value ? 'true' : 'false'
    })
    input.addEventListener('input', () => {
      input.dataset.fromPicker = 'false'
      if (select.value && select.value !== input.value) select.value = ''
    })
  }

  globalThis.AlbumRelease = Object.freeze({
    trackLabel,
    tracklistMarkup,
    streamingLinksMarkup,
    releaseExtrasMarkup,
    manualLinksMarkup,
    favoriteTrackMarkup,
    installFavoritePicker
  })
})()
