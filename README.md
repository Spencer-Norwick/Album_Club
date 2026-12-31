# Album Club

For development start with [AGENTS.md](AGENTS.md). Run `node project.mjs next` to see the ordered queue and pending checks.

[Feature map](docs/progress.md) · Edit `docs/requirements.json`; `docs/requirements.csv` and `docs/progress.md` are generated. Run `node tools/run-tests.mjs`, then `node project.mjs build` after editing requirements or evidence. Use `node project.mjs status --json` for this checkout. Manual checks are recorded as described in [evidence records](docs/evidence/README.md).

Open Preview.html after running `node preview.mjs`. This standalone fictional sample resets on refresh. Open [the moodboard](docs/board.html) alongside it.

Use Node 24.2+ for `node local.mjs`. Visit http://127.0.0.1:4321 for the listening bar, or http://127.0.0.1:4321/simple for full controls, with demo keys A, B or C. Use separate browser profiles to simulate members. A chooses the first album. B and C can react. Use Archive to filter or download JSON and CSV. Demo writes stay in demo.sqlite.

Run `node tools/run-tests.mjs` for SQLite, API and headless Chrome browser checks; it runs the full suite, writes ignored test events to `.test-results.jsonl` and feeds `node check.mjs`. The UX-02, ARCH-01, HOME-01 and ART-02 browser checks use an installed Chrome; set `CHROME_PATH` if it is outside the usual macOS or Linux locations. Run `node check.mjs must open` to filter [requirements](docs/requirements.csv). See [architecture and release plan](docs/architecture.md). Edit public/style.css for site-wide styles and icon.mjs for the mark. Run `node icon.mjs` to regenerate PNGs.

## Album history on cards

Open **Activity** on a current album card or an earlier pick in Bar or Simple.
The collapsed section loads six entries at a time, newest first, with more
available through **Load older**. Each entry shows local date and time, who
acted, whose pick or contribution was affected, and safe before/after values
for public fields. Owner corrections stay attributed to the owner while the
pick remains credited to its selector; self-edits say so.

