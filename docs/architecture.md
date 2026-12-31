# Listening journal · system baseline 0.1

Three friends take turns choosing an album each Monday. A listener should be able to open the current pick and leave a sentence without finding a row or filling in a rating. The year must survive the application. Keep structured records portable and photographs at original resolution. Prioritize usability and visual clarity, then resilience, reuse and simplicity.

## Component and trust boundaries

```mermaid
flowchart TD
  A[Member browser] -->|HTTPS| B[Public static shell]
  A -->|Member key| C[Worker API]
  C -->|read only| D[CLUB secret]
  C -->|prepared statements| E[(Private D1)]
  C -->|fixed search path, 1 req/sec| M[MusicBrainz]
  C -->|fixed front-art path| N[Cover Art Archive]
  A -->|manual snapshot| F[JSON and CSV]
  F --> G[Local book, recap and media tools]
  H[Private media folder] --> G
```

## Interfaces

GET /api/club returns version 3, viewer index, display names, picks, reviews, media references, release details, the campaign revision, stable pick IDs, filtered history events, identity labels and coverage metadata. GET /api/history?week=&before=&limit= returns one newest-first album-card page for a readable week, including month-scoped theme events for that card, with a stable sequence cursor, only identities referenced by that page and coverage metadata; it checks campaign and week access on every request. POST /api/pick accepts week, title, artist and optional HTTPS link and note. POST /api/review accepts week, reaction and optional track. Owner-only POST /api/media accepts week, caption, credit and an optional UUID id; DELETE /api/media/{id} removes that reference. GET /api/album-search?artist=&title= searches structured MusicBrainz fields for a joined campaign member, either alone or together, with legacy `q` retained for already-open clients. GET /api/album-art/{releaseId} proxies that release's fixed Cover Art Archive front artwork. GET /api/album-group-art/{releaseGroupId} proxies the fixed release-group front thumbnail. All use Authorization Bearer, with X-Campaign for campaign scope. Treat 400 as validation failure, 401 as missing or revoked membership, 403 as wrong selector, hidden or unjoined week, campaign access loss or non-owner action, 404 as missing artwork or unknown action, 409 as stale revision, conflicting request ID or unavailable media reference and 502 as a provider failure that preserves editable input. Album writes use one atomic D1-compatible batch containing the revision claim, projection changes, history event and commit check. A review locks the album. Older clients that omit request IDs and revision guards remain compatible because each request reads the current revision and still guards its batch against competing writers. Album lookup never accepts an arbitrary URL and never changes album or cover write permissions.

## Decisions

1. Plain browser modules for the prototype. No package installation or build service. Keep the API independent so SvelteKit can replace the view later. Local Node SQLite exercises the production SQL through a D1-shaped adapter.
2. D1 owns structured records. One pick per week and one review per week and listener. ISO dates and UTC edit times. Calendar uses the device's local Monday. Each campaign has stable member slots, Monday start and 1–52 weeks. The Worker sorts CLUB by permanent numeric ID before authentication. IDs 0 through 2 match the original database slots and v2 members array indexes. Never reassign IDs. Duplicate keys or incomplete ID sets disable API access.
3. The public repository holds code, design tokens, original graphic assets and links to third-party references. No member content. Private photo originals live in a restricted local folder with a local backup, outside the repository and the Worker. The media table stores stable file ID, week, caption and credit. JSON exports carry those references and local tools resolve them from the private folder. Never depend on public share URLs. Sheets can import CSV. No live sync. JSON preserves original strings. CSV protects formula-like cells with an apostrophe.
4. The prototype remembers a bearer key in local storage. Rotate a lost key in the same member ID. Before real use review session storage, revocation, rate limits and the production origin. Do not log headers. No public user data, analytics, SMS, AI calls or paid services.

## Listening bar entry · VIS-01 / VIS-02 / VIS-18

`public/prototype.html` remains the static shell for the approved painterly pixel-art listening bar, and `public/index.html` remains the static Simple journal used by the standalone preview and iPhone demo. Production maps `/` to the Bar through `worker.mjs`, using Cloudflare's `run_worker_first`, while `/simple` maps to `index.html`; `local.mjs` and the browser test server mirror that map so dev and production routes agree. The exterior landing fills the viewport using `public/prototype-exterior-base.png`, three registered noren panels under static rod tabs, masked pixel-rain and puddle motion, scene-aligned lantern flicker, and a floating game-style dialogue box that calls the existing member API. The interior keeps `public/prototype-interior.png` as its approved failure fallback and layers a reconstructed empty room, grandfatherly bartender atlas, left-counter cat, right-side album sleeve, window-pane rain and lantern light, while calling `/api/campaigns`, `/api/club`, `/api/pick`, `/api/review` and `/api/cover/{week}`. Both views share the member bearer key and `clubKey` local-storage entry, so a signed-in member can move between `/` and `/simple` without a second sign-in. The shells remain isolated: `prototype.mjs`, `prototype.css` and `prototype-runtime.mjs` serve the bar, while `app.mjs` and `style.css` serve Simple. META-01 adds the album lookup routes below without a schema change or client-side provider access.

## Album lookup and automatic artwork · META-01

`public/album-search.js` is one shared browser script loaded by both shells. **Artist** and **Album** are the same editable inputs used for manual save and MusicBrainz search, so failed or stale providers never discard typed text. Either field may be used alone. The Worker forwards structured, escaped `release:"…"` and `artist:"…"` clauses, requests at most 25 releases for a broad or exact query and up to 100 for the high-signal single-field query, and leaves legacy `q` support for already-open clients. `album-catalog.mjs` normalizes release-group ID and title, primary and secondary types, year, track count, format, label and catalog data. `groupAlbumReleases` groups editions by release-group ID and ranks exact official studio albums above loose matches, tributes, boots, singles and non-studio secondary types. Within each group it infers the modal track count across official studio releases and prefers that count plus common CD, vinyl or digital formats before artwork hints and earlier dates. Unusual reels, expanded boxes and collector pressings stay in the same group's editions rather than being discarded. When only a title is known, exact-title groups with more pressings win remaining relevance ties before older dates so a canonical album is not buried by same-title releases. The browser displays up to eight album groups with canonical release-group thumbnails, year, type, track count, edition details and an **Other editions** picker. Selecting or changing an edition fills the same editable fields. An explicit manual edit keeps the chosen edition artwork until the user uploads a different cover or starts a new search. Starting a search clears the prior selection, and late responses are ignored. Manual entry and uploads still work when providers are unavailable. An explicit upload takes precedence. A missing cover never blocks saving metadata.

