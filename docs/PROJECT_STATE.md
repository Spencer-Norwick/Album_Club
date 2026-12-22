# Project State

Last updated: 2026-12-22
Repository: Album Club
Branch: codex/map-02-evidence
Last known-good commit: 0a87119 Merge pull request #14 from Spencer-Norwick/codex/exp-02-export-verification

## Current Objective
MAP-02 replaces the hand-edited CSV workflow ledger with a validated canonical
registry, exact Node test-event ingestion and reviewed manual evidence. The
next actionable requirement remains UX-02: verify long titles and text zoom at
375 px without horizontal scrolling.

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
- MAP-02 · `node tools/run-tests.mjs` passed 29 tests including six
  `tests/evidence.test.mjs` groups covering migration round-trip, schema and
  cycle rejection, comment/partial/skipped/todo/duplicate/suite/failed-group
  events, missing runs, stale manual evidence and second-file test matches.
- MAP-02 · `node tools/evidence.mjs validate`, `node check.mjs`,
  `node project.mjs check`, `node project.mjs build` and
  `node project.mjs next` passed on 2026-12-22; generated CSV and map were
  unchanged and next selected UX-02.
- `node --test tests/export.test.mjs` passed the EXP-02 three-member fixture comparison.
- No UI files changed, so Preview.html was not regenerated.

## Active Problems
Blocked IDs: IOS-01 UX-01 OPS-01 ART-02

IOS-01 and ART-02 need iPhone Safari installation and portrait/landscape upload checks. UX-01 needs three timed phone trials. OPS-01 requires the account plan and deployed bindings checks in README.md.

Manual phone and Safari checks, deployed D1 upgrade and free hosting checks remain pending.

PICK-01 records an unresolved selector-override policy decision in
docs/requirements.json; its label is unchanged by this migration. No manual
evidence records exist yet, so all review items remain awaiting a person.

## Decisions and Constraints
Initial owner sign-in uses CLUB. Preserve owner_recovery and key_state during migrations. Previously delivered content cannot be recalled. No manual deployment or key distribution.
Edit docs/requirements.json only; regenerate docs/requirements.csv and
docs/progress.md with node project.mjs build after a full test run. Manual
results are reviewed JSON records under docs/evidence/; automated passing tests
never satisfy manual criteria.

## Release prerequisites
Complete the README OPS-01 account and binding checks before release.
With explicit deployment authorization, back up and reapply schema.sql to a fictional staging database before switching Workers. Verify key changes there and preserve key_state through operational recovery.
Follow the README iPhone demo steps and check the icon and standalone relaunch on Safari. Then test the CLUB-01 schema and CLUB-02 legacy roster conversion on a fictional D1 copy before rollout.

## Next Action
Run `node project.mjs next` and verify UX-02 with long titles and text zoom at
375 px, recording the result under docs/evidence/ without inferring it from a
desktop check.
