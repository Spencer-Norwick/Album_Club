export const MUSICBRAINZ_USER_AGENT = 'AlbumClub/0.1 (+https://github.com/Spencer-Norwick/Album_Club)'
export const MUSICBRAINZ_RELEASE_ENDPOINT = 'https://musicbrainz.org/ws/2/release/'
export const MUSICBRAINZ_RELEASE_GROUP_ENDPOINT = 'https://musicbrainz.org/ws/2/release-group/'
export const COVER_ART_ARCHIVE_RELEASE_ENDPOINT = 'https://coverartarchive.org/release/'
export const COVER_ART_ARCHIVE_RELEASE_GROUP_ENDPOINT = 'https://coverartarchive.org/release-group/'
export const ITUNES_SEARCH_ENDPOINT = 'https://itunes.apple.com/search'
export const ITUNES_LOOKUP_ENDPOINT = 'https://itunes.apple.com/lookup'
export const DEEZER_SEARCH_ENDPOINT = 'https://api.deezer.com/search/album'
export const DEEZER_ALBUM_ENDPOINT = 'https://api.deezer.com/album/'

const ENTITY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ITUNES_HANDLE = /^itunes:(\d{1,15})$/i
const DEEZER_HANDLE = /^deezer:(\d{1,15})$/i
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const SEARCH_LIMIT = 25
const CANONICAL_SUPPLEMENT_LIMIT = 100
const TRANSIENT_HTTP_STATUSES = new Set([429, 500, 502, 503, 504])
const COMMON_RELEASE_FORMATS = new Set(['cd', 'vinyl', '12 vinyl', 'digital media'])
const NON_STUDIO_SECONDARY_TYPES = new Set([
  'compilation', 'live', 'remix', 'dj mix', 'mixtape', 'demo',
  'soundtrack', 'spokenword', 'audio drama', 'interview', 'audiobook'
])
const SPOTIFY_ALBUM_PATH = /^(?:\/intl-[a-z]{2})?\/album\/([a-z0-9]{10,32})\/?$/i
const APPLE_ALBUM_PATH = /^(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/album(?:\/[^/]+)?\/\d+\/?$/i

export class AlbumCatalogError extends Error {
  constructor(message, code) {
    super(message)
    this.name = 'AlbumCatalogError'
    this.code = code
  }
}

export function parseStreamingUrl(value, provider) {
  if (typeof value !== 'string') return ''
  const raw = value.trim()
  if (!raw || raw.length > 1000) return ''
  let url
  try {
    url = new URL(raw)
  } catch {
    return ''
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return ''
  const host = url.hostname.toLowerCase()
  if (provider === 'spotify') {
    if (host !== 'open.spotify.com') return ''
    const match = url.pathname.match(SPOTIFY_ALBUM_PATH)
    return match ? 'https://open.spotify.com/album/' + match[1] : ''
  }
  if (provider === 'appleMusic') {
    const path = url.pathname.replace(/\/+$/, '')
    if (host !== 'music.apple.com' || !APPLE_ALBUM_PATH.test(path)) return ''
    return 'https://music.apple.com' + path
  }
  return ''
}

export function normalizeStreamingUrl(value, provider) {
  const raw = value === undefined || value === null ? '' : value
  if (typeof raw !== 'string') throw new AlbumCatalogError('Enter a complete streaming link.', 'validation')
  if (!raw.trim()) return ''
  const normalized = parseStreamingUrl(raw, provider)
  if (normalized) return normalized
  const message = provider === 'spotify'
    ? 'Spotify link must be an https://open.spotify.com/album/… address.'
    : provider === 'appleMusic'
      ? 'Apple Music link must be an https://music.apple.com/…/album/… address.'
      : 'Choose Spotify or Apple Music.'
  throw new AlbumCatalogError(message, 'validation')
}

function normalizedField(value, label) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new AlbumCatalogError('Enter an ' + label.toLowerCase() + ' as text.', 'validation')
  const normalized = value.trim().replace(/\s+/g, ' ')
  if (normalized.length > 180) throw new AlbumCatalogError('Keep each search field up to 180 characters.', 'validation')
  return normalized
}

function quotedPhrase(value) {
  return '"' + value.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"'
}

export function buildStructuredQuery({ artist = '', title = '' } = {}) {
  const normalizedArtist = normalizedField(artist, 'Artist')
  const normalizedTitle = normalizedField(title, 'Album')
  if (!normalizedArtist && !normalizedTitle) {
    throw new AlbumCatalogError('Enter an artist, an album, or both to search.', 'validation')
  }
  const clauses = []
  if (normalizedTitle) clauses.push('release:' + quotedPhrase(normalizedTitle))
  if (normalizedArtist) clauses.push('artist:' + quotedPhrase(normalizedArtist))
  return { artist: normalizedArtist, title: normalizedTitle, query: clauses.join(' AND ') }
}

export function normalizeSearchQuery(value) {
  if (typeof value !== 'string') throw new AlbumCatalogError('Enter an artist or album title.', 'validation')
  const query = value.trim().replace(/\s+/g, ' ')
  if (query.length < 2) throw new AlbumCatalogError('Search with at least 2 characters.', 'validation')
  if (query.length > 160) throw new AlbumCatalogError('Keep the search up to 160 characters.', 'validation')
  return query
}

function normalizeRelease(release) {
  if (!release || typeof release !== 'object' || !ENTITY_ID.test(release.id ?? '')) return null
  const title = typeof release.title === 'string' ? release.title.trim() : ''
  const credits = Array.isArray(release['artist-credit']) ? release['artist-credit'] : []
  const artist = credits
    .map(credit => (credit?.name ?? credit?.artist?.name ?? '') + (credit?.joinphrase ?? ''))
    .join('')
    .trim()
  if (!title || !artist) return null
  const media = Array.isArray(release.media) ? release.media : []
  const formats = [...new Set(media.map(item => typeof item?.format === 'string' ? item.format.trim() : '').filter(Boolean))]
  const labelInfo = Array.isArray(release['label-info']) ? release['label-info'][0] : null
  const releaseGroup = release['release-group'] && typeof release['release-group'] === 'object'
    ? release['release-group']
    : {}
  const secondaryTypes = Array.isArray(releaseGroup['secondary-types'])
    ? releaseGroup['secondary-types'].filter(type => typeof type === 'string' && type.trim()).map(type => type.trim())
    : []
  const mediaTracks = media.reduce((total, item) => total + (Number.isInteger(item?.['track-count']) ? item['track-count'] : 0), 0)
  const trackCount = Number.isInteger(release['track-count']) && release['track-count'] > 0
    ? release['track-count']
    : mediaTracks || 0
  const date = typeof release.date === 'string' ? release.date.trim() : ''
  return {
    id: release.id.toLowerCase(),
    releaseGroupId: ENTITY_ID.test(releaseGroup.id ?? '') ? releaseGroup.id.toLowerCase() : '',
    releaseGroupTitle: typeof releaseGroup.title === 'string' ? releaseGroup.title.trim() : '',
    title,
    artist,
    date,
    year: /^\d{4}/.test(date) ? date.slice(0, 4) : '',
    country: typeof release.country === 'string' ? release.country : '',
    status: typeof release.status === 'string' ? release.status : '',
    disambiguation: typeof release.disambiguation === 'string' ? release.disambiguation : '',
    primaryType: typeof releaseGroup['primary-type'] === 'string' ? releaseGroup['primary-type'] : '',
    secondaryTypes,
    formats,
    trackCount,
    label: typeof labelInfo?.label?.name === 'string' ? labelInfo.label.name : '',
    catalogNumber: typeof labelInfo?.['catalog-number'] === 'string' ? labelInfo['catalog-number'] : '',
    barcode: normalizedBarcode(release.barcode),
    hasFrontArt: release['cover-art-archive']?.front === true
  }
}

export function normalizeMusicBrainzSearch(payload) {
  if (!payload || !Array.isArray(payload.releases)) {
    throw new AlbumCatalogError('MusicBrainz returned an unexpected response.', 'upstream')
  }
  return payload.releases.map(normalizeRelease).filter(Boolean)
}

function normalizeTrack(raw, discNumber, index) {
  if (!raw || typeof raw !== 'object') return null
  const title = typeof raw.title === 'string' ? raw.title.trim() : ''
  if (!title) return null
  const position = Number.isInteger(raw.position) && raw.position > 0 ? raw.position : index
  const number = typeof raw.number === 'string' && raw.number.trim()
    ? raw.number.trim()
    : Number.isFinite(raw.number)
      ? String(raw.number)
      : String(position)
  let recordingId = ''
  const rawRecordingId = raw.recording?.id
  if (rawRecordingId !== undefined && rawRecordingId !== null && rawRecordingId !== '') {
    if (typeof rawRecordingId !== 'string' || !ENTITY_ID.test(rawRecordingId)) {
      throw new AlbumCatalogError('MusicBrainz returned an unsupported recording ID.', 'upstream')
    }
    recordingId = rawRecordingId.toLowerCase()
  }
  return {
    discNumber,
    position,
    number,
    title,
    recordingId,
    lengthMs: Number.isInteger(raw.length) && raw.length >= 0 ? raw.length : null
  }
}

function providerLinks(relations) {
  const links = { spotify: '', appleMusic: '' }
  if (!Array.isArray(relations)) return links
  for (const relation of relations) {
    const resource = relation?.url?.resource
    if (!links.spotify) links.spotify = parseStreamingUrl(resource, 'spotify')
    if (!links.appleMusic) links.appleMusic = parseStreamingUrl(resource, 'appleMusic')
  }
  return links
}

function itunesArtworkUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return ''
  let url
  try {
    url = new URL(value)
  } catch {
    return ''
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !(url.hostname === 'mzstatic.com' || url.hostname.endsWith('.mzstatic.com')) ||
      !/\.(?:jpe?g|png|webp)$/i.test(url.pathname)) return ''
  return url.href.replace(/\/\d+x\d+bb\.(jpe?g|png|webp)$/i, '/600x600bb.$1')
}

function itunesArtistId(rows, artist) {
  return rows?.find(result => {
    const id = Number(result?.artistId)
    return Number.isSafeInteger(id) && id > 0 && normalizedText(result?.artistName) === artist
  })?.artistId
}

function normalizeItunesRelease(result) {
  if (typeof result?.collectionType === 'string' && result.collectionType !== 'Album') return null
  const collectionId = Number(result?.collectionId)
  const title = typeof result?.collectionName === 'string' ? result.collectionName.trim() : ''
  const artist = typeof result?.artistName === 'string' ? result.artistName.trim() : ''
  if (!Number.isSafeInteger(collectionId) || collectionId <= 0 || !title || !artist) return null
  const date = typeof result.releaseDate === 'string' ? result.releaseDate.slice(0, 10) : ''
  const year = /^\d{4}/.test(date) ? date.slice(0, 4) : ''
  const trackCount = Number.isInteger(result.trackCount) && result.trackCount > 0 ? result.trackCount : 0
  const artworkUrl = itunesArtworkUrl(result.artworkUrl100 ?? result.artworkUrl60 ?? result.artworkUrl30)
  const link = parseStreamingUrl(result.collectionViewUrl ?? '', 'appleMusic')
  const collectionViewUrl = link.endsWith('/' + collectionId) ? link : ''
  const titleType = title.match(/(?:^|\s|-\s*)(EP|Single)\s*$/i)?.[1]?.toLowerCase()
  const primaryType = titleType === 'ep' ? 'EP' : titleType === 'single' ? 'Single' : 'Album'
  const secondaryTypes = fallbackSecondaryTypes(title)
  return {
    id: 'itunes:' + collectionId,
    provider: 'itunes',
    collectionId: String(collectionId),
    releaseGroupId: '',
    releaseGroupTitle: title,
    title,
    artist,
    date,
    year,
    country: typeof result.country === 'string' ? result.country.toUpperCase() : '',
    status: 'Official',
    disambiguation: 'Apple iTunes Search',
    primaryType,
    secondaryTypes,
    formats: ['Digital Media'],
    trackCount,
    label: '',
    catalogNumber: '',
    hasFrontArt: Boolean(artworkUrl),
    artworkUrl,
    collectionViewUrl
  }
}

