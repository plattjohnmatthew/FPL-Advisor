# Transfer planner: financial foundation, scenarios, UI and AI context

Implemented in the port-2001 development checkout, 21 November 2026. These are four sequential milestones, requested together during implementation. The original port-3000 production build has not been promoted or restarted.

## Verified data sources

The live API was inspected on 21 November 2026 using unauthenticated GET requests. Schema/status evidence is retained locally in ignored `.local-runtime/financial-api-probe.json`; it contains field names and public game settings, not manager financial values or credentials.

| Endpoint | Observed result | Usable data / limitation |
| --- | --- | --- |
| `/api/bootstrap-static/` | 200; season begins in August 2026; 38 events | `elements.id`, `team`, `element_type`, `now_cost` (integer tenths), `can_transact`, `can_select`, `removed`; team and position registries; `events.id/deadline_time/is_current/is_next`; quotas, club limit, transfer cap, banked-transfer cap and chip windows. |
| `/api/fixtures/` | 200 | IDs, `event`, `kickoff_time`, home/away clubs, home/away difficulty, started/finished flags. |
| `/api/entry/{entryId}/` | 200 | `last_deadline_bank`, `last_deadline_value`, `last_deadline_total_transfers`, `current_event`. These are deadline observations, not an authenticated current financial state. |
| `/api/entry/{entryId}/history/` | 200 | Historical per-event bank/value/transfers/hits, and played chips (`name/time/event`). Does not prove remaining current free transfers or current chip availability. |
| `/api/entry/{entryId}/event/{gw}/picks/` | 200 | Public post-deadline picks, captain/vice and historical `entry_history.bank/value/event_transfers/event_transfers_cost`. No per-owned-player purchase or selling prices were present. It may omit moves since that deadline. |
| `/api/my-team/{entryId}/` | 403 without authentication | Current finance/purchase/selling/free-transfer/private pick response fields were **not observed**. No authenticated shape is assumed or supported by this milestone. |

Current exact bank, ownership since the deadline, owned purchase/selling values, remaining free transfers and chip availability therefore use explicit **MANUAL** confirmation. The application does not treat public historical bank/picks/chip records as an exact current account state. It does not store FPL usernames/passwords/cookies/tokens or automate login. This is the selected safe fallback, rather than a fragile authenticated adapter.

Existing `fpl_players.current_price` uses £m decimals for the older research/pitch interfaces. Planner boundaries convert these to exact integer tenths; existing research price contracts were preserved. Public `now_cost` is already tenths. Example: planner value `75` is £7.5m. Purchase, selling and market values are separate. A missing purchase price is allowed when actual selling value is confirmed, but later price-change validation is qualified when the purchase basis is unknown.

## Rule verification

The current API exposes 15-player quotas (2 GK, 5 DEF, 5 MID, 3 FWD), three per club, a regular transfer cap of 20, and `max_extra_free_transfers=4` (five including the ordinary free transfer). These are saved as season configuration. Chip validity comes from each bootstrap chip's `start_event` and `stop_event`, not hand-written calendar cutoffs.

Narrative semantics were checked against the Premier League's current-season articles: [transfer allowance, hits, positions and prices](https://www.premierleague.com/en/news/2174907/1000), [2026/27 chip windows and Free Hit restrictions](https://www.premierleague.com/en/news/4679879/whats-happening-with-fpl-chips-in-202627), [banked transfers on chips](https://www.premierleague.com/en/news/2174900), and [current chip guidance](https://www.premierleague.com/en/news/4362085).

The implementation uses four points per extra transfer. Wildcard permits permanent changes without transfer hits; Free Hit changes the squad/bank temporarily and restores the prior permanent state next week. Banked transfers are retained on those chip weeks. Team chips do not waive affordability or transfer hits. Each chip has one instance in each API-defined half-season window. Only one chip may be used per Gameweek, and Free Hit cannot be used in consecutive Gameweeks, including across the half-season boundary. Selling profit uses the verified half-profit rule, rounded down in tenths; losses use the lower market value.

