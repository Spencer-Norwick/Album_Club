# Picking up one requirement

Start with [the feature map](progress.md) and [architecture](architecture.md). Read the latest PR handoff, recent commits and any docs/PROJECT_STATE.md in the checkout. Use Node 24.2+ from the repository root. Live reservations also need Git and an authenticated GitHub CLI with access to the canonical repository.

## Choose and reserve

1. Check the working tree, origin and active branches. Fetch origin and use a clean, current main in a dedicated checkout. Preserve unrelated edits. Run **node check.mjs open** and **node project.mjs next --json**. A review item can still need an automated test, so prefer the queue over the CSV filter.
2. Read selected, outstanding, excluded, human and blocked. Only approved musts qualify. Regressions come first, then explicit order and ID. The queue does not automatically expand into future projects. A null selection with no errors is a normal stop.
3. Run **node project.mjs claim ID**, replacing ID with the selection. The command checks main, branches and open PRs again and asks GitHub to create the exclusive work/ID ref. Only its successful creator may follow the printed worktree command. Change into that worktree. Any conflicting or uncertain response means stop and reconcile. Check the PR and branch owner before resuming. Never reset or steal a reservation.
4. **Offline preview** uses cached refs and may miss work. It cannot acquire a shared lock. Independent, provisional work can proceed on a separate local branch if the task is explicitly assigned and known to be unclaimed. Recheck main and live reservations before publishing. Do not assume exclusive ownership from a local preview. Branch previews are also advisory.

Use the exact ID in PR titles. Remote branch names and open PR titles containing an ID reserve it, including older branches. Owners should close or retire stale work through normal review. Confirm ownership before any cleanup. If interrupted, leave the failing test, exact next command and blockers in the branch handoff or draft PR. The same owner can resume the existing worktree. Do not start a second claim.

## Implement and verify

Write a failing acceptance test first, then make the smallest change that passes it. Keep fixtures fictional. Update [the registry](requirements.json) with relevant paths, prerequisites and an observable outcome per criterion. Bind each automated criterion to a unique top-level Node test using an array of file and exact test name. Set implemented only when the behavior exists. An unbound automated criterion remains outstanding. Shared test names are allowed across criteria only when each assertion has been reviewed.

- **node project.mjs status --json** reruns the suite and reports the revision, dirty state and live evidence. The tracked [snapshot](verification.json) contains deterministic input digests and outcomes. Its scope is the current branch.
- **node project.mjs verify ID** runs the full suite, reports this requirement and exits nonzero for outstanding checks.
- **node project.mjs finish ID** runs the suite and refreshes the CSV, Markdown and verification snapshot. It prints a handoff for the PR. Pending manual work gives a nonzero exit and remains visible. Failures prevent writing a green snapshot. Use **node project.mjs build** for documentation and registry maintenance.
- **node --test**, **node check.mjs** and **node project.mjs check** must pass before handoff. The last command checks generated files byte for byte. CI also compares approved criteria to the PR base. Keep stable keys. Treat policy changes and removal of checks as separate review decisions.
- **node project.mjs release** reports unresolved musts and exits nonzero until all pass. This is a check only. It never deploys, merges or sends messages.

Review the diff, stage only reviewed project files, commit and verify the clean revision. Push the reserved branch and open a focused PR against main. Include the base, tested revision, exact checks, observations, unresolved work and next step. For multiple authorized tasks, refresh from main before each claim. Do not depend on unmerged work. The CLI runs on invocation. It never launches agents on a timer.

## Manual checks and evidence

For UI work regenerate Preview.html and check narrow and wide layouts. Record actual phone trials separately. A simulated pass cannot satisfy a manual criterion.

After a real trial add a reviewed JSON file at **docs/evidence/ID-key.json**. Use id, key, digest from the tested item, revision (full tested commit SHA), date (YYYY-MM-DD), environment, procedure matching the criterion, outcome (pass or fail) and reference to a non-sensitive trial record. The digest covers the requirement, declared source and test files and prerequisite digests. Include all relevant paths. Check the impact of changes outside declared paths during review. Changed inputs require a new trial. Never include private records, screenshots or keys.

## Migration notes

All 22 initial CSV definitions are preserved. Imported labels are historical. PICK-01 is in review because the selector-only wording conflicts with the owner exception. No application permissions changed. The preview assertions for EXP-02 and HOME-01 give partial evidence only. Keep existing UI and hosting checks pending until exercised.

If the OPS-02 restore PR merges separately, reconcile its changes in JSON. Add restore.mjs to its paths, bind the full restore test in tests/app.test.mjs, confirm behavior and regenerate. Never resolve generated-file conflicts by discarding a branch's requirements. The map covers product scope. Workflow milestones are tracked by their own tests and PRs.
