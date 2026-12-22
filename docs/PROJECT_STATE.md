# Project State

Last updated: 2026-12-22
Repository: Album Club
Branch: codex/exp-02-export-verification
Last known-good commit: ea73953 Merge pull request #13 from Spencer-Norwick/codex/workflow

## Current Objective
EXP-02 is verified. The next actionable requirement is UX-02: verify long titles
and text zoom at 375 px without horizontal scrolling.

## Verified State
EXP-02 · An automated acceptance test runs public/app.mjs Archive → Export JSON
against the real Worker API and local SQLite with the original three-member
fixture. Parsed output version 2 contains all 4 seeded picks, all 6 reviews with
their attribution and fields, the 52-week schedule with dates and selector
overrides, membership policies, themes and the embedded JPEG cover.

Automated Chrome loaded Blue Hour at 375 and 1280 px without horizontal overflow.

AUTH-03 · Automated Chrome at 375 and 1280 px enrolled a fictional master, rejected a listener key, recovered owner access and opened rotation without horizontal overflow.

AUTH-02 · Automated Chrome at 375 and 1280 px verified suspend, resume, revoke, reissue, old key rejection and replacement login without horizontal overflow.

IOS-01 · Launch the fictional sleeve from the iPhone Home Screen. Physical verification pending.

The suite also covers the demo launch URL, icon sizes and isolation from the API. Automated Chrome saved a fictional reaction at 375 and 1280 px without horizontal overflow. Automated Chrome at 375 and 1280 px added a listener from week 6, removed them through week 9 and verified exactly weeks 6–9 in Archive and downloaded JSON without horizontal overflow.

## Recent Progress
Verified existing JSON export behavior with a full fixture comparison; no
production code change or UI change was required.

OPS-05 added the deterministic requirement queue, mandatory handoff validation
and protected GitHub checks.

Covered both original and issued listeners across two clubs, restricted weeks, review attribution, version conflicts and owner protection. Local restore disables original listener credentials for campaign 1.

## Validation
- `node --test tests/export.test.mjs` passed the EXP-02 three-member fixture comparison.
- `node --test` passed 23 tests on 2026-12-22.
- `node check.mjs` and `node project.mjs check` passed on 2026-12-22.
- No UI files changed, so Preview.html was not regenerated.

## Active Problems
Blocked IDs: IOS-01 UX-01 OPS-01 ART-02

IOS-01 and ART-02 need iPhone Safari installation and portrait/landscape upload checks. UX-01 needs three timed phone trials. OPS-01 requires the account plan and deployed bindings checks in README.md.

Manual phone and Safari checks, deployed D1 upgrade and free hosting checks remain pending.

## Decisions and Constraints
Initial owner sign-in uses CLUB. Preserve owner_recovery and key_state during migrations. Previously delivered content cannot be recalled. No manual deployment or key distribution.

## Release prerequisites
Complete the README OPS-01 account and binding checks before release.
With explicit deployment authorization, back up and reapply schema.sql to a fictional staging database before switching Workers. Verify key changes there and preserve key_state through operational recovery.
Follow the README iPhone demo steps and check the icon and standalone relaunch on Safari. Then test the CLUB-01 schema and CLUB-02 legacy roster conversion on a fictional D1 copy before rollout.

## Next Action
Run `node project.mjs next` and verify UX-02 with long titles and text zoom at
375 px, recording the result without inferring it from a desktop check.
