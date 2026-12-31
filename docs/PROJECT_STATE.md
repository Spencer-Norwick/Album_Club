# Project State

Last updated: 2026-12-31 UTC
Repository: Album Club
Branch: codex/catalog-enrichment
Integration base: b4f55df (origin/main; PR #67 merged)

## Cover paste and view drafts

ART-05 adds native image paste and a validated preview to album and cover editors
in both views. VIS-23 restores supported album and reaction drafts after an
explicit view switch, scoped to the current member, club and week. Attached
images cannot transfer and the app warns before leaving. Physical iPhone
clipboard behavior still needs a device check.

The branch includes the merged PR #67 at b4f55df and a correction for
opening a new favorite in Bar. Integrated fictional browser checks passed for
paste, previews, clearing, automatic artwork, draft scope and recovery at
375 and 1280 px. The combined suite also exercised inline tracklists, legacy
links, navigation, and activity. Fresh captures were reviewed for the affected
layouts; historical device and human timing observations remain historical.
No physical iPhone clipboard check was performed.

Shared key changes and Exit now lock stale editors in other tabs and clear
their drafts without replacing the new key. Explicit sign-in clears old drafts.
Focused fictional browser checks passed for both views, including actual Exit,
key replacement and fresh sign-in. The guard stores no credentials in drafts.

Combined delivery is tracked in PR #68 for ART-05, VIS-23 and META-04.

## Previous objective

The next Linux run (52912789206) exposed a history scroll assertion taken
before scrolling settled. At `1b7a258` the browser check focuses, scrolls
instantly and waits two animation frames before measuring. The focused
history check and a full stable 185/185 run passed. Five affected evidence
records were refreshed; project and ledger checks passed. The application
and reviewed visual assets are unchanged. PR #67 requires green checks on
the new head before an explicit merge.

PR #67 verification follow-up: Linux run 52851158316 exposed the same icon
readiness race in the VIS-22 card test. The test now waits for both images;
at `fe8c1d9` the focused six tests and full 185-test suite passed. The three
affected evidence records were refreshed after the browser checks, with the
application and assets unchanged. Ledger validation and project checks passed.
Next action: verify the pushed PR head and merge after all required checks pass.

Deliver the third Dec 30 beta workstream on top of the merged LINK-02,
ART-04, search #62, navigation #63 and META-03 search reliability work.
`VIS-22` simplifies Bar and
Simple album cards, moves official Spotify and Apple Music icons into the
album art block, removes the redundant Bar previous-pick dialog and generic
new-album listening-link field, renames reaction-only views to Reactions and
History to Activity, and expands search-result tracklists inline in stable
per-result accordion panels.

## Beta album card simplification and inline previews · VIS-22

The third worktree started from LINK-02 and merged `origin/main` at `4e1b529`
after PR #65 and PR #66 landed, preserving corrected sticky-hover star
styles, ART-04 cover recovery, META-03 provider reliability, search #62,
navigation #63 and all existing evidence. The combined branch keeps PR #64,
#65 and #66 behavior intact.

`public/release-display.js` now renders official provider icons in a compact
album-art dock. The exact Spotify 2024 green primary SVG and Apple default
Apple Music PNG are recorded with source URLs and SHA-256 checksums in
`docs/brand-assets.md`; no custom lookalike art was drawn. A linked provider
alone keeps normal brand color, shows an external-arrow mark and opens the
validated destination while recording a click in Activity. A missing provider
is gray with a plus mark and, for eligible weekly writers, is a 44 px button
that opens the existing provider-specific Add link form. Read-only members
receive a noninteractive icon. The large streaming status block and the
redundant hearts/stars instruction were removed. One compact disclosure says
that a listening link click is shared in Activity and is not a play count.

Both views put **Change cover** directly under the sleeve, rename
reaction-only UI to **Reactions**, and render the visible history section as
**Activity** with plain privacy wording. New and linkless album forms omit the
generic Listening link field; a legacy URL remains prefilled when editing,
and its legacy Listen link, click history and stored URL survive ordinary
edits. The Bar Previous pick button and dialog and their cover-request/dead
code paths were removed. Top Previous and Next open earlier or later permitted
weeks directly as full cards with cover, legacy link, provider icons,
Reactions, track controls and Activity. Simple keeps its static previous-pick
tile.

`public/album-search.js` now gives every visible result a stable preview
panel and matching `aria-controls`/`aria-expanded` semantics. Selecting a
result expands only its panel directly below the result; changing result or
edition replaces it, re-activating the open result collapses it without a new
lookup, manual mismatch closes all panels, and late responses are checked
against both a request token and the selected target. Loading shows both
provider slots, populated previews keep artwork and streaming availability,
missing links tell the selector to add them below, missing-track messages
remain inline, and no loading/completion callback scrolls the dialog.
Keyboard focus stays on the result or edition control, reduced motion adds no
animation, and long phone tracklists scroll vertically inside the panel.

At code revision `ed79f5905fb844ff31a127e6f47ffff8563bdcb7`, the full combined
suite passed all 185 tests on Node 26.9.0, including META-03 provider
reliability, LINK-02 star/track regressions, LINK-01, ART-04, VIS-21 and all
six VIS-22 browser checks. Fresh fictional VIS-22 captures are under
`/tmp/album-vis22-review` and `/tmp/album-vis22-track`; agent review was in
headless Chrome at 375, 414 and 1280 px plus 200% zoom, with no physical
iPhone, screen reader or independent human trial claimed. Manual evidence was
refreshed for the 25 records invalidated by shared UI/docs inputs and two new
VIS-22 records were added. `node tools/evidence.mjs validate`, the rebuilt
57-row ledger (55 tested and only the two future could items open),
`node project.mjs check`, `node check.mjs` and `node project.mjs next` pass.

Cross-check on listening-link retention: the existing Worker/catalog tests
confirm that a same-album edit keeps untouched automatic and manual links,
an explicit edition change retains a saved manual override while dropping
the old automatic link, and explicit clearing of manual fields works on a
manual-source record. Those tests all passed on the combined code. One
independent API-only concern remains outside this UI delivery: a client that
sends `replace:true` makes a new pick occurrence, but the Worker reuses
`mergeReleaseMetadata(existingDetail, ...)`, which can preserve the previous
manual override. No UI currently exposes `replace:true`, so this branch did
not alter Worker/catalog semantics; a separately scoped API decision and
regression should define whether intentional replacement clears manual links.

## META-04 catalog checkpoint

The provider boundary can resolve selected-edition gaps independently of search ranking. The release API exposes primary and enriched results, and opt-in pick saves preserve provider provenance across reload and Archive restore. The explicit Worker replacement fix from `c5d65e5` was reviewed and included so an earlier pick's manual links do not carry into its replacement. Fictional regression coverage includes both link providers, existing recording IDs on partial tracklist fills, artist and edition conflicts, bounded cancellation, clean misses, outages, manual precedence and restore.

A live metadata-only pass selected the 13-track Currents, 10-track Heavy Metal, 10-track In Rainbows and 9-track Quiet Signs. All four returned Apple Music links and compatible artwork references. Heavy Metal also resolved Spotify through MusicBrainz. MusicBrainz was unavailable during enrichment for the other three, so their Spotify gaps remained visible in the API. The run inspected metadata responses and did not verify image rendering, playback or saved-card behavior.

Both views use the primary and enriched endpoints. Headless Chrome at 375 and 1280 px covered progressive details, saved links, cover priority and reload. The catalog checks image bytes before reporting a provider cover, falls back after a dead release or group image, and skips artwork-only backup searches when the primary image works. The restore test reapplies the additive schema to a populated fictional restore and checks that provenance survives. A rollback regression confirms that an older Worker’s manual-link edit exports and restores with the manual URL intact and without stale provider attribution.

A limited live Revolver check found that Apple’s plain collection declares 16 items and its lookup returns 14 songs and a video. The catalog now verifies the song program separately from non-song extras and keeps named mixes and deluxe editions separate. The post-change live search returned the 14-song iTunes fallback with its verified Apple Music destination. MusicBrainz remained unavailable after two calls across search and enrichment, leaving Spotify missing. The exact cross-provider match and deadline behavior passed on fictional fixtures.

The isolated catalog branch includes paste checkpoint `c9bd2a3`. Draft transfer reopens the selected edition, rechecks missing catalog fields in the destination view, and retains manual link and note values. The destination loads its own provider response.

The delivery branch includes merged card head `b4f55df` and complete paste head `854abd6`. The combined PR covers ART-05, VIS-23 and META-04. It keeps the draft session-lock checks and starts a fresh destination preview when an album draft switches views. Earlier-view requests abort on page exit. The test keeps separate assertions that both views reached the provider and that the saved album retained the manual URL.

Fresh checkout review covered both views at 375 and 1280 px, archive cover-byte and CSV comparison, owner recovery, same-edition rollback compatibility, and overlapping-club owner/member export with continued writes after restore. Physical-device and independent human observations remain historical.

The full unfiltered suite passed 210/210 at 2f9d62c after regenerating the ledger. The frozen-clock fallback fixture now allows the second lookup to reach its cancellation deadline. The new pick in the replacement-heart fixture explicitly selects its edition. Production rate limits and link isolation remain unchanged. Fresh screen reviews cover both layouts, including missing and resolved services. The project, registry and evidence checks passed.

The Simple sign-in test now waits for the new signed-out document and bound account action before opening the key dialog. The full suite passed again (210/210) at 70722e4 and the affected visual review was repeated.

The delayed link fixture at 8a94a54 now retains its signal even if Chrome paints the loading state before the request reaches the test server. Each view has an independent gate. Both provider states and all 210 tests passed locally.

Next action: verify native image paste and switching views on iPhone Safari before launch. Existing databases require the additive schema before the Worker update.

## Delivery history · merged ART-04 and LINK-02

The third workstream delivered its pushed head at
`665d3e2fe37a527a3eb2af11f42ddc52c73b2043`, adding `ART-04.recovery`,
`REV-01.editor` and `HIST-02.presentation` plus reviewed evidence. PR #64
merged to `origin/main` at `af1d1affdfa67f560731091e054d997ff1b08be2`, and
that main was merged normally into this branch. ART-04 remains order 54 and
LINK-02 uses order 55.

## Shared track marks · LINK-02

Objective: let each authorized member heart multiple tracks and keep one
reaction favorite while preserving pick occurrences, edition choices, member
permissions, history, archive restore and offline recap privacy.

`track_like_marks` stores hearts by campaign, week, current pick ID, member and
stable track key, plus the bounded public track label captured when liked.
Replacement cannot inherit an old occurrence's hearts. Edition edits retain
removed tracks under **Not on this edition**, attributed and removable.
MusicBrainz recording IDs survive disc and track reorders; duplicate
appearances deliberately share a key. Provider fallback tracks without
recording IDs use a provider-neutral disc, position and normalized
number/title key.

`reactions.track` remains the only favorite field. Stars move or clear that
existing reaction, while members without a reaction open the normal reaction
form prefilled. Existing legacy blank reactions may move or clear a favorite;
new blank reactions remain invalid. Direct changes refresh Reactions and keep
`data-club-notes`, `simple-reaction-text`, `favoriteReview` and the new
**Your reaction** prompt. Hearts and the star are distinct circular and
rounded-square 44px controls. Actions are named **with a heart** and
**single favorite star**; VIS-22 removed the redundant shared-hearts
instruction from the saved tracklist.

Heart changes append atomic, idempotent reaction history events containing
only the safe track reference and added/removed state. Activity plainly says
that notes, reactions and favorite text stay private while edits, link clicks
and shared track hearts are recorded.
Offline recap reports Track hearts separately with added/removed counts.
Archive snapshots preserve current pick-scoped labels and marks; restore maps
older v3 rows to the current occurrence, assigns v2 rows an occurrence per
week, and rejects malformed or duplicate rows. The guarded one-time
`track-like-pick-scope` migration cannot resurrect a removed heart on schema
reapplication.

The pushed PR #64 evidence/ledger head and merged `origin/main` were merged
into this branch. ART-04 keeps order 54; LINK-02 uses order 55, and the
combined ledger has 55 rows. The scoped Bar fix removes text decoration from
track-mark buttons, their glyph spans and hover/active/focus-visible states
while preserving the selected heart/star colors. The forced-pseudo browser
regression verifies no underline or recoloring on iPhone-style sticky hover.
At code revision `9776aeae6d10d3fbca26c4a59f515a0a3163b1bb`, the official full
suite passed all 168 tests on Node 26.9.0. Evidence validation, the rebuilt
55-row ledger, project checks and queue validation passed. Physical iPhone,
screen reader and independent human review limits remain separate.

## META-03 provider-agnostic automatic album fill

The actual 4328 launcher snapshot at
`/private/tmp/album-club-final-9difw3pm/source` contained byte-identical
`album-catalog.mjs` and `public/album-search.js` files to the starting
`af1d1af` tree. Its older `worker.mjs` called the same
`/api/album-search` route with the same 2.5-second fallback delay. The demo
process was no longer reachable and was not restarted.

Live reproduction found the MusicBrainz global rate limiter returning JSON
503 responses with `Retry-After: 1` and
`x-ratelimit-zone: global`. A healthy primary sometimes still succeeded on
its second attempt in 1.6-3.0 seconds, while sustained waves exhausted all
attempts. The old fixed 2.5-second timer could displace that healthy primary,
and once a fast Apple or Deezer answer won, MusicBrainz kept retrying in the
background. Direct fallback reproduction for Cameron Winter / Heavy Metal
took 1.68 seconds to reach Deezer without an Apple lookup because Apple's
initial rows normalized as a single and hid the exact artist ID. Deezer's
album endpoint also embedded only 25 rows for the 63-track Revolver Super
Deluxe release.

The catalog now gives an in-flight primary a four-second priority window,
measured from the slowest healthy live response at 3.0 seconds. A first
transient failure starts an early backup hedge while still letting a
recovering primary win. A second failure, primary settlement or the priority
deadline selects the readier alternative within a six-second fallback
budget. Losing primary retries and unused Apple enrichment are aborted with
their request signals. Fallback search inspects the raw Apple artist ID,
runs Deezer alongside the gated exact-artist lookup when that lookup is
needed, avoids a second Apple attempt while Deezer already has a useful
answer, ranks the modal standard Album track count and explicitly marks
variant types. Deezer track details now follow every declared page and
reject rather than cache an incomplete list. Browser cache keys normalize
case and whitespace consistently with the server.

The restrained live matrix used one shared catalog instance with provider
gate spacing between cases. The measured environment was unstable: every
case saw at least one MusicBrainz 503, and the final two-case confirmation
saw MusicBrainz remain unavailable. After the orchestration change, Radiohead
/ In Rainbows returned from MusicBrainz in 1.69 seconds with the standard
10-track single-disc list; The Beatles / Revolver in 1.62 seconds with 14
tracks on one vinyl medium (`A1` through `B7`); Miles Davis / Kind of Blue in
1.65 seconds with 5 tracks on one disc; and Dear Nora / Mountain Rock in 1.59
seconds with 17 tracks on one disc. Tame Impala / Currents returned as the
standard 13-track single-disc iTunes album with a validated Apple Music link
in 3.88-4.29 seconds when MusicBrainz stayed unavailable. Cameron Winter /
Heavy Metal returned from recovering MusicBrainz in 2.03 seconds with 10
tracks plus Apple Music and Spotify links, and from iTunes when MusicBrainz
remained down in 4.05 seconds with the same 10-track single-disc list and a
validated Apple Music link. The final confirmation had no provider request
still active after the answer and showed no post-answer fallback lookup.

The Tame Impala / Currents numbering difference is an edition difference, not
missing or reordered tracks. A healthy MusicBrainz search returned 19
releases: 17 in the Currents album group with modal standard count 13 and two
in the separate B-Sides & Remixes EP group (5 tracks). The top MusicBrainz
edition by the existing common-format/earliest-date/ID tie-break was the 2015
US Interscope 12-inch vinyl release
`257f7236-874c-499d-93a1-bcd73bbbc493` (`B0023337-01`). Its two media contain
6 tracks on medium 1 (`A1`, `A2`, `A3`, `B1`, `B2`, `B3`) and 7 on medium 2
(`C1`, `C2`, `C3`, `C4`, `D1`, `D2`, `D3`), for 13 total. The normalized
records retain `discNumber` 1 or 2 and the provider's printed `number`, so
`A1`, `B2` and `D3` are MusicBrainz's side/position labels. The Apple
fallback `itunes:1440838039` instead returned 13 tracks on one disc numbered
`1` through `13`, with a validated Apple Music collection link and no
Spotify link. Deezer `deezer:10709540` also returned the 13-track single-disc
sequence with no streaming link. The inspected MusicBrainz release relation
contained only Discogs, and its release-group relation lookup returned 503
during that check, so no Spotify or Apple link was invented from the primary
record.

Automated coverage in `tests/catalog-provider-reliability.test.mjs` makes
cold, slow, recovering, stalled, empty, Apple-down and all-provider-failure
behavior deterministic with fictional fixtures. It also covers exact-artist
recovery, standard-variant ranking, complete Deezer paging, cache stability
and Worker defaults. Live provider checks remain observations, not a
repeatable CI test. When MusicBrainz is unavailable, an Apple fallback cannot
supply Spotify links without synthesizing them, which remains forbidden.
Deezer supplies no streaming link. MusicBrainz selected-detail lookups can
still receive a temporary 503 after a successful search, so the existing
retry/unavailable tracklist behavior remains. Apple's detail lookup is
limited to 200 songs. Physical iPhone Safari and the four live demo ports
were not exercised or restarted.

Validation at code revision
`d4547baf75ee435b600114bcec1d1e6e4f8727ab` on Node 26.9.0 passed all 180
tests, including the new deterministic catalog suite, the merged LINK-02
flows and the full browser regressions at 375 and 1280 px. Twelve existing
manual evidence records whose shared implementation inputs changed were
rerun and annotated against that revision, and the rebuilt 56-row ledger has
54 tested and two open (`MSG-01`, `BOOK-01`). `node project.mjs build`,
`node project.mjs check`, `node check.mjs`,
`node tools/evidence.mjs validate` and `node project.mjs next` passed. No Preview.html, schema,
production data, deployment, demo process or third-party artwork was
changed or restarted.

Next action: push the reviewed catalog branch, open the PR with the measured
provider evidence and local limits, wait for required checks, merge the
reviewed head explicitly and fast-forward the original main worktree.

## Search integration · META-02

PR #62 finishes the bounded, provider-agnostic album-search fallback for
observed real-device MusicBrainz slowness and its beta regressions. Healthy
primary searches keep their existing behavior. A slow, failed or empty primary
starts free Apple iTunes Search metadata after 2.5 seconds, enriches omitted
artist albums, and cascades to Deezer when no exact Apple studio album is
available. Fallback selections preview tracks and artwork progressively and
preserve valid metadata on save/reload without copying provider art,
inventing links or changing the schema. Saved Deezer previews remain
provider-hosted and dynamic; restricted Apple promotional images are not shown
on the saved card.

Search PR #62 merged into `origin/main` at `4a6cca4`. Its reviewed head
`20f71d4` and merged-main commit were both integrated into this branch without
altering search implementation or tests. Shared `public/app.mjs` and
`public/prototype.mjs` auto-merged; the combined 154-test browser suite,
evidence digests and generated ledger are green together.

## Earlier objective · HIST-01 archive integrity
Repair the audited HIST-01 archive restore, rollback and identity-integrity
defects without changing the UI, live databases, production deployment,
paid-provider policy or running demos. Preserve the 52-week owner archive,
legacy v2 compatibility, current club and week permissions, and honest manual
review requirements before selecting the next launch item.

## HIST-01 archive integrity remediation

Objective: make an unmodified owner v3 export recoverable, keep history and
pick-head capture transactional, enforce revision and reference integrity, and
prevent legacy mirror rows from being resurrected after a one-time migration.

`history.mjs` now validates the genuine click shape with `change: "clicked"`
and an allowlisted `target`, accepts known legacy click and selector shapes
without rewriting them, rejects unexpected private-change keys such as label
prose, and enforces event-specific change shapes. Future assignment writes
include `change: "changed"`. `restore.mjs` verifies the mutation revision count,
maps selector identities and reaction entity suffixes to restored stable IDs,
checks identity names and order, binds pick and replacement references to their
week, rejects null reaction and other missing pick references, and rejects
invalid selector or reaction identity references before writing.

Every pick-head backfill now participates in the same D1-compatible batch as
the projection and history event. Each mutation uses a fresh per-batch claim
token, the commit check requires the matching campaign, request ID and request
hash, and its campaign-scoped `history_commits` token is removed inside the
same batch. Failed history insertion leaves neither a projection change nor an
eventless pick head. Reusing one client request ID in another campaign no
longer collides, while concurrent differing input for one request ID returns
409 rather than 200.

`schema.sql` records the one-time legacy import in `schema_migrations` before
creating the current tables and guards every mirror insert. Reapplying the
schema to a restored campaign 1 database cannot resurrect a cleared theme or
other deleted row. README and architecture rollout notes now direct operators
to pause writes and take the pre-migration owner backup with the Worker already
deployed, before schema application, and to take a v3 backup only after the
upgrade for rollback use.

Automated coverage now includes the audited unmodified 52-week export with
540 events through the real restore CLI and restored Worker equality for
history, identities, CSV and paged reads; member restrictions and member-export
rejection; reissued-key continuation at sequence 541 and revision 361; legacy
v2 restore and first sequence-one append; legacy click and selector shapes;
malformed click, selector, revision, identity, campaign and week references;
rollback on cover, review, click, streaming, media and pick paths; cross-club
request reuse; concurrent stale replay hashing; reordered `[0,2,1]` identity
remapping; and one-time legacy imports. The full suite passed 115 tests on
Node 26.9.0 at code commit
`6beecde831427845f2b6a57c2aaa9eadc42bc6e7`. `node tools/evidence.mjs validate`,
`node project.mjs build`, `node project.mjs check` and `node project.mjs next`
passed after refreshing the four affected manual records. Fresh ART-02,
JOIN-01 and LINK-01 captures were reviewed and the committed HIST-02 captures
were rechecked after rerunning its flow; headless Chrome limitations remain.

HIST-01 stays in review because its two manual criteria still require fresh
reviewed records at the merged revision. ARCH-02 remains open for the complete
manual launch rehearsal and an actual isolated D1 storage/read/write
measurement; no live database or staging result was claimed. No UI or schema
presentation changed, so Preview.html was not regenerated and running demos
4321–4324 were left untouched.

## HIST-02 album card history

Objective: expose the durable HIST-01 events on each current or earlier album
card without changing how they are captured or exported. The UI and read route
are specified in
[the history architecture](architecture.md#planned-album-history--hist-01-hist-02-and-wrap-01).

`GET /api/history` requires an authenticated campaign member and a readable
week, returns six-item-or-smaller pages through the UI's stable `before`
sequence cursor, defaults to eight with a maximum of 25, and includes
month-scoped theme events for that card. It rechecks campaign, week and
revocation permissions for every request, returns names only for actors,
contributors and selector choices referenced by that page, and never joins
events or related themes from hidden weeks or another campaign.

`public/history-view.js` renders the collapsed **Activity** section used by
both views. Current Bar and Simple cards, plus earlier full cards reached
through top Previous, show newest first with local date/time and UTC
`<time datetime>`, actor, action, affected contributor or pick, and safe
before/after or added/removed/replaced differences. Private note, reaction,
favorite-track, caption and credit prose is never in the event payload and the
UI uses one compact notice that private text is omitted and link clicks are
shared. Artwork uses
fixed references and link changes use safe host or source labels. Explicit
interaction events say click and never play.

Load older keeps its button focused while more pages remain, appends entries
without moving the reading position, and moves focus to the oldest new entry
when the final page completes. A failed request retries in the same place
with existing entries intact. A 401/403 clears loaded entries and reports that
access may have changed. Loading updates only the History panel, so an open
reaction dialog and its draft survive an in-flight page. Empty new histories
say no changes were recorded; legacy snapshots additionally say earlier
activity is unknown. The formatter is defensive about click events with or
without a `change: "clicked"` discriminator and assignment events with an
explicit, implicit or absent selector change because the read-only archive
audit found both stored shapes. No archive validator or restore file changed.

Automated coverage is in `tests/history.test.mjs`: the route test proves
stable cursors under equal timestamps and new writes, private-field filtering,
month-theme inclusion, hidden-week and revocation denial, and validation
failures. A formatter test covers every entity family, replacements,
removals, both legacy shapes and HTML escaping. The browser test exercises Bar
and Simple at 375 and 1280 px on current and earlier picks with three pages,
forced loading failure and retry, local timezone formatting, a draft held
through an in-flight page, focus return, preserved scroll, 44px controls, no
overflow, empty and legacy states, and live revocation clearing.

Fresh reviewed captures are in `docs/evidence/hist-02/` for current and
earlier cards in both views at 375 and 1280 px. They use fictional names,
titles, notes and reactions in an in-memory database. Review was by headless
Chrome and inspected screenshots, not physical touch hardware, a screen
reader or an independent human usability trial. The manual evidence record
retains those limits. A separate CDP input review confirmed an emulated touch
tap opened History and Enter on the focused Load older button fetched the
older page whose final item then received focus. Thirteen existing manual
evidence records whose shared app, style, prototype or Preview inputs changed
were rerun and annotated for HIST-02 after reviewing the fresh captures.

The combined third-PR presentation tightens each feed entry: the actor is
highlighted safely, local time sits beside the summary with the UTC instant
preserved in `<time>`, private-change labels no longer repeat an explanation
on every row, and the heading uses normal case. Completed load-status copy is
visually hidden after success while the status role is retained. The reaction
editor uses the concise **Your reaction** label with no example placeholder;
keyboard-entered multiline reactions remain escaped and `pre-wrap` in Bar
Club notes and Simple's `simple-reaction-text`, survive reload/edit, and stay
intact in CSV. Actual CDP Enter and text entry are exercised in
`tests/reaction-history-beta.test.mjs`. Fresh 375/1280 review captures and the
current-revision evidence digest are recorded in the combined evidence
refresh.

Validation on 2026-12-29 against the combined tree at `89ae67a`, after
META-02 reliability merged at `0d04545`: `node tools/run-tests.mjs` passed all
111 tests on Node 26.9.0 with fictional in-memory data and headless Chrome at
375 and 1280 px. The run included the catalog reliability suites, the LINK-01
and HIST-02 375/1280 flows, and all existing regressions.
`node tools/evidence.mjs validate`, `node check.mjs`, `node project.mjs build`,
`node project.mjs check` and `node project.mjs next` passed. The rebuilt
50-row ledger has 44 tested, HIST-01 in review and 5 open; ARCH-02 is listed
in `Blocked IDs` because of the archive audit above. Unresolved HIST-02 checks
are physical touch hardware, a real screen reader and an independent human
usability review. No production database, deployment, paid provider or
archive-remediation file was changed. HIST-02 itself made no catalog edit;
the merged branch also carries the reviewed META-02 reliability change.

## HIST-01 durable album activity

Objective: capture durable album history at the write boundary and preserve it
through Archive export and restore. See [the implemented design](architecture.md#planned-album-history--hist-01-hist-02-and-wrap-01).

`album_events` stores one ordered event per successful action. `pick_heads`
keeps current occurrence IDs, `campaign_revisions` provides the compare-and-set
guard, `album_history_coverage` records the coverage start and earlier unknown
activity, and `history_commits` makes a missing event abort the batch. The
Worker and local adapter commit the revision claim, projection change, event
and commit check atomically. Repeated request IDs are idempotent, changed
payload reuse is rejected, stale revisions conflict, and unchanged, denied,
invalid or failed writes append nothing. Private prose is recorded only as a
redacted changed field. Images use week references and provider URLs reduce to
source labels. Actor and contributor are separate stable person IDs, preserved
through key reissue.

Capture covers picks including explicit unreviewed replacement, notes and
links, imported and manual release details, tracklist summaries, reactions and
favorite-only edits, cover creation and replacement, media add and remove,
assignment overrides, monthly themes and post-lock missing streaming links.
Two active members racing to fill an empty provider slot produce one winner
event and one 409. Explicit album, Spotify and Apple Music opens append
separate click events without preventing navigation. Both views disclose the
shared click before the link, keep unrelated open drafts editable and report
incomplete coverage when delivery fails.

Owner v3 exports include events, identity mappings, pick IDs, revision and
coverage. Member exports filter events and identities to readable weeks and
related months. Restore validates event version, UUIDs, identity and pick
references, actor/contributor mapping, monotonic order, unique IDs and request
IDs, allowlisted changes and private-field redaction atomically. A restored v3
snapshot keeps its IDs and next sequence. A legacy v2 snapshot restores
current tables plus optional release details and tools with no invented
events, null coverage start and unknown earlier activity, then starts sequence
one. Older clients that omit request IDs and revisions remain accepted.
Rollback and coverage-gap guidance is recorded in the architecture and README.

A later read-only archive audit found v3 restore edge cases and a failed-write
pick-head gap on `4a8fedc`; see Active Problems. Those findings keep HIST-01
in review and block ARCH-02, and are not changed by this display-only branch.

Automated coverage is in `tests/history.test.mjs` with six focused tests for
all write paths, LINK-01 attribution, atomicity and conflicts, v3/v2 archive
restore, explicit clicks, and both-width draft preservation plus incomplete
coverage disclosure. Existing Archive, LINK-01, media, preview, browser and
workflow suites remain part of the release gates. The two manual HIST-01
criteria still need fresh reviewed evidence before the ledger can move from
review to tested.

Validation on 2026-12-29 against `ef91c1d`: `node tools/run-tests.mjs` passed
all 103 tests on Node 26.9.0 with fictional in-memory data and headless Chrome
at 375 and 1280 px. `node tools/evidence.mjs validate`, `node check.mjs`,
`node project.mjs check` and `node project.mjs next` passed. The rebuilt ledger
has 50 rows: 43 tested, HIST-01 in review and 6 open. Twelve existing manual
evidence records whose declared inputs changed were refreshed with digests for
the new inputs. Fresh screenshots were generated for every affected flow and
reviewed for Archive, artwork, HOME, JOIN-01, LINK-01, reaction, viewport,
Bar, forms, Previous, motion, fallback and scene states. The evidence records
state the exact reviewed views and retain their prior human-trial limits:
headless Chrome only, no physical-device rerun, no new human reaction timing,
no new live provider call and no independent human visual review. HIST-01's
own manual criteria were not inferred from automation. D1 storage and write
cost against the free budget were not measured and remain an ARCH-02 launch
check before rehearsal.

## Launch Queue · LINK-01

Objective: make the selected edition useful for listening and reactions
without blocking on provider availability. The shared Artist and Album fields
are still the search and manual-entry controls. Selecting an edition previews
its ordered tracks and disc headings, and saving the pick imports normalized
release metadata from fixed MusicBrainz release and release-group lookups.
Multi-disc releases retain medium position, track position, display number,
title, recording ID and duration. When only one medium has tracks, favorite
labels use the track number alone so a sparse empty medium does not invent a
"Disc 2" label.

Streaming links come only from returned MusicBrainz relationships or validated
manual entry. Spotify requires `https://open.spotify.com/album/…`; Apple Music
requires `https://music.apple.com/…/album/…`. Tracking queries, non-album paths,
other hosts, credentials, custom ports and insecure links are rejected. Known
links are anchors and missing providers remain explicit text. Selectors and
owners keep album editing and manual overrides until the first reaction locks
the record. A separate `POST /api/streaming-link` lets any active weekly writer
fill only an empty provider slot, including after reactions, using a
conditional upsert. It never edits the pick, reactions or supplied links;
nonmembers and read-only history are rejected by the existing `canWrite` rule
and overwrite attempts return 409.

The optional favorite picker offers the imported tracklist without removing
the existing text input. Choosing a track fills the same `reactions.track`
value used by legacy free text, so save, edit, reload, Club notes, CSV and
older snapshots remain compatible. Provider failure never blocks saving an
album or reaction: a new selection is stored as `unavailable` with no stale
tracks or automatic links, while an already imported edition is retained when
its refresh is busy. Late preview responses for an older selection are
ignored.

Evidence: `tests/link-01.test.mjs` covers ordered fictional multi-disc import
and sparse medium labeling, fixed provider URL validation, release/group
relationships, retries and caching, busy-provider fallback, stale selection
clearing, rejected overwrites, nonmember denial, ordinary-writer additions
after reactions without pick/reaction changes, canonical and free-text
favorites, reload, and Bar/Simple at 375 and 1280 px. `tests/export.test.mjs`
round-trips new `releaseDetails` into SQLite while `tests/app.test.mjs` keeps
older snapshots without the field valid. Existing manual records invalidated
by the shared app and Bar inputs were rerun from fresh 375/1280 captures.
Manual evidence is recorded in `docs/evidence/link-01-flow.json`.

The separate isolated loopback demo used real MusicBrainz UI searches for
Revolver (14 tracks, Taxman through Tomorrow Never Knows) and In Rainbows
(10 tracks, 15 Step through Videotape on the selected pressing's populated
medium 2). Listener B's fictional reaction saved `A3. Nude`; Listener C's
fictional Revolver reaction saved `A2. Eleanor Rigby`. MusicBrainz exposed no
Spotify or Apple Music relationships for those selected live editions, so the
UI showed missing states. Apple Music album URLs verified from Apple's public
search were supplied through the ordinary missing-link action, while Spotify
remained visibly missing. No provider URL was fabricated in the product or
demo.

Validation: on 2026-12-29, `node tools/run-tests.mjs` passed all 97 tests on
Node 26.9.0 after merging origin/main `a97f592`. `node project.mjs build`
rebuilt the 48-row ledger as 43 tested, 0 review and 5 open. Evidence
validation, `node check.mjs`, `node project.mjs check` and `node project.mjs
next` passed.

Unresolved checks: physical iPhone Safari and an independent human review were
not rerun. The fictional fixtures and screenshots are headless Chrome evidence,
not claims about live provider availability. The selected live Revolver and In
Rainbows editions had no MusicBrainz media-service links; known-links behavior
was verified with fictional provider relationships plus real manually verified
Apple Music destinations. No production database, deployment, private data or
paid API was used.

## Archive restore fidelity · OPS-02

Objective: verify the real Archive export and restore CLI path instead of only
an in-memory restore helper. Current main already contains the
`campaign_tools` restore implementation from merged PR #46, and the new
regression passes without changing `restore.mjs`.

Evidence: `tests/restore-tools.test.mjs` exports two fictional overlapping
campaigns through the Archive handler, restores an EOY snapshot and a legacy
snapshot without `tools` through the actual `restore.mjs` CLI, and reads the
restored SQLite database through the Worker. The flagged EOY club returns
`tools:['wrapped']`; Album Club 2027 and legacy exports return no flags.

Validation: on 2026-12-28, `node tools/run-tests.mjs` passed all 92 tests on
Node 26.9.0, including the two new CLI restore regressions in the full suite.
`node project.mjs build` rebuilt the unchanged 48-row summary as 42 tested,
0 review and 6 open. Evidence validation, `node check.mjs`,
`node project.mjs check` and `node project.mjs next` passed.

Unresolved checks: the complete manual `ARCH-02` launch rehearsal is still
open and is not claimed by this focused automated regression. No production
database, deployment, runtime implementation, schema, export handler or UI
change is involved.

## Launch Queue · JOIN-01

Objective: keep one stable identity through issue, club joining, returning
sign-in, suspend/resume, revoke, reissue and owner recovery. Issuing a key now
shows that the new listener starts outside every club and must be added through
Members or included in a new club. The issue dialog explains the difference
between a new listener and an existing listener who needs a replacement key.

Implementation: the owner-only key API rejects an unconfirmed duplicate name
after Unicode compatibility normalization, whitespace collapsing and case
folding. It returns 409 with the Key Cabinet Reissue path or the explicit
namesake option. Simple refreshes the owner directory, disables Issue key when
an existing name matches, shows the matching listener labels and requires a
per-name namesake checkbox before calling the API with `allowDuplicate: true`.
A confirmed namesake is a separate listener with no copied clubs, reactions or
access. Reissue continues to use the existing stable ID, permissions, rotation
and attributed history while retiring the old key. No schema or deployment
change is included.

Evidence: `tests/app.test.mjs` covers normalized duplicate rejection,
authorization, explicit namesakes with no inherited clubs, and reissue
preserving two memberships and reactions while retiring the old key at both
campaigns. `tests/onboarding.test.mjs` exercises the duplicate warning,
namesake confirmation, no-access slip and Key Cabinet reissue at 375 and
1280 px without horizontal overflow. Fresh fictional headless Chrome reviews
covered the onboarding, member return, join, suspend/resume, revoke, reissue
and owner recovery screens; screenshots were inspected at both widths. Manual
evidence is recorded in `docs/evidence/join-01-flow.json`. The shared
app/style inputs invalidated six existing manual records, so their stated
Archive, artwork, home, reaction, viewport and Previous procedures were
rerun and their fresh captures reviewed before updating their digests.

Validation: on 2026-12-28, `node tools/run-tests.mjs` passed all 90 tests on
Node 26.9.0 after the ledger was rebuilt. The 48-row ledger records 42 tested,
0 review and 6 open. `node tools/evidence.mjs validate`, `node check.mjs`,
`node project.mjs check` and `node project.mjs next` passed. The next
actionable queue item is LINK-01 once separately selected.

Unresolved checks: physical iPhone Safari was not rerun. No live database,
production deployment, real key distribution, external messages or
third-party data were used. The browser evidence is headless Chrome with
fictional in-memory records and does not claim an independent human trial.

## Launch Batch 1.1 · META-02

Objective: fix observed relevance and cold-search failures without changing
schema, saved records, production or provider-art policy. The shared browser
control uses Artist and Album as both search and manual fields. The catalog
escapes and builds `release:"…"` and `artist:"…"` clauses, allows either field
alone, sends the exact combined query at the standard 25-row limit, and keeps
exact official studio albums above tributes, boots, singles and non-studio
types. Title-only and artist-only searches add one canonical
`primarytype:album AND status:official` query of up to 100 rows first, then
merge the broad 25-row response by release ID as optional enrichment. This
surfaces The Beatles below same-title tied rows without discarding the broad
result or alternate editions. A busy broad request keeps nonempty high-signal
results. If the high-signal request fails, a nonempty broad response may still
recover the search. Any partially degraded result caches for at most 30
seconds, so a transient provider failure cannot pin a noisy page for the full
ten-minute complete-result TTL. An empty combined exact search retries once
with normalized relaxed fields.

Within each release group, the modal track count among official studio releases
and common CD, vinyl or digital formats lead; artwork hints and earlier dates
break remaining ties. This selects a five-track Miles Davis pressing instead
of the three-track reel while keeping the reel, expanded boxes and collector
pressings in `editions`. Title-only relevance ties use release-group pressing
count before date so a canonical heavily pressed album is not buried by an
older same-title record. Browser state still ignores stale responses, clears
prior selections when a new search starts, and keeps typed fields on failure.

The catalog reserves MusicBrainz starts through one rolling 1.2-second gate and
releases the gate when a request is in flight, so contending searches overlap
without exceeding the provider interval. Any 429, 500, 502, 503 or 504
response extends the shared start cooldown by `Retry-After`. Each operation
allows up to four retries (five total attempts) inside a 15-second budget, with
backoff growing from 1.2 seconds to a 1.8-second cap. Provider attempts retain
the five-second individual timeout clipped by the remaining budget. Settled
complete searches cache for ten minutes, partial fallbacks for 30 seconds and
artwork for 24 hours in bounded per-process maps.

Evidence: `tests/search-quality.test.mjs` adds deterministic fictional
regressions for 25/100-row query limits, canonical supplement merging,
high-signal-first query ordering, both partial-fallback directions, the
30-second degraded cache expiry, empty-combined relaxed fallback,
standard-edition preference with unusual pressings retained, four-retry
recovery, persistent-outage bounding, total-deadline enforcement, contending
in-flight requests and shared `Retry-After` cooldowns. Existing Worker, Bar and
Simple tests continue to cover grouped thumbnails, editor state, stale
responses and manual fallback.

A combined-demo retest after PR #55 returned 25 releases and 17 groups for
title-only Revolver with The Beatles absent. An isolated ephemeral Worker
confirmed the distinction. With MusicBrainz healthy, the same app route
returned 37 groups from 110 merged releases with The Beatles first and 58
editions, while the normal two-field search returned one group from 25
releases with The Beatles first. A deterministic temporary probe then showed
the prior catalog cached a broad-only fallback for its full ten-minute TTL and
reused it after the high-signal endpoint recovered. The follow-up runs the
high-signal query first and short-caches every partial fallback. A cold run of
the fixed code then recovered the high-signal query on its fifth attempt and
the broad query on its first, returning 37 groups from 110 releases in 9.30
seconds with The Beatles first and 58 editions. A later normal two-field probe
landed inside another provider-wide 503 wave, while the unchanged exact path
had already returned its clean single-group result during the healthy
diagnostic run.

Cold provider measurements used an ephemeral loopback Worker with an in-memory
database and a fresh per-process catalog, then closed the server. During
intermittent MusicBrainz 503 waves, successful cold combined searches returned
The Beatles / Revolver in 1.05-10.45 seconds, Radiohead / In Rainbows in
1.75-10.38 seconds, Miles Davis / Kind of Blue in 7.89-10.44 seconds and the
smaller Sibylle Baier / Colour Green artist in 1.20-7.77 seconds. The Miles
result selected the five-track CBS CD, reported 25 grouped editions and kept
the three-track reel plus 15/19/21-track expansions in `editions`. Sustained
provider-wide 503 waves also exhausted all five attempts on some cold queries;
the API returned the existing manual-fallback message, and an artist/title
supplement failure retained nonempty primary results. A direct read-only
`limit=100` probe of
`release:"Revolver" AND primarytype:album AND status:official` confirmed The
Beatles rows occur at positions 33-90 below the tied-score first page, and the
deterministic merged-ranking regression places that group first. Intermittent
provider-wide 503 waves can still exhaust the bounded operation and return the
manual fallback. No production database, paid API, deployment or provider
artwork was used.

Validation on 2026-12-29 on the code at `61769fd`: `node tools/run-tests.mjs`
passed all 111 tests on Node 26.9.0 with fictional in-memory data, generated
test artwork and headless Chrome at 375 and 1280 px. `node project.mjs build`
regenerated the 50-row ledger as 44 tested, HIST-01 in review and 5 open.
`node tools/evidence.mjs validate`, `node check.mjs`, `node project.mjs check`
and `node project.mjs next` passed. Fresh fictional HIST-02 and LINK-01
captures were rerun and reviewed, with evidence digests bound to `61769fd`.

## Launch Batch 1 · META-01

Objective: reduce album-add friction without changing production, schema,
permissions or committed artwork. `album-catalog.mjs` owns fixed MusicBrainz
and Cover Art Archive paths, the project User-Agent, one-second request-start
spacing, one busy-response retry with backoff and bounded in-memory caches.
Authenticated Worker routes expose normalized release editions and validated
front artwork only. One shared browser script renders the optional lookup in
both album forms, keeps Album as initial focus, fills editable fields and sends
automatic art through the existing 800px JPEG path. Manual entry and uploads
remain available and an explicit file wins.

Evidence: `tests/album-search.test.mjs` covers fixed-provider auth, validation,
throttling, retry, caching, edition normalization, 375 and 1280 px Bar and
Simple flows, editable autofill, automatic JPEG storage, missing/down artwork
and explicit-upload precedence using fictional metadata and a generated PNG.
Existing Bar, Simple, archive, artwork and preview regressions pass in focused
runs. Fresh fictional screenshots were reviewed for the changed shared UI and
the affected manual evidence digests were refreshed with their inputs, keeping
the original physical-device observations explicitly scoped. On 2026-12-28,
`node tools/run-tests.mjs` passed all 81 tests on Node 26.9.0 after merging
current main. `node
project.mjs build` regenerated the 47-row ledger as 40 tested, 0 review and 7
open. `node tools/evidence.mjs validate`, `node check.mjs`, `node project.mjs
check` and `node project.mjs next` passed. The next queue item is `LINK-01`.
The separate read-only live check through the local proxy received one
MusicBrainz busy response, then returned eight normalized releases for
`Kind of Blue Miles Davis`. The fixed Cover Art Archive path returned an
86,911-byte JPEG for release `c93e1d4c-89fa-3139-9c65-8542a39f07d1`, even
though MusicBrainz's search response marked its front flag false. The final
browser fixture models that condition and proves automatic cover saving.

Unresolved checks: physical iPhone Safari testing of the new lookup was not
run, no live provider search was saved through the browser into `demo.sqlite`
and no production deployment is authorized. MusicBrainz was intermittently
busy, so the manual fallback remains the recovery path. The in-memory
MusicBrainz spacing and cache are per Worker isolate or local process, not a
global quota. A local demo uses `node local.mjs` and demo key `A`.

## Verified State
AUTH-02 · The cabinet regression uses both configured and issued listeners.
It saves reactions in two clubs, confirms the retired keys fail in both and
compares both complete club views with their pre-reissue state. It also checks
the cabinet's membership list.

OPS-02 · The Archive test exports two fictional clubs with overlapping dates
and rosters, then restores each into a separate in-memory SQLite database.
The records, attributed reactions, cover bytes and Wrapped setting stay in
their source campaign. Restore rejects invalid tool lists and targets already
holding flags. Older version 2 backups without the field still restore.
The integration uses the real Worker and Archive handler with a simulated DOM.
The restore CLI also preserved the flag in a temporary SQLite file that
passed SQLite's integrity check.
Physical Safari and live recovery were outside this verification.

VIS-18 · On 2026-12-23 the production Worker, `local.mjs`, and the browser test
harness map `/` to `public/prototype.html` (the listening bar) and `/simple`
to `public/index.html` (Simple). `/?view=simple` redirects to `/simple` while
preserving club and week hints, `/prototype.html` redirects to `/`, and
`/simple.html` redirects to `/simple`. Explicit switches store the chosen view
and navigate to `/simple` or `/`; `/?view=preferred` follows `clubView` and
defaults to Bar when the preference is absent, invalid, or unreadable.
Production checks confirmed the root Bar, the signed-in Bar Menu Full controls
link opening `/simple` with the session and EOY club intact, Simple loading no
Bar assets, and no horizontal overflow at 375 and 1280 px. All 64 tests pass,
including VIS-18 browser and Worker route coverage. Manual ART-02 and OPS-01
evidence were refreshed after their Worker/config inputs changed.
The VIS-18 browser checks wait for the live Bar entry control before clicking
Simple, preventing a CI race with the asynchronously installed switch handler.

## Living bar scene · VIS-19 / VIS-20

At c4257cc the grandfatherly bartender meets the back rail, the cat's paws
stay on the wood and the angled blue sleeve casts a contact shadow. The
banner clips exclude door glass and trim. SVG masks trace the exterior and
six panes. The room reserves counter space above long records on phones.

Reviewed real-time headless Chrome sequences with fictional data at 375×812
and 1280×800. Across 22 starts the same character repeated after 10.616 to
14.450 seconds. No three-second gestures overlapped. The two captures had
different starting actors. Checked the saved record at 375×667 as well.
See docs/evidence/vis-20-scene.json and docs/scene-animation.md.

The 20 focused checks cover timing, gesture restart after reduced motion,
visibility changes, missing artwork, entry, record controls, forms and Previous.
All 74 tests passed without skips after updating the week-selection fixture
and rebuilding the 42-row ledger. Evidence validation, check.mjs and
project.mjs check passed. The next queued feature remains WRAP-01.
The first PR verification polled Wrapped before the document root existed.
Its readiness check now waits for the root, ready flag and all 12 cards.
The Worker dry run used only the existing production D1 and ASSETS bindings.
There are no schema or API changes. The pre-update alpha version for rollback
is 3b35e117-44de-4d4e-ab91-1e1722f96520. Physical Safari and independent
human review remain outstanding.

OPS-01 · On 2026-12-23 the target Cloudflare account had no Workers Paid
subscription, and Album Club declared no billable bindings or services. The
account also carries a pre-existing unrelated R2 Paid pay-as-you-go
subscription and bucket for another site; no Album Club Worker or config uses
R2. Deployed staging and preview versions bound only ASSETS, the CLUB secret
and album-club-dev, and the production Worker registered as `albumclub` bound
only ASSETS, the CLUB secret and the isolated album-club-prod database
matching wrangler.jsonc.
The empty legacy production database was backed up locally and migrated with
schema.sql to one seed campaign, `Album Club 2027`, with 52 weeks and zero
picks or reviews. The active `EOY 2026 Album Club` campaign is four weeks from
2026-12-21 with Spencer, Justin and Nick, the `Best Album` theme in December
and January, Justin assigned to Week 1, Nick to Week 2, Spencer to Week 3 and
no explicit Week 4 override. Week 4 currently falls back to Spencer through
the default rotation. Live read checks returned 401 without a key and
role-correct 200 responses for owner, selector and listener sessions; Simple
and Bar rendered at 375 and 1280 px with no horizontal overflow or clipped
controls, with Add album available to Justin and hidden from Nick in Week 1.
See docs/evidence/ops-01-hosting.json. Production write payloads were not
seeded during verification; write paths remain covered by the 64-test suite.
Owner and member key material is stored only in ignored, restricted
private/production/CLUB.json and has not been distributed. The older
`album-club-production` Worker remains as a fallback until the owner approves
its removal. A custom `slackersmuse.com` subdomain could not be attached with
the current Cloudflare OAuth scheme, so the free workers.dev alias is
canonical for the alpha.

WRAP-02 · On 2026-12-23 the static Wrapped showcase is live at
`https://albumclub.norwick-spencer.workers.dev/wrapped` from
`public/wrapped.html`. The Lantern Room
season contains 12 real canonical
albums across hip hop, indie/alternative rock, folk, metal and art pop, four
fictional listeners, three themes, 48 fictional reactions and twelve local
700px JPEG covers. Album covers were fetched from public Apple iTunes and
Deezer catalog artwork at the project owner's direction; see
docs/wrapped-showcase.md. Headless Chrome at 375×812 and 1280×800 verified
the season wheel, mood map, word-count and favorite-track charts, the
scroll-linked sleeve stream that resolves into a complete overhead grid,
the album dialog with all four reactions and focus return, and no horizontal
overflow. Reduced-motion emulation showed the complete static grid
immediately. `tests/wrapped.test.mjs` covers data, routing, back-links and
both widths. Physical iPhone Safari and rights review for public distribution
of the third-party covers remain unchecked.

WRAP-03 · On 2026-12-23 `campaign_tools` was added as an opt-in campaign tool
table, `GET /api/club` now returns the authorized campaign's tool list, and
the Bar menu renders **Wrapped Demo ↗** (`/wrapped`) only for a club carrying
the `wrapped` tool. Headless Chrome at 375×812 and 1280×800 verified the link
for the flagged EOY 2026 test club as owner and listener, and its absence for
Album Club 2027 and Simple. Production D1 was backed up to
`/private/tmp/album-club-prod-pre-wrapped-tools.sql`; `campaign_tools` was
applied to production and staging, with one production row for campaign 2
alone. Production Worker version `50089db1-2749-4066-bf9b-be92b7796fa7` was
deployed on 2026-12-23. Live checks: `/wrapped` 200, `/wrapped.html` 307 to
`/wrapped`, cover assets 200 image/jpeg, unauthenticated API 401, Spencer,
Justin and Nick each read EOY 2026 with `tools:['wrapped']`, and Album Club
2027 returned `tools:[]`. Signed-in Chrome at 375 and 1280 px showed the link
in the EOY Bar menu, fitted without overflow, and navigated to `/wrapped`;
the public page loaded all 12 covers with no broken images or overflow.

VIS-14 / VIS-15 · On 2026-12-23 the owner reviewed the merged 5bad609 build
on a physical iPhone in Safari through a temporary HTTPS preview with the
fictional Lantern Room Club. The owner reported all six review checks passed:
artwork and viewport fit, the Previous record with its cover and attributed
notes, reaction entry and saving with the on-screen keyboard, the unsaved
draft switch warning, Bar/Simple switching with the session retained, and
the listener view without owner controls. This is a manual usability report
against the temporary tunnel. It was opened in Safari rather than installed
as a standalone Home Screen web app. The installed Home Screen check remains
scoped to the fictional Simple demo; a standalone Bar launch and production
hosting remain unchecked. The automated evidence and 62-test run count at that
time remain unchanged.

Chat 05 · VIS-15 · All 57 tests passed on a50c11c, including the new
keyboard focus regression and both switches with denied preferences.
At 375 and 1280 px, switching retained the joined club, protected drafts
and offered a return to a visible older week. Physical Safari, human trials
of switching and live hosting remain unchecked.

VIS-14 · Chat 04 · Headless Chrome at 375×812 and 1280×800 verified the
compact Previous control and local dialog as owner and listener. The prior
visible pick showed its cover, week, artist, selector, theme, selector note,
accessible Listen link and attributed notes; Back to this week, Enter, Tab and
Escape preserved focus and left the current week, URL and edit target intact.
First-week and missing-pick clubs hid the control; a membership gap selected
the prior visible week without hidden data or cover requests; a missing cover
used club art with no request or Listen link; and a delayed cover response
could not replace the new club after switching. Long titles, notes and tracks
wrapped with a sticky return at both widths. See docs/bar-interface.md.
Physical Safari and human usability review remain outstanding.

VIS-13 · On 7468a99 all 54 tests passed, including five navigation and
offline preview checks. Both views honor a requested joined club and
avoid selecting hidden weeks. A club with no visible weeks shows a
message and stays unselected for the week. Reviewed Chrome captures
at 375 and 1280 px for the bar, dialogs, motion and missing artwork.
The regenerated Preview.html matched the sample used for the timer
before adding the timing controls.

VIS-03 · Chrome at 375×812 and 1280×800 checked the face and counter against
the actual painted coordinates, sleeve and action visibility, both empty
roles, missing link and cover fallback, notes count and keyboard return,
club switching and Full controls destination. The 375×667 saved view passed
the same visibility checks. Long text wrapped and scrolled to the last track.
Physical Safari, live hosting and human usability review remain separate.

VIS-02 · Headless Chrome at 375x812 and 1280x800 verified the exterior landing
fills the viewport with no paper cards. A pixel-bordered, monospaced floating
dialogue box starts on Enter. Selecting it collapses the old box before the
bartender's question rises in; Yes and No unfurl one after the other. Layered
rain drops fall, puddle rings expand, and a separate masked noren layer sways
gently around its rod. Under reduced-motion emulation the rain and ripple
overlays are hidden, the noren and floating box stay still, and choices appear
immediately. Screenshots were visually inspected; this is browser emulation,
not physical iPhone Safari testing.

VIS-01 · Headless Chrome at 375 and 1280 px verified the game-style exterior
flow: Enter brings up the bartender's members-only question; No returns
outside with a message; Yes opens a key prompt inside the dialogue box;
invalid keys stay outside with an error; a trimmed valid key stores the
session and opens the interior with a named welcome. Exit clears the session
and returns outside. A valid stored key opens the bar directly.

VIS-01 · The selector added and edited Blue Hour with an uploaded cover,
saved and edited a reaction, reloaded and replaced the locked cover.
A second listener could react without album controls. The ledger records
why the record and Club notes presentation changed.

UX-03 · A 375 px owner home with a long club name now wraps it and keeps
the action list closed initially. At 375 and 1280 px, Manage revealed five
controls, Escape restored focus, and switching clubs loaded the selected club.
Regular listeners had no owner controls.

AUTH-04 · Headless Chrome at 375 and 1280 px verified explicit copy controls
for issued, replacement, master and recovered owner keys, clipboard success
and manual-selection fallback feedback, and mobile-safe member sign-in with
pasted-key trimming and honest empty/unavailable fallback messages. An issued
listener key opened that listener's club, and the copied replacement owner key
stayed signed in across reload. All tested surfaces had no horizontal overflow.
This is browser emulation, not physical iPhone clipboard testing.

ART-01 · The hosted response contained comma-separated decimal numbers even
though the content type was image/jpeg. A D1-shaped regression reproduced
932,292 bytes of text for a 260,897-byte fictional JPEG. Converting numeric
arrays to a Uint8Array preserves the JPEG for display and Archive export.
After the merge, an existing hosted cover decoded at 800×800 inside a
375 px Chrome viewport using a former listener’s read-only week.

MEDIA-01 · Automated acceptance tests add owner-created private photo references
with stable UUIDs, export them in Archive JSON scoped to the selected campaign,
preserve them through restore including older v2 snapshots without media, and
resolve a test original from the private folder with media.mjs. The resolver
rejects missing, duplicate, ambiguous, invalid and escaping references, and
failed registration removes the imported original. ART-02 was re-verified
after the shared worker.mjs input changed; its refreshed evidence digest
confirmed the upload flow was unaffected.

ART-02 · Headless Chrome exercised the real app's edit dialog and cover upload
at a 375x812 mobile viewport with a fictional campaign. A synthetic 600x1200
portrait PNG and a synthetic 1200x600 landscape PNG with coloured bands were
uploaded through the file input. The stored covers were 800x800 JPEGs under
400 KiB centered on each image's middle band; the red and blue outer bands were
cropped away. Both rendered covers were square, sat inside the sleeve at phone
width and caused no horizontal scrolling. The reviewed browser-emulation record
is docs/evidence/art-02-artwork.json. This is headless Chrome on macOS, not
physical iPhone Safari.

ARCH-01 · Headless Chrome loaded the real app at 375 px with three fictional
picks by distinct artists. Searching for The Kiso Trio, including lowercase,
returned only the 01-11 entry for Blue Hour / The Kiso Trio selected by
Listener B; Mara Vale returned only 01-04; an unknown artist showed No matches;
clearing the search restored all 52 weeks. Clicking the Kiso Trio result opened
Week 02 with Blue Hour and The Kiso Trio. Visual inspection of screenshots on
revision 2edb278 confirmed the unfiltered list showed the seeded 01-04, 01-11
and 01-18 entries, filtering The Kiso Trio left only the 01-11 card, and
selecting it opened WEEK 02 · JAN 11, 2027 with Blue Hour, The Kiso Trio and
Listener B as selector. The reviewed record is
docs/evidence/arch-01-artist-filter.json. This is headless Chrome on macOS,
not physical iPhone Safari.

HOME-01 · Headless Chrome rendered the current-week home screen at 375x812 and
1280x800 CSS px with a fictional campaign. The main sleeve showed the current
pick Blue Hour, its artist The Dusk Ensemble and the Night drive theme tile; the
secondary Last week tile showed the previous pick High Country by The First
Ensemble. At 375 px the theme and previous tiles stacked below the sleeve; at
1280 px they sat side by side in a shorter row. Both widths had no horizontal
document overflow and no clipped tile text. The reviewed browser-emulation
record is docs/evidence/home-01-layout.json. This is headless Chrome on macOS,
not physical iPhone Safari.

UX-02 · Headless Chrome loaded an in-memory fictional club at a 375 px viewport
with long unbroken album titles, artist names, theme text, notes and reactions.
The current-week sleeve with open notes, Archive entries and the edit dialog
all had document and body scroll width equal to the 375 px viewport, with no
visible elements extending outside it. The same held at the equivalent of
200% page zoom (188 CSS px at double density) for home and Archive and with
computed text and line heights doubled to 200% for home, Archive and the dialog.
Visual inspection of the rendered screenshots on revision c1b77bb confirmed
long titles, notes and reactions wrap inside the sleeve, Archive cards and
dialog without clipped overflow or a horizontal scrollbar. The reviewed manual
record is docs/evidence/ux-02-viewport.json. This is headless Chrome on macOS;
physical Safari zoom and long-text checks remain pending.

EXP-02 · An automated acceptance test runs public/app.mjs Archive → Export JSON
against the real Worker API and local SQLite with the original three-member
fixture. Parsed output version 2 contains all 4 seeded picks, all 6 reviews with
their attribution and fields, the 52-week schedule with dates and selector
overrides, membership policies, themes and the embedded JPEG cover.

Automated Chrome loaded Blue Hour at 375 and 1280 px without horizontal overflow.

AUTH-03 · Automated Chrome at 375 and 1280 px enrolled a fictional master, rejected a listener key, recovered owner access and opened rotation without horizontal overflow.

AUTH-02 · Automated Chrome at 375 and 1280 px verified suspend, resume, revoke, reissue, old key rejection and replacement login without horizontal overflow.

IOS-01 · On a physical iPhone, the existing club icon opened Blue Hour without
Safari controls or a key prompt. A saved reaction appeared in Club notes and
the app reopened after being fully closed. The tester reused the existing
installation. See docs/evidence/ios-01-home-screen.json.

UX-01 · With the refreshed UI on the fictional iPhone demo the tester timed
three trials from launch to saving a reaction. All three were under 30 seconds.
See docs/evidence/ux-01-reaction-time.json.

The suite also covers the demo launch URL, icon sizes and isolation from the API. Automated Chrome saved a fictional reaction at 375 and 1280 px without horizontal overflow. Automated Chrome at 375 and 1280 px added a listener from week 6, removed them through week 9 and verified exactly weeks 6–9 in Archive and downloaded JSON without horizontal overflow.

## Recent Progress
Chat 04 implemented VIS-14 in public/prototype.mjs and public/prototype.css.
The signed-in Bar exposes `#app[data-viewed-week]` and
`article.bar-frame[data-week]` for the authorized current record, plus
`#previous-record[data-week]` with local native `open` state for the preceding
visible pick. Previous covers load lazily only for listed weeks, stale
responses are revoked or ignored, and no album or reaction editor appears in
the previous-record dialog. Added tests/bar-previous.test.mjs, updated
docs/bar-interface.md, README.md and VIS-14 in docs/requirements.json, and
regenerated Preview.html.

VIS-03 moved the record into one dialogue frame over the static painting.
Club notes and Menu open on request. See docs/bar-interface.md for framing,
typography, interaction and long text decisions. The exterior, forms,
original app and API retain their existing behavior.

Implemented VIS-02 on the immersive exterior landing. Split the painted noren
from the exterior background into public/prototype-noren.png and
public/prototype-exterior-base.png, filled the landing with the full scene,
and replaced the entry card with a floating game-style dialogue box. Previous
box contents collapse before the next box rises; Yes and No unfold in
sequence; key entry and error feedback happen inside the same box. Added CSS
rain, puddle rings and gentle cloth sway with a reduced-motion path. Updated
VIS-01's landing criteria with recorded reasons, added VIS-02, and kept the
bar cards and existing API unchanged.

Implemented VIS-01 as an isolated `/prototype.html` static route using the
approved painterly pixel-art exterior and interior in
public/prototype-exterior.png and public/prototype-interior.png. Added simple
overlaid cards for the entry conversation, member-key entry, album and cover
editing, reactions and attributed Club notes. The prototype uses the existing
member and campaign API and shares the clubKey browser session with the full
app. Added tests/prototype.test.mjs and registered VIS-01 in the canonical
ledger. The original `/` app, Worker and schema are unchanged.

Owner testing on staging confirmed club setup, assignment, themes, member
history and restricted access after removal. A lost fictional listener key was
reissued and the tester confirmed Test 8 passed. The new Manage panel and
named copy buttons have only been checked in Chrome with fictional data.

AUTH-04 · Issued and replacement keys have a named Tap to copy button.
If automatic copying fails, the full key appears selected for manual copying.
Master and recovered owner keys have separate copy buttons.
Member sign-in exposes Paste key with empty/permission fallbacks and disables
mobile autocorrection, autocapitalization and spellcheck. Added
tests/onboarding.test.mjs covering the full issued, replacement, master and
recovery flow at 375 and 1280 px.

Recorded the two physical iPhone checks against d3ae147, marked IOS-01 and
UX-01 tested and documented the demo reset control. No app behavior changed.

Implemented MEDIA-01 with a campaign-scoped media table storing stable id, week,
caption and credit; owner-only POST /api/media and DELETE /api/media/{id};
visible-week media refs in GET /api/club and Archive JSON; restore support for
optional media arrays; and local media.mjs add/resolve commands that keep
private originals outside D1 and the Worker. Added tests/media.test.mjs,
updated the registry criteria with a recorded criterionChanges reason, and
refreshed ART-02 evidence after the worker input changed invalidated its prior
digest.

Emulated ART-02 with a repeatable headless-Chrome test uploading generated
portrait and landscape PNGs through the real edit dialog, inspected the
rendered screenshots and recorded reviewed browser-emulation evidence under
docs/evidence/art-02-artwork.json against revision da83417. Marked ART-02
tested in docs/requirements.json and regenerated the ledger. No production UI
change was required.

Extracted the reusable headless-Chrome server and DevTools setup from
tests/viewport.test.mjs into tests/browser.mjs, added tests/archive.test.mjs,
and recorded reviewed visual evidence under docs/evidence/arch-01-artist-filter.json
against revision 2edb278. Marked ARCH-01 tested in docs/requirements.json and
regenerated the ledger. No production code change was required.

Emulated HOME-01 with a repeatable headless-Chrome test at 375 and 1280 px,
inspected the rendered screenshots and recorded reviewed browser-emulation
evidence under docs/evidence/home-01-layout.json against revision 0bb72a8.
Marked HOME-01 tested in docs/requirements.json and regenerated the ledger. No
production UI change was required.

Added a repeatable headless-Chrome layout acceptance test for UX-02 and recorded
reviewed visual evidence under docs/evidence/ux-02-viewport.json against
revision c1b77bb. Marked UX-02 tested in docs/requirements.json and regenerated
the ledger. No production UI change was required.

MAP-02 added `docs/requirements.json` as the canonical ledger and generates the
unchanged six-column `docs/requirements.csv` plus `docs/progress.md` from it.
Verification now requires exact passing leaf test names from
`node tools/run-tests.mjs` or fresh pass records under `docs/evidence/`, with
digest invalidation when declared inputs change. The validator rejects duplicate
IDs or criteria, unknown values, bad paths, missing or self dependencies and
dependency cycles. `node project.mjs changes` rejects removal or alteration of
approved criteria without a recorded reason. No product status labels changed:
16 tested, 7 review, 4 open.

Verified existing JSON export behavior with a full fixture comparison; no
production code change or UI change was required.

OPS-05 added the deterministic requirement queue, mandatory handoff validation
and protected GitHub checks.

Covered both original and issued listeners across two clubs, restricted weeks, review attribution, version conflicts and owner protection. Local restore disables original listener credentials for campaign 1.

## Validation
- VIS-14 / VIS-15 · All 20 focused tests passed at b0d55e4. Native autofocus
  sets the initial return button without taking focus back from Listen.
  Chrome checks now foreground the test tab and close the stderr pipe after
  teardown. Repeated the screenshot review and compared both widths.
- VIS-01 · CI reached the Bar before the interior image finished loading.
  The tests now wait for the scene request to finish before checking its
  source and decoded dimensions. All 15 affected browser checks passed on
  2fee5cf. Repeated the visual review at both widths.
- VIS-15 · One CI run lost the old Chrome document while checking the
  Previous switch. Wait for each new document before polling its controls.
  All five mode tests passed in three consecutive focused runs.
- VIS-15 · The integrated 915ea97 passed all 62 tests. At 375 and 1280 px,
  Previous opened Week 2 across a hidden Week 3. Full controls kept Week 4.
  A listener saved in Bar, edited in Simple and returned to exactly one
  attributed note with the updated track and the selector’s cover. Simple
  requested no Bar assets. Reviewed Chrome captures, including the new link,
  failed artwork, retry and return paths. The offline sample stayed identical.
  The root still opens Simple. No new physical phone results are claimed.
- VIS-14 / VIS-12 · On 9768cc9 the 20 focused checks and all 57 tests passed.
  A listener joining in Week 6 sees no Previous tab in Week 6. Reopening
  the previous pick immediately retains its cover. Closing the editor no
  longer steals focus from Club notes. Reviewed both widths in Chrome.
- VIS-14 (Chat 04) · Initial 5ee387a baseline 49/49 on Node 26.9.0. After
  rebasing onto 340f9f2 (VIS-13), `node tools/run-tests.mjs` passed all 57
  tests, including the three focused VIS-14 cases and five VIS-13 checks.
  Focused tests/bar-previous.test.mjs passed 3/3 as owner and listener across
  normal, first-week, missing-pick, missing-cover, membership-gap, club-switch,
  keyboard/focus and long-content cases at 375 and 1280 px. Visually inspected
  fictional captures for the resting Bar and normal and long previous dialogs;
  recorded docs/evidence/vis-14-previous.json, refreshed VIS-03, VIS-12 and
  VIS-17 evidence after repeating their screenshot reviews, and regenerated
  Preview.html. `node tools/evidence.mjs validate`, `node check.mjs`,
  `node project.mjs build`, `node project.mjs check` and `node project.mjs next`
  passed. Physical Safari and human usability review remain outstanding.
- VIS-01 · Wait for both animated choices to finish before rechecking the
  44 px minimum. Limit parallel test files to two after three simultaneous
  Chrome launches timed out in CI. All existing assertions remain enabled.
- VIS-12 · Reproduced a late close event clearing a newly reopened editor.
  Ignore the previous close while the shared dialog is open again. The
  regression check cancels, immediately reopens and verifies the new draft.
- VIS-17 · A CI run read documentElement before Chrome created it during
  navigation. The first-paint check now identifies the new page and waits
  for the root and cloth before inspecting motion with the module blocked.
- UX-01 · The tester reported 5.86 s, 5.45 s and 8.41 s on the timed
  Blue Hour sample from 9eb46d5. All three were under 30 seconds.
  This verifies the returning-member flow only. The new bar still needs
  a physical Safari keyboard and layout review.
- VIS-12 and VIS-17 · 42 baseline tests, 12 focused browser checks and all
  49 integration tests passed. Reviewed fictional Chrome captures at 375 and
  1280 px on the code in 27f162b. Failed saves retained text, short dialogs
  scrolled to submit, and motion controls and missing-art views stayed usable.
  Regenerated Preview.html. Check the keyboard and browser bars on physical Safari.
- VIS-03 · Baseline 41/41. The new checks reproduced the obscured face and
  missing listener guidance. After the changes 42/42 tests passed on Node
  26.9.0. Regenerated Preview.html. All five prototype checks passed on bd290f0.
  Inspected both widths for empty, populated, saved and long content.
  See docs/evidence/vis-03-bar.json and the two saved-state screenshots.
- On 2026-12-22 `node tools/run-tests.mjs` passed 41 tests on
  `codex/immersive-landing`, including four VIS-01 browser groups and the
  VIS-02 motion, sequential-choice and reduced-motion checks at 375x812 and
  1280x800. `node project.mjs build` regenerated the ledger: 31 requirements,
  27 tested, 1 review (OPS-01), and 3 open.
- On 2026-12-22 `node tools/run-tests.mjs` passed 40 tests on the
  `codex/visual-prototype` branch, including the three VIS-01 browser groups
  at 375x812 and 1280x800. `node project.mjs build` regenerated the ledger:
  30 requirements, 26 tested, 1 review (OPS-01), and 3 open.
- ART-01 · 35 tests passed on 6509fe8. Visually reviewed both 375 px ART-02
  crops in headless Chrome after the Worker change.
- On 2026-12-22 both iPhone evidence records passed validation. All 35 automated
  tests passed, along with `node project.mjs build`, `node check.mjs` and
  `node project.mjs check`. The ledger shows 21 of 22 must-haves tested.
- `node tools/run-tests.mjs` passed 35 tests on 2026-12-22, including the MEDIA-01
  export/restore/resolver groups and the UX-02
  layout check, the ARCH-01 artist-filter check, the HOME-01 375x812 and
  1280x800 home layout check and the ART-02 portrait and landscape cover
  upload check. Screenshots on revisions 2edb278, 0bb72a8 and bc172c6 were
  visually inspected.
- `node tools/evidence.mjs validate`, `node check.mjs`, `node project.mjs check`,
  `node project.mjs build` and `node project.mjs changes origin/main` passed on
  2026-12-22 after refreshing the ART-02 digest; next selected BOOK-01.
- MAP-02 · `node tools/run-tests.mjs` passed 30 tests including six
  `tests/evidence.test.mjs` groups covering migration round-trip, schema and
  cycle rejection, comment/partial/skipped/todo/duplicate/suite/failed-group
  events, missing runs, stale manual evidence and second-file test matches, plus
  the UX-02 headless-Chrome layout check at 375 px, 200% page zoom and 200% text
  enlargement. The existing baseline check now expects 6 must-have review items
  after UX-02 moved to tested.
- `node tools/evidence.mjs validate`, `node check.mjs`, `node project.mjs check`
  and `node project.mjs build` passed on 2026-12-22. `node project.mjs next`
  selected ARCH-01.
- `node --test tests/export.test.mjs` passed the EXP-02 three-member fixture comparison.
- No UI files changed, so Preview.html was not regenerated.

## MOBILE-01 launch polish

Objective is to make the phone flows easier to use and require a deliberate
confirmation for removing a listener. The Members dialog opens on the listener
selector with Save disabled. Selecting Remove shows the listener and club and
requires confirmation before submission.

Reviewed fictional onboarding, album search, listening and favorite-track
layouts, notes, History and member management at 375 and 1280 px in Chrome.
The five mobile regressions exercised Enter safety, 44 px controls, the
375 px Simple first screen, save focus and draft recovery, and click-failure
feedback in Previous. Refreshed thirteen affected evidence records and
regenerated the standalone Preview. All 120 tests passed on Node 26.9.0.
Evidence validation, project gates and the updated ledger assertions passed.
Physical phone and screen-reader
review remain outstanding.

## Album write integrity

Cover saves verify the current selector and roster at commit time. Missing
streaming-link writes similarly verify roster access, and legacy reaction,
assignment and theme saves read the revision before the prior value. Media
creation returns the same generated reference on an identical request retry.

Same-edition saves retain a longer saved tracklist and known provider links
when MusicBrainz returns partial data. Mismatched release or unsupported
recording identifiers cannot overwrite the saved metadata. Manual provider
links remain authoritative across edition changes. Restricted Archive JSON
includes both people named by a visible selector change and excludes identities
referenced only by hidden events.

Focused regressions cover these changes, including a failed search in the
existing-album form and restricted member export. Evidence was refreshed after
fictional Chrome review. All 132 tests passed on Node 26.9.0.
Physical phones, live providers and D1 remain
outside this verification.

## HIST-01 and ARCH-02 launch rehearsal

The independent fictional capture and archive session passed 65 checks.
Reviewed the browser timelines and downloads at both widths, including
intentional link clicks, a simulated click failure, the exact selector
identities in restricted exports, denied cross-club access, key reissue,
malformed backups, legacy restore and one successful append after recovery.

A separate launch walkthrough rotated three fictional selectors beginning
Jan 4, 2027, denied an out-of-turn save, recovered the owner into a new browser
session and exported JSON and CSV. The restore matched the 8,381-byte CSV,
saved schedule, artwork bytes, media reference, reviews and event history.
The full-season regression restored 540 events and 44 covers. The ledger now
records the two HIST-01 manual checks and ARCH-02 local acceptance. Physical
devices, live providers and isolated D1 budget measurement remain separate.

## WRAP-01 offline recap

The Node CLI generates a self-contained interactive recap from an authorized
version 2 or 3 JSON export. The documented fictional example is
[recap-demo.html](recap-demo.html). Current saved contributions, edits,
removals and link clicks have separate totals. The report includes date and
album-occurrence filters and identifies restricted or earlier-unknown coverage.

Reviewed the fixture and real fictional-archive outputs and the 375 and
1280 px local-file captures. The full-year fixture has 73 events, including
seven clicks. The midyear fixture has 43 events and the restricted fixture
has 26. Version 2 leaves activity unknown. Regression coverage also verifies
reordered roster names and legacy click targets. The test browser loaded no
external resources.

## Active Problems
Blocked IDs: none

META-04 adds `release_catalog_provenance`. An existing database needs the
additive schema applied before switching Workers. The local Archive rehearsal
covered restore and schema reapplication. Live D1 and physical-device checks
remain separate from the combined PR's local and CI gates.

META-02 has a bounded follow-up in review for the combined-demo failure.
Single-field searches now run the high-signal official-album query first, keep
either nonempty side if the other fails, and expire partial results after 30
seconds. MusicBrainz still intermittently returns sustained 503 waves beyond
the bounded retry budget, in which case the API returns its manual-save
fallback. Artwork thumbnails require up to one fixed Cover Art Archive request
per displayed album group, cached in memory. Physical iPhone Safari testing of
the two-field album lookup remains outstanding. No production change,
deployment or provider-art commit was made. LINK-01 and JOIN-01 are tested.
The running 4323 combined demo stayed untouched and its SQLite data was not
changed.

PR #23 (BOOK-01) remains deferred. Printing is now optional and lower
priority than the offline recap.

The EOY 2026 campaign has no pick or reaction yet, and its private member keys
have not been distributed. Justin should add the Week 1 album, or Spencer may
add it as owner, then the group should exercise reactions, notes, cover upload,
exports and switching on a physical device. No test campaign or sample pick
was left in production. Week 4 has no explicit selector override, but the
current default rotation falls back to Spencer; a genuinely unassigned Week 4
state does not exist in the app and needs an owner decision before changing.
The superseded `album-club-production` Worker remains as a fallback, and a
custom `slackersmuse.com` subdomain requires broader Cloudflare permissions
than the current login exposes.

Check the new Manage panel, clipboard permission handling and sign-in on
physical iPhone Safari. The reaction timing trials used the fictional demo.

PICK-01 records an unresolved selector-override policy decision in
docs/requirements.json; its label is unchanged by this migration. UX-02,
ARCH-01, HOME-01 and ART-02 have passing reviewed records from headless-Chrome
checks.

VIS-01 / VIS-02 / VIS-03 are served from the canonical root Bar shell via the
server route mapping and checked in headless Chrome.
The interior uses a portrait painting with a CSS crop and shaded edge extension.
Check physical Safari safe areas and dynamic browser chrome before promotion.
The classic app stays available through Menu → Full controls.
VIS-14 uses the same headless-Chrome emulation. The integrated Bar and Simple
flows passed the owner's physical iPhone review through a temporary Safari
preview; this did not test an installed standalone Bar launch.

The Wrapped showcase stores real third-party album artwork under
`public/wrapped/covers/` at the project owner's direction. Confirm the scope
for public repository/broader campaign distribution, or replace the covers
before promoting the showcase beyond the private alpha. Its 12-week view is
live and was checked in headless Chrome at 375 and 1280 px on the deployed
alpha; physical iPhone Safari remains outstanding.
The Wrapped Demo menu link is intentionally scoped to the opted-in EOY 2026
campaign only; adding it to another club requires an explicit
`campaign_tools` row.

## Decisions and Constraints
Initial owner sign-in uses CLUB. Preserve owner_recovery and key_state during migrations. Previously delivered content cannot be recalled. Deployment and key preparation require explicit owner direction; sending member keys remains a manual owner handoff.
Edit docs/requirements.json only; regenerate docs/requirements.csv and
docs/progress.md with node project.mjs build after a full test run. Manual
results are reviewed JSON records under docs/evidence/; automated passing tests
never satisfy manual criteria.
Private photo originals never enter D1, the Worker or Git. The media table holds
stable IDs and metadata only; media.mjs resolves originals from the restricted
local folder and never relies on public share URLs.
Album lookup uses fixed MusicBrainz release-search and Cover Art Archive
front-art paths only. The Worker sets the project User-Agent. A shared
1.2-second start gate allows contending requests to overlap in flight, shares
`Retry-After` cooldowns and bounds each operation to four retries and 15
seconds. Exact searches request 25 rows; canonical single-field supplements
request up to 100. Identical in-flight requests share one call and settled
results cache in memory. The browser never supplies a provider URL. Search
artwork is cropped through the existing authenticated cover path and manual
entry or upload still saves when providers are unavailable. MusicBrainz's
front-art search flag is informational only. Selection checks the edition path
and falls back to the fixed release-group front path for canonical album art,
so missing hints do not suppress available art.

## Release prerequisites
OPS-01 is verified in docs/evidence/ops-01-hosting.json. Production D1 was
backed up before schema.sql was applied and now matches wrangler.jsonc.
Verify key changes on staging and preserve key_state through operational
recovery.
Test the CLUB-01 schema and CLUB-02 legacy roster conversion on a fictional D1 copy before rollout.

## Next Action
Arrange the physical-phone check and isolated D1 budget rehearsal before
considering a separately authorized live rollout.
