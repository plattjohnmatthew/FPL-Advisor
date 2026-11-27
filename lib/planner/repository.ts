import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { collectDatabasePages } from "@/lib/supabase/pagination";
import { FplSelectedEntryRepository } from "@/lib/fpl-entry/selection-repository";
import { FplSquadRepository } from "@/lib/fpl-entry/repository";
import { loadPlannerFixtureCalendar } from "./fixtures";
import { FinanceInputSchema, priceToTenths, type ManagerState, type PlannerPlayer, type PlannerRules, type TransferPlan, type ActionInput, type PlanAction } from "./types";
import { projectPlan, validateTransfers } from "./engine";
import { recommendationStance } from "@/lib/opinions/aggregation";
import { fixtureHorizon } from "./fixture-model";

export type CandidateResearch = { entityId: string; sentiment: string; count: number; claims: Array<{ claim: string; creator: string; episodeId: string; insightId: string; date: string }> };
export async function loadPlannerResearch(): Promise<Record<number, CandidateResearch>> {
  const db = createSupabaseServerClient();
  const entityRows = await collectDatabasePages((from, to) => db.from("entities").select("id,external_fpl_id").eq("type", "PLAYER").not("external_fpl_id", "is", null).order("id").range(from, to), "Entity mappings unavailable");
  const map = new Map(entityRows.map(e => [String(e.id), Number(e.external_fpl_id)]));
  const rows = await collectDatabasePages((from, to) => db.from("insight_entities").select("entity_id,insights!inner(id,claim,recommendation,episodes!inner(id,published_at,sources(name)))").gte("insights.episodes.published_at", new Date(Date.now() - 14 * 86400000).toISOString()).order("entity_id").order("insight_id").range(from, to), "Recent research unavailable");
  type Claim = { id: string; claim: string; recommendation: string; episodes: { id: string; published_at: string; sources: { name: string } } };
  const result: Record<number, CandidateResearch> = {};
  const stances = new Map<number, Set<string>>();
  for (const row of rows) {
    const id = map.get(String(row.entity_id)); if (!id) continue;
    const c = row.insights as unknown as Claim;
    const item = result[id] ??= { entityId: String(row.entity_id), sentiment: "NEUTRAL", count: 0, claims: [] };
    item.count++; item.claims.push({ claim: c.claim, creator: c.episodes.sources.name, episodeId: c.episodes.id, insightId: c.id, date: c.episodes.published_at });
    const values = stances.get(id) ?? new Set<string>(); values.add(recommendationStance(c.recommendation)); stances.set(id, values);
    item.sentiment = values.has("POSITIVE") && values.has("NEGATIVE") ? "MIXED" : values.has("POSITIVE") ? "POSITIVE" : values.has("NEGATIVE") ? "NEGATIVE" : "NEUTRAL";
  }
  for (const item of Object.values(result)) item.claims = item.claims.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);
  return result;
}

