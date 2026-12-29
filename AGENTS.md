# Album Club

This is the single source of development instructions for every agent. Apply it
in fresh chats and resumed work. For questions, audit without changing files.
For development, follow the complete cycle below unless the user narrows it.

## Start and choose one outcome

1. Read README.md, docs/architecture.md, docs/PROJECT_STATE.md and
   docs/requirements.json (docs/requirements.csv is generated). Inspect git
   status, recent commits and local diffs.
   Confirm origin is https://github.com/Spencer-Norwick/Album_Club.git and
   fetch origin main. Check open PRs for overlapping work. Preserve unrelated
   edits and use a separate worktree if needed. Start a focused codex/ branch
   from current origin/main or resume the matching branch.
2. Run node tools/run-tests.mjs, then node check.mjs open and node project.mjs
   next. An explicit task takes precedence. For “do the next important thing”,
   fix a confirmed failing baseline or regression first, then take the first
   actionable row.
   Order is must, should, could. Within each priority take open before review,
   then CSV order. For review, verify the stated criterion before changing code.
   State the ID and observable acceptance check before implementation.
3. Reassess blocked work when new evidence or access arrives. Maintain exactly
   one line in docs/PROJECT_STATE.md beginning with "Blocked IDs: " followed by
   space-separated IDs or "none". Give reasons and unblock steps under Active
   Problems. Skip tasks needing unavailable hardware, authorization, user
   decisions or dependencies. Record newly discovered blockers and continue to
   the next feasible row. If none remain, report what would unblock progress.
   Do not invent scope. Add a stable ID and verification for new requested
   behavior and register its capability in tools/map.mjs if needed.

## Build and verify

- Use Node 24.2+. Check the baseline, then write a failing acceptance or
  regression test for changed behavior. Use top-level test('ID description', ...)
  in tests/*.test.mjs. Assert outcomes and relevant failure cases. Keep changes
  small and reversible. Review authorization, isolation, input validation,
  accessibility, compatibility and recovery. Preserve existing exports.
- Use fictional data only. Never commit personal records, private images,
  credentials, local databases or unapproved art. No paid dependencies or
  infrastructure. Deployments, releases, invitations, key distribution and
  real reminder sends need separate explicit user direction.
- For UI changes consult docs/board.html and public/style.css, regenerate
  Preview.html with node preview.mjs and exercise the affected flow at 375 and
  1280 px. Record actual results. Keep device, human and live checks separate.
- Maintain docs/requirements.json as the canonical ledger. docs/requirements.csv
  and docs/progress.md are generated. Use open for unfinished work, review for
  implemented work awaiting evidence and tested only after all stated criteria
  pass from exact Node test reporter events or fresh reviewed manual records
  under docs/evidence/ (see docs/evidence/README.md). Never infer manual results
  from automation. Remove resolved blockers. Run node tools/run-tests.mjs, then
  node project.mjs build after ledger or evidence edits. Never hand-edit the
  generated CSV or progress map.
- Update docs/PROJECT_STATE.md on every PR with objective, evidence, unresolved
  checks and one next action. Refresh relevant user docs. Run focused tests,
  node tools/run-tests.mjs, node check.mjs, node project.mjs check and
  node project.mjs next. Fix failures before integration. Do not weaken checks
  to get a pass.

## Deliver

1. Review the entire diff and git diff --check. Stage only reviewed paths.
   Inspect git diff --cached and git diff --cached --check. Run
   node project.mjs changes against fetched origin/main after staging new files.
   Every PR needs a handoff. JS or SQL implementation edits also require a
   changed test file, and approved criteria cannot be removed or changed without
   a recorded reason in criterionChanges. Inspect actual coverage even when the
   check passes.
2. Commit, push the task branch and open or update a PR with ID, acceptance
   evidence, risks and outstanding manual checks. Routine integration is
   authorized unless the user requests local-only, draft or deferred delivery.
   Fetch again and review the final PR diff. Resolve conflicts safely and retest
   after changes. Wait for all checks and required reviews. Merge the reviewed
   head explicitly via PR. Never enable auto-merge, bypass protections, force
   push, rewrite shared history or discard work.
3. Verify the merged SHA on remote main, fast-forward local main and inspect
   status. Report PR and commit links, checks, limitations and next action.
   If blocked, preserve a reviewable checkpoint and specify what is local,
   pushed or merged and the exact remaining dependency. Never claim delivery
   from local checks alone.

## On-demand launch batches

Work one approved outcome, or up to three related small fixes, sequentially.
Reuse existing scripts and tools before adding code. Avoid speculative changes.
After a failed check, make one focused correction; if it still fails, surface
the persistent failure without weakening checks. Stop for a demo, decision,
permission, or an empty queue. Do not poll in the background.

The canonical ledger queue, with stable IDs and verifiable criteria, comes
before offline recap work and preserves all approved requirements. For the
Jan 4, 2027 launch, work in this order:

1. `META-01` · Album search, release metadata, and automatic front artwork.
2. `META-02` · Search quality and reliability with shared Artist and Album fields.
3. `LINK-01` · Tracklists, favorite tracks and streaming links (tested).
4. `JOIN-01` · Member onboarding and key management (tested).
5. `HIST-01` · Capture album activity before more writes can lose history.
6. `HIST-02` · Show permitted history on current and past album cards.
7. `MOBILE-01` · Include History in mobile usability and polish.
8. `ARCH-02` · Rehearse the launch and restore a full season including events.

The existing Batch 1.1 authorization covers only `META-02`. Select each
remaining batch separately. This plan authorizes no runtime changes or deployment.

For album work, read the planned history section in docs/architecture.md.
Before implementing HIST-01, enumerate album actions in both views and the
Worker, including owner overrides and removals. Add regression tests for each
write path and register exact reporter names in the ledger. Once capture lands,
extend it with every new album action, including future LINK-01 changes.
Use the same events for HIST-02 and offline WRAP-01. Use deterministic code for attribution and
counts. Keep model-assisted development on fictional fixtures only.
Use higher reasoning effort for schema migration, atomic writes, permissions
and restore review. Routine copy and fixture work can use a lighter model.
Run the same validation gates regardless of model choice.