function normalizeItunesDetails(payload, handle) {
  if (!payload || !Array.isArray(payload.results)) {
    throw new AlbumCatalogError('Apple iTunes Search returned an unexpected response.', 'upstream')
  }
  const collectionId = ITUNES_HANDLE.exec(handle)?.[1] || ''
  const collection = payload.results.find(result =>
    Number(result?.collectionId) === Number(collectionId) &&
    result.wrapperType === 'collection')
  if (!collection) throw new AlbumCatalogError('Apple iTunes Search returned a different release.', 'upstream')
  const summary = normalizeItunesRelease(collection)
  if (!summary) throw new AlbumCatalogError('Apple iTunes Search returned an unexpected release.', 'upstream')
  const collectionTracks = payload.results.filter(result =>
    result?.wrapperType === 'track' && Number(result.collectionId) === Number(collectionId))
  const isSong = track => !track.kind || track.kind === 'song'
  const tracks = collectionTracks
    .filter(track => isSong(track) && typeof track.trackName === 'string' && track.trackName.trim())
    .map((result, index) => {
      const discNumber = Number.isInteger(result.discNumber) && result.discNumber > 0 ? result.discNumber : 1
      const position = Number.isInteger(result.trackNumber) && result.trackNumber > 0 ? result.trackNumber : index + 1
      return {
        discNumber,
        position,
        number: String(position),
        title: result.trackName.trim(),
        recordingId: '',
        lengthMs: Number.isInteger(result.trackTimeMillis) && result.trackTimeMillis >= 0 ? result.trackTimeMillis : null
      }
    })
  // The collection count can include videos and a booklet omitted by the song lookup.
  const nonSongExtras = collectionTracks.some(track => !isSong(track))
  const songCount = nonSongExtras && tracks.length > 0 && summary.trackCount - tracks.length <= 2
    ? tracks.length : summary.trackCount
  return {
    ...summary,
    trackCount: songCount,
    status: 'ready',
    tracks,
    streaming: { spotify: '', appleMusic: summary.collectionViewUrl || '' }
  }
}

function deezerArtworkUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return ''
  let url
  try {
    url = new URL(value)
  } catch {
    return ''
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !(url.hostname === 'dzcdn.net' || url.hostname.endsWith('.dzcdn.net')) ||
      !/\.(?:jpe?g|png|webp)$/i.test(url.pathname)) return ''
  return url.href
}

function normalizeDeezerRelease(result) {
  const id = Number(result?.id)
  const title = typeof result?.title === 'string' ? result.title.trim() : ''
  const artist = typeof result?.artist?.name === 'string' ? result.artist.name.trim() : ''
  if (!Number.isSafeInteger(id) || id <= 0 || !title || !artist) return null
  const date = typeof result.release_date === 'string' ? result.release_date.slice(0, 10) : ''
  const artworkUrl = deezerArtworkUrl(result.cover_big ?? result.cover_medium ?? result.cover)
  const recordType = normalizedText(result.record_type)
  const primaryType = recordType === 'ep'
    ? 'EP'
    : recordType === 'single'
      ? 'Single'
      : recordType === 'compile'
        ? 'Compilation'
        : 'Album'
  const secondaryTypes = recordType === 'compile'
    ? [...new Set(['Compilation', ...fallbackSecondaryTypes(title)])]
    : fallbackSecondaryTypes(title)
  return {
    id: 'deezer:' + id,
    provider: 'deezer',
    collectionId: String(id),
    releaseGroupId: '',
    releaseGroupTitle: title,
    title,
    artist,
    date,
    year: /^\d{4}/.test(date) ? date.slice(0, 4) : '',
    country: '',
    status: 'Official',
    disambiguation: 'Deezer catalog',
    primaryType,
    secondaryTypes,
    formats: ['Digital Media'],
    trackCount: Number.isInteger(result.nb_tracks) && result.nb_tracks > 0 ? result.nb_tracks : 0,
    label: '',
    catalogNumber: '',
    hasFrontArt: Boolean(artworkUrl),
    artworkUrl,
    collectionViewUrl: ''
  }
}

function normalizeDeezerDetails(payload, handle) {
  if (!payload || !payload.artist || typeof payload !== 'object') {
    throw new AlbumCatalogError('Deezer returned an unexpected release.', 'upstream')
  }
  const summary = normalizeDeezerRelease(payload)
  if (!summary || summary.id !== handle.toLowerCase()) {
    throw new AlbumCatalogError('Deezer returned a different release.', 'upstream')
  }
  const rawTracks = Array.isArray(payload.tracks?.data) ? payload.tracks.data : []
  const tracks = rawTracks
    .filter(track => typeof track?.title === 'string' && track.title.trim())
    .map((track, index) => {
      const discNumber = Number.isInteger(track.disk_number) && track.disk_number > 0 ? track.disk_number : 1
      const position = Number.isInteger(track.track_position) && track.track_position > 0 ? track.track_position : index + 1
      return {
        discNumber,
        position,
        number: String(position),
        title: track.title.trim(),
        recordingId: '',
        lengthMs: Number.isInteger(track.duration) && track.duration >= 0 ? track.duration * 1000 : null
      }
    })
  return {
    ...summary,
    status: 'ready',
    barcode: normalizedBarcode(payload.upc),
    tracks,
    streaming: {spotify: '', appleMusic: ''}
  }
}

export function normalizeReleaseDetails(payload, expectedReleaseId = '', {identity = false} = {}) {
  if (!payload || typeof payload !== 'object' || !ENTITY_ID.test(payload.id ?? '')) {
    throw new AlbumCatalogError('MusicBrainz returned an unexpected release.', 'upstream')
  }
  if (expectedReleaseId) {
    if (!ENTITY_ID.test(expectedReleaseId)) {
      throw new AlbumCatalogError('Choose a valid MusicBrainz release ID.', 'validation')
    }
    if (payload.id.toLowerCase() !== expectedReleaseId.toLowerCase()) {
      throw new AlbumCatalogError('MusicBrainz returned a different release.', 'upstream')
    }
  }
  const summary = identity ? normalizeRelease(payload) : null
  const title = typeof payload.title === 'string' ? payload.title.trim() : ''
  if (!title) throw new AlbumCatalogError('MusicBrainz returned an unexpected release.', 'upstream')
  const credits = Array.isArray(payload['artist-credit']) ? payload['artist-credit'] : []
  const artist = credits
    .map(credit => (credit?.name ?? credit?.artist?.name ?? '') + (credit?.joinphrase ?? ''))
    .join('')
    .trim()
  const media = Array.isArray(payload.media) ? payload.media : []
  const tracks = []
  for (const [mediumIndex, medium] of media.entries()) {
    const discNumber = Number.isInteger(medium?.position) && medium.position > 0 ? medium.position : mediumIndex + 1
    const mediumTracks = Array.isArray(medium?.tracks) ? medium.tracks : []
    for (const [trackIndex, track] of mediumTracks.entries()) {
      const normalized = normalizeTrack(track, discNumber, trackIndex + 1)
      if (normalized) tracks.push(normalized)
    }
  }
  const releaseGroup = payload['release-group'] && typeof payload['release-group'] === 'object'
    ? payload['release-group']
    : {}
  return {
    id: payload.id.toLowerCase(),
    releaseGroupId: ENTITY_ID.test(releaseGroup.id ?? '') ? releaseGroup.id.toLowerCase() : '',
    status: 'ready',
    title,
    artist,
    date: typeof payload.date === 'string' ? payload.date.trim() : '',
    tracks,
    streaming: providerLinks(payload.relations),
    ...(summary ? {
      ...summary,
      status: 'ready',
      releaseStatus: summary.status,
      trackCount: summary.trackCount || tracks.length
    } : {})
  }
}

function persistedTrack(track) {
  if (!track || typeof track !== 'object' ||
      !Number.isInteger(track.discNumber) || track.discNumber < 1 ||
      !Number.isInteger(track.position) || track.position < 1 ||
      typeof track.number !== 'string' || !track.number.trim() ||
      typeof track.title !== 'string' || !track.title.trim() ||
      (track.lengthMs !== null && track.lengthMs !== undefined &&
        (!Number.isInteger(track.lengthMs) || track.lengthMs < 0))) {
    throw new AlbumCatalogError('MusicBrainz returned an unexpected track.', 'upstream')
  }
  let recordingId = ''
  if (track.recordingId !== undefined && track.recordingId !== null && track.recordingId !== '') {
    if (typeof track.recordingId !== 'string' || !ENTITY_ID.test(track.recordingId)) {
      throw new AlbumCatalogError('MusicBrainz returned an unsupported recording ID.', 'upstream')
    }
    recordingId = track.recordingId.toLowerCase()
  }
  return {
    discNumber: track.discNumber,
    position: track.position,
    number: track.number.trim(),
    title: track.title.trim(),
    recordingId,
    lengthMs: track.lengthMs ?? null
  }
}

function persistedTracks(value) {
  if (value === undefined || value === null || value === '') return []
  let tracks
  try {
    tracks = typeof value === 'string' ? JSON.parse(value) : value
  } catch {
    throw new AlbumCatalogError('MusicBrainz returned an unexpected tracklist.', 'upstream')
  }
  if (!Array.isArray(tracks)) {
    throw new AlbumCatalogError('MusicBrainz returned an unexpected tracklist.', 'upstream')
  }
  return tracks.map(persistedTrack)
}

function automaticProviderLinks(streaming) {
  if (!streaming || typeof streaming !== 'object' || Array.isArray(streaming)) {
    return { spotify: '', appleMusic: '' }
  }
  const link = (provider, key) => {
    const value = streaming[key]
    const raw = typeof value === 'string' ? value : typeof value?.url === 'string' ? value.url : ''
    return parseStreamingUrl(raw, provider)
  }
  return {
    spotify: link('spotify', 'spotify'),
    appleMusic: link('appleMusic', 'appleMusic')
  }
}