function fail(message: string | undefined) { if (message) throw new Error(message); }
export async function loadPlannerPlayers(): Promise<PlannerPlayer[]> {
  const db = createSupabaseServerClient();
  const rows = await collectDatabasePages((from, to) => db.from("fpl_players").select("fpl_player_id,canonical_name,web_name,fpl_team_id,position,current_price,can_transact,removed,updated_at,fpl_teams(name)").order("fpl_player_id").range(from, to), "Player registry unavailable");
  return rows.map(row => ({ id: Number(row.fpl_player_id), name: String(row.canonical_name), teamId: Number(row.fpl_team_id), teamName: String((row.fpl_teams as unknown as { name: string })?.name ?? "Unknown"),
    position: row.position as PlannerPlayer["position"], marketPrice: priceToTenths(String(row.current_price)), purchasePrice: null, sellingPrice: null, observedAt: String(row.updated_at), canTransact: !!row.can_transact && !row.removed, slot: 0, captain: false, vice: false }));
}
export async function loadPlannerRules(): Promise<PlannerRules> {
  const { data, error } = await createSupabaseServerClient().from("fpl_rule_sets").select("rules").order("updated_at", { ascending: false }).limit(1).maybeSingle();
  fail(error?.message); if (!data) throw new Error("Planner rules are not saved. Refresh FPL data in Settings first."); return data.rules as PlannerRules;
}
export async function loadManagerState(entryId: number): Promise<ManagerState | null> {
  const db = createSupabaseServerClient();
  const { data, error } = await db.from("fpl_manager_state").select("*").eq("entry_id", entryId).order("updated_at", { ascending: false }).limit(1).maybeSingle();
  fail(error?.message); if (!data) return null;
  const financials = await db.from("fpl_squad_financials").select("player_data,purchase_price,selling_price,current_market_price").eq("manager_state_id", data.id); fail(financials.error?.message);
  return { id: data.id, entryId: Number(data.entry_id), squadSnapshotId: data.squad_snapshot_id, season: data.season, gameweek: data.snapshot_gameweek, bank: data.bank, freeTransfers: data.free_transfers,
    previousFreeHitGameweek: data.previous_free_hit_gameweek, chips: data.chips, source: "MANUAL", updatedAt: data.updated_at, confirmed: data.squad_confirmed,
    players: (financials.data ?? []).map(row => ({ ...(row.player_data as PlannerPlayer), purchasePrice: row.purchase_price, sellingPrice: row.selling_price, marketPrice: row.current_market_price })).sort((a, b) => a.slot - b.slot) };
}
function fromPlan(row: Record<string, unknown>): TransferPlan {
  return { id: String(row.id), entryId: Number(row.entry_id), name: String(row.name), baseline: row.baseline as ManagerState, rules: row.rules as PlannerRules, startingGameweek: Number(row.starting_gameweek), actions: row.actions as PlanAction[],
    revision: Number(row.revision), archived: Boolean(row.archived), activeAi: Boolean(row.active_ai), updatedAt: String(row.updated_at) };
}
export async function listPlans(entryId: number) {
  const { data, error } = await createSupabaseServerClient().from("transfer_plans").select("*").eq("entry_id", entryId).eq("archived", false).order("updated_at", { ascending: false }).limit(50);
  fail(error?.message); return (data ?? []).map(fromPlan);
}
export async function getPlan(planId: string, entryId: number) {
  const { data, error } = await createSupabaseServerClient().from("transfer_plans").select("*").eq("id", planId).eq("entry_id", entryId).maybeSingle(); fail(error?.message);
  if (!data) throw new Error("Plan not found for the selected entry."); return fromPlan(data);
}
export async function savePlan(plan: TransferPlan, expectedRevision: number) {
  const { data, error } = await createSupabaseServerClient().rpc("save_transfer_plan", { target_id: plan.id, expected_revision: expectedRevision, document: plan });
  fail(error?.message); return fromPlan(data as Record<string, unknown>);
}
export async function saveFinances(raw: unknown, entryId: number) {
  const input = FinanceInputSchema.parse(raw); const [rules, catalog, squad] = await Promise.all([loadPlannerRules(), loadPlannerPlayers(), new FplSquadRepository().getLatest(entryId)]);
  if (!rules.events.some(e => e.id === input.gameweek) || input.freeTransfers > rules.maxFreeTransfers) throw new Error("Financial state does not match the verified season rules.");
  const nextDeadline = rules.events.find(e => Date.parse(e.deadline) > Date.now());
  if (!nextDeadline || input.gameweek !== nextDeadline.id) throw new Error("Confirm current finances for the next open Gameweek deadline. Historical/future scenarios belong in a plan, not the current-state snapshot.");
  if (input.previousFreeHitGameweek != null && input.previousFreeHitGameweek >= input.gameweek) throw new Error("Previous Free Hit must be before the financial snapshot Gameweek.");
  const players = input.players.map((pick, index): PlannerPlayer => {
    const player = catalog.find(p => p.id === pick.id); if (!player) throw new Error("Select a canonical FPL player for every slot.");
    if (pick.sellingPrice > player.marketPrice) throw new Error(`${player.name}: selling price cannot exceed the saved market price. Refresh prices or correct the manual value.`);
    return { ...player, slot: index + 1, captain: input.captainId ? pick.id === input.captainId : squad?.picks[index]?.isCaptain ?? index === 0, vice: input.viceCaptainId ? pick.id === input.viceCaptainId : squad?.picks[index]?.isViceCaptain ?? index === 1, purchasePrice: pick.purchasePrice, sellingPrice: pick.sellingPrice };
  });
  if (input.captainId && (!players.some(p => p.captain) || !players.some(p => p.vice) || input.captainId === input.viceCaptainId)) throw new Error("Choose distinct captain and vice-captain from your confirmed squad.");
  const state: ManagerState = { id: "pending", entryId, squadSnapshotId: squad?.snapshotId ?? null, season: rules.season, gameweek: input.gameweek, bank: input.bank, freeTransfers: input.freeTransfers, previousFreeHitGameweek: input.previousFreeHitGameweek, chips: input.chips, players, source: "MANUAL", updatedAt: new Date().toISOString(), confirmed: true };
  const validation = validateTransfers(state, { gameweek: state.gameweek, chips: [], notes: "", transfers: [] }, rules);
  if (validation.status === "INVALID") throw new Error(validation.violations.map(v => v.message).join(" "));
  const { data, error } = await createSupabaseServerClient().rpc("save_manager_finances", { document: state }); fail(error?.message); return data as string;
}
export function freezeActions(inputs: ActionInput[], plan: TransferPlan, catalog: PlannerPlayer[]): PlanAction[] {
  if (new Set(inputs.map(a => a.gameweek)).size !== inputs.length) throw new Error("Only one action batch is allowed per Gameweek.");
  const actions: PlanAction[] = [];
  for (const input of [...inputs].sort((a, b) => a.gameweek - b.gameweek)) {
    if (input.gameweek < plan.startingGameweek) throw new Error("Actions cannot precede the plan baseline.");
    const partial = { ...plan, actions };
    const prior = projectPlan(partial, input.gameweek).weeks.at(-1)!;
    const transfers = input.transfers.map(move => {
      const old = plan.actions.find(a => a.gameweek === input.gameweek)?.transfers.find(t => t.outId === move.outId && t.incoming.id === move.inId);
      const out = prior.players.find(p => p.id === move.outId); const incoming = catalog.find(p => p.id === move.inId);
      if (!out || out.sellingPrice == null || !incoming) throw new Error("Outgoing player must belong to the projected squad and have a confirmed selling price.");
      const price = move.purchasePrice ?? old?.purchasePriceUsed ?? incoming.marketPrice;
      return { outId: out.id, incoming: { ...(old?.incoming ?? incoming), marketPrice: price }, sellingPriceUsed: old?.sellingPriceUsed ?? out.sellingPrice, purchasePriceUsed: price };
    });
    const action: PlanAction = { gameweek: input.gameweek, notes: input.notes, chips: input.chips, transfers, ...(input.lineup ? { lineup: structuredClone(input.lineup) } : {}) };
    const projected = projectPlan({ ...plan, actions: [...actions, action] }, input.gameweek).weeks.at(-1)!;
    const invalidLineup = projected.violations.find(v => v.code === "INVALID_LINEUP");
    if (invalidLineup) throw new Error(`GW${input.gameweek}: ${invalidLineup.message}`);
    actions.push(action);
  }
  return actions;
}
export async function getPlannedSquad(planId: string, gameweek: number) {
  const entryId = await new FplSelectedEntryRepository().getSelectedEntryId();
  const [plan, players, manager] = await Promise.all([getPlan(planId, entryId), loadPlannerPlayers(), loadManagerState(entryId)]);
  const week = projectPlan(plan, gameweek, players, new Date(), manager ?? undefined).weeks.at(-1)!;
  const calendar = await loadPlannerFixtureCalendar();
  return { ...week, fixtureHorizon: fixtureHorizon(calendar, week.players.map(p => p.teamId), gameweek, Math.min(38, gameweek + 5)) };
}
export async function plannerBootstrap(planId?: string, horizon = 6) {
  const entryId = await new FplSelectedEntryRepository().getSelectedEntryId();
  const [rules, players, manager, plans, squad, research] = await Promise.all([loadPlannerRules(), loadPlannerPlayers(), loadManagerState(entryId), listPlans(entryId), new FplSquadRepository().getLatest(entryId), loadPlannerResearch().catch(() => null)]);
  const selected = plans.find(p => p.id === planId) ?? plans.find(p => p.activeAi) ?? plans[0] ?? null;
  const end = selected ? Math.min(38, selected.startingGameweek + Math.max(1, Math.min(12, horizon)) - 1) : 0;
  const context = selected ? projectPlan(selected, end, players, new Date(), manager ?? undefined) : null;
  const fixtures = await loadPlannerFixtureCalendar();
  const evaluatedAt = new Date().toISOString();
  const nextGameweek = rules.events.find(e => e.deadline > evaluatedAt)?.id ?? 38;
  return { entryId, rules, players, manager, squad, plans, selected, context, fixtures, research, evaluatedAt, nextGameweek };
}
export type PlannerBootstrap = Awaited<ReturnType<typeof plannerBootstrap>>;
export async function revalidateSavedPlans() {
  const db = createSupabaseServerClient(); const catalog = await loadPlannerPlayers();
  const { data, error } = await db.from("transfer_plans").select("*").eq("archived", false).limit(250); fail(error?.message);
  for (const row of data ?? []) {
    const plan = fromPlan(row); const through = Math.max(plan.startingGameweek, ...plan.actions.map(a => a.gameweek));
    const context = projectPlan(plan, through, catalog, new Date(), await loadManagerState(plan.entryId) ?? undefined);
    const { error: updateError } = await db.from("transfer_plans").update({ revalidation: { checkedAt: new Date().toISOString(), weeks: context.weeks.map(w => ({ gameweek: w.gameweek, status: w.status, violations: w.violations })) } }).eq("id", plan.id).eq("revision", plan.revision); fail(updateError?.message);
  }
}