`album-catalog.mjs` owns the only outbound provider calls. Release search always targets `https://musicbrainz.org/ws/2/release/` with `AlbumClub/0.1 (+https://github.com/Spencer-Norwick/Album_Club)` as the User-Agent and JSON Accept header. Edition artwork targets `https://coverartarchive.org/release/{releaseId}/front-500`. Canonical group thumbnails target `https://coverartarchive.org/release-group/{releaseGroupId}/front-500`. Both accept only validated MusicBrainz UUIDs, JPEG, PNG or WebP and at most 5 MiB. No request parameter, redirect target or cover URL is accepted from the browser. The catalog keeps an exact combined structured query at the standard 25-row limit. Title-only and artist-only searches issue the high-signal `primarytype:album AND status:official` query of up to 100 rows first, then request the 25-row broad query as optional enrichment and merge both result sets by release ID. The larger request is one rate-limited call, not a burst, and surfaces canonical albums hidden below MusicBrainz's tied-score first page. A failed broad enrichment keeps nonempty high-signal results. If the high-signal query fails, a nonempty broad response may still recover the search. Any partial result writes to the search cache with a 30-second TTL so a transient degradation cannot pin a noisy primary-only response for ten minutes. An empty combined exact result retries once at 25 rows with normalized relaxed fields. A shared rolling gate releases after reserving each start, so contending searches can overlap in flight while starts from the process remain at least 1.2 seconds apart. Any 429, 500, 502, 503 or 504 response extends the shared start cooldown by `Retry-After`. Each operation allows at most four transient retries inside a 15-second overall budget, with backoff growing from 1.2 seconds to a 1.8-second cap, and no attempt starts if its wait would pass the budget. Complete normalized searches cache for ten minutes and artwork for 24 hours in bounded per-process maps. In-flight identical requests share one provider call. This is best-effort per Worker isolate or local Node process, not a global cross-isolate quota. Each provider attempt has a five-second timeout further clipped by the remaining operation budget. The browser center-crops and compresses the returned blob through its existing cover path before authenticated upload. Third-party artwork is never stored in Git.

The secondary providers are Apple iTunes Search at fixed `https://itunes.apple.com/search` and `/lookup` paths, then Deezer at fixed `https://api.deezer.com/search/album`, `/album/{id}` and `/album/{id}/tracks` paths, all with the project User-Agent and JSON Accept header. Healthy MusicBrainz results never start them. An in-flight primary keeps a four-second priority window measured from healthy live responses. A retryable MusicBrainz failure starts a fallback hedge before that deadline, but a first transient failure still lets the recovering primary win. A second transient failure, a settled primary error or empty result, or the priority deadline lets the ready backup answer; the losing provider chain is aborted so it cannot replace the answer, starve later MusicBrainz starts or spend extra Apple quota. The fallback operation has a six-second total budget. Cached complete fallback metadata starts without network work but still yields to a primary that settles inside the priority window. A `4000 ms` default is passed by the Worker and can be shortened only through the explicit test/demo environment override. An Apple result that already contains an exact standard Album returns immediately. Otherwise Apple uses `artistTerm` or `albumTerm` and filters phrase-relevant rows. The raw public rows supply the exact artist ID even when collection rows normalize as singles; that ID drives one fixed `/lookup?id=…&entity=album&limit=200` discography request. When the gated Apple lookup has to wait, a Deezer search runs as a concurrent hedge and the bounded result selects the preferred exact standard from whichever provider supplies it, preferring Apple when it has the richer validated collection link. If Apple's initial search fails, Deezer is queried immediately and Apple is retried only if Deezer also fails. Exact normalized artist matches sort ahead of exact-title tribute or cover acts. Fallback ranking uses the modal standard Album track count across the requested title family and exact artist, explicitly marks singles, EPs, live records, compilations, remixes and soundtracks, and retains expanded, remastered, legacy, oversized and tribute groups. This recovers Tame Impala / Currents as the standard 13-track album even though Apple's artist-term search omits it and returns only the B-sides EP first. A concrete standard ranks before variants, variant-only fallback results short-cache for 30 seconds with `degraded: true`, and the browser excludes them from persistent storage. Complete public metadata caches for 30 minutes in the process and in at most twelve browser-storage entries; selected detail caches for six hours. Browser cache keys collapse case and whitespace the same way as server keys. A rolling gate spaces distinct iTunes starts by three seconds and Deezer starts by 200 ms. Initial iTunes and Deezer searches use one bounded request each per path, and `Retry-After` is respected when a retry is useful. Browser caching contains normalized public groups and provider labels only, with no credentials, member data or form fields. Fallback rows use portable `itunes:<collectionId>` or `deezer:<id>` handles and never MusicBrainz UUIDs. Selecting one loads normalized tracks through `/api/album-release/itunes%3A…` or `/api/album-release/deezer%3A…` and a fixed-provider preview image through the corresponding album-art path. Deezer track details follow every declared `/tracks` page after the embedded 25-track preview and reject rather than cache an incomplete declared list. Preview artwork is never copied into the club artwork table. After reload, Bar and Simple may render a saved `deezer:<id>` preview dynamically from that handle, without stored bytes or member data in the provider request. Apple promotional artwork is not displayed on the saved card; its validated Apple Music destination remains linked. Saving uses the normal pick, history, export and restore path with the provider handle in `release_id`, persists normalized tracks, and retains a validated `music.apple.com` collection URL when available while leaving Spotify and unavailable Apple links empty. The URL uses the existing manual-source bucket because no schema change is introduced. Restore accepts MusicBrainz UUIDs and `itunes:<digits>` or `deezer:<digits>` handles. Provider failures preserve typed fields, manual entry and manual uploads, and explicit uploads take precedence over dynamic previews.

### ART-04 locked cover recovery

After the first reaction locks album metadata, the existing **Change cover**
editor in Bar and Simple reuses `public/album-search.js` with
`musicBrainzOnly` enabled. Its search fields begin with the saved artist and
title as editable terms, but opening the editor, searching or selecting does
not update the pick, reactions, release details, streaming links or saved
search text. A fallback-provider response is rejected before results render,
so no Apple or Deezer preview artwork is requested or offered. Only a selected
MusicBrainz release or release-group image through the authenticated Cover
Art Archive routes can populate the recovery preview. The artwork is not
written until the owner or selector explicitly activates **Save cover**; that
path center-crops and uploads an 800px JPEG through the existing
`PUT /api/cover/{week}` authorization and artwork activity event. Cancel
creates no revision or event. Manual upload remains available, takes
precedence when both are chosen, and ordinary listeners receive neither the
control nor a writable cover endpoint. The existing Bar form focus-return
path covers keyboard submission as well as pointer submission.