export function mergeReleaseMetadata(existing, incoming, expectedReleaseId) {
  const releaseId = typeof expectedReleaseId === 'string' ? expectedReleaseId.trim().toLowerCase() : ''
  const fallbackProvider = ITUNES_HANDLE.test(releaseId) || DEEZER_HANDLE.test(releaseId)
  if (!ENTITY_ID.test(releaseId) && !fallbackProvider) {
    throw new AlbumCatalogError('Choose a valid MusicBrainz release ID.', 'validation')
  }
  if (!incoming || typeof incoming !== 'object' ||
      typeof incoming.id !== 'string' || incoming.id.toLowerCase() !== releaseId) {
    throw new AlbumCatalogError('MusicBrainz returned a different release.', 'upstream')
  }
  if (incoming.tracks !== undefined && incoming.tracks !== null && !Array.isArray(incoming.tracks)) {
    throw new AlbumCatalogError('MusicBrainz returned an unexpected tracklist.', 'upstream')
  }
  const incomingTracks = persistedTracks(incoming.tracks ?? [])
  const automatic = automaticProviderLinks(incoming.streaming)
  const sameEdition = Boolean(existing && typeof existing.release_id === 'string' &&
    existing.release_id.toLowerCase() === releaseId)
  const existingTracks = sameEdition ? persistedTracks(existing.tracks) : []
  const keepExisting = existingTracks.length > incomingTracks.length ||
    (incoming.provenance && existingTracks.length === incomingTracks.length)
  const tracks = keepExisting ? existingTracks : incomingTracks
  const mergedLink = (provider, incomingUrl) => {
    const prefix = provider === 'spotify' ? 'spotify' : 'apple_music'
    const existingUrl = typeof existing?.[prefix + '_url'] === 'string' ? existing[prefix + '_url'] : ''
    const existingSource = typeof existing?.[prefix + '_source'] === 'string' ? existing[prefix + '_source'] : ''
    if (existingSource === 'manual' && existingUrl) return { url: existingUrl, source: 'manual' }
    if (incoming.provenance && sameEdition && existingUrl) return {url: existingUrl, source: existingSource}
    if (incomingUrl) return { url: incomingUrl, source: fallbackProvider && !incoming.provenance ? 'manual' : 'musicbrainz' }
    if (sameEdition && existingUrl) return { url: existingUrl, source: existingSource }
    return { url: '', source: '' }
  }
  const spotify = mergedLink('spotify', automatic.spotify)
  const appleMusic = mergedLink('apple_music', automatic.appleMusic)
  return {
    row: {
      release_id: releaseId,
      status: 'ready',
      tracks: JSON.stringify(tracks),
      spotify_url: spotify.url,
      spotify_source: spotify.source,
      apple_music_url: appleMusic.url,
      apple_music_source: appleMusic.source
    },
    automatic
  }
}

export function validateCatalogProvenance(value, releaseId) {
  const providers = ['musicbrainz', 'itunes', 'deezer']
  const release = ENTITY_ID.test(releaseId) ? 'musicbrainz'
    : ITUNES_HANDLE.test(releaseId) ? 'itunes'
      : DEEZER_HANDLE.test(releaseId) ? 'deezer' : ''
  if (!release || !value || value.release !== release || !['', ...providers].includes(value.tracks) ||
      !value.streaming || typeof value.streaming !== 'object' || Array.isArray(value.streaming) ||
      Object.entries(value.streaming).some(([key, source]) =>
        key === 'spotify' ? source !== 'musicbrainz'
          : key === 'appleMusic' ? !['itunes', 'musicbrainz'].includes(source) : true)) {
    throw new AlbumCatalogError('Invalid catalog provenance.', 'validation')
  }
  let artwork = null
  if (value.artwork !== null) {
    const art = value.artwork
    if (!(art?.provider === 'musicbrainz' && ENTITY_ID.test(art.releaseId) &&
          (art.releaseGroupId === '' || ENTITY_ID.test(art.releaseGroupId))) &&
        !(art?.provider === 'deezer' && DEEZER_HANDLE.test(art.releaseId) && art.releaseGroupId === '')) {
      throw new AlbumCatalogError('Invalid catalog provenance.', 'validation')
    }
    artwork = {provider: art.provider, releaseId: art.releaseId, releaseGroupId: art.releaseGroupId}
  }
  return {release, tracks: value.tracks, streaming: {...value.streaming}, artwork}
}

function normalizedText(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function normalizedBarcode(value) {
  const digits = typeof value === 'string' ? value.trim() : ''
  if (!/^\d{8,14}$/.test(digits) || !/[1-9]/.test(digits)) return ''
  const padded = digits.padStart(14, '0')
  const checksum = [...padded].reduce((sum, digit, index) => sum + Number(digit) * (index % 2 ? 1 : 3), 0)
  return checksum % 10 === 0 ? padded : ''
}

function completeTracklist(release) {
  const tracks = release.tracks ?? []
  return tracks.length > 0 && (!release.trackCount || tracks.length === release.trackCount)
}

function sameEditionIdentity(primary, candidate, summary = false) {
  return candidate && ![primary, candidate].some(release =>
    ['bootleg', 'pseudo release'].includes(normalizedText(release.releaseStatus || release.status))) &&
    normalizedText(primary.artist) === normalizedText(candidate.artist) &&
    normalizedText(primary.title) === normalizedText(candidate.title) &&
    (!primary.primaryType || !candidate.primaryType || primary.primaryType === candidate.primaryType) &&
    primary.trackCount > 0 && (primary.trackCount === candidate.trackCount ||
      (summary && (!candidate.trackCount || (candidate.provider === 'itunes' && completeTracklist(primary) &&
        candidate.trackCount > primary.trackCount && candidate.trackCount <= primary.trackCount + 2))))
}

function editionEvidence(primary, candidate) {
  if (!sameEditionIdentity(primary, candidate)) return 0
  const a = primary.tracks ?? []
  const b = candidate.tracks ?? []
  const bothComplete = completeTracklist(primary) && completeTracklist(candidate)
  const sameTracks = (source, target) => source.every(track => target.some(other =>
    other.discNumber === track.discNumber && other.position === track.position &&
    normalizedText(other.title) === normalizedText(track.title) &&
    (other.lengthMs == null || track.lengthMs == null || Math.abs(other.lengthMs - track.lengthMs) <= 5000)))
  if (a.length && b.length && !(bothComplete ? sameTracks(a, b)
    : a.length <= b.length ? sameTracks(a, b) : sameTracks(b, a))) return 0
  if (primary.barcode && primary.barcode === candidate.barcode) return 3
  const edition = release => normalizedText(release.disambiguation).match(
    /\b(?:deluxe|expanded|remastered|anniversary|bonus|remix|reissue|karaoke|tribute|instrumental|mono|stereo)\b/g
  )?.join(' ') || ''
  if (edition(primary) !== edition(candidate)) return 0
  if (bothComplete && (!primary.year || !candidate.year || Math.abs(Number(primary.year) - Number(candidate.year)) <= 1)) return 2
  if (/^\d{4}-\d{2}-\d{2}$/.test(primary.date) && primary.date === candidate.date) return 1
  return 0
}

function fallbackSecondaryTypes(title) {
  const normalized = normalizedText(title)
  if (!normalized) return []
  const types = []
  const mark = (pattern, type) => {
    if (pattern.test(normalized)) types.push(type)
  }
  mark(/\blive\b/, 'Live')
  mark(/\b(?:compilation|various artists|tribute|karaoke|lullaby|performs)\b/, 'Compilation')
  mark(/\b(?:remix|remixes|remixed)\b/, 'Remix')
  mark(/\b(?:b sides|b side|bonus tracks?)\b/, 'Compilation')
  mark(/\b(?:soundtrack|music from the motion picture|original score)\b/, 'Soundtrack')
  mark(/\b(?:demo|demos|acoustic|instrumental|instrumentals)\b/, 'Demo')
  return [...new Set(types)]
}

function fallbackEditionSuffix(title, expected) {
  const titleText = normalizedText(title)
  const expectedText = normalizedText(expected)
  if (!expectedText || titleText === expectedText || !titleText.startsWith(expectedText + ' ')) return ''
  return titleText.slice(expectedText.length + 1)
}

function fallbackTitleFamily(title, expected) {
  const titleText = normalizedText(title)
  const expectedText = normalizedText(expected)
  if (!expectedText) return false
  if (titleText === expectedText) return true
  const suffix = fallbackEditionSuffix(title, expected)
  if (!suffix) return false
  if (/\b(?:b sides?|remix|remixes|tribute|karaoke|lullaby|performs|instrumentals?)\b/.test(suffix)) return false
  return /\b(?:deluxe|legacy|remaster|remastered|edition|anniversary|mix|mono|stereo|expanded|collector|bonus|special|explicit|clean|super|reissue)\b/.test(suffix)
}

function standardFallbackTrackCount(release) {
  if (normalizedText(release.primaryType) !== 'album') return false
  if (secondaryTypePenalty(release)) return false
  return Number.isInteger(release.trackCount) && release.trackCount > 0
}

function fallbackStandardTrackCount(releases, context) {
  if (!context.title) return 0
  const counts = new Map()
  const wantedArtist = context.artist
  for (const release of releases) {
    if (wantedArtist && normalizedText(release.artist) !== wantedArtist) continue
    if (!fallbackTitleFamily(release.title, context.title)) continue
    if (!standardFallbackTrackCount(release)) continue
    counts.set(release.trackCount, (counts.get(release.trackCount) || 0) + 1)
  }
  if (!counts.size) return 0
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0] - right[0])[0][0]
}

function preferredFallbackRelease(releases, context) {
  const standardTrackCount = fallbackStandardTrackCount(releases, context)
  const eligible = releases.filter(release =>
    (!context.artist || normalizedText(release.artist) === context.artist) &&
    standardFallbackTrackCount(release) &&
    (!context.title || fallbackTitleFamily(release.title, context.title)))
  if (!eligible.length) return null
  return eligible.find(release => standardTrackCount && release.trackCount === standardTrackCount) ||
    eligible.find(release => context.title && normalizedText(release.title) === context.title) ||
    eligible[0]
}

function dateValue(date) {
  if (!/^\d{4}/.test(date ?? '')) return Number.POSITIVE_INFINITY
  const [year, month = '01', day = '01'] = date.split('-')
  return Number(year + month.padStart(2, '0') + day.padStart(2, '0'))
}

function secondaryTypePenalty(release) {
  return release.secondaryTypes.some(type => NON_STUDIO_SECONDARY_TYPES.has(normalizedText(type)))
}

function standardTrackCountFor(releases) {
  const counts = new Map()
  for (const release of releases) {
    if (normalizedText(release.status) !== 'official') continue
    if (normalizedText(release.primaryType) !== 'album') continue
    if (secondaryTypePenalty(release)) continue
    if (!Number.isInteger(release.trackCount) || release.trackCount <= 0) continue
    counts.set(release.trackCount, (counts.get(release.trackCount) || 0) + 1)
  }
  if (!counts.size) return 0
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0] - right[0])[0][0]
}

function editionScore(release, context, standardTrackCount) {
  let score = 0
  const releaseTitle = normalizedText(release.title)
  const albumTitle = normalizedText(release.releaseGroupTitle || release.title)
  if (context.title && (
    releaseTitle === context.title ||
    albumTitle === context.title ||
    (context.fallback && fallbackTitleFamily(release.title, context.title))
  )) score += 1000
  if (context.artist && normalizedText(release.artist) === context.artist) score += 1000
  if (normalizedText(release.status) === 'official') score += 250
  const primaryType = normalizedText(release.primaryType)
  if (primaryType === 'album') score += 120
  else if (primaryType === 'ep') score += 30
  if (secondaryTypePenalty(release)) score -= 180
  if (standardTrackCount && release.trackCount === standardTrackCount) score += 80
  if (context.fallback) {
    const suffix = context.title ? fallbackEditionSuffix(release.title, context.title) : ''
    if (suffix) score -= 20
    if (context.title && !fallbackTitleFamily(release.title, context.title)) score -= 120
  }
  const formats = release.formats.map(normalizedText)
  if (formats.some(format => COMMON_RELEASE_FORMATS.has(format))) score += 100
  else if (formats.some(format => format.includes('vinyl') || format.includes('cd'))) score += 60
  if (release.hasFrontArt) score += 20
  return score
}

