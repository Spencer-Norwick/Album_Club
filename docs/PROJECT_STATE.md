# Project State

Last updated: 2026-12-23
Repository: Album Club
Branch: codex/bar-03-week-rules
Last known-good commit: 35e4ebb Merge pull request #27 from Spencer-Norwick/codex/listening-bar

## Current Objective
Chat 03 · VIS-13 · Share pure club-phase, requested/active/first-club and
visible-week selection rules between the full app and listening bar, never
falling back to a hidden week.

## Verified State
Chat 03 · VIS-13 · Both callers pass characterization tests for phase
boundaries, requested past/upcoming/active clubs, unavailable-club fallback,
missing clubs, visible-week boundaries and gaps, and zero visible weeks.
Shared helpers live in public/data.mjs. Headless Chrome refreshed the five
browser-emulation records touched by these files, and the standalone Preview
ran offline from file:// at 375×812 and 1280×800 with no external resources.
No physical phone or human trial was repeated.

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
Chat 03 · VIS-13 extracted `clubPhase`, `requestedClubId`, `chooseClub` and
`visibleWeek` into public/data.mjs. The full app keeps its phase-labeled club
picker and shows an inline zero-week notice; the bar keeps its dialogue error
path and refuses a zero-visible-week session. Added
tests/bar-week-rules.test.mjs and VIS-13, refreshed five browser-emulation
evidence records at 27ee436, and left rendering, dialogs, controls and styles
unchanged.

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
- Chat 03 · VIS-13 · Baseline 42/42. Focused VIS-13 tests 5/5 and product
  tests 41/41 passed. Nine focused headless-Chrome procedures passed on
  27ee436 at 375×812 and 1280×800; Preview.html regenerated and rendered
  offline with no network resources. Full run is 46/47 because MAP-02 waits
  for regenerated ledger outputs. `node tools/evidence.mjs validate` blocks
  on stale physical-phone UX-01 evidence; no device or human retest was
  claimed.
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

## Active Problems
Blocked IDs: OPS-01

Chat 03 · UX-01 requires a fresh physical-iPhone timing check because
public/app.mjs changed and is a declared input of
docs/evidence/ux-01-reaction-time.json. The prior digest is stale
(f46dce… vs expected 7b6e80…). Chrome cannot satisfy this manual criterion.
Repeat the three fictional trials at 27ee436 or a code-equivalent head, then
refresh the evidence record and regenerate the ledger.

OPS-01 requires access to the target Cloudflare account to confirm Workers Free,
deployed bindings and expected usage against README.md. The local configuration
passes. The staging schema was upgraded and both staging and a branch preview used
the dev database. The separate production Worker binding remains unverified.
Physical Safari showed broken art before the fix. Confirm the repaired cover on device.

Check the new Manage panel, clipboard permission handling and sign-in on
physical iPhone Safari. The reaction timing trials used the fictional demo.

PICK-01 records an unresolved selector-override policy decision in
docs/requirements.json; its label is unchanged by this migration. UX-02,
ARCH-01, HOME-01 and ART-02 have passing reviewed records from headless-Chrome
checks.

VIS-01 / VIS-02 / VIS-03 use an isolated prototype checked in headless Chrome.
The interior uses a portrait painting with a CSS crop and shaded edge extension.
Check physical Safari safe areas and dynamic browser chrome before promotion.
The classic app stays available through Menu → Full controls.

## Decisions and Constraints
Initial owner sign-in uses CLUB. Preserve owner_recovery and key_state during migrations. Previously delivered content cannot be recalled. No manual deployment or key distribution.
Edit docs/requirements.json only; regenerate docs/requirements.csv and
docs/progress.md with node project.mjs build after a full test run. Manual
results are reviewed JSON records under docs/evidence/; automated passing tests
never satisfy manual criteria.
Private photo originals never enter D1, the Worker or Git. The media table holds
stable IDs and metadata only; media.mjs resolves originals from the restricted
local folder and never relies on public share URLs.
VIS-13 treats zero visible weeks as no selected week rather than week 1.
Automatically skipping to another joined club is left as a product decision.

## Release prerequisites
Complete the README OPS-01 account and binding checks before release.
With explicit deployment authorization, back up and reapply schema.sql to a fictional staging database before switching Workers. Verify key changes there and preserve key_state through operational recovery.
Test the CLUB-01 schema and CLUB-02 legacy roster conversion on a fictional D1 copy before rollout.

## Next Action
Repeat the three fictional UX-01 iPhone timing trials at 27ee436, refresh its
evidence digest, then rebuild the ledger, rerun the full checks and update the
draft PR.