## Tracklists, favorites and streaming links · LINK-01

`album-catalog.mjs` also owns fixed MusicBrainz release and release-group lookups. `GET /api/album-release/{releaseId}` and the Worker's pick-save path accept a MusicBrainz UUID for `release/{id}` with `recordings+artist-credits+labels+url-rels+release-groups`, or an `itunes:<collectionId>` handle for fixed iTunes lookup metadata. Ordered `media` and `tracks` become normalized `{discNumber, position, number, title, recordingId, lengthMs}` rows. Provider relationships are read only from returned `relations[].url.resource` values that pass the album-URL allowlist below. When the release itself lacks a provider link and has a release-group ID, the catalog makes one best-effort `release-group/{id}?inc=url-rels` lookup through the same 1.2-second gate and shared 15-second operation budget; a busy or missing group lookup does not discard imported tracks. Release metadata uses the same bounded retries, in-flight deduplication and bounded cache pattern as search, with a 24-hour TTL. No browser-provided provider URL is fetched or trusted as a relationship.

`release_details(campaign, week, release_id, status, tracks, spotify_url, spotify_source, apple_music_url, apple_music_source, updated)` is an additive table keyed by campaign and week. `status` is `ready`, `unavailable` or `manual`; each source is empty, `musicbrainz` or `manual`. Tracks are stored as normalized JSON, not raw provider payloads. Reapplying `schema.sql` creates the table on an existing SQLite or D1 database. Older Workers ignore it, and no existing column or row is rewritten, so rollback keeps the original record, reaction and export behavior.

`POST /api/pick` continues to own selector/owner album edits before the first reaction. When `releaseId` is supplied, the Worker imports details before saving the record. A provider failure never blocks the album save: a new or changed release is stored as `unavailable` with an empty tracklist and no stale automatic links. Re-saving the same release while the provider is busy keeps existing imported metadata. Manual fields on the album form accept only validated provider album URLs and are marked `manual`; a manual source overrides an automatic provider value for selector/owner edits. Existing API clients that omit all new fields keep saved metadata unchanged.

`POST /api/streaming-link` implements the missing-link path for any active member with weekly write access, including after reactions. The caller supplies `week`, `provider` (`spotify` or `appleMusic`) and `url`. The Worker validates membership with the existing `canWrite` rule, checks that the pick exists, normalizes the URL, and conditionally fills only an empty provider column. It never updates `records`, `reactions`, album metadata or the other provider. A nonempty automatic or manual value is left untouched and the response is HTTP 409. Unjoined, suspended, revoked, read-only or out-of-week callers receive the existing authorization errors. The shared album-art icon dock makes a missing provider a gray plus-marked `Add link` button only for weeks in `editableWeeks`; read-only viewers receive a noninteractive icon and still see no album-edit controls.

Provider URL validation accepts HTTPS only, no credentials or custom ports, and exact album hosts. Spotify requires `open.spotify.com/album/{id}` (optionally with an `/intl-xx` prefix). Apple Music requires `music.apple.com`, an optional two-letter storefront, `/album/`, an optional slug and a numeric album ID. Query strings and fragments are discarded, and non-album paths such as Spotify tracks or Apple playlists are rejected. Missing links use a gray plus-marked icon with provider-specific accessible status and action text, distinct from linked anchors. Release previews explicitly say that missing links can be added below. A provider link is never synthesized from album or track names, and no audio bytes or paid catalog APIs are involved.

`GET /api/club` adds top-level `releaseDetails` rows for visible weeks without changing the shape of `picks` or `reviews`. Both Bar and Simple render the same streaming anchors, missing-link controls, tracklist disclosures and previous-week history. The shared `public/release-display.js` renders the selected-edition preview, saved tracklist, provider states and optional favorite picker; `public/album-search.js` ignores late preview responses after a newer edition selection. Album form manual-link fields remain selector/owner editing controls, while ordinary writers use the missing-link dialog or form.

Favorite selection reuses `reactions.track`. A chosen track is stored as a stable, human-readable label such as `Disc 2 · 1. After the Rain` or `2. Slow Orbit`; free text remains accepted and editable, and the picker clears when the member edits that text. Existing rows, legacy snapshots, Reactions and CSV track output need no transformation, and provider failure cannot block saving a reaction or free-text favorite. Archive JSON now spreads `releaseDetails` into the same version 2 snapshot. `restore.mjs` treats it as an optional array: old snapshots without it still restore, while new snapshots validate and insert normalized tracks and streaming sources into `release_details` inside the existing transaction. The populated-target guard includes `release_details`. CSV keeps its established column list; the chosen favorite stays in `track`.

### Selected release enrichment · META-04

The authenticated release endpoint accepts `?catalog=primary` for the selected catalog's own detail response, and `?catalog=enriched` for a gap-filled copy. Both use the same selection ID. When an album draft switches views, the destination reopens its selected edition and checks missing fields again. The transfer carries the edition handle and manual field values. Provider responses and in-flight requests stay with their originating view. The selected response can render before the browser starts enrichment; abort pending requests and ignore earlier generations on edition change, manual title or artist edits, and dialog close. If an older Worker ignores the parameter, the response has no `enrichment` object. Catalog work uses fixed endpoints, rate gates, a 12-second budget, a three-candidate lookup cap per provider, shared in-flight requests, a six-hour complete-result cache and a 30-second clean-miss cache. A provider failure leaves the selected metadata usable and keeps that lookup retryable. MusicBrainz responses explicitly marked as global overload end the current attempt and cool down further MusicBrainz calls in the isolate for at least three seconds, respecting a longer Retry-After. Enrichment uses one MusicBrainz attempt per lookup.

Compatibility checks use exact normalized artist and title, album type, edition markers, declared track count, ordering and durations where available. An exact valid barcode is preferred. An exact-title Apple collection whose count includes up to two extras must still match the chosen song program. Non-song rows from the verified lookup stay out of the tracklist. Release links come from a validated MusicBrainz release or group relationship, or a direct iTunes collection lookup whose Apple destination matches its collection ID. If a confirmed alternative fills a partial tracklist, existing positions retain their recording identities. The result's `enrichment.missing` lists remaining fields and `enrichment.unavailable` names providers that did not answer successfully.