export function groupAlbumReleases(releases, { artist = '', title = '' } = {}) {
  const context = { artist: normalizedText(artist), title: normalizedText(title) }
  const fallback = releases.some(release => release.provider && release.provider !== 'musicbrainz')
  if (fallback) context.fallback = true
  const fallbackStandardCount = fallback ? fallbackStandardTrackCount(releases, context) : 0
  const buckets = new Map()
  for (const release of releases) {
    const fallback = normalizedText(release.releaseGroupTitle || release.title) + '|' + normalizedText(release.artist)
    const key = release.releaseGroupId || 'fallback:' + fallback
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(release)
  }

  const groups = [...buckets.entries()].map(([key, bucket]) => {
    const standardTrackCount = fallback
      ? fallbackStandardCount || standardTrackCountFor(bucket)
      : standardTrackCountFor(bucket)
    const scored = bucket.map(release => ({
      ...release,
      _score: editionScore(release, context, standardTrackCount)
    }))
    scored.sort((left, right) =>
      right._score - left._score ||
      Number(right.hasFrontArt) - Number(left.hasFrontArt) ||
      dateValue(left.date) - dateValue(right.date) ||
      left.title.localeCompare(right.title) ||
      left.id.localeCompare(right.id)
    )
    const editions = scored.map(({ _score, ...release }) => release)
    const preferred = editions[0]
    const earliestYear = bucket.reduce((earliest, release) =>
      /^\d{4}$/.test(release.year) ? Math.min(earliest, Number(release.year)) : earliest,
    Number.POSITIVE_INFINITY)
    return {
      key,
      releaseGroupId: bucket.find(release => release.releaseGroupId)?.releaseGroupId || '',
      title: bucket.find(release => release.releaseGroupTitle)?.releaseGroupTitle || preferred.title,
      artist: preferred.artist || bucket[0].artist,
      year: Number.isFinite(earliestYear) ? String(earliestYear) : preferred.year,
      primaryType: preferred.primaryType,
      trackCount: preferred.trackCount,
      editions,
      _sort: {
        exactTitle: Boolean(context.title && bucket.some(release =>
          fallback
            ? fallbackTitleFamily(release.title, context.title)
            : normalizedText(release.title) === context.title ||
          normalizedText(release.releaseGroupTitle || '') === context.title)),
        rawExactTitle: Boolean(context.title && bucket.some(release =>
          normalizedText(release.title) === context.title)),
        exactArtist: Boolean(context.artist && bucket.some(release =>
          normalizedText(release.artist) === context.artist)),
        score: Math.max(...scored.map(release => release._score)),
        official: bucket.some(release => normalizedText(release.status) === 'official'),
        editionCount: bucket.length,
        earliestYear
      }
    }
  })

  groups.sort((left, right) => {
    if (context.artist) {
      const exact = Number(right._sort.exactArtist) - Number(left._sort.exactArtist)
      if (exact) return exact
    }
    if (context.title) {
      const exact = Number(right._sort.exactTitle) - Number(left._sort.exactTitle)
      if (exact) return exact
    }
    return right._sort.score - left._sort.score ||
      Number(right._sort.official) - Number(left._sort.official) ||
      (context.title && !context.artist
        ? right._sort.editionCount - left._sort.editionCount
        : 0) ||
      Number(right._sort.rawExactTitle) - Number(left._sort.rawExactTitle) ||
      left._sort.earliestYear - right._sort.earliestYear ||
      left.title.localeCompare(right.title) ||
      left.artist.localeCompare(right.artist)
  })
  return groups.map(({ _sort, ...group }) => group)
}

function settleBeforeAbort(work, signal) {
  if (!signal) return work
  return new Promise((resolve, reject) => {
    const cancel = () => reject(signal.reason)
    signal.addEventListener('abort', cancel, {once: true})
    if (signal.aborted) cancel()
    work.then(value => {
      signal.removeEventListener('abort', cancel)
      resolve(value)
    }, error => {
      signal.removeEventListener('abort', cancel)
      reject(error)
    })
  })
}

function retryAfterMs(response, now) {
  const header = response?.headers?.get('retry-after')
  if (!header) return 0
  const seconds = Number(header)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const date = Date.parse(header)
  return Number.isFinite(date) ? Math.max(0, date - now()) : 0
}

function mergeReleases(...lists) {
  const seen = new Set()
  const merged = []
  for (const releases of lists) {
    for (const release of releases) {
      if (seen.has(release.id)) continue
      seen.add(release.id)
      merged.push(release)
    }
  }
  return merged
}

function hasExactStructuredMatch(releases, structured) {
  if (!structured.artist || !structured.title) return false
  const artist = normalizedText(structured.artist)
  const title = normalizedText(structured.title)
  return releases.some(release =>
    normalizedText(release.artist) === artist &&
    (normalizedText(release.title) === title || normalizedText(release.releaseGroupTitle) === title))
}

function canonicalSupplementQuery(structured) {
  if (structured.legacy) return ''
  const suffix = ' AND primarytype:album AND status:official'
  if (structured.artist && structured.title) {
    const title = normalizedText(structured.title)
    const artist = normalizedText(structured.artist)
    return title && artist ? 'release:(' + title + ') AND artist:(' + artist + ')' : ''
  }
  if (structured.artist) return 'artist:' + quotedPhrase(structured.artist) + suffix
  if (structured.title) return 'release:' + quotedPhrase(structured.title) + suffix
  return ''
}