Notes, reactions, favorite tracks, photo captions and credits are private.
Activity records only that their text was added, changed or removed and states
plainly that notes, reactions and favorite text stay private while edits, link
clicks and shared track hearts are recorded. Entries highlight the actor, place local time beside the summary
and keep all dates and safe details inside the card. Links show safe host or
service labels without destinations. Album listening-link clicks are separate
entries labeled as clicks, never as plays. Empty histories and legacy backups
state that no earlier activity was recorded. Each page rechecks the current
club and week, and revoked access clears entries already on screen. A loading
failure keeps the reading position and retries in place without disturbing an
open reaction draft. See [the history architecture](docs/architecture.md#planned-album-history--hist-01-hist-02-and-wrap-01).

## Album search and local launch demo

Selectors and owners can search MusicBrainz inside **Add album** in Bar and Simple using the same editable **Artist** and **Album** fields they can save manually. Enter either field alone or both. The app escapes the values and sends a structured query such as `release:"Revolver" AND artist:"The Beatles"` first, keeping exact matches ahead of loose results. A single-field search runs the high-signal request for up to 100 official studio albums first, then merges the broad result as optional enrichment. This keeps artist browsing clear of boots and collector boxes and prevents a heavily pressed album from disappearing below same-title rows even when the broad request is temporarily busy. For title-only browsing, groups with more pressings win remaining relevance ties before older dates. The original editions remain available. If an exact combined query returns nothing, the catalog retries with relaxed field terms. Healthy primary searches normally return within about three seconds in live checks. An in-flight MusicBrainz search keeps a four-second priority window. A retryable failure starts a free backup hedge early so a recovering primary can still win after one transient response, while a second failure, a primary error or empty result, or the priority deadline lets the backup answer within a bounded six-second fallback budget. The losing provider chain is aborted when a result wins, so it does not consume later rate capacity or replace a returned answer. Free Apple iTunes Search metadata supplies an exact Apple Music result when available. If Apple's rows contain only variants or normalize as singles, the catalog uses that exact artist's public ID for one album lookup; a Deezer hedge runs alongside the three-second Apple gate if the lookup has to wait. Deezer answers directly when Apple fails rather than consuming a redundant Apple retry, and Apple is tried again only if Deezer also fails. Fallback ranking uses the modal standard Album track count across the requested title family, so Tame Impala / Currents ranks the standard 13-track album ahead of the five-track B-sides EP and expanded or legacy records stay in their own groups. Exact-artist results outrank tribute or cover acts even when the imitation uses the exact album title, and incomplete variant-only matches use a short server cache and are not saved in browser storage. Fallback rows use portable `itunes:<collectionId>` or `deezer:<id>` handles, load track previews and provider artwork progressively, and save the available tracklist plus a validated Apple Music collection link when present without copying preview artwork into club storage or inventing Spotify links. Deezer track details follow every declared page, so a deluxe release does not stop at the endpoint's embedded 25-track preview. After reload, a saved Deezer handle displays its provider-hosted preview dynamically without adding stored artwork. Restricted Apple promotional images are not shown on the saved card, while its Apple Music destination remains linked. Results group duplicate editions by album, prioritize exact official albums, prefer the common standard track count and CD, vinyl or digital formats within a group, and keep every unusual pressing in **Other editions**. They also show cover thumbnails, year, type and track count. Selecting or changing an edition fills the same editable fields. The app then checks Cover Art Archive for that release, falling back to the fixed release-group front when the edition front is missing. Art is center-cropped and compressed through the existing authenticated 800px JPEG cover path after album metadata saves. Manual entry and file uploads remain available. Search, metadata or artwork failures keep the typed fields and never block saving a manual album. A missing cover does not replace existing artwork and an explicit upload takes precedence. After reactions lock an album, its selector or owner can open **Change cover** and explicitly search MusicBrainz again to recover a Cover Art Archive image from a chosen edition. Fallback-provider rows are not offered there, search and cancel change nothing, and saving the cover never changes the pick, reactions, release details or provider links. Manual upload remains available and takes precedence.

To try it locally without touching production:

1. In this worktree run `node local.mjs`.
2. Open http://127.0.0.1:4321/ for Bar or http://127.0.0.1:4321/simple for Simple. Sign in with demo key `A`, the seeded owner and Week 1 selector.
3. Choose **+ Add album** (Simple) or **Add album** (Bar). In **Find a release**, enter Artist `Miles Davis` and Album `Kind of Blue`, or enter just one field to browse by artist or title. Choose **Search**, inspect the grouped album and choose **Other editions** when needed.
4. Select the album or edition. Confirm the shared Artist and Album fields remain editable and are filled from that release. Change them if you like, choose **Add album**, and confirm the saved record uses the automatic front artwork. Try the same flow in the other view.
5. To check fallback behavior, type metadata without searching or attach a cover file. The same fields save when MusicBrainz or Cover Art Archive is busy, and an uploaded file takes precedence over automatic artwork.

The local server calls the real MusicBrainz, Cover Art Archive and Apple iTunes Search metadata endpoints. Writes stay in the ignored `demo.sqlite` database. The automated suite uses fictional release metadata and a generated test PNG, never a live request. `Preview.html` contains one embedded fictional album with two editions and cover art so its search works offline without provider access. No third-party artwork is committed. The server sends the project User-Agent, requests up to 25 releases for an exact structured search and up to 100 for the high-signal single-field query, and spaces MusicBrainz starts through a rolling 1.2-second gate. Contending searches can overlap in flight, share any `Retry-After` cooldown and retry transient failures up to four times within a 15-second overall budget using capped exponential backoff. A partial single-field fallback keeps whichever nonempty side settled, normally the high-signal result, and caches that degraded result for only 30 seconds. The secondary iTunes path targets artist or album terms, enriches variants or single-only rows through the exact artist album lookup, spaces provider starts by three seconds, and avoids a second Apple start while Deezer already has a useful answer. Deezer starts are spaced by 200 ms, its album tracks are paged past the embedded 25 rows, and complete search metadata caches for 30 minutes with selected detail for six hours. Variant-only fallback rows expire after 30 seconds. Bar and Simple also keep at most twelve complete public result sets in bounded browser storage for 30 minutes, including across reloads and sessions, without caching degraded rows, credentials or manual fields. Search terms and provider handles are validated on the server, and the browser never supplies a provider URL. Dynamic saved previews reuse only the stored handle; provider requests carry no member key or campaign. The cache and spacing are per Worker isolate or local process, not a global quota.

## Tracklists, favorites, and streaming links

Selecting a MusicBrainz edition expands its ordered tracklist inline under that selected album result, including separate disc headings for multi-disc releases. Each result owns a stable preview panel; only one opens, choosing another result or edition hides the previous tracks, activating the open result collapses it without another lookup, late responses cannot populate the wrong album and manual entry closes every preview. Artwork and streaming availability remain alongside the tracklist, and no completion event scrolls the form. Saving the album imports that release's track metadata from the Worker's fixed MusicBrainz release lookup. Album search, release lookup and artwork still work independently: if MusicBrainz is busy, the album saves, typed fields remain, and the UI marks the tracklist unavailable so the selector can retry later or keep a free-text favorite.

Members with writing access for the week can choose an optional favorite from the imported tracklist when reacting. The picker writes the same human-readable `track` value used by legacy free text, so existing reactions, editing, Reactions, JSON and CSV history keep working without a second favorite format. Members can still type any favorite or change a selected track back to free text. Reaction editors use the concise **Your reaction** prompt without an example placeholder, enforce the 4000-character limit, and preserve intentional multiline text as escaped, pre-wrapped writing in both Reactions views through reload, edit and CSV export.

Available Spotify and Apple Music links come only from MusicBrainz release or release-group relationships or from validated manual entry. The app accepts only `https://open.spotify.com/album/…` and `https://music.apple.com/…/album/…` album destinations, strips tracking parameters, and never constructs or guesses a provider URL. Bar and Simple show small official provider icons in the album art block; the unmodified sources and checksums are recorded in [Provider brand assets](docs/brand-assets.md). Only a linked icon keeps normal brand color, carries an external-arrow mark and opens the provider; clicking it records a click in Activity, never a play. A gray icon with a plus mark opens the provider-specific **Add link** form for eligible weekly writers, including after reactions; this only fills the empty provider slot and does not edit the pick or any reaction. Read-only members see the gray missing icon without an action, and a supplied link is never overwritten through that missing-link action. Release previews show a loading state, then populated or missing provider status and tell the selector to add missing links below; **Change cover** sits directly below the sleeve. Selectors and owners keep their existing pick-edit permissions while album details are editable, including manual link overrides. New and linkless albums no longer show the redundant generic **Listening link** field. Existing free-form URLs remain prefixed in the edit form and their legacy **Listen** links, clicks, export and Activity history stay intact through edits.

The optional `release_details` table stores the selected MusicBrainz release ID, normalized track JSON, fetch status, validated provider URLs and their `musicbrainz` or `manual` source. Reapply `schema.sql` before using the feature on an existing database. The change is additive, so older Workers continue to read the original tables. Archive exports include `releaseDetails`; older version 2 snapshots without it still restore, new version 3 snapshots round-trip it with history, and CSV keeps its existing columns with the chosen favorite in `track`. No paid catalog API, audio download, provider scraping or browser-supplied provider URL is used.

## Shared track hearts and favorite marks

On a saved tracklist, any member with writing access for that week can heart several tracks and use one star for their favorite. Each member's initials appear in a stable color with a small heart or star role marker, and the native buttons explicitly name the heart or single favorite star while keeping keyboard focus and 44 px phone targets. The redundant hearts-and-stars instruction was removed. The heart uses a circular control and the favorite a rounded-square control. Earlier weeks reached through top Previous show the same attribution and controls permitted for that week.

The star remains the existing reaction favorite rather than a second preference system. Choosing a track fills `reactions.track` through the normal reaction save path; choosing another moves the star, and choosing the same star again clears the favorite. A member who has not written a reaction yet gets the normal reaction form with that track preselected. Existing free text remains valid, and legacy blank reaction rows can still clear or move their favorite without creating new blank prose. Direct star changes update Reactions immediately.

Hearts are stored by campaign, week, pick occurrence, member and stable track key. MusicBrainz recording IDs survive multi-disc reorders and edition changes; duplicate appearances of one recording share that key. Provider fallback tracks without recording IDs use a provider-neutral disc, position and title/number identity, so an iTunes-to-Deezer edition change keeps the same track while a different moved or renamed track cannot inherit it. A replacement pick starts without the old occurrence's hearts. If an edition removes a liked track, its labeled heart remains visible under **Not on this edition** and can be removed there instead of becoming hidden or silently lost.

`POST /api/track-like` writes the heart and its history event atomically, validates the current pick head, is idempotent by request ID and returns 409 for stale revisions, stale pick IDs or invalid targets. Permissions, campaign scope and revocation follow the existing member rules. Heart additions and removals record only the stable track reference and `added` or `removed` state in History. Offline recap counts Track hearts separately from private reaction edits. Archive JSON includes current `trackLikes`; restore accepts pick-scoped rows, maps older v3 rows to the current occurrence and handles legacy v2 rows without pick IDs. Reapply `schema.sql` for the additive `track_like_marks` table and its one-time guarded migration from earlier `track_likes` rows.

## Album activity history

HIST-01 records every committed album write as one ordered, server-timestamped event. The actor is stored separately from the credited contributor, so an owner correcting a selector's pick is attributed to the owner while the pick stays credited to the selector. Stable identities survive key reissue. Pick occurrences keep an ID through corrections, a deliberate replacement links a new ID to the old one, and the same album picked in two weeks keeps two histories. Covers, media references, tracks, favorites, streaming links, assignments and monthly themes are captured with the same mechanism. See [the history architecture](docs/architecture.md#planned-album-history--hist-01-hist-02-and-wrap-01).

Events keep safe differences. Old and new album titles or public theme values can appear. Removed or edited notes, reactions, favorite-track text, media captions and credits are marked private without retaining the prose. Images are referenced by week and provider destinations are reduced to safe labels or source state. Raw request bodies, credentials, page loads, scrolls, drafts, searches and history reads are never collected.

Opening the album listening link, Spotify or Apple Music records a separate explicit click for that visible week. The UI discloses that clicks are shared before the link, labels them as clicks rather than plays, keeps navigation available and reports when delivery leaves activity coverage incomplete. Repeated clicks with new request IDs remain separate deliberate clicks. Retrying the same request ID is deduplicated.

Writes use request IDs and a campaign revision guard atomically in D1 and local SQLite. Cached older clients that omit both remain compatible, although their link clicks are not collected until the refreshed UI loads. Owner Archive JSON is now version 3 and carries events, identity keys, current pick IDs, revision and coverage. Member exports remain filtered to readable weeks. Version 2 backups still restore with no invented history and explicitly unknown earlier activity.

## Paste a cover or switch with a draft

In either view, paste a copied image while the album or cover editor is open.
Use **Paste image** where supported or choose a photo from your camera roll.
Preview the selection before saving. Removing the selection makes automatic
artwork available again when an edition is selected.

**Switch view** can restore album and reaction drafts for the same member,
club and week for up to 30 minutes in the same tab. The editor warns when
an attached image or a cover-only search selection needs to be added again.
If another tab signs out or changes the member key, the open editor locks and
its drafts are cleared. Reload sign-in to continue with the current key.

## Switch views

Open `/` for the listening bar or `/simple` for the journal and full
controls. Use **Switch view** in the journal header, outside the bar or in the
bar’s **Menu**. The switch keeps your session. **Sign out** (called **Exit** in
Simple) clears it. Bookmark `/?view=preferred` to follow the last switch on
this device. Missing, invalid or unreadable preferences resolve to the bar.
Legacy `/prototype.html`, `/simple.html` and `/?view=simple` links redirect to
their current pages.

Simple includes Manage, member keys, owner recovery, Archive and exports.
Switching either direction keeps the selected club and permitted week,
including after a save or reload. Both Bar and Simple put one compact matched
**Previous**, current-week and **Next** row at the top of the album card. It
browses accessible empty or upcoming weeks without revealing hidden ones.
Bar and Simple use the same top Previous control to open earlier permitted
weeks; Simple also keeps its prior record as an informational card. Save your edits before
switching or choose Cancel to stay in the form.

## Wrapped showcase

Open `/wrapped` (or `/wrapped.html`) on the alpha origin for a self-contained
twelve-week recap demo. It needs no member key and does not call the API or
touch D1. The Lantern Room is fictional; its four listeners, selector notes
and 48 reactions are invented, while the
twelve albums are real and run across hip hop, indie and alternative rock,
folk, metal and art pop. Scroll through the paper editorial opening, the
season wheel, mood map, charts and pinned sleeve gallery, where the album art
streams past one record at a time and then settles into a complete overhead
grid. Select any sleeve to read its week; open **Read every reaction** for all
48 notes. The header **Motion** control follows the same `barMotion`
preference as the Bar and turns the gallery into a static grid. This branch
leaves the landed Bar and Simple shells untouched; open the URL directly
and use its links back to the club.

The Bar menu can show a **Wrapped Demo** link for one opted-in club. The
production EOY 2026 Album Club campaign carries the `wrapped` tool in
`campaign_tools`, so Spencer, Justin and Nick see **Wrapped Demo ↗** in that
club's Bar menu only. Other clubs and Simple do not show it. `GET /api/club`
returns the campaign's `tools` list after membership checks. See
[Wrapped showcase](docs/wrapped-showcase.md) for the album list, demo path and
third-party cover-art notes.

## Visual prototype

Run `node local.mjs`, then open http://127.0.0.1:4321 to try the art-backed landing and bar screens. The visual direction and source prompts are recorded in [the painterly pixel-art concept notes](docs/concept-art/painterly-pixel/README.md).

The local demo uses the built-in keys **A**, **B** and **C**. Keys in `private/staging/CLUB.json` are for the staging Worker and do not sign in to the local demo. The local server keeps its state in `demo.sqlite`.

The landing fills the viewport with the rainy exterior artwork. Stylized masked pixel-rain falls through the sky, right alley and wet street without cutting across the roofline; puddle rings, flickering exterior lanterns and three separately pinned noren cloth panels add layered motion under static rod tabs. There are no paper cards on this screen. A floating, pixel-bordered game dialogue box starts with **Enter**. Selecting it collapses the current box, raises the bartender's box and unfurls the key choices one after another. **No** returns outside with a message. **Yes, I have a key** opens the key prompt inside the dialogue box: an invalid key stays outside with a correction message, and a valid key enters the bar with the member's name in the welcome. A valid key already kept in this browser opens the bar directly. **Sign out** clears the session and returns outside. A small **Reduce motion** switch appears at the top right of the exterior and as **Motion** in the bar header. It follows the device’s reduced-motion setting and remembers an explicit lower-motion choice in this browser. When either requests less motion, animated rain, puddle rings, lamp flicker, window rain, the noren sway, the cat and the bartender routines stop or hide, floating boxes settle and dialogue choices appear immediately. If the exterior or interior scene painting fails to load, the failed image is hidden behind a legible dark fallback while sign-in, album actions, the motion switch and Full controls keep working.

At the counter, the selector or owner can **Add album** and upload a sleeve. Other listeners see who picks next. The record shows the week, sleeve, title, artist, selector and theme. Open **Selector’s note** for longer introductions. **Listen ↗** opens a retained legacy link when available. Members with write access can write or edit their own reaction. **Reactions** shows the count and opens attributed reactions and favorite tracks. Official Spotify and Apple Music icons sit in the album art block, and **Change cover** sits directly below the sleeve when permitted. Choose **Back to bar** or press Escape to return. The first reaction locks album details. The selector or owner can still change the cover.

The shared top **Previous** and **Next** controls browse permitted weeks directly. Opening an earlier week shows its complete card, including cover, legacy listening link, Reactions, track controls, streaming icons and Activity. There is no separate Bar Previous pick button or dialog. Hidden weeks and unavailable covers are never requested or revealed.

Reaction, album and cover editors open as native dialogs in the same midnight-and-amber bar frame. **Write a reaction** goes straight to the focused reaction field. A failed save keeps entered text in place for retry, saving ignores duplicate submits, and Cancel, Escape or a successful re-render restores focus to the relevant bar action.

Open **Menu** to see the signed-in account and club, switch clubs, exit or open **Full controls ↗** with the same session for Archive, exports, membership, key management and recovery. Simple remains at `/simple` and the member and campaign API is unchanged. See [Bar interface](docs/bar-interface.md) for layout and interaction guidance and [Living bar scene](docs/scene-animation.md) for the animation asset stack. Each character starts a three-second action every 10–15 seconds. The cat and bartender take turns with randomized timing. The cat rests on the left counter, the sleeve lies on the right and the bartender works behind the rail. Fine rain continues in the glass while the lamps, banner and entry dialogue pause between movements. Reduced motion freezes the aged bartender in his cleaning pose and the cat in a lying pose, keeps the right-side sleeve, and hides rain and lamp overlays; the approved interior painting remains the failure fallback. At 1280 px the record dialogue stays to the left of the room so the counter props remain clear of UI.

Both the full app and the bar share the same club and week selection rules. An available `?club=` id opens even when that club is upcoming or past; otherwise an active club opens, then the first joined club. The view snaps to the current or nearest earlier visible week, otherwise the first visible week, and never falls back to a hidden week when none are visible.

## iPhone Home Screen demo

On a Mac with Node 24.2+ run `node iphone.mjs`. It starts on loopback and lists restart commands. Stop with Ctrl+C and run the command for the Mac’s trusted Wi-Fi address. Anyone who can reach that address can see the fictional sample over HTTP. Use fictional input only.

This standalone demo intentionally serves the Simple sample at `/`; the deployed app’s `/` is the listening bar.

On the same Wi-Fi, open the printed URL in iPhone Safari. Choose **Share → Add to Home Screen**, enable **Open as Web App** if offered, and tap **Add**. Close Safari and tap the Album Club icon. Check that Blue Hour opens without browser controls or a key prompt. Try **+ React**, save, then check **Reactions**.

Tap **Alex / Demo** to reload and reset edits, even when Safari controls are hidden. Keep the Mac awake and the server running at the same address for relaunches. Stop with Ctrl+C after the demo. The server exposes only the sample page, manifest and icons. For reliable use away from this network, the web app needs a stable HTTPS host.

## Staging only

Use a free Worker and empty free D1 database. Default and branch preview Workers share album-club-dev. Use fictional records only. The production environment has a separate binding. Apply schema.sql to album-club-dev for staging. Configure CLUB as a Worker secret containing a JSON array of three objects with id, name and key fields. Use unique private random keys of at least 32 bytes. Never use local demo keys. Before upgrading, add numeric IDs 0, 1 and 2 in the original database roster order. ID 0 administers the club. Keep IDs with their people through reordering and key rotation. Missing or invalid IDs cause HTTP 503. Before applying schema.sql to an existing database, pause writes and download an owner JSON backup from the Worker already deployed there. That pre-migration backup stays version 2 and restores without invented history. Apply schema.sql before switching Workers. Its legacy import runs once, recorded in schema_migrations, so later reapplication does not restore cleared campaign rows. Do not roll back to Workers that ignore key_state. Deploy only public/ as static assets alongside worker.mjs. Verify unauthorized reads fail, each selector can pick and exports match a fresh read. Review release gates before real use.

## Sleeve revision

Use member ID 0 to change assignment and theme. Click the selector name or theme tile. Edit album includes a file picker. Reapply schema.sql before updating an existing database. The standalone demo is week two, with fictional data and memory-only edits. JSON embeds images. Leave Preview.html at the root alongside docs/ and public/ when viewing the board. Automated tests cover the API, restore and simulated browser views. Browser layout, Safari upload and deployed D1 checks are pending.

## Restore an Archive backup locally

Use **Archive → Export JSON** as the owner for a restorable backup. Keep the download private. With Node 24.2+ and a trusted version 3 export, run `node restore.mjs exports/snapshot.json restored.sqlite` using your download path. Choose a new file or an empty Album Club database. The command refuses populated club tables and rolls back failed imports.

The restore copies picks, reviews, selector overrides, themes, JPEG covers, imported tracklists, streaming links and current pick-scoped track hearts, the selected club's Wrapped Demo setting, and version 3 history events, pick IDs, identity mappings, revision and coverage. It validates event versions, references, order and uniqueness before committing and advances the next sequence without replaying prior writes. Older version 2 exports still restore with no history events, a null coverage start and unknown earlier activity; optional legacy heart rows receive one restored pick occurrence per week. Older version 2 exports without a tools field restore with no tools enabled, and exports without `releaseDetails` restore with no imported track metadata. Keep the JSON to match each member to their permanent ID (their zero-based position in the exported members array). The schedule uses those IDs and the overrides. Member keys are configured separately. CSV and the standalone Preview's incomplete sample records are unsuitable for recovery. This command only writes local SQLite.

Before upgrading an existing club, pause writes and take an owner JSON backup with the Worker already deployed. That pre-migration backup is version 2 and restores with unknown earlier history. Apply schema.sql once, switch to the new Worker, and take a new owner backup if rollback may be needed. If an emergency rollback uses an older Worker, its writes will not appear in history. Keep the pre-rollback v3 backup and mark coverage incomplete with the maintenance SQL in [the rollout notes](docs/architecture.md#archive-and-reporting) before relying on later exports.

## Private photo references

Private photo originals stay outside the repository and the Worker in a restricted local folder such as `private/media` (`private/` is ignored by Git). Start the app locally, then attach a fictional photo to a week that already has a pick:

```sh
node media.mjs add http://127.0.0.1:4321 A private/media photo.jpg --week 1 --caption "Back cover" --credit "Fictional photographer"
```

The command prints the stable UUID used for the reference and stores the original as `<id>.<extension>`. **Archive → Export JSON** includes the references in a `media` array. Resolve them from the private folder with `node media.mjs resolve album-club-1.json private/media`. The resolver refuses missing, duplicate, ambiguous or path-escaping originals. References are visible to members who can read the week; original bytes are never served by the Worker. JSON restore preserves the IDs; CSV is unchanged. Reapply `schema.sql` before enabling the media table on an existing database.

## Clubs and member keys

Under **Manage → Members**, choose a listener and then an action. Removing
a listener requires checking the confirmation that names the listener and
club before saving. The key access choice controls retained history.

Run `node local.mjs` and sign in with A. Tap the club name to switch clubs. As owner, tap **Manage** to open the five owner actions.

**Issue key** creates a new listener with no club access yet. Tap the gold card with the listener’s name and wait for **Copied to clipboard**. If copying fails, copy the selected text manually. Save or share the key privately before tapping **Dismiss**. On sign-in, use **Paste key** or paste manually. The key stays on that device until **Exit**. Add the new listener through **Manage → Members**, or include them when creating a **New club**.

The issue dialog warns when a name already belongs to a listener and points to **Key Cabinet → Reissue** for a replacement key. To preserve those permissions and history, cancel the issue flow instead of creating another person. For a legitimate namesake, tick the explicit confirmation. The API also rejects an unconfirmed duplicate with HTTP 409, and only an owner can confirm one.

Reuse the listener in **New club** for every campaign they join. Choose a name or theme, first Monday, duration of 1–52 weeks and at least one other listener. The owner always participates. Use **Members** to change a lineup. **My clubs** lists only joined campaigns, including past and upcoming ones. Former members have read-only access to any history you keep available. Archive exports cover the selected campaign only. Preview.html remains a single fictional sleeve demo.

The original three CLUB entries start as members of campaign 1. Applying schema.sql to an older database imports legacy records into that campaign once. Back up with the existing Worker first and pause writes during migration. The old tables do not receive subsequent edits, and later schema runs do not reimport cleared campaign rows. New listener keys are shown once and only their digests are stored in D1. Use Key Cabinet to replace a lost key. A local restore of another campaign creates disabled listener credentials and reserves slot zero for the owner. Never point an unrelated roster at restored data.

### Changing membership

Select the club and open **Members** as owner. For a new listener, issue a key first. Select the listener and choose their first week. Grant only member weeks or the entire history from week 1. Earlier history does not grant editing rights or change the earlier rotation. The issued listener starts outside every club, so joining here or through **New club** is a separate step.

When removing a listener, choose their last included week. Saving immediately ends editing. Keep only their member weeks, keep everything from week 1 through their last week, or revoke access to this club. **Change history access** lets you revise that choice later. Rejoining starts a new period after the last one. Member-only access skips gaps. Access changes cannot recall information already viewed or downloaded.

Use an owner JSON export for recovery. Member downloads are personal copies. Existing v2 backups remain supported. Reapply schema.sql before enabling Key Cabinet.

### Owner’s Key Cabinet

Sign in as owner and open **Manage → Key Cabinet** to see each listener’s status and club permissions. Select a listener’s action and confirm it. **Suspend** pauses access across all clubs. **Resume** restores the same key. **Revoke** permanently retires the key. **Reissue** is the replacement path for an existing listener: it activates a new key for the same listener ID, preserves club permissions and listening history, and immediately retires the old key, even when the listener was suspended or revoked. Copy the replacement before dismissing it. The cabinet cannot display existing keys.

These controls preserve weekly permissions, selection turns, attribution and history. Use **Members** for changes in a single club. The initial owner key comes from CLUB. After recovery, only the replacement everyday key signs in as owner. Archive JSON excludes credentials. After restoring campaign 1, reissue listener keys before use. A backup of the complete database includes private credential state and must be protected separately.

## OPS-01 hosting check

Run `node check.mjs` before release. CI runs the same offline check. Keep wrangler.jsonc in strict JSON syntax. The check allows static assets and one D1 binding per target, requires previews to share staging and keeps production separate. Review any new configuration field for cost before updating tools/hosting.mjs and its tests.

Before release, verify Workers Free in the target Cloudflare account. Compare deployed bindings and database IDs with wrangler.jsonc for staging, previews and production. Check that no paid services or upgrades are required and expected usage fits the free quotas. If anything differs or is unknown, hold release. Record the date and outcome without account details or secrets.

### Owner’s Master Key

Use the signed-in app on HTTPS or localhost. Reapply schema.sql before updating the Worker. In a fictional demo, start `node local.mjs` and use A for the first owner login. The standalone sleeve preview has no sign-in.

1. Select **Manage → Set up master key** while signed in as owner. Save the generated key offline or in a password manager, separately from the everyday sign-in. Paste the saved copy to activate it. Anyone holding this key can take over the owner account.
2. If locked out, select **Member key → Recover owner access** and enter the master key. Recovery retires the old everyday key immediately. Save the new everyday key and choose **I saved it · Sign in**. The master remains valid if the response is lost.
3. To replace the master, use **Master key settings** while signed in. Provide the current master and save the new one. Activation invalidates the previous master.

If both keys are lost, the Cloudflare administrator must take the site and any shared database previews offline, back up D1, and set a fresh private random key for ID 0 in CLUB on every connected Worker. Preserve all IDs and other listeners. Only after replacing the configured owner key everywhere, clear the single owner_recovery row in the correct database. Sign in with the fresh configured key, enroll a new master and verify the old credentials fail before restoring access. Archive JSON does not include recovery credentials. Use fresh owner configuration after an archive restore. Never roll back to a Worker that bypasses recovery state.