API deadlines can differ from editorial calendar text. The saved event IDs/deadlines are used rather than copying an article's dates. `rulesFromBootstrap` currently accepts only the reviewed 2026/27 season and rejects unsupported season/rule overrides. A future season requires explicit review and a new configuration/parser version. Unknown or unsupported rules do not silently become valid planning assumptions.

## Storage and price provenance

Three additive migrations were applied:

- `20261121103000_transfer_planner_foundation.sql`: private tables, transactional save functions, plan history and immutable baseline guard.
- `20261121113000_planner_configuration_guards.sql`: configuration-compatible FT storage bound and unique unarchived scenario names per entry.
- `20261121120000_planner_snapshot_guards.sql`: reject updates to previously saved manager/player-finance snapshots; manual edits append new records.

| Table | Purpose |
| --- | --- |
| `fpl_rule_sets` | Verified season configuration, source and observation time. Plans retain their own rule snapshot. |
| `fpl_events` | Canonical event IDs and deadlines from public bootstrap. |
| `fpl_manager_state` | Append-only manual financial/squad confirmations: entry, optional public squad seed reference, season/planning Gameweek, bank, remaining FTs, previous Free Hit, per-window chip state, source, timestamp. |
| `fpl_squad_financials` | Fifteen per-confirmation player records. Purchase/selling/observed market are integer columns; manual and API source labels remain distinct. Player metadata/slot/captaincy are snapshotted. |
| `transfer_plans` | Scenario header, immutable full financial baseline/rules, ordered Gameweek action JSON, revision, soft archive and Active-for-AI flag; separate current-price revalidation metadata. |
| `transfer_plan_revisions` | Append-only action/name/archive/active history for each saved revision. |

Gameweek actions and their ordered transfer arrays are a single transactional document, rather than separate mutable Gameweek/transfer tables. This avoids partial saves and unnecessary duplicated projected bank/FT/hit records. `getPlannedSquad` and `projectPlan` deterministically replay the document; computed states are derived from its immutable baseline. Action-array order supplies transfer sequence within a Gameweek batch. Repeated/circular same-Gameweek churn is conservatively unsupported rather than treated as approved.

Finance snapshots can start from the existing public squad but allow manual confirmation/correction of all 15 IDs. They never rewrite public squad snapshots. New finance confirmations do not rebase old scenarios. Create a new scenario from the current confirmation to rebase explicitly; no automatic rebase or dedicated rebase action is implemented.

New incoming prices default to the saved observed market price. Existing moves preserve their original price assumptions on subsequent saves. Future prices are not predicted. Current-price replay is separate and propagates changes through successive weeks, including sale proceeds and Free Hit restoration. It reports differences and shortfalls without overwriting assumptions. Refreshing FPL data in the development implementation revalidates unarchived plans; opening/reloading a plan also recomputes against saved current prices. The old daily-use build needs promotion before it can run the new sync hook; development reads still revalidate prices refreshed by that older build.

## Deterministic service contracts

`lib/planner/engine.ts` centralises composition, distinct players, same-position swaps, club caps, affordability using owned selling values, FTs/hits, rollover and chips. Results are `VALID`, `WARNING` or `INVALID`, with codes/messages and actionable budget/club/position metadata. Hits are allowed by default and displayed; callers can explicitly disallow them. Unavailable chips, unknown selling values, invalid composition and prior invalid Gameweeks are never treated as valid.

`bankAfter` and player values retain saved scenario assumptions. `currentPriceBankAfter`/current selling comparisons are separate current-price replay values. Future outcomes remain uncertain even if modelled rules pass. Changed real financial snapshots produce baseline-drift warnings; financial chat approvals require a matching/current baseline. This preserves history while preventing old scenarios from masquerading as current facts.

