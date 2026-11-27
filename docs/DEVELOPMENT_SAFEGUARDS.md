# Development safeguards and audit handoff

Recorded 21 November 2026. This is a lightweight manual workflow, backed by existing tests. It is not an automated guarantee. Persistent rules are in `../AGENTS.md`; the behavior inventory and stable feature IDs are in `../FEATURES.md`.

## What already protects the project

- 284 application tests covering orchestration/retries/cancellation, source and URL selection, transcript providers, extraction/citations, split decisions, synthesis/token budgets/cache reuse, research scopes/evidence, FPL registry/squad/fixtures, public-mode boundaries and repository-secret scanners. All 284 were rerun and passed during this audit.
- `npm run lint`, `npm run typecheck` and separate production/public build commands. Existence of these commands does not mean they run automatically. Lint/typecheck/build passed during the immediately preceding setup milestone; this documentation audit reran tests only and did not rebuild.
- Versioned Supabase migrations and 15 SQL test files under `supabase/tests/database` (plus their synthetic include fixture). Constraints include unique source/external episode IDs, transcript hashes, guarded run concurrency and monotonic checkpoints. SQL tests and deployed schema parity were not verified in this audit. Never use `db:reset` against a data-bearing database as regression verification.
- Historical browser, HTTP, public-release and secret-audit reports under `docs/`, with repeatable public audit scripts under `scripts/`. Historical reports have specific dates/modes and do not prove current private UI behavior.
- Git history, ignored environment/secrets/local research snapshots and separate development/daily-use checkouts. The two checkouts isolate files and dependencies, **not their shared Supabase data**.
- Existing architecture/data/provenance/idempotency requirements in AGENTS.md. New preservation rules now explicitly connect changes to the feature inventory and require a final diff review.

## Audit result and evidence limits

Development base: `171821b` (`origin/main` and local `main` point there), with an initially **detached HEAD**. Eight commits were reachable from available branches; no network fetch or remote-account inspection was performed. Many UI milestones first appear bundled in `cb38a6a`, so history cannot identify every intermediate change or prove that a remembered uncommitted view never existed.

Read-only GET checks against port 2001 completed successfully for `/`, `/intelligence`, `/intelligence/briefings`, `/ask`, `/players`, `/fixtures`, `/squad`, `/sources`, `/settings` and `/analyses`. All returned 200, without the specific unavailable/error markers scanned by the audit. They were server-render checks, not browser interaction or external-data accuracy tests. `/fixtures` rendered 20 team rows, 160 cells, 54 highlighted cells and 11 rule-label groups; `/players` rendered its `/fixtures` link. The user subsequently confirmed this fixture-difficulty table is the reported games-with-streaks feature. It is present; discoverability remains a concern rather than an established code removal. See FIX-01 and GAP-01 in FEATURES.md for the remaining verification limits.

Tests: 284 passed, 0 failed. No production build, provider ingestion, paid generation, refresh POST, schema migration, publication, database reset, restore, commit, push or branch change was performed. No live SQL integration, full browser/keyboard/mobile traversal, public deployment audit, provider-access test, current FPL comparison or database backup/restore exercise was performed. Check detailed feature statuses instead of converting these limited results into a blanket “everything works.”

Local reproducibility artifacts are ignored under `.local-runtime`: `regression-audit.mjs`, `regression-audit-http.json`, `regression-audit-tests.log` and `regression-audit-baseline.json`. They are audit aids, not a new maintained CI suite. The permanent aggregate results are recorded here and in FEATURES.md. Application/config/test/script contents were hashed before documentation changes and checked afterward to distinguish this task from pre-existing edits.

## Uncommitted baseline that must be preserved

These paths were already modified at the start of this audit:

```text
.gitignore
AGENTS.md
app/squad/page.tsx
app/squad/squad-view.tsx
docs/BUILD_STATUS.md
docs/PUBLIC_DEPLOYMENT.md
lib/fpl-entry/selection-repository.ts
lib/public-snapshot/storage.ts
package-lock.json
package.json
scripts/build-public.mjs
scripts/check-public-bundle.ts
scripts/start-fpl-app.ps1
```

These files were already untracked:

