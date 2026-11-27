import test from "node:test";
import assert from "node:assert/strict";
import { lineupFromPlayers, projectPlan, validateLineup, swapLineupPlayers } from "../../lib/planner/engine";
import { ActionInputSchema } from "../../lib/planner/types";
import { freezeActions } from "../../lib/planner/repository";
import { action, incoming, manager, now, plan } from "./fixtures";

function lineup() {
  const result = lineupFromPlayers(manager().players);
  // 4-4-2 -> 3-4-3, with an independently reordered outfield bench.
  [result.playerIds[4], result.playerIds[14]] = [result.playerIds[14], result.playerIds[4]];
  [result.playerIds[12], result.playerIds[13]] = [result.playerIds[13], result.playerIds[12]];
  return result;
}
test("starting XI and bench priority persist through action validation, freezing, JSON reload and later weeks", () => {
  const scenario = plan(); const baseline = structuredClone(scenario.baseline);
  const input = ActionInputSchema.parse({ gameweek: 12, chips: [], notes: "Lineup", transfers: [], lineup: lineup() });
  scenario.actions = freezeActions([input], scenario, []);
  const reloaded = JSON.parse(JSON.stringify(scenario));
  for (const week of projectPlan(reloaded, 13, [], now).weeks) {
    assert.deepEqual(week.players.map(p => p.id), input.lineup!.playerIds);
    assert.deepEqual(week.players.map(p => p.slot), Array.from({ length: 15 }, (_, i) => i + 1));
    assert.equal(week.players.filter(p => p.slot <= 11 && p.position === "DEF").length, 3);
    assert.equal(week.players.find(p => p.slot === 13)!.id, 14);
    assert.equal(week.bankAfter, 10); assert.equal(week.hitCost, 0);
  }
  assert.deepEqual(scenario.baseline, baseline);
});
test("lineup validation rejects duplicate/non-owned players, invalid formations and benched captaincy", () => {
  const players = manager().players;
  for (const mutate of [
    (l: ReturnType<typeof lineup>) => { l.playerIds[2] = l.playerIds[1]; },
    (l: ReturnType<typeof lineup>) => { l.playerIds[2] = 999; },
    (l: ReturnType<typeof lineup>) => { [l.playerIds[3], l.playerIds[12]] = [l.playerIds[12], l.playerIds[3]]; },
    (l: ReturnType<typeof lineup>) => { [l.playerIds[0], l.playerIds[12]] = [l.playerIds[12], l.playerIds[0]]; },
    (l: ReturnType<typeof lineup>) => { l.captainId = l.playerIds[14]; },
    (l: ReturnType<typeof lineup>) => { l.viceCaptainId = l.captainId; },
  ]) {
    const value = lineup(); mutate(value);
    assert.equal(validateLineup(players, value)[0]?.code, "INVALID_LINEUP");
    assert.throws(() => freezeActions([{ gameweek: 12, chips: [], notes: "", transfers: [], lineup: value }], plan(), []), /GW12:/);
  }
});
test("later explicit XI overrides carry-forward; Free Hit restores prior squad order and captaincy", () => {
  const changed = lineup(); changed.captainId = 7;
  const scenario = plan([{ gameweek: 12, chips: ["FREE_HIT"], notes: "", transfers: [], lineup: changed }]);
  const weeks = projectPlan(scenario, 13, [], now).weeks;
  assert.deepEqual(weeks[0].players.map(p => p.id), changed.playerIds);
  assert.deepEqual(weeks[1].players, manager().players);
  scenario.actions[0].chips = [];
  scenario.actions.push({ gameweek: 13, chips: [], notes: "", transfers: [], lineup: lineupFromPlayers(manager().players) });
  assert.deepEqual(projectPlan(scenario, 13, [], now).weeks[1].players, manager().players);
});
test("lineup uses post-transfer players, retains frozen values and rejects stale selections", () => {
  const move = action(); const value = lineup(); value.playerIds[0] = 101;
  const scenario = plan([{ ...move, lineup: value }]);
  const inputs = [{ gameweek: 12, chips: [], notes: "", transfers: [{ outId: 1, inId: 101 }], lineup: value }];
  scenario.actions = freezeActions(inputs, scenario, [incoming()]);
  assert.equal(projectPlan(scenario, 12, [], now).weeks[0].players[0].id, 101);
  assert.equal(scenario.actions[0].transfers[0].purchasePriceUsed, move.transfers[0].purchasePriceUsed);
  assert.throws(() => freezeActions([{ ...inputs[0], lineup: lineup() }], scenario, [incoming()]), /15 projected squad/);
});
test("old actions with no lineup retain their inherited order", () => {
  assert.deepEqual(projectPlan(plan(), 13, [], now).weeks[1].players, manager().players);
});

test("pitch substitution targets use the same formation/captain validator and preserve the input", () => {
  const players = manager().players; const original = structuredClone(players);
  const keeperSwap = swapLineupPlayers(players, 1, 12)!;
  assert.equal(keeperSwap.playerIds[0], 12); assert.equal(keeperSwap.playerIds[11], 1);
  assert.equal(swapLineupPlayers(players, 1, 13), null);
  assert.equal(swapLineupPlayers(players, 6, 14), null, "captain must stay a starter");
  assert.equal(swapLineupPlayers(players, 1, 1), null);
  assert.equal(swapLineupPlayers(players, 1, 999), null);
  const threeDefenders = projectPlan(plan([{ gameweek: 12, chips: [], notes: "", transfers: [], lineup: lineup() }]), 12, [], now).weeks[0].players;
  assert.equal(swapLineupPlayers(threeDefenders, 2, 14), null, "two defenders would be illegal");
  assert.ok(swapLineupPlayers(players, 13, 14), "outfield bench priority can be swapped");
  assert.deepEqual(players, original);
});
