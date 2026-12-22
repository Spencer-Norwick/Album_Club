# Project State

Last updated: 2026-12-22
Repository: Album Club
Branch: codex/book-01
Last known-good commit: 2e7b18a Merge pull request #21 from Spencer-Norwick/codex/iphone-verification

## Current Objective
BOOK-01 is implemented, visually verified and marked tested. WRAP-01 is the
next unblocked development row. OPS-01 remains the only blocked must-have.

## Verified State
BOOK-01 · Generated the fictional week 2 Blue Hour spread from an existing
version 2 Archive JSON export at commit dfaef57. The PDF is one A4 landscape
page with embedded fonts, the exported 800x800 artwork and only that artwork
as a raster resource. Full-page 144 dpi and detail 300 dpi renders confirmed
the week and date, album and artist, selector, selection note, monthly theme,
three attributed reactions with available favorite tracks, legible print
typography, balanced margins and no clipping or overlap. Automated tests also
exercise the HTML content, missing-artwork fallback, long reactions and
special characters at spread dimensions, PDF command-line output, and rejected
invalid inputs. The reviewed manual record is docs/evidence/book-01-spread.json.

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

UX-01 · The tester reported three returning-member trials on the same fictional
demo. Each took under 30 seconds from launch to saving a reaction. No usability
issues were reported. See docs/evidence/ux-01-reaction-time.json.

The suite also covers the demo launch URL, icon sizes and isolation from the API. Automated Chrome saved a fictional reaction at 375 and 1280 px without horizontal overflow. Automated Chrome at 375 and 1280 px added a listener from week 6, removed them through week 9 and verified exactly weeks 6–9 in Archive and downloaded JSON without horizontal overflow.

## Recent Progress
Implemented BOOK-01 in `book.mjs`: `node book.mjs <export.json> <week>
<output.pdf>` validates an existing version 2 Archive JSON export, resolves the
week date, selector, theme, note, artwork and attributed reactions, and prints
one offline A4 landscape PDF through local headless Chrome. Long content is
fitted inside the fixed page, missing or unsafe artwork uses a vector Album
Club fallback sleeve, and user strings are HTML-escaped. Added
`tests/book.test.mjs` and the fictional `tests/book-fixture.mjs` fixture,
updated README and architecture notes, and registered the BOOK-01 automated
acceptance criterion while preserving the original manual PDF criterion.
Generated the fictional week 2 proof from commit dfaef57, inspected the
complete page and 300 dpi crops, recorded docs/evidence/book-01-spread.json
and marked BOOK-01 tested.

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
- On 2026-12-22 `node tools/run-tests.mjs` passed 38 tests, including the
  BOOK-01 HTML validation, missing-artwork/long-content headless Chrome layout
  and command-line PDF generation checks. `node project.mjs build`,
  `node check.mjs`, `node project.mjs check` and
  `node project.mjs changes origin/main` passed for the BOOK-01 checkpoint.
- `node tools/evidence.mjs validate`, `node project.mjs build`,
  `node check.mjs`, `node project.mjs check` and
  `node project.mjs changes origin/main` passed after recording the BOOK-01
  manual evidence. The ledger shows 24 tested, 1 review and 2 open.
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

OPS-01 requires access to the target Cloudflare account to confirm Workers Free,
deployed bindings and expected usage against README.md. The local configuration
passes. Deployed D1 upgrades and physical Safari artwork upload remain untested.

PICK-01 records an unresolved selector-override policy decision in
docs/requirements.json; its label is unchanged by this migration. UX-02,
ARCH-01, HOME-01 and ART-02 have passing reviewed records from headless-Chrome
checks.

## Decisions and Constraints
Initial owner sign-in uses CLUB. Preserve owner_recovery and key_state during migrations. Previously delivered content cannot be recalled. No manual deployment or key distribution.
Edit docs/requirements.json only; regenerate docs/requirements.csv and
docs/progress.md with node project.mjs build after a full test run. Manual
results are reviewed JSON records under docs/evidence/; automated passing tests
never satisfy manual criteria.
Private photo originals never enter D1, the Worker or Git. The media table holds
stable IDs and metadata only; media.mjs resolves originals from the restricted
local folder and never relies on public share URLs.

## Release prerequisites
Complete the README OPS-01 account and binding checks before release.
With explicit deployment authorization, back up and reapply schema.sql to a fictional staging database before switching Workers. Verify key changes there and preserve key_state through operational recovery.
Test the CLUB-01 schema and CLUB-02 legacy roster conversion on a fictional D1 copy before rollout.

## Next Action
Take WRAP-01, the next unblocked development row, when work resumes on the
post-BOOK-01 queue. OPS-01 remains blocked until target Cloudflare account
access is available.