```text
docs/LOCAL_DEVELOPMENT.md
lib/public-snapshot/database.ts
scripts/local-server.mjs
supabase/migrations/20261103223000_public_research_views.sql
```

They cover multiple milestones: restricted public database reads, the Next.js patch and squad error presentation, and independent local runtime setup. The audit only extends the existing AGENTS.md and BUILD_STATUS.md, adds FEATURES.md and this document, and creates ignored local audit artifacts. Do not mistake all working-tree changes for the latest conversation's implementation. This manifest is historical; inspect fresh status at the next task.

## Recommended checkpoint and branching workflow

Before the next application change, name a development branch and make a **reviewed baseline checkpoint** of the accumulated work. This audit recommends those steps but deliberately has not executed them.

1. Confirm the directory is the development checkout on port 2001. Read `git status --short`, `git log -5 --oneline`, `git diff --stat`, `git diff` and `git diff --cached`. Include untracked source files in review; ordinary diff does not show their contents. Check ignored files separately by name and never print credentials.
2. From this detached checkout, `git switch -c codex/development-baseline` gives the current revision a branch name without discarding working changes. **Creating the branch alone does not save uncommitted work.** If the branch exists or checkout conditions differ, inspect and choose an unused name rather than resetting/replacing it.
3. Review all accumulated milestones and explicitly stage only approved paths with `git add -- <reviewed paths>`. Review `git diff --cached --stat`, `git diff --cached`, and `git diff --cached --check`. Include required new implementation files/migrations so the checkpoint can reproduce the app. Keep unrelated work separate; never use a blanket add or reset to simplify this review.
4. After relevant checks and user authorization to commit, create a local checkpoint commit. Record its hash in the handoff. This audit's green baseline includes ignored local snapshot fixtures; a clean checkout still needs documented local configuration/data setup. Never stage `.env.local`, `.local-runtime`, research/transcript archives, tokens or database backups. Git does not back up Supabase records, ignored configuration or applied schema state.
5. For each focused feature, create a short-lived `codex/<feature-name>` branch **from the reviewed baseline**, finish and verify that task, and commit it separately when authorized. Avoid stacking unrelated uncommitted feature work or having two conversations edit the same files at once.
6. For truly parallel conversations, give each an isolated worktree/branch and a clear feature scope based on a known checkpoint. Dirty files are not automatically inherited by a new worktree. Coordinate shared migrations and live data writes. Hand off completed commits for reviewed integration instead of copying entire folders over one another.
7. Daily-use promotion is separate: review the tested source changes, finish any active processing, transfer only intended changes to the daily-use checkout, then deliberately rebuild/restart it. Follow `LOCAL_DEVELOPMENT.md`. Public deployment is another separate action; the existing Git/Vercel integration can deploy a push to main. A local checkpoint is not permission to push, publish or migrate.

Do not force-push, rebase/reset shared history, discard edits, overwrite another worktree's files, or stash someone else's unfinished work to make this procedure easier. If staging contains unexpected work, stop and explain it; do not automatically unstage or replace it.

## Change and regression checklist

Before code changes:

- Name the requested outcome, affected feature IDs, entry points and shared components/repositories. List existing behavior to preserve, including secondary links and API/data contracts.
- Identify current errors, uncommitted files and evidence gaps. Reproduce a defect before attempting a fix when possible. If this is an audit-only or documentation-only task, do not change application code or rebuild.
- For disappearance reports, check navigation, direct route, private/public capability rules, data availability/freshness and historical changes separately. Explain conflicts before removing/replacing existing functionality.

During implementation:

- Make focused changes. Retain empty/error/stale states, keyboard support, mobile behavior, dates/filters and citations. Preserve old data and idempotent retry behavior.
- Add a regression test for important changed behavior when feasible. Test what a user can reach and see as well as the underlying calculation. Do not delete or weaken a test to hide an unexplained failure.
- Keep real paid/mutating operations out of routine QA. Prefer existing fixture tests, injected adapters and read-only local checks. A shared development database is still real data.

Before handoff:

- Run the relevant existing tests and lint/typecheck for application changes; run a production build only when appropriate and authorized. For shared shell/routing/data changes, broaden the check to dependent pages. Record skipped checks and reasons.
- Verify the affected journeys below using representative data or a clearly labelled fixture. A success HTTP response with an empty/error fallback is not functional verification.
- Inspect `git diff --stat`, `git diff`, `git diff --cached` and `git diff --check`, and review new files. Compare against the starting status and look specifically for unrelated removals and dropped controls, links, response fields or test assertions.
- Update FEATURES.md and BUILD_STATUS.md with accurate, scoped evidence. Report remaining failures/uncertainty without silently reducing scope.

| Change area | Minimum feature checks |
| --- | --- |
| Shell/navigation/styles | UI-01 plus links to all primary destinations; Players → Fixtures, Ask → Saved analyses, Intelligence → Briefings; desktop collapse and mobile drawer/keyboard; check both capability modes when changed. |
| Fixtures | FIX-01: populated team rows/opponents/H-A/GW/FDR; exact 3/5-match rules, overlapping highlights and labels; fixture-link discovery; stale/empty states; distinguish squad NEXT_THREE/GW/blank/DGW logic. |
| Entity/squad research | ENT-01/02 and SQUAD-01/02/03: search, filters/URL state, canonical links, all 15 picks/ordered bench/C-VC, fixture selector, My Team shortcuts and citations. |
| Processing/providers | SRC-01/02 and DATA-01/02/03/04: checkpoints, external-ID deduplication, retained transcripts/completed episodes, retry/pause/cancel/dismiss, progress errors and source selection. |
| Synthesis/chat | INT-02/03, ASK-01/02 and DATA-04/05: explicit invocation, scope/date semantics, grounded citations and split support, original evidence, cache invalidation/reuse and saved history. |
| Settings/FPL refresh | SET-01, AI-01 and DATA-06: prompt protection/reset, error recovery, official observations, no implicit changes to saved entry or evidence. |
| Public data/capabilities | PUB-01/02/03: deny writes/paid providers, restrict requests, protect secrets, optional squad, retained private behavior, correct snapshot/database reader mode. |
| Transfer planning and financial AI | FIN-01, RULE-01, PLAN-01/02/03, ASK-04 and FIX-02: exact tenths and owned selling values; confirmed/manual versus API provenance; immutable baselines/revisions; future replay, rollover, hits and chip windows; Free Hit squad/bank reversion; price/baseline/deadline warnings; same-position selection and retained My Squad links; active-plan-only context and deterministic approval before model reasoning. Use isolated fixtures/synthetic records, not guessed real-manager finances. See TRANSFER_PLANNER.md. |

## Future conversation handoff

Use a short handoff like this:

```text
Workspace / branch / starting checkpoint:
Requested change and affected feature IDs:
Pre-existing edits left intact:
Files and behavior changed:
Existing behavior preserved:
Checks run and results (date, mode, fixtures/live):
Skipped checks, known defects and unresolved risks:
Current commit / uncommitted status:
Next task or promotion status:
```

Suggested opening instruction for a new feature conversation:

> Work in the port-2001 development checkout. Read AGENTS.md and FEATURES.md, inspect the current status and checkpoint, identify affected feature IDs, and preserve other functionality. Make only the requested change, verify affected journeys, review the diff and update the inventory/handoff. Do not touch the daily-use app or shared data unless required and authorized.

## Safeguards not installed in this milestone

No mandatory Git hooks, CI workflows, branch protections, screenshot approval gates, new application tests or schema safeguards were installed. The foundation is persistent instructions, a status/evidence inventory, existing tests, explicit diff review and a checkpoint/handoff procedure. A future focused task could add browser regression coverage for navigation and populated fixtures, and CI for lint/typecheck/tests, using safe synthetic fixtures rather than relying on the owner's ignored snapshot files. Those improvements should not be mistaken for current enforcement.

## Checkpoint update — 27 November 2026

The planner/fixture-context work now has an authorized reviewed checkpoint on `codex/fixture-ai-context`, published to GitHub, and is promoted to daily-use port 3000. Keep subsequent feature commits focused. Main/public production were not advanced. The daily-use checkout retains its prior unrelated edits plus this reviewed source overlay; do not reset/clean it to match main. Private rollback source/build files live under ignored `.local-runtime/releases/20261127-planner/`. Git does not back up the shared Supabase database or private configuration. The unrelated public database-reader work remains unstaged/uncommitted and needs its own review/release.