export function createAlbumCatalog({
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
  minIntervalMs = 1200,
  searchTtlMs = 10 * 60 * 1000,
  degradedSearchTtlMs = 30 * 1000,
  releaseTtlMs = 24 * 60 * 60 * 1000,
  artTtlMs = 24 * 60 * 60 * 1000,
  timeoutMs = 5000,
  totalTimeoutMs = 15000,
  maxAttempts = 5,
  maxBackoffMs = 1800,
  itunesMinIntervalMs = 3000,
  itunesTimeoutMs = 4000,
  itunesSearchTtlMs = 30 * 60 * 1000,
  itunesReleaseTtlMs = 6 * 60 * 60 * 1000,
  deezerMinIntervalMs = 200,
  deezerTimeoutMs = 4000,
  primaryPriorityMs = 4000,
  fallbackSearchTimeoutMs = 6000,
  enrichmentTimeoutMs = 12000,
  maxImageBytes = 5 * 1024 * 1024,
  maxEntries = 100
} = {}) {
  if (typeof fetchImpl !== 'function') throw TypeError('Album catalog needs a fetch implementation')
  const enrichments = new Map()
  const inflightEnrichments = new Map()
  const searches = new Map()
  const releases = new Map()
  const artwork = new Map()
  const groupArtworkCache = new Map()
  const itunesSearches = new Map()
  const itunesReleases = new Map()
  const itunesArtwork = new Map()
  const itunesCollections = new Map()
  const deezerSearches = new Map()
  const deezerReleases = new Map()
  const deezerArtwork = new Map()
  const deezerCollections = new Map()
  const inflightSearches = new Map()
  const inflightReleases = new Map()
  const inflightArtwork = new Map()
  const inflightGroupArtwork = new Map()
  const inflightItunesSearches = new Map()
  const inflightItunesReleases = new Map()
  const inflightItunesArtwork = new Map()
  const inflightDeezerSearches = new Map()
  const inflightDeezerReleases = new Map()
  const inflightDeezerArtwork = new Map()
  let nextMusicBrainzStart = 0
  let musicBrainzOverloadUntil = 0
  let musicBrainzGate = Promise.resolve()
  let nextItunesStart = 0
  let itunesGate = Promise.resolve()
  let nextDeezerStart = 0
  let deezerGate = Promise.resolve()

  const readCache = (cache, key) => {
    const entry = cache.get(key)
    if (!entry) return { hit: false }
    if (entry.expires <= now()) {
      cache.delete(key)
      return { hit: false }
    }
    return { hit: true, value: entry.value }
  }

  const writeCache = (cache, key, value, ttl) => {
    if (ttl <= 0) return
    if (cache.size >= maxEntries) {
      const oldest = cache.keys().next().value
      if (oldest !== undefined) cache.delete(oldest)
    }
    cache.set(key, { value, expires: now() + ttl })
  }

  const signal = (milliseconds, external) => {
    const timeout = typeof globalThis.AbortSignal?.timeout === 'function'
      ? globalThis.AbortSignal.timeout(Math.max(1, Math.ceil(milliseconds)))
      : undefined
    if (!timeout) return external || undefined
    if (external && typeof globalThis.AbortSignal?.any === 'function') {
      return globalThis.AbortSignal.any([timeout, external])
    }
    if (external) {
      const controller = new AbortController()
      const abort = event => controller.abort(event.target?.reason)
      external.addEventListener('abort', abort, {once: true})
      timeout.addEventListener('abort', abort, {once: true})
      if (external.aborted || timeout.aborted) controller.abort()
      return controller.signal
    }
    return external || timeout
  }

  const unavailable = () => new AlbumCatalogError('MusicBrainz is temporarily unavailable. Try again shortly.', 'upstream')
  const itunesUnavailable = () => new AlbumCatalogError('Apple iTunes Search is temporarily unavailable. Try again shortly.', 'upstream')
  const deezerUnavailable = () => new AlbumCatalogError('Deezer is temporarily unavailable. Try again shortly.', 'upstream')
  const retryBackoff = attempt =>
    Math.max(minIntervalMs, Math.min(minIntervalMs * 2 ** attempt, maxBackoffMs))

  const reserveMusicBrainzStart = (deadline, cancelSignal) => {
    const reservation = musicBrainzGate.then(async () => {
      while (true) {
        if (cancelSignal?.aborted) throw unavailable()
        const current = now()
        const wait = Math.max(0, nextMusicBrainzStart - current)
        if (current + wait >= deadline) throw unavailable()
        if (wait > 0) {
          await sleep(wait)
          continue
        }
        nextMusicBrainzStart = current + Math.max(0, minIntervalMs)
        return current
      }
    })
    musicBrainzGate = reservation.then(() => {}, () => {})
    return reservation
  }

  const fetchMusicBrainzJson = async (target, {
    deadline = now() + totalTimeoutMs,
    onTransient = null,
    attempts = maxAttempts,
    signal: cancelSignal = null
  } = {}) => {
    const headers = {
      Accept: 'application/json',
      'User-Agent': MUSICBRAINZ_USER_AGENT
    }
    const limit = Math.max(1, Math.min(attempts, maxAttempts))
    for (let attempt = 0; attempt < limit; attempt += 1) {
      if (cancelSignal?.aborted || now() < musicBrainzOverloadUntil) throw unavailable()
      if (deadline - now() <= 0) throw unavailable()
      await reserveMusicBrainzStart(deadline, cancelSignal)
      if (cancelSignal?.aborted || now() < musicBrainzOverloadUntil) throw unavailable()
      const attemptTimeout = Math.min(timeoutMs, Math.max(1, deadline - now()))
      let response
      try {
        response = await fetchImpl(target.href, { headers, signal: signal(attemptTimeout, cancelSignal) })
      } catch {
        if (cancelSignal?.aborted) throw unavailable()
        const hold = onTransient?.({status: 0, attempt, retryAfter: 0})
        if (hold && typeof hold.then === 'function') await hold
        if (cancelSignal?.aborted) throw unavailable()
        if (attempt + 1 >= limit) {
          throw unavailable()
        }
        const delay = retryBackoff(attempt)
        if (now() + delay >= deadline) throw unavailable()
        await sleep(delay)
        continue
      }
      if (TRANSIENT_HTTP_STATUSES.has(response?.status)) {
        const retryAfter = retryAfterMs(response, now())
        if (retryAfter > 0) {
          nextMusicBrainzStart = Math.max(nextMusicBrainzStart, now() + retryAfter)
        }
        const globalOverload = response.status === 503 &&
          response.headers.get('x-ratelimit-zone')?.toLowerCase() === 'global'
        if (globalOverload) {
          musicBrainzOverloadUntil = Math.max(musicBrainzOverloadUntil, now() + Math.max(3000, retryAfter))
          throw unavailable()
        }
        const hold = onTransient?.({status: response.status, attempt, retryAfter})
        if (hold && typeof hold.then === 'function') await hold
        if (cancelSignal?.aborted) throw unavailable()
        if (attempt + 1 >= limit) {
          throw unavailable()
        }
        const delay = Math.max(retryBackoff(attempt), retryAfter)
        if (now() + delay >= deadline) throw unavailable()
        await sleep(delay)
        if (cancelSignal?.aborted) throw unavailable()
        continue
      }
      if (!response?.ok) throw unavailable()
      let payload
      try {
        payload = await response.json()
      } catch {
        throw new AlbumCatalogError('MusicBrainz returned an unexpected response.', 'upstream')
      }
      return payload
    }
    throw unavailable()
  }

  const reserveItunesStart = (deadline, cancelSignal = null) => {
    const reservation = itunesGate.then(async () => {
      while (true) {
        if (cancelSignal?.aborted) throw itunesUnavailable()
        const current = now()
        const wait = Math.max(0, nextItunesStart - current)
        if (current + wait >= deadline) throw itunesUnavailable()
        if (wait > 0) {
          await sleep(wait)
          if (cancelSignal?.aborted) throw itunesUnavailable()
          continue
        }
        nextItunesStart = current + Math.max(0, itunesMinIntervalMs)
        return current
      }
    })
    itunesGate = reservation.then(() => {}, () => {})
    return reservation
  }

  const fetchItunesJson = async (target, {
    deadline = now() + Math.max(itunesTimeoutMs * 2 + itunesMinIntervalMs, itunesTimeoutMs),
    attempts = 2,
    signal: cancelSignal = null
  } = {}) => {
    const totalAttempts = Math.max(1, Math.min(2, attempts))
    for (let attempt = 0; attempt < totalAttempts; attempt += 1) {
      if (cancelSignal?.aborted) throw itunesUnavailable()
      if (deadline - now() <= 0) throw itunesUnavailable()
      await reserveItunesStart(deadline, cancelSignal)
      if (cancelSignal?.aborted) throw itunesUnavailable()
      let response
      try {
        response = await fetchImpl(target.href, {
          headers: { Accept: 'application/json', 'User-Agent': MUSICBRAINZ_USER_AGENT },
          signal: signal(Math.min(itunesTimeoutMs, Math.max(1, deadline - now())), cancelSignal)
        })
      } catch {
        if (cancelSignal?.aborted || attempt + 1 >= totalAttempts) throw itunesUnavailable()
        const delay = Math.max(itunesMinIntervalMs, 0)
        if (now() + delay >= deadline) throw itunesUnavailable()
        await sleep(delay)
        if (cancelSignal?.aborted) throw itunesUnavailable()
        continue
      }
      if (response?.status === 429 || response?.status >= 500) {
        const retryAfter = retryAfterMs(response, now())
        nextItunesStart = Math.max(nextItunesStart, now() + retryAfter)
        if (attempt + 1 >= totalAttempts) throw itunesUnavailable()
        const delay = Math.max(itunesMinIntervalMs, retryAfter)
        if (now() + delay >= deadline) throw itunesUnavailable()
        await sleep(delay)
        if (cancelSignal?.aborted) throw itunesUnavailable()
        continue
      }
      if (!response?.ok) throw itunesUnavailable()
      try {
        return await response.json()
      } catch {
        throw new AlbumCatalogError('Apple iTunes Search returned an unexpected response.', 'upstream')
      }
    }
    throw itunesUnavailable()
  }

  const rememberItunesCollection = release => {
    if (!release?.collectionId) return
    if (itunesCollections.size >= maxEntries && !itunesCollections.has(release.collectionId)) {
      itunesCollections.delete(itunesCollections.keys().next().value)
    }
    itunesCollections.set(release.collectionId, release)
  }

  const fetchItunesArtwork = async (handle, release) => {
    const artworkUrl = itunesArtworkUrl(release?.artworkUrl)
    if (!artworkUrl) return null
    let response
    try {
      response = await fetchImpl(artworkUrl, {
        headers: { Accept: 'image/jpeg,image/png,image/webp', 'User-Agent': MUSICBRAINZ_USER_AGENT },
        redirect: 'follow',
        signal: signal(timeoutMs)
      })
    } catch {
      throw new AlbumCatalogError('Front artwork is unavailable.', 'upstream')
    }
    if (response?.status === 404) return null
    if (!response?.ok) throw new AlbumCatalogError('Front artwork is unavailable.', 'upstream')
    const type = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (!IMAGE_TYPES.has(type)) throw new AlbumCatalogError('Front artwork is unavailable.', 'upstream')
    const declaredLength = Number(response.headers.get('content-length'))
    if (Number.isFinite(declaredLength) && declaredLength > maxImageBytes) {
      throw new AlbumCatalogError('Front artwork is too large.', 'upstream')
    }
    let buffer
    try {
      buffer = new Uint8Array(await response.arrayBuffer())
    } catch {
      throw new AlbumCatalogError('Front artwork is unavailable.', 'upstream')
    }
    if (!buffer.byteLength || buffer.byteLength > maxImageBytes) {
      throw new AlbumCatalogError('Front artwork is unavailable.', 'upstream')
    }
    return { bytes: buffer, type }
  }

  const reserveDeezerStart = (deadline, cancelSignal = null) => {
    const reservation = deezerGate.then(async () => {
      while (true) {
        if (cancelSignal?.aborted) throw deezerUnavailable()
        const current = now()
        const wait = Math.max(0, nextDeezerStart - current)
        if (current + wait >= deadline) throw deezerUnavailable()
        if (wait > 0) {
          await sleep(wait)
          if (cancelSignal?.aborted) throw deezerUnavailable()
          continue
        }
        nextDeezerStart = current + Math.max(0, deezerMinIntervalMs)
        return current
      }
    })
    deezerGate = reservation.then(() => {}, () => {})
    return reservation
  }

  const fetchDeezerJson = async (target, {
    deadline = now() + deezerTimeoutMs * 2 + deezerMinIntervalMs,
    attempts = 2,
    signal: cancelSignal = null
  } = {}) => {
    const totalAttempts = Math.max(1, Math.min(2, attempts))
    for (let attempt = 0; attempt < totalAttempts; attempt += 1) {
      if (cancelSignal?.aborted) throw deezerUnavailable()
      if (deadline - now() <= 0) throw deezerUnavailable()
      await reserveDeezerStart(deadline, cancelSignal)
      if (cancelSignal?.aborted) throw deezerUnavailable()
      let response
      try {
        response = await fetchImpl(target.href, {
          headers: { Accept: 'application/json', 'User-Agent': MUSICBRAINZ_USER_AGENT },
          signal: signal(Math.min(deezerTimeoutMs, Math.max(1, deadline - now())), cancelSignal)
        })
      } catch {
        if (cancelSignal?.aborted || attempt + 1 >= totalAttempts) throw deezerUnavailable()
        const delay = Math.max(deezerMinIntervalMs, 0)
        if (now() + delay >= deadline) throw deezerUnavailable()
        await sleep(delay)
        if (cancelSignal?.aborted) throw deezerUnavailable()
        continue
      }
      if (response?.status === 429 || response?.status >= 500) {
        const retryAfter = retryAfterMs(response, now())
        nextDeezerStart = Math.max(nextDeezerStart, now() + retryAfter)
        if (attempt + 1 >= totalAttempts) throw deezerUnavailable()
        const delay = Math.max(deezerMinIntervalMs, retryAfter)
        if (now() + delay >= deadline) throw deezerUnavailable()
        await sleep(delay)
        if (cancelSignal?.aborted) throw deezerUnavailable()
        continue
      }
      if (!response?.ok) throw deezerUnavailable()
      try {
        const payload = await response.json()
        if (payload?.error) throw deezerUnavailable()
        return payload
      } catch (error) {
        if (error instanceof AlbumCatalogError) throw error
        throw new AlbumCatalogError('Deezer returned an unexpected response.', 'upstream')
      }
    }
    throw deezerUnavailable()
  }

  const rememberDeezerCollection = release => {
    if (!release?.collectionId) return
    if (deezerCollections.size >= maxEntries && !deezerCollections.has(release.collectionId)) {
      deezerCollections.delete(deezerCollections.keys().next().value)
    }
    deezerCollections.set(release.collectionId, release)
  }

  const fetchDeezerArtwork = async release => {
    const artworkUrl = deezerArtworkUrl(release?.artworkUrl)
    if (!artworkUrl) return null
    let response
    try {
      response = await fetchImpl(artworkUrl, {
        headers: { Accept: 'image/jpeg,image/png,image/webp', 'User-Agent': MUSICBRAINZ_USER_AGENT },
        redirect: 'follow',
        signal: signal(timeoutMs)
      })
    } catch {
      throw new AlbumCatalogError('Front artwork is unavailable.', 'upstream')
    }
    if (response?.status === 404) return null
    if (!response?.ok) throw new AlbumCatalogError('Front artwork is unavailable.', 'upstream')
    const type = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (!IMAGE_TYPES.has(type)) throw new AlbumCatalogError('Front artwork is unavailable.', 'upstream')
    const declaredLength = Number(response.headers.get('content-length'))
    if (Number.isFinite(declaredLength) && declaredLength > maxImageBytes) {
      throw new AlbumCatalogError('Front artwork is too large.', 'upstream')
    }
    let buffer
    try {
      buffer = new Uint8Array(await response.arrayBuffer())
    } catch {
      throw new AlbumCatalogError('Front artwork is unavailable.', 'upstream')
    }
    if (!buffer.byteLength || buffer.byteLength > maxImageBytes) {
      throw new AlbumCatalogError('Front artwork is unavailable.', 'upstream')
    }
    return { bytes: buffer, type }
  }

  const fetchMusicBrainz = async (
    query,
    deadline,
    limit = SEARCH_LIMIT,
    {onTransient = null, attempts, signal: cancelSignal = null} = {}
  ) => {
    const target = new URL(MUSICBRAINZ_RELEASE_ENDPOINT)
    target.searchParams.set('query', query)
    target.searchParams.set('fmt', 'json')
    target.searchParams.set('limit', String(limit))
    return normalizeMusicBrainzSearch(await fetchMusicBrainzJson(target, {
      deadline,
      onTransient,
      attempts,
      signal: cancelSignal
    }))
  }

  const fetchArtwork = async (endpoint, entityId) => {
    let response
    try {
      response = await fetchImpl(endpoint + entityId + '/front-500', {
        headers: {
          Accept: 'image/jpeg,image/png,image/webp',
          'User-Agent': MUSICBRAINZ_USER_AGENT
        },
        redirect: 'follow',
        signal: signal(timeoutMs)
      })
    } catch {
      throw new AlbumCatalogError('Front artwork is unavailable.', 'upstream')
    }
    if (response?.status === 404) return null
    if (!response?.ok) throw new AlbumCatalogError('Front artwork is unavailable.', 'upstream')
    const type = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (!IMAGE_TYPES.has(type)) throw new AlbumCatalogError('Front artwork is unavailable.', 'upstream')
    const declaredLength = Number(response.headers.get('content-length'))
    if (Number.isFinite(declaredLength) && declaredLength > maxImageBytes) {
      throw new AlbumCatalogError('Front artwork is too large.', 'upstream')
    }
    let buffer
    try {
      buffer = new Uint8Array(await response.arrayBuffer())
    } catch {
      throw new AlbumCatalogError('Front artwork is unavailable.', 'upstream')
    }
    if (!buffer.byteLength || buffer.byteLength > maxImageBytes) {
      throw new AlbumCatalogError('Front artwork is unavailable.', 'upstream')
    }
    return { bytes: buffer, type }
  }

  const cachedArtwork = async (rawId, cache, inflight, endpoint) => {
    if (typeof rawId !== 'string' || !ENTITY_ID.test(rawId)) {
      throw new AlbumCatalogError('Choose a valid MusicBrainz ID.', 'validation')
    }
    const entityId = rawId.toLowerCase()
    const cached = readCache(cache, entityId)
    if (cached.hit) return cached.value
    if (inflight.has(entityId)) return inflight.get(entityId)
    const pending = fetchArtwork(endpoint, entityId)
      .then(value => {
        writeCache(cache, entityId, value, value ? artTtlMs : degradedSearchTtlMs)
        return value
      })
      .finally(() => inflight.delete(entityId))
    inflight.set(entityId, pending)
    return pending
  }

  const cachedFallbackSearch = input => {
    try {
      const structured = typeof input === 'string'
        ? { artist: '', title: '', query: normalizeSearchQuery(input), legacy: true }
        : { ...buildStructuredQuery(input), legacy: false }
      const key = (structured.legacy ? 'q:' : 'fields:') + structured.query.toLowerCase()
      const cached = readCache(itunesSearches, key)
      return cached.hit && cached.value?.groups?.length ? cached.value : null
    } catch {
      return null
    }
  }

  const loadGroupLinks = async (details, options) => {
    const target = new URL(MUSICBRAINZ_RELEASE_GROUP_ENDPOINT + details.releaseGroupId)
    target.searchParams.set('inc', 'url-rels')
    target.searchParams.set('fmt', 'json')
    const group = await fetchMusicBrainzJson(target, options)
    if (group?.id?.toLowerCase() !== details.releaseGroupId) {
      throw new AlbumCatalogError('MusicBrainz returned a different release group.', 'upstream')
    }
    return providerLinks(group.relations)
  }

  const artworkReference = release => {
    if (!release?.hasFrontArt) return null
    if (release.provider === 'itunes') return null
    if (release.provider === 'deezer') return {provider: 'deezer', releaseId: release.id, releaseGroupId: ''}
    return {provider: 'musicbrainz', releaseId: release.id, releaseGroupId: release.releaseGroupId}
  }

  const resolveEnrichment = async (catalog, key, callerSignal, verifyArtwork) => {
    const request = {
      deadline: now() + enrichmentTimeoutMs,
      attempts: 1,
      signal: signal(enrichmentTimeoutMs, callerSignal)
    }
    const primary = await settleBeforeAbort(
      ITUNES_HANDLE.test(key) || DEEZER_HANDLE.test(key)
        ? catalog.fallbackRelease(key, request)
        : catalog.release(key, request),
      request.signal
    )
    const primaryProvider = primary.provider || 'musicbrainz'
    const verifyArt = async release => {
      const ref = artworkReference(release)
      if (!verifyArtwork) return ref
      const probe = async load => {
        if (request.signal.aborted) return null
        return settleBeforeAbort(load(), signal(1500, request.signal)).catch(() => null)
      }
      if (release.provider === 'itunes') return null
      if (release.provider === 'deezer') return ref && await probe(() => catalog.fallbackArt(ref.releaseId)) ? ref : null
      if (ref && await probe(() => catalog.art(ref.releaseId))) return ref
      if (release.releaseGroupId && await probe(() => catalog.groupArt(release.releaseGroupId))) {
        return {provider: 'musicbrainz', releaseId: release.id, releaseGroupId: release.releaseGroupId}
      }
      return null
    }
    const primaryArtwork = verifyArt(primary)
    const result = {
      ...primary,
      streaming: {...primary.streaming},
      provenance: {
        release: primaryProvider,
        tracks: primary.tracks.length ? primaryProvider : '',
        streaming: Object.fromEntries(Object.keys(primary.streaming)
          .filter(provider => primary.streaming[provider]).map(provider => [provider, primaryProvider])),
        artwork: null
      }
    }
    const missing = () => [
      ...(!result.streaming.spotify ? ['spotify'] : []),
      ...(!result.streaming.appleMusic ? ['appleMusic'] : []),
      ...(!completeTracklist(result) ? ['tracks'] : []),
      ...(!result.provenance.artwork ? ['artwork'] : [])
    ]
    const fillLinks = (links, provider) => {
      for (const key of ['spotify', 'appleMusic']) {
        if (!result.streaming[key] && links[key]) {
          result.streaming[key] = links[key]
          result.provenance.streaming[key] = provider
        }
      }
    }
    const findAlternative = async provider => {
      if (!primary.artist || !primary.trackCount) return null
      const {artist, title} = primary
      let candidates
      if (provider === 'musicbrainz') {
        let query = buildStructuredQuery({artist, title}).query
        const barcode = primary.barcode?.replace(/^0+/, '')
        if (barcode) query = '(' + query + ') OR barcode:(' + [12, 13, 14]
          .filter(length => length >= barcode.length).map(length => barcode.padStart(length, '0')).join(' OR ') + ')'
        candidates = await fetchMusicBrainz(query, request.deadline, SEARCH_LIMIT, request)
      } else if (provider === 'itunes') {
        const target = new URL(ITUNES_SEARCH_ENDPOINT)
        target.search = new URLSearchParams({
          term: artist + ' ' + title, entity: 'album', media: 'music', country: 'US', limit: String(SEARCH_LIMIT)
        })
        const payload = await fetchItunesJson(target, request)
        if (!Array.isArray(payload?.results)) throw itunesUnavailable()
        candidates = payload.results.map(normalizeItunesRelease)
        if (!candidates.some(candidate => sameEditionIdentity(primary, candidate, true))) {
          const artistId = itunesArtistId(payload.results, normalizedText(artist))
          if (artistId) {
            const lookup = new URL(ITUNES_LOOKUP_ENDPOINT)
            lookup.search = new URLSearchParams({id: String(artistId), entity: 'album', country: 'US', limit: '200'})
            const albums = await fetchItunesJson(lookup, request)
            if (!Array.isArray(albums?.results)) throw itunesUnavailable()
            candidates = albums.results.map(normalizeItunesRelease)
          }
        }
      } else {
        const target = new URL(DEEZER_SEARCH_ENDPOINT)
        target.search = new URLSearchParams({q: artist + ' ' + title, limit: String(SEARCH_LIMIT)})
        const payload = await fetchDeezerJson(target, request)
        if (!Array.isArray(payload?.data)) throw deezerUnavailable()
        candidates = payload.data.map(normalizeDeezerRelease)
      }
      const eligible = mergeReleases(candidates.filter(candidate =>
        sameEditionIdentity(primary, candidate, true)))
      const priority = candidate => (primary.barcode && candidate.barcode === primary.barcode ? 2 : 0) +
        Number(candidate.date === primary.date)
      eligible.sort((a, b) => priority(b) - priority(a))
      // A limited number of direct album lookups keeps each provider's gate available.
      let best = null
      let strength = 0
      let providerError
      for (const candidate of eligible.slice(0, 3)) {
        try {
          const details = provider === 'musicbrainz'
            ? await catalog.release(candidate.id, request)
            : await catalog.fallbackRelease(candidate.id, request)
          const evidence = editionEvidence(primary, details)
          if (evidence > strength) {
            best = details
            strength = evidence
          } else if (evidence && evidence === strength && best?.id !== details.id &&
                     (!best?.releaseGroupId || best.releaseGroupId !== details.releaseGroupId)) {
            best = null
          }
          if (strength === 3 || (best && provider === 'itunes' && strength === 2 &&
              best.streaming.appleMusic && best.date === primary.date)) break
        } catch (error) {
          providerError = error
        }
      }
      if (!best && providerError) throw providerError
      if (best && provider === 'musicbrainz' && best.releaseGroupId &&
          (!best.releaseGroupTitle || normalizedText(best.releaseGroupTitle) === normalizedText(best.title)) &&
          ((!primary.streaming.spotify && !best.streaming.spotify) || (!primary.streaming.appleMusic && !best.streaming.appleMusic))) {
        try {
          const group = await loadGroupLinks(best, request)
          best = {...best, streaming: {
            spotify: best.streaming.spotify || group.spotify,
            appleMusic: best.streaming.appleMusic || group.appleMusic
          }}
        } catch (error) {
          return {details: best, artwork: await primaryArtwork ? null : await verifyArt(best), providerError: error}
        }
      }
      return best ? {details: best, artwork: await primaryArtwork ? null : await verifyArt(best)} : null
    }
    const tasks = {}
    if (primaryProvider !== 'itunes' && (!result.streaming.appleMusic || !completeTracklist(result))) {
      tasks.itunes = findAlternative('itunes')
    }
    if (primaryProvider === 'musicbrainz' && primary.releaseGroupId &&
        (!primary.releaseGroupTitle || normalizedText(primary.releaseGroupTitle) === normalizedText(primary.title)) &&
        (!result.streaming.spotify || !result.streaming.appleMusic)) {
      tasks.group = loadGroupLinks(primary, request).then(links => ({links}))
    }
    if (primaryProvider !== 'musicbrainz' && missing().length) tasks.musicbrainz = findAlternative('musicbrainz')
    if (primaryProvider !== 'deezer') {
      tasks.deezer = primaryArtwork.then(artwork =>
        !artwork || !completeTracklist(result) ? findAlternative('deezer') : null)
    }
    const errors = []
    const completed = await Promise.allSettled(Object.values(tasks).map(task => settleBeforeAbort(task, request.signal)))
    callerSignal?.throwIfAborted()
    result.provenance.artwork = await primaryArtwork
    for (const [index, provider] of Object.keys(tasks).entries()) {
      const settled = completed[index]
      if (settled.status === 'rejected') {
        errors.push(provider)
        continue
      }
      const candidate = settled.value
      if (!candidate) continue
      if (candidate.providerError) errors.push(provider)
      if (provider === 'group') {
        fillLinks(candidate.links, 'musicbrainz')
        continue
      }
      const {details} = candidate
      fillLinks(details.streaming, provider)
      if (!completeTracklist(result) && completeTracklist(details)) {
        const existing = new Map(result.tracks.map(track => [track.discNumber + ':' + track.position, track]))
        result.tracks = details.tracks.map(track => existing.get(track.discNumber + ':' + track.position) ?? track)
        result.provenance.tracks = provider
      }
      result.provenance.artwork ??= candidate.artwork
    }
    result.enrichment = {missing: missing(), unavailable: errors}
    if (!errors.length) writeCache(enrichments, (verifyArtwork ? 'verified:' : '') + key, result, result.enrichment.missing.length
      ? degradedSearchTtlMs : itunesReleaseTtlMs)
    return result
  }

  return {
    async primaryRelease(releaseId, {signal: callerSignal} = {}) {
      const options = {signal: callerSignal}
      return ITUNES_HANDLE.test(releaseId) || DEEZER_HANDLE.test(releaseId)
        ? this.fallbackRelease(releaseId, options)
        : this.release(releaseId, options)
    },

    async enrichRelease(releaseId, {signal: callerSignal, verifyArtwork = false} = {}) {
      const key = typeof releaseId === 'string' ? releaseId.toLowerCase() : ''
      callerSignal?.throwIfAborted()
      const cacheKey = (verifyArtwork ? 'verified:' : '') + key
      const cached = readCache(enrichments, cacheKey)
      if (cached.hit) return cached.value
      let entry = inflightEnrichments.get(cacheKey)
      if (!entry || entry.controller.signal.aborted) {
        const controller = new AbortController()
        entry = {controller, subscribers: 0, pending: null}
        const ownEntry = entry
        entry.pending = resolveEnrichment(this, key, controller.signal, verifyArtwork).finally(() => {
          if (inflightEnrichments.get(cacheKey) === ownEntry) inflightEnrichments.delete(cacheKey)
        })
        inflightEnrichments.set(cacheKey, entry)
      }
      entry.subscribers += 1
      try {
        return await settleBeforeAbort(entry.pending, callerSignal)
      } finally {
        entry.subscribers -= 1
        if (!entry.subscribers && callerSignal?.aborted) entry.controller.abort()
      }
    },

    async search(input, {onTransient = null} = {}) {
      const structured = typeof input === 'string'
        ? { artist: '', title: '', query: normalizeSearchQuery(input), legacy: true }
        : { ...buildStructuredQuery(input), legacy: false }
      const key = (structured.legacy ? 'q:' : 'fields:') +
        structured.query.toLowerCase()
      const cached = readCache(searches, key)
      if (cached.hit) return cached.value
      let entry = inflightSearches.get(key)
      if (!entry) {
        const controller = new AbortController()
        entry = {controller, activeCalls: 0, transientCount: 0, listeners: new Set()}
        const notifyTransient = payload => {
          entry.transientCount += 1
          const event = {...payload, count: entry.transientCount}
          const holds = []
          for (const listener of [...entry.listeners]) {
            try {
              const hold = listener(event)
              if (hold && typeof hold.then === 'function') holds.push(hold)
            } catch {}
          }
          if (holds.length === 1) return holds[0]
          if (holds.length > 1) return Promise.all(holds)
        }
        const options = {
          onTransient: notifyTransient,
          signal: controller.signal
        }
        const pending = (async () => {
          const deadline = now() + totalTimeoutMs
          const singleField = !structured.legacy && Boolean(structured.artist) !== Boolean(structured.title)
          let releases
          let degraded = false
          if (singleField) {
            let highSignalError = null
            try {
              releases = await fetchMusicBrainz(
                canonicalSupplementQuery(structured),
                deadline,
                CANONICAL_SUPPLEMENT_LIMIT,
                options
              )
            } catch (error) {
              highSignalError = error
              releases = null
            }
            try {
              const broad = await fetchMusicBrainz(structured.query, deadline, SEARCH_LIMIT, options)
              releases = mergeReleases(releases ?? [], broad)
            } catch (error) {
              if (!releases?.length) throw error
              degraded = true
            }
            if (highSignalError) {
              if (!releases?.length) throw highSignalError
              degraded = true
            }
          } else {
            const primary = await fetchMusicBrainz(structured.query, deadline, SEARCH_LIMIT, options)
            releases = primary
            if (!structured.legacy && structured.artist && structured.title &&
                !primary.length && !hasExactStructuredMatch(primary, structured)) {
              const relaxedQuery = canonicalSupplementQuery(structured)
              if (relaxedQuery) {
                releases = mergeReleases(
                  primary,
                  await fetchMusicBrainz(relaxedQuery, deadline, SEARCH_LIMIT, options)
                )
              }
            }
          }
          return { releases, degraded }
        })()
        .then(({ releases, degraded }) => {
          const groups = groupAlbumReleases(releases, structured)
          const value = { releases, groups, query: structured.query }
          writeCache(searches, key, value, degraded
            ? Math.min(searchTtlMs, degradedSearchTtlMs)
            : searchTtlMs)
          return value
        })
        .finally(() => {
          if (inflightSearches.get(key) === entry) inflightSearches.delete(key)
        })
        entry.promise = pending
        inflightSearches.set(key, entry)
      }
      entry.activeCalls += 1
      if (onTransient) {
        entry.listeners.add(onTransient)
        if (entry.transientCount > 0) {
          queueMicrotask(() => {
            if (entry.listeners.has(onTransient)) {
              onTransient({status: 0, replay: true, count: entry.transientCount})
            }
          })
        }
      }
      return entry.promise
    },

    async fallbackSearch(input, {signal: callerSignal = null} = {}) {
      const structured = typeof input === 'string'
        ? { artist: '', title: '', query: normalizeSearchQuery(input), legacy: true }
        : { ...buildStructuredQuery(input), legacy: false }
      const key = (structured.legacy ? 'q:' : 'fields:') + structured.query.toLowerCase()
      const cached = readCache(itunesSearches, key)
      if (cached.hit) return cached.value
      const term = structured.legacy
        ? structured.query
        : [structured.artist, structured.title].filter(Boolean).join(' ')
      const relevant = release => {
        const artist = normalizedText(release.artist)
        const title = normalizedText(release.title)
        const wantedArtist = normalizedText(structured.artist)
        const wantedTitle = normalizedText(structured.title)
        const phrase = (value, wanted) => (' ' + value + ' ').includes(' ' + wanted + ' ')
        const artistMatch = !wantedArtist || phrase(artist, wantedArtist) || phrase(wantedArtist, artist)
        const titleMatch = !wantedTitle || phrase(title, wantedTitle) || phrase(wantedTitle, title)
        return artistMatch && titleMatch
      }
      const context = {
        artist: normalizedText(structured.artist),
        title: normalizedText(structured.title)
      }
      let entry = inflightItunesSearches.get(key)
      if (!entry) {
        entry = {controller: new AbortController(), activeCalls: 0, promise: null}
        const pending = (async () => {
        const deadline = now() + fallbackSearchTimeoutMs
        const cancelSignal = entry.controller.signal
        let firstError = null
        let appleReleases = []
        let deezerReleases = []
        const makeValue = (releases, provider) => {
          const degraded = Boolean(structured.title) && !preferredFallbackRelease(releases, context)
          return {
            releases,
            groups: groupAlbumReleases(releases, structured).map(group => ({ ...group, provider })),
            query: structured.query,
            provider,
            fallback: true,
            ...(degraded ? { degraded: true } : {})
          }
        }
        const noteAppleRows = results => {
          if (!Array.isArray(results)) return []
          const releases = results
            .map(normalizeItunesRelease)
            .filter(release => release && relevant(release))
          for (const release of releases) rememberItunesCollection(release)
          appleReleases = mergeReleases(appleReleases, releases)
          return releases
        }
        const searchDeezer = async () => {
          const target = new URL(DEEZER_SEARCH_ENDPOINT)
          target.searchParams.set('q', term)
          target.searchParams.set('limit', String(SEARCH_LIMIT))
          const payload = await fetchDeezerJson(target, {
            deadline,
            attempts: 1,
            signal: cancelSignal
          })
          if (!Array.isArray(payload?.data)) {
            throw new AlbumCatalogError('Deezer returned an unexpected response.', 'upstream')
          }
          deezerReleases = payload.data
            .map(normalizeDeezerRelease)
            .filter(release => release && relevant(release))
          for (const release of deezerReleases) rememberDeezerCollection(release)
          return deezerReleases
        }
        const chooseAvailable = (deezerError = null) => {
          if (appleReleases.length && preferredFallbackRelease(appleReleases, context)) {
            return makeValue(appleReleases, 'itunes')
          }
          if (deezerReleases.length) return makeValue(deezerReleases, 'deezer')
          if (appleReleases.length) return makeValue(appleReleases, 'itunes')
          if (deezerError && firstError) throw firstError
          if (firstError && !deezerError) throw firstError
          return {releases: [], groups: [], query: structured.query, provider: 'fallback', fallback: true}
        }

        let applePayload = null
        try {
          const target = new URL(ITUNES_SEARCH_ENDPOINT)
          target.searchParams.set('term', structured.legacy ? structured.query : structured.artist || structured.title)
          target.searchParams.set('entity', 'album')
          target.searchParams.set('media', 'music')
          target.searchParams.set('country', 'US')
          target.searchParams.set('limit', String(SEARCH_LIMIT))
          if (structured.artist) target.searchParams.set('attribute', 'artistTerm')
          else if (structured.title) target.searchParams.set('attribute', 'albumTerm')
          applePayload = await fetchItunesJson(target, {
            deadline,
            attempts: 1,
            signal: cancelSignal
          })
          if (!Array.isArray(applePayload?.results)) {
            throw new AlbumCatalogError('Apple iTunes Search returned an unexpected response.', 'upstream')
          }
          noteAppleRows(applePayload.results)
        } catch (error) {
          firstError = error
        }

        if (applePayload && (
          (!structured.title && appleReleases.length) ||
          (structured.title && preferredFallbackRelease(appleReleases, context))
        )) {
          return makeValue(appleReleases, 'itunes')
        }

        const artistId = structured.artist ? itunesArtistId(applePayload?.results, context.artist) : null

        if (applePayload && artistId) {
          const lookup = new URL(ITUNES_LOOKUP_ENDPOINT)
          lookup.searchParams.set('id', String(artistId))
          lookup.searchParams.set('entity', 'album')
          lookup.searchParams.set('country', 'US')
          lookup.searchParams.set('limit', '200')
          const lookupResult = fetchItunesJson(lookup, {
            deadline,
            attempts: 1,
            signal: cancelSignal
          }).then(payload => {
            if (!Array.isArray(payload?.results)) {
              throw new AlbumCatalogError('Apple iTunes Search returned an unexpected response.', 'upstream')
            }
            noteAppleRows(payload.results)
          }, error => ({error}))
          const deezerResult = searchDeezer().then(
            releases => ({releases}),
            error => ({error})
          )
          const [, deezerOutcome] = await Promise.all([lookupResult, deezerResult])
          return chooseAvailable(deezerOutcome?.error || null)
        }

        let deezerError = null
        try {
          await searchDeezer()
        } catch (error) {
          deezerError = error
        }
        if (!applePayload && deezerError) {
          try {
            const target = new URL(ITUNES_SEARCH_ENDPOINT)
            target.searchParams.set('term', structured.legacy ? structured.query : structured.artist || structured.title)
            target.searchParams.set('entity', 'album')
            target.searchParams.set('media', 'music')
            target.searchParams.set('country', 'US')
            target.searchParams.set('limit', String(SEARCH_LIMIT))
            if (structured.artist) target.searchParams.set('attribute', 'artistTerm')
            else if (structured.title) target.searchParams.set('attribute', 'albumTerm')
            applePayload = await fetchItunesJson(target, {
              deadline,
              attempts: 1,
              signal: cancelSignal
            })
            noteAppleRows(applePayload?.results)
          } catch {}
        }
        const value = chooseAvailable(deezerError)
        return value
      })()
        .then(value => {
          if (entry.controller.signal.aborted) {
            throw new AlbumCatalogError('Album search was cancelled.', 'upstream')
          }
          writeCache(itunesSearches, key, value, value.groups.length
            ? value.degraded ? Math.min(itunesSearchTtlMs, degradedSearchTtlMs) : itunesSearchTtlMs
            : 60 * 1000)
          return value
        })
        .finally(() => {
          if (inflightItunesSearches.get(key) === entry) inflightItunesSearches.delete(key)
        })
        entry.promise = pending
        inflightItunesSearches.set(key, entry)
      }
      entry.activeCalls += 1
      if (callerSignal) {
        let released = false
        const release = () => {
          if (released) return
          released = true
          entry.activeCalls = Math.max(0, entry.activeCalls - 1)
          if (entry.activeCalls === 0) entry.controller.abort()
        }
        const cleanup = () => callerSignal.removeEventListener('abort', release)
        if (callerSignal.aborted) release()
        else callerSignal.addEventListener('abort', release, {once: true})
        entry.promise.then(cleanup, cleanup)
      }
      return entry.promise
    },

    async fallbackRelease(rawHandle, options = null) {
      const deezer = DEEZER_HANDLE.exec(typeof rawHandle === 'string' ? rawHandle : '')
      if (deezer) {
        const handle = 'deezer:' + deezer[1]
        const cached = readCache(deezerReleases, handle)
        if (cached.hit) return cached.value
        if (!options && inflightDeezerReleases.has(handle)) return inflightDeezerReleases.get(handle)
        const pending = (async () => {
          const deadline = options?.deadline ?? now() + Math.max(totalTimeoutMs, fallbackSearchTimeoutMs)
          const request = {...options, deadline}
          const payload = await fetchDeezerJson(new URL(DEEZER_ALBUM_ENDPOINT + deezer[1]), request)
          let rawTracks = Array.isArray(payload?.tracks?.data) ? [...payload.tracks.data] : []
          const declared = Number(payload?.nb_tracks)
          if (Number.isSafeInteger(declared) && declared > rawTracks.length) {
            for (let page = 0; page < 20 && rawTracks.length < declared; page += 1) {
              const target = new URL(DEEZER_ALBUM_ENDPOINT + deezer[1] + '/tracks')
              target.searchParams.set('limit', '100')
              target.searchParams.set('index', String(rawTracks.length))
              const result = await fetchDeezerJson(target, request)
              if (!Array.isArray(result?.data) || !result.data.length) break
              rawTracks = rawTracks.concat(result.data)
            }
            if (rawTracks.length < declared) {
              throw new AlbumCatalogError('Deezer returned an incomplete tracklist.', 'upstream')
            }
          }
          const details = normalizeDeezerDetails({
            ...payload,
            tracks: {...(payload?.tracks || {}), data: rawTracks}
          }, handle)
          rememberDeezerCollection(details)
          options?.signal?.throwIfAborted()
          writeCache(deezerReleases, handle, details, itunesReleaseTtlMs)
          return details
        })()
          .finally(() => { if (!options) inflightDeezerReleases.delete(handle) })
        if (!options) inflightDeezerReleases.set(handle, pending)
        return pending
      }
      const match = ITUNES_HANDLE.exec(typeof rawHandle === 'string' ? rawHandle : '')
      if (!match) throw new AlbumCatalogError('Choose a valid Apple iTunes release.', 'validation')
      const handle = 'itunes:' + match[1]
      const cached = readCache(itunesReleases, handle)
      if (cached.hit) return cached.value
      if (!options && inflightItunesReleases.has(handle)) return inflightItunesReleases.get(handle)
      const target = new URL(ITUNES_LOOKUP_ENDPOINT)
      target.searchParams.set('id', match[1])
      target.searchParams.set('entity', 'song')
      target.searchParams.set('country', 'US')
      target.searchParams.set('limit', '200')
      const pending = fetchItunesJson(target, options ?? undefined)
        .then(payload => {
          const details = normalizeItunesDetails(payload, handle)
          options?.signal?.throwIfAborted()
          rememberItunesCollection(details)
          writeCache(itunesReleases, handle, details, itunesReleaseTtlMs)
          return details
        })
        .finally(() => { if (!options) inflightItunesReleases.delete(handle) })
      if (!options) inflightItunesReleases.set(handle, pending)
      return pending
    },

    async fallbackArt(rawHandle) {
      const deezer = DEEZER_HANDLE.exec(typeof rawHandle === 'string' ? rawHandle : '')
      if (deezer) {
        const handle = 'deezer:' + deezer[1]
        const cached = readCache(deezerArtwork, handle)
        if (cached.hit) return cached.value
        if (inflightDeezerArtwork.has(handle)) return inflightDeezerArtwork.get(handle)
        const pending = (async () => {
          let release = deezerCollections.get(deezer[1])
          if (!release) release = await this.fallbackRelease(handle)
          const image = await fetchDeezerArtwork(release)
          writeCache(deezerArtwork, handle, image, image ? artTtlMs : degradedSearchTtlMs)
          return image
        })().finally(() => inflightDeezerArtwork.delete(handle))
        inflightDeezerArtwork.set(handle, pending)
        return pending
      }
      const match = ITUNES_HANDLE.exec(typeof rawHandle === 'string' ? rawHandle : '')
      if (!match) throw new AlbumCatalogError('Choose a valid Apple iTunes release.', 'validation')
      const handle = 'itunes:' + match[1]
      const cached = readCache(itunesArtwork, handle)
      if (cached.hit) return cached.value
      if (inflightItunesArtwork.has(handle)) return inflightItunesArtwork.get(handle)
      const pending = (async () => {
        let release = itunesCollections.get(match[1])
        if (!release) release = await this.fallbackRelease(handle)
        const image = await fetchItunesArtwork(handle, release)
        writeCache(itunesArtwork, handle, image, artTtlMs)
        return image
      })().finally(() => inflightItunesArtwork.delete(handle))
      inflightItunesArtwork.set(handle, pending)
      return pending
    },

    async searchWithFallback(input, options = {}) {
      const fallbackDelayMs = Number.isFinite(Number(options.fallbackDelayMs))
        ? Math.max(0, Number(options.fallbackDelayMs))
        : 4000
      const requestedPriority = Number(options.primaryPriorityMs)
      const priorityMs = Number.isFinite(requestedPriority)
        ? Math.max(0, requestedPriority)
        : Math.min(fallbackDelayMs, primaryPriorityMs)
      const warmFallback = cachedFallbackSearch(input)
      const fallbackController = new AbortController()
      let key = ''
      try {
        const structured = typeof input === 'string'
          ? {query: normalizeSearchQuery(input), legacy: true}
          : {...buildStructuredQuery(input), legacy: false}
        key = (structured.legacy ? 'q:' : 'fields:') + structured.query.toLowerCase()
      } catch {}
      const startedAt = now()
      let fallbackPromise = null
      let fallbackResult = null
      let fallbackError = null
      let fallbackSettled = false
      let primaryResult = null
      let primaryError = null
      let primarySettled = false
      let settled = false
      let primaryCanceled = false
      let transientFailures = 0
      let priorityElapsed = false
      let hedgeTimer = null
      let priorityTimer = null
      return new Promise((resolve, reject) => {
        const clearTimers = () => {
          if (hedgeTimer) clearTimeout(hedgeTimer)
          if (priorityTimer) clearTimeout(priorityTimer)
          hedgeTimer = null
          priorityTimer = null
        }
        const finish = (handler, value) => {
          if (settled) return
          settled = true
          clearTimers()
          handler(value)
        }
        const cancelPrimary = () => {
          if (primaryCanceled || !key) return
          primaryCanceled = true
          const entry = inflightSearches.get(key)
          if (!entry) return
          entry.activeCalls = Math.max(0, entry.activeCalls - 1)
          if (entry.activeCalls === 0) entry.controller.abort()
        }
        const finishFallback = () => {
          if (fallbackError) {
            finish(reject, primaryError || fallbackError)
            return
          }
          finish(resolve, fallbackResult)
        }
        const maybeFinish = () => {
          if (settled) return
          if (primarySettled) {
            if (primaryResult?.groups?.length) {
              finish(resolve, primaryResult)
              return
            }
            if (fallbackSettled) {
              if (fallbackError && !fallbackResult) {
                if (primaryError) finish(reject, primaryError)
                else finish(resolve, primaryResult)
                return
              }
              const primaryEmpty = !primaryResult?.groups?.length
              const fallbackEmpty = !fallbackResult?.groups?.length
              finish(resolve, primaryEmpty && fallbackEmpty ? primaryResult : fallbackResult)
            } else {
              startFallback()
            }
            return
          }
          if (!fallbackSettled || fallbackError) return
          if (priorityElapsed || (transientFailures >= 2 && fallbackResult?.groups?.length)) {
            cancelPrimary()
            finishFallback()
          }
        }
        const startFallback = () => {
          if (fallbackPromise) return fallbackPromise
          fallbackPromise = warmFallback
            ? Promise.resolve(warmFallback)
            : this.fallbackSearch(input, {signal: fallbackController.signal})
          fallbackPromise.then(result => {
            fallbackResult = result
            fallbackSettled = true
            maybeFinish()
          }, error => {
            fallbackError = error
            fallbackSettled = true
            maybeFinish()
          })
          return fallbackPromise
        }
        const onTransient = event => {
          transientFailures = Math.max(transientFailures, Number(event?.count) || transientFailures + 1)
          const pendingFallback = startFallback()
          if (transientFailures >= 2) {
            return pendingFallback.then(result => {
              if (!result?.groups?.length) return
              cancelPrimary()
              maybeFinish()
            }, () => {})
          }
        }
        const primary = this.search(input, {onTransient})
        primary.then(result => {
          primaryResult = result
          primarySettled = true
          if (result?.groups?.length) {
            fallbackController.abort()
            finish(resolve, result)
          } else {
            startFallback()
            maybeFinish()
          }
        }, error => {
          primaryError = error
          primarySettled = true
          startFallback()
          maybeFinish()
        })
        if (warmFallback) startFallback()
        hedgeTimer = setTimeout(startFallback, warmFallback ? 0 : fallbackDelayMs)
        priorityTimer = setTimeout(() => {
          priorityElapsed = true
          startFallback()
          maybeFinish()
        }, Math.max(0, priorityMs - Math.max(0, now() - startedAt)))
      })
    },

    async release(rawReleaseId, options = null) {
      if (typeof rawReleaseId !== 'string' || !ENTITY_ID.test(rawReleaseId)) {
        throw new AlbumCatalogError('Choose a valid MusicBrainz release ID.', 'validation')
      }
      const releaseId = rawReleaseId.toLowerCase()
      const key = options ? 'primary:' + releaseId : releaseId
      const cached = readCache(releases, key)
      if (cached.hit) return cached.value
      if (!options && inflightReleases.has(key)) return inflightReleases.get(key)
      const pending = (async () => {
        const deadline = options?.deadline ?? now() + totalTimeoutMs
        const target = new URL(MUSICBRAINZ_RELEASE_ENDPOINT + releaseId)
        target.searchParams.set('inc', 'recordings+artist-credits+labels+url-rels+release-groups')
        target.searchParams.set('fmt', 'json')
        const details = normalizeReleaseDetails(
          await fetchMusicBrainzJson(target, {...options, deadline}), releaseId, {identity: Boolean(options)})
        if (!options && details.releaseGroupId && (!details.streaming.spotify || !details.streaming.appleMusic)) {
          try {
            const groupTarget = new URL(MUSICBRAINZ_RELEASE_GROUP_ENDPOINT + details.releaseGroupId)
            groupTarget.searchParams.set('inc', 'url-rels')
            groupTarget.searchParams.set('fmt', 'json')
            const group = await fetchMusicBrainzJson(groupTarget, { deadline })
            const links = providerLinks(group?.relations)
            return {
              ...details,
              streaming: {
                spotify: details.streaming.spotify || links.spotify,
                appleMusic: details.streaming.appleMusic || links.appleMusic
              }
            }
          } catch {}
        }
        return details
      })().then(details => {
        options?.signal?.throwIfAborted()
        writeCache(releases, key, details, releaseTtlMs)
        return details
      }).finally(() => { if (!options) inflightReleases.delete(key) })
      if (!options) inflightReleases.set(key, pending)
      return pending
    },

    async art(rawReleaseId) {
      return cachedArtwork(rawReleaseId, artwork, inflightArtwork, COVER_ART_ARCHIVE_RELEASE_ENDPOINT)
    },

    async groupArt(rawReleaseGroupId) {
      return cachedArtwork(rawReleaseGroupId, groupArtworkCache, inflightGroupArtwork, COVER_ART_ARCHIVE_RELEASE_GROUP_ENDPOINT)
    }
  }
}

export const albumCatalog = createAlbumCatalog()