Set `catalogEnrichment: true` when saving the chosen release to persist server-verified results. The Worker takes the release ID as input, reuses a cached result or resolves it on the server, and saves imported links and provenance in the existing pick/history transaction. Manual links take precedence. Explicit pick replacement starts with the new album's details and clears obsolete links and provenance. Archive export and restore round-trip the optional `releaseDetails[].provenance` object using the additive `release_catalog_provenance` table. For an existing database, pause writes, take an owner Archive backup, then apply `schema.sql` before switching Workers. Reapplying the schema preserves existing release and provenance rows. Local startup and Archive restore apply it automatically. The legacy link source field distinguishes manual edits from imports. If a rolled-back Worker changes a link to manual or clears it, subsequent reads and exports omit the stale provider attribution for that link. The saved manual URL and unrelated provenance remain intact. Restore validates that provider attribution only appears on imported links.

Provenance artwork is a reference to a Cover Art Archive release/group or a Deezer album handle. Use the existing authenticated artwork endpoints. Keep uploaded art first when rendering saved cards. Resolve a Deezer handle as a provider-hosted preview without persisting image bytes. An iTunes preview can still display during the original selection flow; it supplies no saved artwork reference. The Worker verifies usable cover bytes for selection and save. If a selected release's declared image fails, it checks the release group before trying a compatible catalog cover. Image probes have a short deadline and a successful primary image avoids a backup artwork search.

## Shared track hearts and favorite marks · LINK-02

`track_like_marks(campaign, week, pick_id, member, track_id, label, updated)` stores durable hearts, keyed to the current pick occurrence. `pick_id` prevents an explicit `replace:true` occurrence from inheriting the previous pick's hearts. The public `label` is the bounded track label captured when the heart was created so a later edition can still show what was liked. Reapplying `schema.sql` creates the table and performs one guarded copy of any earlier `track_likes` rows into the current occurrence; `schema_migrations` records `track-like-pick-scope`, so deleting a migrated heart and reapplying the schema cannot resurrect it. The deprecated `track_likes` table remains available for rollback.

`POST /api/track-like` accepts `week`, `pickId`, `trackId`, boolean `liked`, and the usual optional request ID and album revision. With an existing pick head, the supplied pick ID must match it; a legacy restored pick without a head reserves the deterministic head inside the same batch. A new like must name a currently available track, while an existing heart can always be removed, including one orphaned by an edition edit. The Worker uses the same `canWrite` and campaign access rules as reactions. The revision claim, pick-head backfill, heart insert/delete and append-only history event commit atomically in one D1-compatible batch. Repeated request IDs are idempotent, payload reuse conflicts, stale revisions return 409, and roster changes or failed history roll back the entire batch.

MusicBrainz tracks use `recording:<uuid>` as their identity, independent of disc, position, number, title or edition. If one recording appears more than once in a tracklist, those appearances deliberately share one key instead of acquiring order-dependent suffixes. Tracks without a recording ID, including normalized iTunes and Deezer detail rows, use `fallback:<disc>:<position>:<hash>` over the normalized number and title. This provider-neutral fallback survives an iTunes-to-Deezer edition change for the same track while preventing a renamed or moved fallback track from inheriting another track's heart. A current tracklist retains hearts whose keys still appear. Hearts whose keys no longer appear render in a separate **Not on this edition** section with their stored label, member attribution and a remove control for the viewer; they return to the normal tracklist if that stable key becomes available again without being deleted silently.

`GET /api/club` returns `trackLikes` only for visible weeks whose `pick_id` still matches `pick_heads`, including `week`, `pickId`, `trackId`, bounded `label`, member index and UTC time. Member names are resolved through the authorized directory response; no names, credentials, private notes or raw provider payloads are stored in a heart row. Both shells render the tracklist through `public/release-display.js` and `public/track-marks.js`: hearts use circle controls, the single favorite uses a rounded-square control, and native buttons retain 44 px targets, accessible labels and focus across redraws. The redundant hearts-and-stars instruction was removed; accessible names still explicitly say **with a heart** or **single favorite star**. A member's initials appear in a stable hue derived from roster slot, paired with a heart or star glyph and grouped screen-reader text. Earlier weeks reached through top Previous render the complete card with the attribution and controls permitted for that week, and read-only weeks show attribution without edit controls. `reactions.track` remains the only favorite field. Pressing a star updates the existing reaction with the track label or clears it to an empty string; a member with no reaction opens the normal reaction form prefilled instead of creating blank prose. An existing legacy blank reaction may still change or clear its favorite, while new blank reactions remain invalid. Reactions refresh with direct favorite changes.

Heart additions and removals append reaction history events with allowlisted `trackLike` `added` or `removed` changes and the stable track reference, never the written track label or private prose. Archive snapshots include current `trackLikes` rows with `pickId` and `label`; member exports remain filtered to readable weeks. Restore accepts v3 snapshots with pick-scoped hearts, maps older v3 rows without `pickId` to the snapshot's current pick, gives legacy v2 rows one restored occurrence per week, validates labels and pick references and rejects duplicates atomically. Offline recap retains only the `trackLike` added/removed fact, classifies those events as `heart`, and reports Track hearts separately from contributions, private reaction edits, removals and clicks.

## Living pixel-art scene · VIS-19 / VIS-20

The DOM and CSS layers share the 2:3 painting coordinates. Each of the three
noren panels pivots under fixed tabs. Polygon clips exclude the door and
window pixels inside the rectangular source crops. The narrow exterior rain
paths use `exterior-rain-mask.svg` for the sky, alley and wet street.
`gestures.mjs` staggers the characters, schedules one three-second CSS
sequence per actor every 10–15 seconds and randomizes the phase and period
of the short decorative movements. Motion and visibility changes reset the
character schedules together. Rain continues independently.

Inside, `bar-stage-empty.png` restores the empty room behind a separate
bartender sprite layer and `bar-sleeve-clear.png` removes the original
bottom-left foreground sleeve from whichever approved plate is showing.
`bar-bartender-sheet.png` contains the grandfatherly bartender in four duties
(glass cleaning, waiting/blink, record selection, drink making), while
`bar-cat-sheet.png` provides twelve frames for the cat on the left bar counter:
sitting with tail and blink, rising into a rear-high stretch, lowering and
lying with a final blink. `bar-album-sleeve.png` is a standalone right-side
foreground prop. Six panes in `interior-window-mask.svg` clip the window rain; lamp
light duplicates the approved plate under `interior-lamp-mask.png`.

