# Project State

## Current Objective
AUTH-02 lets the owner manage listener credentials without modifying club access rules or history.

## Verified State
16 Node tests passed. Automated Chrome at 375 and 1280 px verified suspend, resume, revoke, reissue, old key rejection and replacement login without horizontal overflow.

## Recent Progress
Covered both original and issued listeners across two clubs, restricted weeks, review attribution, version conflicts and owner protection. Local restore disables original listener credentials for campaign 1.

## Active Problems
Manual phone and Safari checks, deployed D1 upgrade and free hosting checks remain pending.

## Decisions and Constraints
Owner rotation stays in the CLUB secret. Previously delivered content cannot be recalled. No manual deployment or key distribution.

## Next Action
Back up and reapply schema.sql to a fictional staging database before switching Workers. Verify key changes there and preserve key_state through operational recovery.
