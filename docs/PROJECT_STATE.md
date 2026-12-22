# Project State

## Current Objective
CLUB-01 gives each listener one key for all joined campaigns.

## Verified State
14 Node tests passed. Automated Chrome at 375 and 1280 px exercised owner key issuance, campaign creation, listener login and past archive access without horizontal overflow.

## Recent Progress
Integrated OPS-02 local restore and retained OPS-03 original IDs. Tested denied cross-club reads, writes and cover requests, variable schedules and two-member restore.

## Active Problems
Manual Safari and phone trials, deployed D1 migration and free hosting checks remain pending. Issued keys have no self-service recovery or rotation.

## Decisions and Constraints
The owner participates in every club. Fixed membership grants access to the whole campaign. No deployment or invitations.

## Next Action
Test schema migration on a fictional D1 copy before rollout. Verify key recovery and revocation before real use.