`prototype-runtime.mjs` verifies loaded artwork after DOM swaps and marks
missing layers independently: a failed noren piece hides only the cloth rig,
a failed cat sheet hides only the cat, a failed bartender sheet or empty stage
hides both character layers so the baked approved bartender is not duplicated,
and a failed scene painting uses the existing dark gradient fallback. Under
prefers-reduced-motion or the stored `barMotion=reduced` preference, rain,
window streaks and lamp overlays are hidden, the noren and cat freeze, and the
grandfatherly bartender holds his cleaning frame beside the static right-side
sleeve. At 1280 px
the room is right-aligned at 82dvh width so the left-hand record dialogue does
not cover the cat or sleeve; at 375 px the counter strip carrying both sits
above the record dialogue. The full asset inventory, timing rules and built-in
image-generation prompts are recorded in `docs/scene-animation.md`.

## Wrapped showcase · WRAP-02

`public/wrapped.html` is a static, read-only editorial shell for a fictional
twelve-week season, `The Lantern Room · 2026`. `public/wrapped-data.mjs` owns
the four fictional listeners, twelve real-album metadata records, three
monthly themes, forty-eight attributed fictional reactions and the derived
recap metrics. `public/wrapped.mjs` renders the wheel, mood map, data charts,
album dialog and scroll-linked sleeve gallery; `public/wrapped.css` supplies
the warm-paper/ink/signal-orange visual system and the static grid fallback.
No API route, D1 table, credential or production record is added or read.

`worker.mjs` maps `/wrapped` to the static `/wrapped.html` asset and
`local.mjs` redirects it to `/wrapped.html`. The wrapped page links back to
the club and Simple; it leaves the landed Bar and Simple shells untouched so
it does not overlap the alpha-shell work. The gallery uses a tall scroll track and
positions the sleeves from a single rAF scroll handler: cards pass through
one at a time, gather into a three-column phone / four-column desktop grid,
then become a complete overhead view. With `prefers-reduced-motion` or the
shared `barMotion` preference set to reduced, the track collapses and the
same records render as a normal static grid; charts and reveals show final
values immediately. Sleeve selection opens a native dialog with all four
reactions and prev/next stepping, restoring focus on close.

The records are real canonical albums across hip hop, indie/alternative rock,
folk, metal and art pop; the four listeners, notes and reactions are invented.
Official cover artwork was fetched from Apple iTunes and Deezer catalog
endpoints at the project owner's direction; source and rights notes live in
`docs/wrapped-showcase.md`. This is demo-only artwork, separate from the
club's original graphic assets and from private member photos.

The optional Bar menu link is scoped per campaign through
`campaign_tools(campaign,tool CHECK(tool IN ('wrapped')))` in `schema.sql`.
`GET /api/club` returns the campaign's tools after membership authorization and
`public/prototype.mjs` renders `<a id="wrapped-demo" href="/wrapped">Wrapped
Demo ↗</a>` only when that club includes `wrapped`. The production EOY 2026
Album Club (campaign 2) is the sole opted-in campaign; the seeded Album Club
2027, other clubs, staging and Simple show no link.

Archive JSON carries the selected campaign's tool list. Local restore validates
the list and writes it in the same transaction as the campaign. Older version 2
snapshots without the list restore with no tool flags.

## Switching views · VIS-15 / VIS-18

- `/` always serves Bar through the mapped `public/prototype.html`; `/simple`
  always serves the classic journal and full controls from `public/index.html`.
  `local.mjs` mirrors both mappings. The manifest start URL stays on Bar.
  Owner onboarding and recovery remain available through Simple. Legacy
  `/prototype.html` and `/simple.html` links redirect to `/` and `/simple`,
  and legacy `/?view=simple` links redirect to `/simple`, preserving club
  and week hints.
- Only `/?view=preferred` consults `clubView`. An explicit switch stores
  `bar` or `simple` locally on this origin. Direct visits and sign-out leave
  it alone. Missing, invalid or unreadable preferences resolve to Bar.
  A denied write still navigates. Bar’s static Simple link works without the
  Bar modules. Simple loads no Bar scene, sprite, stylesheet or motion code.
  The standalone Preview generator replaces the live startup block, so the
  self-contained sample has neither switches nor storage.
- Each page uses the existing `clubKey` and fetches fresh membership and
  visibility. Only numeric `club` and `week` hints accompany the mode.
  A missing or unauthorized club uses VIS-13 and ignores its week hint.
  Bar and Simple restore the requested week only when it is visible in the
  same club. Switching either direction carries the selected club and week,
  and an explicit save, Archive selection, Bar week move or reload preserves
  that selection. Full controls opens the selected week on the counter at
  `/simple`. Inside Previous the link opens that earlier visible week in
  Simple without changing the Bar edit target. An explicit club change starts
  at that club's current visible week.
  A club with no visible weeks cannot enter Bar. Simple remains reachable
  with the valid session. Revoked keys must sign in again.
- Archive results, management screens, dialogs, focus and scroll position
  do not transfer. Return via Menu → Simple and reopen Archive or Manage.
  The switch asks before abandoning open forms, typed keys, nonempty filters
  and one-time key displays. Cancel stays in place. A pending form submit
  blocks the switch. No drafts, credentials or search terms enter links or
  additional storage.
- To roll back, restore the prior static bundle that served Simple at `/`.
  The old app ignores the extra queries and preference. Leave the session,
  manifest, Worker and database unchanged.

## Shared club and week selection · VIS-13

`public/data.mjs` owns the pure decisions shared by the full app and the listening bar: local-day club phase (`Upcoming`, `Active`, `Past`), numeric `?club=` request parsing, requested → active → first club fallback, visible-week selection (the current or greatest earlier visible week, otherwise the first visible week), and adjacent accessible-week lookup. Zero visible weeks returns no week rather than week 1, and adjacent lookup never returns a hidden week. `public/app.mjs` keeps its phase-labeled club picker and renders an inline no-visible-weeks notice; `public/prototype.mjs` keeps its own dialogue/error presentation and refuses to enter the bar when no week is visible. `preview.mjs` still inlines `data.mjs` and `app.mjs` after stripping exports and imports into the standalone demo.

## Week continuity and top-of-card navigation · VIS-21

`public/data.mjs` exposes `adjacentVisibleWeek(club, week, direction)` over a
sorted copy of `weeksFor(club)`. It returns the next or previous permitted week
or `null` at a boundary, so an empty or upcoming slot remains reachable while a
hidden week in a membership gap is skipped.

`weekNavigationMarkup` renders the same compact, accessible
**Previous / current week / Next** row at the top of the album card in both
views. It sits before the artwork, capped at 440 px so desktop controls do not
stretch. Each direction shows its target week number and an accessible label
with the target date, or reports that no earlier or later accessible week
exists. Moving weeks updates the selected week and URL, replaces the album
card, announces the new week and focuses the same direction control. At a
boundary focus moves to the album heading instead. Empty weeks remain
reachable and show the selector's next-step copy and any Add album permission.
Moving weeks never requests or renders a hidden week's pick, notes or cover.

