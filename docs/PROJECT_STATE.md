# Project State

2026-12-22 · Album_Club · codex/ops-03-member-ids
Baseline 794321f · Merge feature map

## Current Objective
OPS-03 preserves exported attribution and permissions across roster edits.

## Verified State
The Worker uses permanent numeric IDs matching v2 indexes. SQLite and exports retain their existing formats.

## Recent Progress
Validated the roster before authentication and restored missing selector and theme imports for signed-in views.

- Added an explicit preview DB binding to album-club-dev after the Workers check failed on PR #6. Default and production bindings remain unchanged.

## Validation
- All 11 Node tests passed, including identical CSV and club data after reorder and key rotation, review updates and invalid configuration rejection.
- Automated Chrome with a reversed fictional roster showed Home and Archive at 375 and 1280 px without horizontal overflow.

## Active Problems
Manual phone trials, deployed D1 and free hosting remain unverified. OPS-02 is separate in PR #2.

## Decisions and Constraints
Before rollout, add IDs in original roster order per README. Restore that order before rollback. No deployment performed.

## Next Action
Verify OPS-01 free hosting and reconcile the separate restore work before release.
