# Project State

2026-12-22 · Album_Club · codex/ops-02-snapshot-restore
Baseline 815415f · Stable member IDs

## Current Objective
OPS-02 restores v2 snapshots into empty local SQLite databases while preserving OPS-03 member IDs.

## Verified State
The Worker uses permanent numeric IDs matching v2 indexes. SQLite and exports retain their existing formats.

## Recent Progress
Added transactional restore of picks, reviews, assignments, themes and JPEG covers. Populated targets are refused.

- Added an explicit preview DB binding to album-club-dev after the Workers check failed on PR #6. Default and production bindings remain unchanged.

## Validation
- All 13 Node tests passed, including identical CSV and club data after reorder and key rotation, review updates and invalid configuration rejection.
- A fictional reversed roster round-tripped through the CLI. API data and JPEG bytes matched. The suite also verifies rollback on an orphan review.
- Automated Chrome with a reversed fictional roster showed Home and Archive at 375 and 1280 px without horizontal overflow.

## Active Problems
Manual phone trials, deployed D1 and free hosting remain unverified.

## Decisions and Constraints
Before rollout, add IDs in original roster order per README. Restore that order before rollback. No deployment performed.

## Next Action
Verify OPS-01 free hosting before release.