Top Previous and Next are the only week-navigation path in Bar. They open an
earlier or later permitted week directly as the full album card, including its
cover, legacy listening link, provider icons, Reactions, track controls and
Activity. The redundant Bar **Previous pick** button and local dialog were
removed, so there is no second route that bypasses week access. Simple keeps
its prior record as a static informational card with no navigation arrow and
reaches the earlier full card and Activity through the same top Previous
control. The top controls
preserve an open form draft instead of re-rendering. Saving in Bar refreshes
club data without resetting the selected week when it remains visible. Simple
remembers top navigation, Archive and This week selections in its query. An
explicit club picker change still lands on the new club's current week.

## Tilted artwork rendering · ART-03

Simple's main print and static previous-pick sleeve keep their existing −3° and 4° tilts,
square `border-radius: 0`, and `object-fit: cover` crop. The artwork elements
explicitly set `image-rendering: auto` so a pixel-art ancestor cannot make a
cover inherit `image-rendering: pixelated`, and use hidden backfaces with a
translated transform layer for smoother rotated edges. Bar's current and
earlier-week covers use the same automatic rendering and square-corner rule. Pixel
rendering on the scene and dialogue decoration is unchanged.

## Provider icons in the album art block · UX-04

`public/release-display.js` renders Spotify and Apple Music as two 44 px icon
controls in an album-art dock. The unmodified official assets and their
sources are recorded in [brand-assets.md](brand-assets.md). Only a linked
provider is an anchor with normal brand color, an external-arrow mark and an
accessible `Open … album in a new tab` name. A missing provider uses grayscale
and reduced opacity with a plus mark. Eligible weekly writers get a button
whose accessible name is `Add Spotify link` or `Add Apple Music link`; other
viewers get a noninteractive `role="img"` status. Clicking a linked provider
still records the explicit shared click through `/api/interaction`.

Both shells place the dock inside the album art block and keep the large
streaming status section out of `release-extras`. The compact disclosure
under the card says that opening a listening link records a shared click in
Activity and is not a play count. Release previews use a succinct
`Spotify linked · Apple Music not listed — add it below` style status and keep
missing preview icons noninteractive because the provider-specific fields sit
below the results.

## Beta album card simplicity and inline previews · VIS-22

Bar and Simple label reaction-only views **Reactions** and the visible history
section **Activity**. Activity’s privacy note plainly says that notes,
reactions and favorite text stay private while edits, link clicks and shared
track hearts are recorded. `Change cover` sits directly under the sleeve.
New and linkless album forms omit the old generic **Listening link** field;
an existing legacy URL keeps a prefilled field and remains intact, along with
its legacy **Listen** anchor and recorded clicks, through ordinary edits.

`public/album-search.js` gives every visible result its own stable preview
panel and `aria-controls` target. Selecting a result fills the shared Artist
and Album fields and opens only that panel under the result. Changing result
or edition clears the previous panel, while activating the already-open
result collapses it without another lookup. A request token and target identity
are checked together before rendering, so an older response cannot populate a
newer panel or reopen a collapsed/manual state. Preview content holds the
ordered tracklist, streaming loading or populated status and artwork stays on
the result thumbnail. Missing-track messages name the actual MusicBrainz,
Apple iTunes or Deezer source, manual-entry clearing, keyboard
focus retention, reduced motion and phone scrolling are covered by the
`VIS-22` browser tests. No loading or completion callback scrolls the dialog,
and the saved-card tracklist is unchanged.

## Release target · December 28, 2026

Dec 22–23 · Resolve repository access, stabilize member IDs and selector overrides, confirm visual direction.
Dec 24–25 · Validate free hosting configuration and run a private staging test with fictional records. Test backup and restore.
Dec 26–27 · Exercise three iPhones, long reactions, disconnected saves and exports. Confirm ownership after edits. Verify baseline musts.
Dec 28 · Release only after gates pass. Otherwise keep the existing private tracker available for the first pick. Optional messaging, media and publication tools can follow.

## Sleeve revision · schema 2

Run schema.sql again on existing stores to add assignments, themes and covers. GET /api/club v2 adds those assignment and theme rows and only week IDs for covers. The member with ID 0 administers POST /api/assign {week, member} and POST /api/theme {week, theme}. The Monday determines the month. Assignment overrides change editing rights while the pick retains its saved owner until another edit. The admin may also edit picks. Reviewed picks lock metadata but allow cover replacement.
GET and PUT /api/cover/{week} carry authenticated JPEG bytes. Clients center crop to 800 square, reduce quality to fit 400 KiB, then upload separately after saving metadata. A failed upload leaves the pick intact. The Worker checks size and JPEG frame dimensions. D1 holds only the derivative. Personal photo originals remain separate private references. JSON v2 includes data URLs by week. CSV includes selector overrides and month theme.

## Private photo references

schema.sql adds media(campaign, id, week, caption, credit). POST /api/media is owner-only and accepts week, caption (1–500 characters) and credit (1–180 characters) plus an optional UUID id, defaulting to a generated UUID. The week must have a pick; reviewed weeks may carry references. DELETE /api/media/{id} removes a reference for the current campaign. GET /api/club returns references only for weeks visible to the viewer. Archive JSON exports include them; CSV is unchanged. restore accepts an optional media array in v2 snapshots so IDs survive recovery, while older v2 snapshots without media remain valid.

Original photo bytes never go to D1 or the Worker. `node media.mjs add <origin> <owner-key> <private-folder> <photo> --week N --caption TEXT --credit TEXT` copies the original into the restricted folder as `<id>.<extension>` with owner-only permissions, then registers the metadata and removes the copy if registration fails. `node media.mjs resolve <snapshot.json> <private-folder>` validates exported UUIDs and resolves each ID to exactly one original inside the folder, refusing missing, duplicate, ambiguous or escaping paths. Keep the private folder and originals out of Git; private/ is ignored.

## Campaign access

GET /api/campaigns lists joined campaigns. Only the owner receives the listener directory or can POST /api/keys and /api/campaigns. Original numeric IDs and new UUIDs identify people. A campaign stores ordered membership records with owner 0 first. Each request resolves the bearer to a person and checks the X-Campaign header (default 1 for legacy clients) against that roster before accessing campaign data. All record keys include the campaign. V2 exports retain local member indexes and add campaign id, name, start and weeks. No other campaign or credential is exported.

