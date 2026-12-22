# Project State

Last updated: 2026-12-22
Repository: Album Club
Branch: codex/workflow
Last known-good commit: 6befa8b Merge owner recovery

## Current Objective
OPS-05 makes the next actionable requirement reproducible and checks PR handoffs.

## Verified State
Automated Chrome loaded Blue Hour at 375 and 1280 px without horizontal overflow.

AUTH-03 · Automated Chrome at 375 and 1280 px enrolled a fictional master, rejected a listener key, recovered owner access and opened rotation without horizontal overflow.

AUTH-02 · Automated Chrome at 375 and 1280 px verified suspend, resume, revoke, reissue, old key rejection and replacement login without horizontal overflow.

IOS-01 · Launch the fictional sleeve from the iPhone Home Screen. Physical verification pending.

The suite also covers the demo launch URL, icon sizes and isolation from the API. Automated Chrome saved a fictional reaction at 375 and 1280 px without horizontal overflow. Automated Chrome at 375 and 1280 px added a listener from week 6, removed them through week 9 and verified exactly weeks 6–9 in Archive and downloaded JSON without horizontal overflow.

## Recent Progress
Covered both original and issued listeners across two clubs, restricted weeks, review attribution, version conflicts and owner protection. Local restore disables original listener credentials for campaign 1.

## Validation
- OPS-05 · node --test tests/workflow.test.mjs passed both queue and change checks. No UI changes.
- node --test passed 22 tests. node check.mjs and node project.mjs check passed. node project.mjs next selected EXP-02.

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
Run `node project.mjs next` and verify EXP-02 against a fictional three-member fixture.