`fixturesByTeam(teamId, fromGameweek, toGameweek)` exposes canonical opponents, H/A, GW, kickoff and difficulty. The planner calendar retains scheduled matches even after kickoff, so reviewing an older scenario does not incorrectly turn played fixtures into blanks. `fixtureHorizon` explicitly distinguishes singles/doubles/blanks and unavailable/stale data. It uses database fixture records, never transcript claims. The original fixture-run table and the non-planner squad calendar retain their existing behavior.

## Visual planner

Private route: `/planner`; sidebar label **Transfer Planner**. Players & Teams and My Squad link to it. A mapped player detail page shows confirmed ownership/active-plan arrival/sale badges and a planner action preselecting that candidate. The planner defaults to the Active-for-AI scenario, otherwise the most recently saved one.

First use:

1. Confirm the 15 current players, purchase prices if known, actual selling prices, bank, remaining FTs for the selected planning GW, captain/vice and chip availability.
2. Save the financial snapshot to Supabase. No bank/FT/selling values are guessed from market price or public deadline records.
3. Enter a distinct scenario name and choose **New plan**.
4. Choose a Gameweek, then a player on the reused squad pitch or **Plan transfer**. The replacement browser restricts to the outgoing position and supports name, club, exact-price, projected-ownership and recent-claim-stance filters.
5. Compare selling proceeds, bank, incoming cost and shortfall, future fixture chips and dated creator evidence. An unaffordable scenario may be explored/saved, but remains invalid.
6. Choose chips/notes and **Save plan**. The save state is explicit. Save/discard pending plan edits before switching scenarios or saving new finances.

The 6/8/12-GW timeline, previous/next controls, projected pitch/bench, planned-arrival markers, chip modes and visible financial summary share the existing UI system. The reused pitch's independent fixture selector is disabled only in planning mode, so fixtures stay aligned with the selected timeline GW; My Squad retains its original selector and research links. Same-position replacements preserve lineup slots/captaincy. Expand GW controls → Starting XI & bench to swap starters/reserves, set ordered outfield substitutes and choose distinct starting captain/vice-captain, then Save plan. Formation-invalid swaps are disabled. Slots 1–11 are the XI, slot 12 the reserve goalkeeper and 13–15 the outfield priority. Optional per-GW lineup actions persist through the existing action JSON/revision save path, replay after that week's transfers and carry forward until overridden. Free Hit restores the previous permanent squad and lineup. Old actions without lineup data retain their inherited order. Later explicit lineups referencing a transferred-out player must be corrected; the server rejects invalid lineup saves rather than silently rewriting future selections. These scenario choices never edit confirmed finances or submit a real FPL team.

Multiple scenarios support create, rename, duplicate, archive and Active-for-AI selection. Names are unique among unarchived plans. Concurrent saves use expected revisions and return a conflict rather than overwriting another conversation/tab. Archive is soft; no hard-delete/rebase UI is included. Financial and plan data persist in Supabase, not localStorage. No endpoint submits transfers or chip actions to FPL.

## AI integration

Ask and My Team load a canonical `FplManagerContext` only during an explicit chat request. It includes manually confirmed real state, separate current API market observations, chip windows/options, one active or explicitly named plan, bounded projected squads, deterministic checks, fixture horizon and limitations. Only one scenario is sent, not all saved plans or the market catalog.

Model input is a compact projection that omits database lineage, redundant rule/event records and repeated unused player metadata. The default horizon is six Gameweeks; explicitly requested future GWs are bounded to twelve in the model context. The service can replay the full season for individual checks. Existing insight result limits remain in force. Payload size grows with the chosen horizon/moves, but no full transcript corpus or all-plan dump is added.

My Team uses the confirmed manual roster when available, rather than silently falling back to older public picks. Relevant owned/planned-arrival names enter existing corpus retrieval without widening the user's chosen publication period. No transcript acquisition, extraction, briefing generation or FPL refresh occurs while answering planner questions.

