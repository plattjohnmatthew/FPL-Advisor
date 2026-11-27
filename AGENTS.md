# AGENTS.md

## Project purpose

This repository contains a personal Fantasy Premier League research application. It monitors a predefined set of FPL YouTube and podcast sources.

When manually triggered, the application must:

1. Find episodes published since previous runs.
2. Obtain their transcripts.
3. Extract structured FPL insights.
4. Identify important split decisions and disagreements across sources.
5. Store the full historical corpus permanently.
6. Generate a summary of the latest processing run.
7. Answer natural-language questions against the full historical knowledge base.

## Fixed architecture decisions

Use:

- Next.js.
- TypeScript.
- Supabase Postgres as the persistent database.
- The OpenAI API for structured extraction, synthesis, and query interpretation.
- Vercel for eventual hosting.

Do not use unless this file is explicitly revised:

- SQLite.
- A vector database initially.
- Embeddings initially.
- Autonomous agents.
- Queues unless they become demonstrably necessary.
- Authentication initially.
- Multiple services where the Next.js application can handle the job.

## Data principles

- Retain the complete history permanently.
- Append new processing runs to the corpus. Never replace historical episodes or insights.
- Preserve provenance for every insight back to its source, episode, publication date, and transcript evidence where available.
- Treat creator opinions as claims, not objective facts.
- Transfer Planner scenarios are never real FPL writes. Preserve immutable finance/plan baselines and append-only revisions; financial edits create new confirmations, not silent rebases. Use integer tenths for all planner money, keep market/purchase/selling values distinct, and never substitute market value for owned selling proceeds. Confirmed manual state must retain MANUAL provenance/time; market observations retain API provenance/time. Unknown bank/FT/chip/selling values must not become guessed defaults or approvals.
- Keep transfer legality, affordability, hits, rollover, chip windows and Free Hit reversion in `lib/planner/engine.ts` and verified season configuration. Preserve the no-consecutive-Free-Hit rule across half-season boundaries. Check `docs/TRANSFER_PLANNER.md` before changing these rules. AI may explain deterministic results but must not override them; cached answers must include current planner/financial context. Never introduce FPL password storage or real-transfer endpoints as a shortcut.
- Ask and My Team may use saved official fixtures as a separate, attributable context source. Reuse the fixture-run rules in `lib/fpl/fixture-runs.ts`; never count official fixtures as creator agreement or invent creator citations for fixture facts. Preserve saved observation dates, stale/unavailable warnings, the bounded upcoming-match horizon and the distinction from historical creator-research scopes. Saved-answer reuse must include fixture and squad context, and saved answers must retain the official evidence snapshot they used. Do not refresh FPL or write to the database merely to load this context.
- Model split decisions as first-class derived records.
- Every split-decision record must capture:
  - The decision or question.
  - The competing positions.
  - The creators and insights supporting each position.
  - The reasoning for each position.
  - The unresolved question or implication.

## Processing principles

- Processing must be incremental and idempotent.
- Use source checkpoints, external episode IDs, processing runs, and per-episode processing state.
- Do not roll back completed episodes when another episode fails.
- Later runs must retry incomplete episodes without duplicating completed data.

## Product interface

The MVP should ultimately provide one simple main screen containing:

- A **Process new episodes** button.
- Current or latest processing status.
- The latest run summary and insights.
- Split decisions.
- A chat interface that queries all historical knowledge.

## Engineering workflow

- Prefer the simplest implementation that meets the current milestone.
- Do not implement future milestones unless explicitly requested.
- Avoid placeholder architecture that adds complexity without current value.
- Before making changes:
  1. Inspect the relevant existing files.
  2. State a short implementation plan.
  3. Implement only the requested milestone.
  4. Run the appropriate lint, typecheck, and tests.
  5. Fix failures caused by the changes.
  6. Summarize exactly what changed.
- Update `docs/BUILD_STATUS.md` at the end of every milestone.

## Preserve features across conversations

- At the start of each task, read `FEATURES.md`, `docs/DEVELOPMENT_SAFEGUARDS.md`, the relevant current code/tests, and `git status --short`. Treat older build reports as historical evidence, not proof that a feature still works.
- Work in the development checkout serving port 2001. The original checkout serves the stable daily-use build on port 3000. Do not edit, install dependencies in, rebuild or restart the daily-use copy as part of an ordinary development task. Both copies share Supabase: schema changes and data writes are not isolated by the worktree.
- Preserve existing functionality unless the user explicitly requests its removal or replacement. This includes secondary routes and links, filters and URL state, empty/error states, keyboard/mobile behavior, provenance, fixture runs, saved analyses, processing recovery and public/private boundaries.
- Before modifying application code, name the affected feature IDs from `FEATURES.md`, their entry points, shared dependencies and regression checks in a short plan. For a reported missing feature, first distinguish removed code from hidden navigation, missing/stale data, configuration, route errors and intentional mode restrictions.
- Prefer focused edits. Do not rewrite whole files/components or silently remove behavior to simplify implementation. If a new requirement conflicts with an existing feature, explain the conflict and obtain the user's decision before removing or replacing that feature.
- Preserve pre-existing uncommitted changes and their staging. Do not reset, clean, force-push, overwrite unrelated work, or automatically stash it. Review all checkpoint contents explicitly; never use `git add .` as an unreviewed checkpoint. A commit does not back up the database or ignored local configuration.
- Before changing behavior on a detached checkout or one containing accumulated unrelated milestones, identify a safe named-branch/checkpoint plan using `docs/DEVELOPMENT_SAFEGUARDS.md`. Do not treat creating a branch as saving uncommitted files. Do not commit or push unless requested.
- After implementation, run relevant regression tests, lint and typecheck; run a production build when appropriate and authorized. Never rebuild during an audit-only task. Verify affected user journeys, including navigation to the feature, representative populated data and failure/empty states. Add a meaningful regression test for important behavior where feasible, especially when fixing a defect. A test of a helper alone does not verify the feature remains reachable or rendered.
- State exactly which checks ran, which passed/failed, and which were not run. An HTTP 200 or the existence of a component is not sufficient evidence that an entire feature works. Do not launch paid processing, generation, publication or database mutations solely for QA without the corresponding authorization.
- Review the final Git diff, including new files and `git diff --check`, against the starting status. Look for lost UI controls, routes/links, response fields, tests, data writes and unrelated changes. Separate pre-existing edits from the current task.
- Update `FEATURES.md` when feature behavior, status, entry points or regression coverage changes. Update `docs/BUILD_STATUS.md` with the milestone outcome, remaining risks and verification limits. Use the handoff template in `docs/DEVELOPMENT_SAFEGUARDS.md` so another conversation can continue without relying on chat history.
- Keep Next.js's generated rules block below intact. These preservation rules live outside it so regeneration does not replace them.


<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