## Weekly membership

POST /api/membership is owner-only. The existing roster JSON accepts legacy IDs as full-duration members. The first edit stores stable slots with inclusive week periods, active status and a joined, all or revoke policy. Writes compare the roster with the one read for authorization. The server filters weekly records, artwork and monthly themes before sending the view. The selector rotates over each week's participants, ignoring ineligible overrides. A removed listener cannot write. Full revocation also hides the campaign from the list. Backups omit key IDs and include policies only for the owner. Do not roll back to a Worker that expects bare IDs after editing membership.

## Owner’s Key Cabinet

GET /api/keys returns status, version and permitted clubs only to the owner. POST /api/keys/change takes id, action and version. The version check prevents a stale action from replacing a newer key. Owner ID 0 is protected. The key_state table overrides configured or originally issued listener keys by stable person ID. A replacement stores only its SHA-256 digest. Revocation clears the replacement and retains a revoked row to block fallback. Never drop these rows or revert to authentication code that ignores them. Requests authenticated before a change can finish. Subsequent requests check current state. Client copies already viewed or downloaded cannot be withdrawn.

## Member onboarding and duplicate names

POST /api/keys remains owner-only and creates a new listener with no campaign access. Before inserting, the Worker compares the trimmed name with the configured roster and issued listeners after Unicode compatibility normalization, whitespace collapsing and case folding. An unconfirmed match returns HTTP 409 and points to Key Cabinet Reissue. A legitimate namesake can still be created by sending `allowDuplicate: true`, which the Simple issue dialog enables only after the owner ticks its explicit same-name confirmation. This keeps the existing identity, memberships and history untouched while allowing two real people with the same name.

Simple refreshes the owner directory when the issue dialog opens. Its help text says that Issue key is for a new person, that a new listener has no club access yet, and that an existing listener’s replacement belongs in Key Cabinet → Reissue. Typing a matching name shows the affected listener labels, disables Issue key and offers the namesake confirmation. It also explains that a namesake starts with no copied clubs, reactions or access. After issuing, the key slip repeats the Manage → Members and New club next steps. Reissue keeps the same listener ID, permissions, rotation and attributed history while retiring the old key across every joined campaign.

## Owner recovery

POST /api/owner/master requires the owner bearer. Browser-generated master keys use two random UUIDs and a distinct prefix. The first enrollment inserts a singleton row. Rotation requires the existing master digest to match. POST /api/owner/recover accepts the master in a JSON body without a bearer. A conditional update replaces the everyday digest only if both stored digests still match. The response returns the new everyday key once with no-store. The master remains reusable until rotated. Once an everyday digest exists, the original configured owner key no longer authenticates. Neither digest appears in club exports, the cabinet or the listener directory. Preserve the owner_recovery table through upgrades. Protect all Worker environments sharing a database equally.

## Phone key handoff

Issued and replacement listener keys use a named copy button. The read-only field stays hidden until clipboard access fails. Master and recovered owner keys retain visible read-only fields and separate copy buttons. Copy runs on user activation and reports success only after a clipboard write or a successful browser copy command. If both fail, the app selects the full key for manual copying. Member sign-in trims surrounding whitespace, disables mobile autocorrection, autocapitalization and spellcheck, and offers clipboard paste with an honest permission fallback. Keys remain in local storage until Exit and are never placed in URLs.

## Planned album history · HIST-01, HIST-02 and WRAP-01

At a97f592, records and reactions store the latest values and UTC update time.
The selector remains the owner of a pick even when the club owner edits it.
Artwork is replaced and media references can be deleted. CLUB-02 controls
which weeks a member may read. None of these records supplies a revision log.
The Wrapped showcase uses fictional reactions. A fresh export cannot recover
earlier overwritten values or establish who made those edits.

### HIST-01 implementation

`album_events` is append-only and ordered by a per-campaign sequence. Each row
stores the event UUID, schema version, campaign, scope, week, stable pick IDs,
server UTC instant, actor type and stable person ID, affected contributor,
entity type and ID, action, request ID, request hash and allowlisted changes.
`pick_heads` maps each current week to its pick occurrence. A normal correction
keeps that ID. An explicit `replace: true` pick save before the first reaction
creates a new ID and records `replacesPickId`, while a reviewed pick still
returns 409.

`campaign_revisions` makes each album action a compare-and-set. The Worker
claims the next revision inside one `db.batch()` with the base-row changes, the
history event and a `history_commits` check. Each write uses a fresh claim token
so two concurrent batches cannot mistake the other's revision for their own.
Missing `pick_heads` rows are also inserted inside that batch, and the commit
check requires the campaign, request ID and matching request hash before its
campaign-scoped temporary marker is removed. A stale claim inserts no event,
and a failed check deliberately aborts and rolls back the whole batch. Failed
event insertion also rolls the projection back. The local SQLite adapter wraps
`batch()` in `BEGIN IMMEDIATE` and `COMMIT` so its behavior matches D1
transaction semantics. A repeated request ID with the same normalized payload
returns the recorded success without replaying the mutation. Reusing the ID for
different input returns 409. Unchanged, denied, invalid and missing-target
writes perform no projection change and append no event. `request_hash` is a
SHA-256 digest of normalized input and never stores a raw request body.

The redacted changes allowlist keeps old and new titles, artists, stable IDs,
theme text, track counts and public source labels. Notes, reactions, favorite
track text, media captions and credits are recorded only as added, changed or
removed private fields. Artwork changes store `/api/cover/{week}` rather than
JPEG bytes. Album listening-link changes store only a hostname. Spotify and
Apple Music changes record the provider plus `manual`, `imported` or `cleared`
source state without storing the URL. A pick save and its `release_details`
edition, tracklist, status and provider changes share one event. A later
successful `POST /api/streaming-link` is its own manual-link event attributed
to the writer while the pick contributor remains the credited selector.
Previews, failed lookups, GET requests and drafts never create events.

`POST /api/interaction` accepts only `week`, `target` (`album`, `spotify` or
`appleMusic`) and a request ID for a visible week with an existing target link.
It appends an `interaction` event with action `clicked`. Two album-link clicks
use different request IDs and remain two deliberate clicks. Retrying one
request ID appends nothing. The Worker never infers a play from a page load,
scroll, media query, search, History read, credential or administration call.

### Write history once

Keep current tables for fast reads. Add an append-only event table indexed by
campaign, week and sequence. Give each pick occurrence a stable ID independent
of title, edition and artist. Keep it through corrections. A replacement gets
a new ID linked to the prior one. The same album picked twice has two histories.
Keep week assignments and monthly themes at their natural scope and relate
them to affected cards, counting each source event once in reports.