Explicit, unambiguous English affordability pairs (e.g. Palmer for Rogers), rollover questions and chip eligibility use deterministic checks before the answer generator. Missing/ambiguous names, stale selling data, old finance baselines and missing manager data do not result in approval. Broader strategic questions use the supplied scenario/creator evidence; they are not a substitute for putting an exact move through the engine.

Engine checks replace any generated financial approval summary. Remaining creator interpretation is labelled and must retain creator evidence. Objective manager/plan IDs are validated separately from creator insight/official fixture IDs and never count as creator agreement. The response shows current facts, planned state and authoritative results separately. Saved answers retain the full context snapshot; a versioned fingerprint includes relevant financial/plan/market/rule state to prevent reuse of earlier answers that lacked these safeguards.

## Safety boundaries and verification

- New tables have RLS, no anon/authenticated grants and service-role-only write functions. Public mode denies planner reads/writes and AI before body parsing/database/provider work. The planner is hidden in public navigation; it is not published as a public personal-data page.
- Private planner POSTs reject unrelated origins. No FPL credentials or write endpoints were introduced.
- 33 new application regressions supplement the prior 295: exact money/selling semantics; composition/club/position/budget; FTs/hits/rollover; chips/Free Hit reversion; multi-GW propagation; frozen assumptions and current-price changes; baseline drift; public gating; AI checks/selection/retrieval/compact context; shared pitch rendering and legacy My Squad links. Full suite: 328 tests passed at the recorded verification point; final results are appended in BUILD_STATUS.md.
- Hosted Supabase tests used a separate synthetic entry and cleaned up only their own records. Verified financial service persistence/reload, financial/plan immutability, rename, duplicate independence, revision conflicts, single active plan, revision history, changed-current-state separation and soft archive. Real manager finances were not fabricated or saved for QA.
- Live private smoke checks returned 200 for planner, planner API, players, squad, Ask and fixtures. The API returned all 672 saved players and recent persisted research summaries; the real manager state remained unset.
- Desktop (1440px) and mobile (390px) browser review verified setup layout, labelled inputs, disabled unconfirmed save/create controls, navigation, no horizontal overflow and no browser errors. Populated scenario rendering is covered by synthetic component tests; full interactive populated browser flows still need actual confirmed finances or an isolated browser fixture harness. No real-manager financial values were entered merely to run UI QA.
- pgTAP definitions were added, but the local SQL suite was not run: Docker/local Supabase is unavailable. Remote migrations and synthetic service/RPC checks succeeded; the CLI's Docker-dependent catalog-cache warning did not roll back their application.
- No real transfers, paid AI test calls, ingestion, production deployment, Git commit/push, or port-3000 source/build changes were made. These changes and earlier milestones remain uncommitted and need a reviewed checkpoint.

Lineup formation rules reviewed 27 November 2026 against [official team-management guidance](https://www.premierleague.com/en/news/2174899/fpl-basics-managing-your-team): 11 starters with one GK, at least three DEF, two MID and one FWD. Squad quotas supply the maxima. Engine validates all 15 unique projected IDs, reserve goalkeeper position and distinct starting captain/vice. No schema migration is needed for optional lineup fields in existing action documents.

### Pitch substitution interaction (27 November 2026)

In planner mode each pitch/bench player has a substitution icon. Select it, then click another eligible player/card/icon to swap slots. Selected and eligible players are outlined; all ineligible players darken and both their card and icon are disabled. The shared engine validator supplies eligibility, including formation, GK bench slot and starting captaincy constraints. Click the selected card/icon again, Cancel substitution, or Escape on a player control to cancel. A completed swap creates the same per-GW lineup action and unsaved state as the advanced editor; Save plan persists it. Normal card clicks outside substitution mode still open transfer research. My Squad has no substitution controls and retains research links. The previous advanced lineup/captain selectors remain available in the collapsed GW controls.
