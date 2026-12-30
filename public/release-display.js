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
    if (globalThis.AlbumTrackMarks?.trackLabel) return globalThis.AlbumTrackMarks.trackLabel(track, tracks)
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

  function joinedNames(names) {
    if (!names.length) return ''
    return names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names.at(-1)
  }

  function memberBadge(member, role, marks) {
    const helper = globalThis.AlbumTrackMarks || {}
    const hue = Number(helper.memberHue?.(member) ?? (38 + member * 137.508) % 360)
    const name = helper.memberName?.(marks.members, member) || String(marks.members?.[member] || 'Member ' + (member + 1))
    const initials = helper.memberInitials?.(marks.members, member) || name.slice(0, 2).toUpperCase()
    return `<span class="track-member" data-member="${esc(member)}" data-member-hue="${esc(hue)}" data-member-role="${esc(role)}" style="--member-hue:${esc(hue)}" title="${esc(name)}" aria-hidden="true">${esc(initials)}</span>`
  }

  function trackMarkRowMarkup(track, trackId, tracks, marks) {
    if (!marks || !trackId) return ''
    const helper = globalThis.AlbumTrackMarks || {}
    const label = trackLabel(track, tracks)
    const likes = [...new Set((marks.likes || [])
      .filter(row => row?.week === marks.week && row?.trackId === trackId)
      .map(row => row.member)
      .filter(Number.isInteger))].toSorted((a, b) => a - b)
    const favorites = [...new Set((marks.reactions || [])
      .filter(row => row?.week === marks.week && String(row?.track ?? '') === label)
      .map(row => row.member)
      .filter(Number.isInteger))].toSorted((a, b) => a - b)
    const namesFor = members => joinedNames(members.map(member =>
      helper.memberName?.(marks.members, member) || String(marks.members?.[member] || 'Member ' + (member + 1))))
    const likedBy = likes.length
      ? `<span class="track-attribution-group track-likers" role="img" aria-label="Liked by ${esc(namesFor(likes))}">${likes.map(member => memberBadge(member, 'like', marks)).join('')}</span>`
      : ''
    const favoritedBy = favorites.length
      ? `<span class="track-attribution-group track-favorites" role="img" aria-label="Favorite track of ${esc(namesFor(favorites))}">${favorites.map(member => memberBadge(member, 'favorite', marks)).join('')}</span>`
      : ''
    const attribution = likedBy || favoritedBy ? `<div class="track-attribution">${likedBy}${favoritedBy}</div>` : ''
    const editable = marks.editable === true && Number.isInteger(marks.viewer)
    const actions = editable
      ? `<div class="track-mark-actions">
          <button type="button" class="track-mark-button" data-track-mark="like" data-track-id="${esc(trackId)}" data-track-label="${esc(label)}"${marks.pickId ? ` data-pick-id="${esc(marks.pickId)}"` : ''} aria-label="Like ${esc(label)} with a heart" aria-pressed="${likes.includes(marks.viewer)}"><span aria-hidden="true">♥</span></button>
          <button type="button" class="track-mark-button" data-track-mark="favorite" data-track-id="${esc(trackId)}" data-track-label="${esc(label)}"${marks.pickId ? ` data-pick-id="${esc(marks.pickId)}"` : ''} aria-label="Choose ${esc(label)} as your single favorite star" aria-pressed="${favorites.includes(marks.viewer)}"><span aria-hidden="true">★</span></button>
        </div>`
      : ''
    return attribution || actions
      ? `<div class="track-mark-row">${attribution}${actions}</div>`
      : ''
  }

  function tracklistMarkup(tracks = [], { marks = null } = {}) {
    if (!tracks.length) return ''
    const groups = new Map()
    for (const [index, track] of tracks.entries()) {
      const disc = track.discNumber || 1
      if (!groups.has(disc)) groups.set(disc, [])
      groups.get(disc).push({ track, index })
    }
    const multiDisc = groups.size > 1
    const keys = marks ? (globalThis.AlbumTrackMarks?.stableTrackKeys?.(tracks) || []) : []
    return [...groups.entries()].map(([disc, items]) => `
      <section class="track-disc" data-disc="${esc(disc)}">
        ${multiDisc ? `<h4>Disc ${esc(disc)}</h4>` : ''}
        <ol class="track-list">
          ${items.map(({ track, index }) => `<li${keys[index] ? ` data-track-id="${esc(keys[index])}"` : ''}>
            <span class="track-number">${esc(track.number || track.position || '')}</span>
            <span class="track-title">${esc(track.title)}</span>
            <span class="track-length">${esc(duration(track.lengthMs))}</span>
            ${trackMarkRowMarkup(track, keys[index], tracks, marks)}
          </li>`).join('')}
        </ol>
      </section>`).join('')
  }

  const SERVICES = [
    {provider: 'spotify', label: 'Spotify', icon: '/brand/spotify-icon.svg'},
    {provider: 'appleMusic', label: 'Apple Music', icon: '/brand/apple-music-icon.png'}
  ]

  function streamingUrl(details, provider) {
    const item = details?.streaming?.[provider]
    return typeof item === 'string' ? item : item?.url || ''
  }

  function hasStreamingLinks(details) {
    return SERVICES.some(service => Boolean(streamingUrl(details, service.provider)))
  }

  function savedArtworkPaths(details) {
    const artwork = details?.provenance?.artwork
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    const deezer = /^deezer:\d{1,15}$/i
    if (artwork?.provider === 'musicbrainz' && uuid.test(artwork.releaseId)) {
      return ['album-art/' + artwork.releaseId,
        ...(uuid.test(artwork.releaseGroupId) ? ['album-group-art/' + artwork.releaseGroupId] : [])]
    }
    const id = artwork?.provider === 'deezer' ? artwork.releaseId : details?.releaseId
    return deezer.test(id ?? '') ? ['album-art/' + encodeURIComponent(id)] : []
  }

  function serviceIcon(service) {
    return `<img class="album-service-icon" src="${service.icon}" alt="" width="28" height="28" draggable="false">`
  }

  function previewStreamingStatus(details, checking) {
    if (details?.status === 'unavailable') return 'Streaming links unavailable from MusicBrainz.'
    const linked = SERVICES.filter(service => streamingUrl(details, service.provider))
    const missing = SERVICES.filter(service => !streamingUrl(details, service.provider))
    if (checking && missing.length) return missing.map(service => service.label).join(' and ') + ' still being checked.'
    if (!linked.length) {
      return details?.status === 'ready'
        ? 'Spotify and Apple Music not listed — add them below.'
        : 'Spotify and Apple Music not linked — add them below.'
    }
    if (!missing.length) return 'Spotify and Apple Music linked.'
    return linked.map(service => service.label).join(' and ') + ' linked · ' +
      missing.map(service => service.label).join(' and ') + ' not listed — add it below.'
  }

  function streamingLinksLoadingMarkup() {
    const services = SERVICES.map(service =>
      `<span class="album-service is-loading" data-icon-provider="${service.provider}" data-state="loading" aria-hidden="true">${serviceIcon(service)}</span>`
    ).join('')
    return `<div class="album-service-wrap album-service-loading" data-streaming-state="loading" data-streaming-context="preview" aria-busy="true">
      <div class="album-service-links album-service-preview" role="group" aria-label="Checking streaming links">${services}</div>
      <p class="album-service-status">Checking streaming links…</p>
    </div>`
  }

  function streamingLinksMarkup(details, {canAddLinks = false, context = 'card', week, checking = false} = {}) {
    const preview = context === 'preview'
    const resolvedWeek = Number.isInteger(week) ? week : details?.week
    const state = details?.status === 'unavailable' ? 'unavailable' : details ? 'ready' : 'missing'
    const items = SERVICES.map(service => {
      const {provider, label} = service
      const url = streamingUrl(details, provider)
      if (url) {
        const history = preview ? '' : ` data-history-link="${provider}" data-history-week="${esc(resolvedWeek ?? '')}"`
        return `<a class="album-service" data-streaming-provider="${provider}" data-streaming-row="${provider}" data-state="linked" href="${esc(url)}" target="_blank" rel="noreferrer"${history} aria-label="Open ${label} album in a new tab" title="Open album in ${label}">${serviceIcon(service)}<span class="album-service-mark" aria-hidden="true">↗</span></a>`
      }
      if (preview && checking) {
        return `<span class="album-service is-loading" data-streaming-provider="${provider}" data-state="loading" role="img" aria-label="Checking ${label}">${serviceIcon(service)}</span>`
      }
      if (preview) {
        const status = details?.status === 'ready'
          ? 'not listed — add link below'
          : details?.status === 'unavailable'
            ? 'unavailable — add a link below or retry later'
            : 'not linked — add link below'
        return `<span class="album-service" data-streaming-provider="${provider}" data-streaming-row="${provider}" data-state="missing" role="img" aria-label="${label} ${status}" title="${label} ${status}">${serviceIcon(service)}<span class="album-service-mark" aria-hidden="true">+</span></span>`
      }
      if (canAddLinks) {
        return `<button type="button" class="album-service" data-streaming-provider="${provider}" data-streaming-row="${provider}" data-state="missing" data-add-streaming-link="${provider}" aria-label="Add ${label} link" title="${label} not linked — add link">${serviceIcon(service)}<span class="album-service-mark" aria-hidden="true">+</span></button>`
      }
      return `<span class="album-service" data-streaming-provider="${provider}" data-streaming-row="${provider}" data-state="missing" role="img" aria-label="${label} not linked" title="${label} not linked">${serviceIcon(service)}<span class="album-service-mark" aria-hidden="true">+</span></span>`
    }).join('')
    const status = preview ? `<p class="album-service-status">${esc(previewStreamingStatus(details, checking))}</p>` : ''
    return `<div class="album-service-wrap" data-streaming-state="${state}" data-streaming-context="${preview ? 'preview' : 'card'}">
      <div class="album-service-links${preview ? ' album-service-preview' : ''}" role="group" aria-label="${preview ? 'Streaming link availability' : 'Streaming service links'}">${items}</div>
      ${status}
    </div>`
  }

  function orphanLikesMarkup(tracks = [], marks = null) {
    if (!marks || !marks.likes?.length) return ''
    const helper = globalThis.AlbumTrackMarks || {}
    const current = new Set(helper.stableTrackKeys ? helper.stableTrackKeys(tracks) : [])
    const groups = new Map()
    for (const like of marks.likes) {
      if (!like?.trackId || current.has(like.trackId)) continue
      if (!groups.has(like.trackId)) groups.set(like.trackId, {trackId: like.trackId, label: '', members: []})
      const group = groups.get(like.trackId)
      if (!group.label && like.label) group.label = String(like.label)
      if (Number.isInteger(like.member) && !group.members.includes(like.member)) group.members.push(like.member)
    }
    if (!groups.size) return ''
    const editable = marks.editable === true && Number.isInteger(marks.viewer)
    const items = [...groups.values()].map(group => {
      const label = group.label || 'A track from an earlier edition'
      const members = group.members.toSorted((a, b) => a - b)
      const names = joinedNames(members.map(member =>
        helper.memberName?.(marks.members, member) || String(marks.members?.[member] || 'Member ' + (member + 1))))
      const badges = members.map(member => memberBadge(member, 'like', marks)).join('')
      const unlike = editable && members.includes(marks.viewer)
        ? `<button type="button" class="track-mark-button" data-track-mark="like" data-orphan="true" data-track-id="${esc(group.trackId)}" data-track-label="${esc(label)}"${marks.pickId ? ` data-pick-id="${esc(marks.pickId)}"` : ''} aria-label="Remove heart from ${esc(label)} (not on this edition)" aria-pressed="true"><span aria-hidden="true">♥</span></button>`
        : ''
      return `<li class="track-orphan-item" data-orphan-track-id="${esc(group.trackId)}">
        <span class="track-orphan-title">${esc(label)}</span>
        <span class="track-orphan-meta">
          <span class="track-attribution-group track-likers" role="img" aria-label="Liked by ${esc(names)}">${badges}</span>
          ${unlike}
        </span>
      </li>`
    }).join('')
    return `<section class="track-orphans" aria-label="Hearts from tracks not on this edition">
      <h4>Not on this edition</h4>
      <p class="track-orphans-note">These hearts stay attached to the album and can be removed here.</p>
      <ul>${items}</ul>
    </section>`
  }

  function trackMarksContentMarkup(tracks = [], {marks = null, missingTracklist = ''} = {}) {
    const tracklist = tracks.length
      ? `<details class="tracklist-panel" open>
          <summary>Tracklist <span>${trackCount(tracks)} · ${discCount(tracks)} ${discCount(tracks) === 1 ? 'disc' : 'discs'}</span></summary>
          <div class="tracklist-scroll">${tracklistMarkup(tracks, { marks })}</div>
        </details>`
      : missingTracklist
    return `${tracklist}${orphanLikesMarkup(tracks, marks)}`
  }

  function releaseExtrasMarkup(details, options = {}) {
    const tracks = Array.isArray(details?.tracks) ? details.tracks : []
    const marks = options.marks && Number.isInteger(options.marks.week) ? options.marks : null
    const missingTracklist = details?.status === 'unavailable'
      ? '<p class="tracklist-unavailable">Tracklist unavailable from MusicBrainz right now. Free-text favorites still work.</p>'
      : details?.status === 'ready' && !tracks.length
        ? '<p class="tracklist-unavailable">This release has no tracks listed on MusicBrainz. Free-text favorites still work.</p>'
        : ''
    const week = Number.isInteger(details?.week) ? details.week : marks?.week
    const content = trackMarksContentMarkup(tracks, {marks, missingTracklist})
    if (!content) return ''
    return `<section class="release-extras" aria-label="Tracklist and favorite tracks"${Number.isInteger(week) ? ` data-release-week="${esc(week)}"` : ''}${marks ? ` data-track-marks-editable="${marks.editable === true}"` : ''}>
      <div data-track-marks-content>${content}</div>
      ${marks ? '<span class="track-mark-status" data-track-mark-status role="status" aria-live="polite" aria-atomic="true"></span>' : ''}
    </section>`
  }

  function manualLinkField(provider, label, hint, existing) {
    const id = provider === 'spotify' ? 'manualSpotify' : 'manualAppleMusic'
    const helpId = id + '-help'
    const value = existing?.source === 'manual' ? existing.url || '' : ''
    const automatic = existing?.source === 'musicbrainz' && existing.url ? existing.url : ''
    const automaticHint = automatic
      ? ` Imported link: <a href="${esc(automatic)}" target="_blank" rel="noreferrer">open ${label}</a>. Leave blank to keep it, or enter another link to override it.`
      : ''
    return `<label for="${id}">${label} link <span class="field-hint">Optional · album link</span>
        <input id="${id}" name="${id}" type="url" maxlength="1000" inputmode="url" autocomplete="off" spellcheck="false" value="${esc(value)}" placeholder="${provider === 'spotify' ? 'https://open.spotify.com/album/…' : 'https://music.apple.com/…/album/…'}" aria-describedby="${helpId}">
      </label>
      <p class="streaming-field-help" id="${helpId}">${hint}${automaticHint}</p>`
  }

  function manualLinksMarkup(details) {
    const streaming = details?.streaming || {}
    const baseHint = details?.status === 'unavailable'
      ? ' Album catalogs were unavailable. You can enter a link manually or leave it blank and retry later.'
      : details?.status === 'ready'
        ? ' You can add a missing album link or override an imported link.'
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
    trackMarksContentMarkup,
    orphanLikesMarkup,
    streamingLinksMarkup,
    streamingLinksLoadingMarkup,
    hasStreamingLinks,
    savedArtworkPaths,
    releaseExtrasMarkup,
    manualLinksMarkup,
    favoriteTrackMarkup,
    installFavoritePicker
  })
})()