Store an event ID, schema version, campaign, scope, pick ID where applicable,
ordered sequence, server UTC instant, authenticated actor or system, affected
contributor, entity type and ID, action, request ID and allowlisted field changes.
Resolve actor and contributor separately from stable identities, even after key
rotation. For example, show “Sam corrected the title on Lee’s pick” with the
old and new titles. Preserve existing edit restrictions.

- Cover creation, edits, removals and replacements of picks, notes, links,
  artwork, media references, reactions and favorite tracks. Include ratings
  if introduced. No rating is required to participate. Track the successful
  cover upload separately from the pick save.
- Commit the authorized mutation and event atomically in D1 and local SQLite.
  Derive differences from the committed predecessor using a revision guard.
  Test rollback, competing writers, repeated request IDs and stale retries.
  Rejected, failed or unchanged writes must never appear as changes.
- Record explicit album interactions such as opening a listening link as
  separate events. Label them as clicks, never inferred plays. Deduplicate
  retries, distinguish intentional repeats and disclose shared activity before
  collection. Browser delivery can fail. Keep navigation usable and flag
  incomplete coverage. Exclude page loads, scrolls, drafts, search terms,
  History reads, credentials and account administration.

### LINK-01 coverage

Treat the saved pick and its `release_details` as one logical save. Coordinate
the currently separate statements with the event write. Record edition ID,
tracklist status and a compact summary of track changes. Distinguish imported
links, manual overrides and cleared links without storing provider payloads.
A preview or failed lookup alone creates no revision. Keep a favorite in
`reactions.track`, including legacy free text. A favorite edit is one field
change on the reaction, even when chosen from a tracklist.

After the first reaction locks the pick, an active weekly writer can still
fill an empty provider slot through `POST /api/streaming-link`. Attribute that
addition to the writer. Test two members racing to fill it. Only the winner
adds an event. Distinguish an explicit Spotify, Apple Music or manual link
open from a link edit. Verify event restore alongside optional v2 release
details and campaign tools, including the OPS-02 CLI regression.

### HIST-02 member view and privacy

Bar and Simple render a collapsed **Activity** section on current cards and the
full earlier-week cards reached through top Previous. `public/history-view.js`
loads six entries at a time from `GET /api/history`, newest first. A sequence
cursor limits each older page to events below the last loaded sequence, so
equal timestamps and new writes above the cursor cannot reorder or duplicate a
page. The accessible Load older button stays focused while more history
remains. When the final page completes, focus moves to its oldest newly loaded
entry without moving the reading position. A failed page keeps loaded entries
and retries in place. Hidden weeks return 403, and a 401 or 403 clears any stale
entries already on screen. Changing clubs re-renders the card and discards its
old controller.

Each entry highlights the actor safely and places the local date and time next
to the summary, with the UTC instant retained in `<time>`. The text
distinguishes an owner correcting someone else's pick from a member editing
their own contribution. Public differences show readable before/after values
for titles, artists, themes, selectors, track counts and source states. Notes,
reactions, favorite tracks, captions and credits appear only as concise
added, changed or removed labels. Images are represented by fixed references
and listening links only by safe service or hostname labels. The privacy note
plainly says that notes, reactions and favorite text stay private while edits,
link clicks and shared track hearts are recorded. Click events say
they are clicks and are never described as plays. Empty histories explain that
no changes were recorded; legacy or restored snapshots with `unknownBefore`
also state that earlier activity is unknown. The **Activity** heading renders in
normal case, and completed load-status text is visually hidden while remaining
available to status semantics. The normal record actions remain above the
collapsed section, and a history response updates only its own panel, leaving
an open reaction draft intact. Reaction editors use one concise **Your
reaction** label without a placeholder, preserve keyboard-entered multiline
text with markup escaping and pre-wrapped Reactions rendering, and retain the
4000-character validation and CSV output.

### Archive and reporting

Version the owner JSON backup to include events, identity mappings and a
coverage start. Keep personal exports filtered and existing CSV semantics.
Validate event references, versions, order and uniqueness before restoring
atomically. Preserve IDs and advance the sequence without replaying writes.
Accept older v2 snapshots as current state with unknown earlier activity.
During rollout back up first, migrate additively and mark any rollback gap.
Before launch, rehearse a full fictional season with edits and retries through
ARCH-02. Measure storage, write cost and paged reads against the free budget.

The implemented v3 snapshot adds `revision`, `historyCoverage`, `identities`,
`pickIds` and `events` beside the existing v2 fields. A member export filters
events to readable weeks and month-scoped themes linked to a readable month,
and includes identities only for people referenced by those events. Owner
exports retain the complete campaign history. Restore maps exported identity
keys onto the restored stable person IDs, including selector change
references and reaction entity IDs, preserves event IDs, sequence, UTC times
and changes, restores current pick heads and sets the next revision from the
backup. A v2 snapshot still restores every current table and optional
`releaseDetails` and `tools`, creates no events, leaves `coverageStart` null
and sets `unknownBefore` true. The first later write starts sequence 1 without
backfilling old activity. Restored v3 snapshots keep existing history and the
first later write appends once at the next sequence.

For a safe rollout, pause writes and take an owner JSON backup from the Worker
already deployed before applying `schema.sql`. That pre-migration backup stays
version 2 and restores without invented history. Apply the additive
`schema.sql`, whose guarded legacy import runs once and records completion in
`schema_migrations`, then switch Workers and resume traffic. Take an owner v3
backup after the switch if rollback may be needed. Cached older clients
continue saving because request IDs and expected revisions are optional, but
their clicks are not collected until they reload the refreshed assets. If an
older Worker must be used temporarily, its writes do not enter these tables.
Treat that interval as a history gap: keep the pre-rollback v3 backup, avoid
describing coverage as complete, and restore or reconcile the gap before
claiming continuity. For an emergency rollback, first run
`UPDATE album_history_coverage SET coverage_start=NULL, unknown_before=1 WHERE campaign=?`
after taking the v3 backup. That makes later exports explicitly incomplete.
Restoring a v2 backup is the supported path that explicitly declares earlier
activity unknown.

Use the same events for monthly and year-end reports. Group by club, pick
and time range with explicit timezone boundaries. Count distinct contributions,
edits, removals and link opens separately. Use current records for current
favorites. Label missing periods and avoid reconstructing unavailable content.
WRAP-01 should render these counts and trends offline from a permitted export.
Compute facts and charts deterministically. No model call or external transfer
of member data is required.
