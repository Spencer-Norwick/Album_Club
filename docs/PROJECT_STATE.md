# Project State

Last updated 2026-12-21 · Album_Club · codex/ops-02-snapshot-restore
Last known-good baseline 58bcafb — Add automatic checks and branch workflow

## Current Objective
OPS-02 requires a full JSON restore into empty SQLite with matching sorted records.

## Verified State
All five tables round-trip with fictional data, including JPEG bytes and saved ownership.

## Recent Progress
- Added transactional v2 restore and refusal of populated targets.
- Fixed missing selector and theme imports in the signed-in app.
- Retained the existing Archive format and schema.

## Validation
| Check | Result | Evidence on 2026-12-21 |
| --- | --- | --- |
| node --test | passed | 9 tests including the preview D1 binding and rollback after an orphan review |
| node check.mjs | passed | OPS-02 linked to acceptance test |
| node preview.mjs | passed | Standalone sample regenerated |
| Automated Chrome at 375 and 1280 px | passed | Home and Archive fit. JSON downloads from the local Worker fixture restored via CLI and matched all source tables. |
| Manual iPhone and deployed D1 | skipped | No device trial or authenticated D1 round trip |

## Worker preview
The branch preview uses the shared album-club-dev database. The default binding remains a placeholder. Keep the branch separate from main while production deployment is out of scope. The preview needs a separately configured CLUB secret for signed-in use.

## Active Problems
Free hosting and billing remain unverified. Roster order still determines identity. Manual UI checks remain in review.

## Decisions and Constraints
Recovery targets local SQLite. Preserve roster order and keep exports private. No schema migration required.

## Next Action
1. Run `node check.mjs must open` and address OPS-03 with a reordered fictional roster.
