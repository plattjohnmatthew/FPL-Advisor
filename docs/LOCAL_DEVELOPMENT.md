# Local daily use and development

- Daily use: http://localhost:3000, production server in `C:\Users\John\Documents\ChatGPT\FPL expert analyser`.
- Development: http://localhost:2001, separate checkout in `C:\Users\John\.codex\worktrees\fpl-development\FPL expert analyser`.

Make ongoing code changes in the development checkout. It has independent dependencies, environment configuration and build output. The private `.env.local` was copied locally and remains ignored by Git. Both copies currently use the same Supabase project, so processing, saved settings and database migrations affect shared data. Run ingestion only from the daily-use app.

From the development checkout, run `npm run dev:2001`, or launch `scripts/start-fpl-app.ps1 -Development`. From the daily-use checkout, run `npm run start:daily`, or use the existing desktop shortcut. The default desktop launcher now starts the production server rather than the development server. Launcher logs are in the ignored `.local-runtime` directory.

To release a tested change locally, wait for processing to finish, review and transfer the intended source changes to the daily-use checkout, stop its production server, run `npm run build:daily`, then restart it with `npm run start:daily`. Do not install packages or replace build output in a running daily-use copy. Public Vercel deployment remains a separate explicit action.

## Private release — 27 November 2026

The reviewed transfer planner release is promoted to the daily-use checkout on port 3000; port 2001 remains the development checkout. It includes confirmed financial persistence, scenarios/chips, separate AI/official context, expandable panels, saved starting XI/bench/captaincy and pitch substitution icons. Existing shared Supabase planner migrations were already applied; promotion does not refresh or rewrite team, plan or research data.

The previous daily-use source files and production build are retained locally under `.local-runtime/releases/20261127-planner/` (ignored, never committed). A dependency reinstall was unnecessary because both lockfiles were byte-identical. On a rollback, stop only port 3000, restore the retained build with its matching backed-up source, and restart `npm run start:daily`; inspect the recorded file manifest first, preserve later user edits, and never reset Supabase. Do not delete the development worktree or database records.

The source checkpoint is published on `codex/fixture-ai-context`, not main. Public Vercel production and published research data are unchanged. Pre-existing unrelated public database-reader edits remain uncommitted in both local checkouts. The package manifest retains its existing `postgres` dependency, but the reader implementation is outside this planner checkpoint. Do not merge the branch into main as an assumed part of local promotion.

Promoted application checkpoint: [`b3d8a75`](https://github.com/plattjohnmatthew/FPL-Advisor/commit/b3d8a75), pushed to `codex/fixture-ai-context`. The documentation follow-up on the same branch records the completed release.
