export const MUSICBRAINZ_USER_AGENT = 'AlbumClub/0.1 (+https://github.com/Spencer-Norwick/Album_Club)'
export const MUSICBRAINZ_RELEASE_ENDPOINT = 'https://musicbrainz.org/ws/2/release/'
export const COVER_ART_ARCHIVE_RELEASE_ENDPOINT = 'https://coverartarchive.org/release/'

const RELEASE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

export class AlbumCatalogError extends Error {
  constructor(message, code) {
    super(message)
    this.name = 'AlbumCatalogError'
    this.code = code
  }
}

export function normalizeSearchQuery(value) {
  if (typeof value !== 'string') throw new AlbumCatalogError('Enter an artist or album title.', 'validation')
  const query = value.trim().replace(/\s+/g, ' ')
  if (query.length < 2) throw new AlbumCatalogError('Search with at least 2 characters.', 'validation')
  if (query.length > 160) throw new AlbumCatalogError('Keep the search up to 160 characters.', 'validation')
  return query
}

function normalizeRelease(release) {
  if (!release || typeof release !== 'object' || !RELEASE_ID.test(release.id ?? '')) return null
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
  return {
    id: release.id.toLowerCase(),
    title,
    artist,
    date: typeof release.date === 'string' ? release.date : '',
    country: typeof release.country === 'string' ? release.country : '',
    status: typeof release.status === 'string' ? release.status : '',
    disambiguation: typeof release.disambiguation === 'string' ? release.disambiguation : '',
    formats,
    label: typeof labelInfo?.label?.name === 'string' ? labelInfo.label.name : '',
    catalogNumber: typeof labelInfo?.['catalog-number'] === 'string' ? labelInfo['catalog-number'] : '',
    hasFrontArt: release['cover-art-archive']?.front === true
  }
}

export function normalizeMusicBrainzSearch(payload) {
  if (!payload || !Array.isArray(payload.releases)) {
    throw new AlbumCatalogError('MusicBrainz returned an unexpected response.', 'upstream')
  }
  return payload.releases.map(normalizeRelease).filter(Boolean)
}

export function createAlbumCatalog({
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
  minIntervalMs = 1000,
  searchTtlMs = 10 * 60 * 1000,
  artTtlMs = 24 * 60 * 60 * 1000,
  timeoutMs = 8000,
  maxImageBytes = 5 * 1024 * 1024,
  maxEntries = 100
} = {}) {
  if (typeof fetchImpl !== 'function') throw TypeError('Album catalog needs a fetch implementation')
  const searches = new Map()
  const artwork = new Map()
  const inflightSearches = new Map()
  const inflightArtwork = new Map()
  let nextMusicBrainzStart = 0
  let musicBrainzGate = Promise.resolve()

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

  const signal = () => typeof globalThis.AbortSignal?.timeout === 'function'
    ? globalThis.AbortSignal.timeout(timeoutMs)
    : undefined

  const scheduledMusicBrainz = run => {
    const result = musicBrainzGate.then(async () => {
      const wait = Math.max(0, nextMusicBrainzStart - now())
      if (wait > 0) await sleep(wait)
      nextMusicBrainzStart = now() + Math.max(0, minIntervalMs)
      return run()
    })
    musicBrainzGate = result.catch(() => {})
    return result
  }

  const fetchMusicBrainz = async query => {
    const target = new URL(MUSICBRAINZ_RELEASE_ENDPOINT)
    target.searchParams.set('query', query)
    target.searchParams.set('fmt', 'json')
    target.searchParams.set('limit', '8')
    const headers = {
      Accept: 'application/json',
      'User-Agent': MUSICBRAINZ_USER_AGENT
    }
    const send = () => fetchImpl(target.href, { headers, signal: signal() })
    let response
    try {
      response = await send()
    } catch {
      throw new AlbumCatalogError('MusicBrainz search is unavailable.', 'upstream')
    }
    if (response?.status === 503 || response?.status === 429) {
      let retryAfter = 0
      const header = response.headers?.get('retry-after')
      if (header) {
        const seconds = Number(header)
        if (Number.isFinite(seconds)) retryAfter = Math.max(0, seconds * 1000)
        else {
          const date = Date.parse(header)
          if (Number.isFinite(date)) retryAfter = Math.max(0, date - now())
        }
      }
      await sleep(Math.max(minIntervalMs, retryAfter) + 200)
      nextMusicBrainzStart = now() + Math.max(0, minIntervalMs)
      try {
        response = await send()
      } catch {
        throw new AlbumCatalogError('MusicBrainz search is unavailable.', 'upstream')
      }
    }
    if (!response?.ok) throw new AlbumCatalogError('MusicBrainz search is unavailable.', 'upstream')
    let payload
    try {
      payload = await response.json()
    } catch {
      throw new AlbumCatalogError('MusicBrainz returned an unexpected response.', 'upstream')
    }
    return normalizeMusicBrainzSearch(payload)
  }

  const fetchArtwork = async releaseId => {
    let response
    try {
      response = await fetchImpl(COVER_ART_ARCHIVE_RELEASE_ENDPOINT + releaseId + '/front-500', {
        headers: {
          Accept: 'image/jpeg,image/png,image/webp',
          'User-Agent': MUSICBRAINZ_USER_AGENT
        },
        redirect: 'follow',
        signal: signal()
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

  return {
    async search(rawQuery) {
      const query = normalizeSearchQuery(rawQuery)
      const key = query.toLowerCase()
      const cached = readCache(searches, key)
      if (cached.hit) return cached.value
      if (inflightSearches.has(key)) return inflightSearches.get(key)
      const pending = scheduledMusicBrainz(() => fetchMusicBrainz(query))
        .then(releases => {
          const value = { releases }
          writeCache(searches, key, value, searchTtlMs)
          return value
        })
        .finally(() => inflightSearches.delete(key))
      inflightSearches.set(key, pending)
      return pending
    },

    async art(rawReleaseId) {
      if (typeof rawReleaseId !== 'string' || !RELEASE_ID.test(rawReleaseId)) {
        throw new AlbumCatalogError('Choose a valid MusicBrainz release ID.', 'validation')
      }
      const releaseId = rawReleaseId.toLowerCase()
      const cached = readCache(artwork, releaseId)
      if (cached.hit) return cached.value
      if (inflightArtwork.has(releaseId)) return inflightArtwork.get(releaseId)
      const pending = fetchArtwork(releaseId)
        .then(value => {
          writeCache(artwork, releaseId, value, artTtlMs)
          return value
        })
        .finally(() => inflightArtwork.delete(releaseId))
      inflightArtwork.set(releaseId, pending)
      return pending
    }
  }
}

export const albumCatalog = createAlbumCatalog()
