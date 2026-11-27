import type { ManagerState, PlannerPlayer, PlannerRules, TransferPlan, PlanAction } from "../../lib/planner/types";
export const now = new Date("2026-11-21T12:00:00Z");
export function rules(): PlannerRules {
  return { season: "2026/27", version: "test-verified", verifiedAt: now.toISOString(), source: "API", squadSize: 15, positions: { GK: 2, DEF: 5, MID: 5, FWD: 3 }, clubLimit: 3, maxFreeTransfers: 5, hitPoints: 4, maxTransfers: 20, chipTransfersRetained: true, consecutiveFreeHitForbidden: true,
    chips: (["WILDCARD", "FREE_HIT", "BENCH_BOOST", "TRIPLE_CAPTAIN"] as const).flatMap((kind, i) => [{ key: `${kind}:a`, kind, from: i < 2 ? 2 : 1, to: 19 }, { key: `${kind}:b`, kind, from: 20, to: 38 }]),
    events: Array.from({ length: 38 }, (_, i) => ({ id: i + 1, deadline: new Date(Date.UTC(2026, 8, 18 + i * 7, 17, 30)).toISOString() })) };
}
export function manager(): ManagerState {
  const positions: PlannerPlayer["position"][] = ["GK", "DEF", "DEF", "DEF", "DEF", "MID", "MID", "MID", "MID", "FWD", "FWD", "GK", "DEF", "MID", "FWD"];
  return { id: "00000000-0000-4000-8000-000000000001", entryId: 1, squadSnapshotId: null, season: "2026/27", gameweek: 12, bank: 10, freeTransfers: 1, previousFreeHitGameweek: null, source: "MANUAL", updatedAt: now.toISOString(), confirmed: true,
    chips: Object.fromEntries(rules().chips.map(c => [c.key, "AVAILABLE"])), players: positions.map((position, i) => ({ id: i + 1, name: `Owned ${i + 1}`, teamId: i % 5 + 1, teamName: `Club ${i % 5 + 1}`, position, marketPrice: 75, purchasePrice: 65, sellingPrice: 70, observedAt: now.toISOString(), canTransact: true, slot: i + 1, captain: i === 5, vice: i === 9 })) };
}
export function incoming(outId = 1, price = 75, id = 101): PlannerPlayer { return { ...manager().players[outId - 1], id, name: `Incoming ${id}`, teamId: 6, teamName: "New club", marketPrice: price, sellingPrice: null, purchasePrice: null }; }
export function action(outId = 1, price = 75, gameweek = 12): PlanAction { return { gameweek, chips: [], notes: "", transfers: [{ outId, incoming: incoming(outId, price), sellingPriceUsed: 70, purchasePriceUsed: price }] }; }
export function plan(actions: PlanAction[] = []): TransferPlan { return { id: "00000000-0000-4000-8000-000000000002", entryId: 1, name: "Scenario A", baseline: manager(), rules: rules(), startingGameweek: 12, actions, revision: 1, archived: false, activeAi: true, updatedAt: now.toISOString() }; }
