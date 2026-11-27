import test from "node:test";
import assert from "node:assert/strict";
import { projectPlan, validateTransfers } from "../../lib/planner/engine";
import { moneyLabel, priceToTenths, sellingPrice } from "../../lib/planner/types";
import { fixtureHorizon } from "../../lib/planner/fixture-model";
import { rulesFromBootstrap } from "../../lib/planner/rules";
import { now, rules, manager, action, incoming, plan } from "./fixtures";

test("affordable transfer uses integer bank and the owned selling value", () => {
  const result = validateTransfers(manager(), action(), rules());
  assert.equal(result.status, "VALID"); assert.equal(result.bankAfter, 5); assert.equal(result.players.length, 15);
  assert.equal(result.players[0].id, 101); assert.equal(result.players[0].purchasePrice, 75);
});
test("market value is never substituted for selling value and shortfalls are actionable", () => {
  const result = validateTransfers(manager(), action(1, 85), rules());
  const violation = result.violations.find(v => v.code === "INSUFFICIENT_FUNDS")!;
  assert.equal(result.status, "INVALID"); assert.deepEqual(violation.meta, { required: 85, available: 80, shortfall: 5 });
});
test("club limit permits three, rejects four and counts the resulting squad", () => {
  const allowed = action(); allowed.transfers[0].incoming.teamId = 1;
  assert.equal(validateTransfers(manager(), allowed, rules()).status, "VALID");
  allowed.transfers[0].incoming.teamId = 2;
  assert.ok(validateTransfers(manager(), allowed, rules()).violations.some(v => v.code === "TOO_MANY_PLAYERS_FROM_CLUB"));
});
test("same-position swap works; wrong position, duplicate squad and missing player are rejected", () => {
  const wrong = action(); wrong.transfers[0].incoming.position = "MID";
  assert.ok(validateTransfers(manager(), wrong, rules()).violations.some(v => v.code === "INVALID_POSITION_COUNTS"));
  const duplicate = action(); duplicate.transfers[0].incoming.id = 2;
  assert.ok(validateTransfers(manager(), duplicate, rules()).violations.some(v => v.code === "INVALID_SQUAD_SIZE"));
  const short = manager(); short.players.pop(); assert.equal(validateTransfers(short, { gameweek: 12, chips: [], notes: "", transfers: [] }, rules()).status, "INVALID");
});
test("free transfers are consumed and extras cost exactly four points each", () => {
  const batch = action(); batch.transfers.push({ ...action(2).transfers[0], incoming: incoming(2, 70, 102) });
  assert.equal(validateTransfers(manager(), batch, rules()).hitCost, 4);
  batch.transfers.push({ ...action(3).transfers[0], incoming: incoming(3, 70, 103) });
  assert.equal(validateTransfers(manager(), batch, rules()).hitCost, 8);
  assert.equal(validateTransfers(manager(), action(), rules()).freeTransfersRemaining, 0);
  assert.ok(validateTransfers(manager(), batch, rules(), false).violations.some(v => v.code === "INSUFFICIENT_FREE_TRANSFERS"));
});
test("rollover caps at configurable maximum and chip weeks preserve banked transfers", () => {
  const state = manager(); state.freeTransfers = 5;
  const roll = { gameweek: 12, chips: [], notes: "", transfers: [] };
  assert.equal(validateTransfers(state, roll, rules()).nextFreeTransfers, 5);
  state.freeTransfers = 2;
  for (const chip of ["WILDCARD", "FREE_HIT"] as const) {
    const result = validateTransfers(state, { ...action(), chips: [chip] }, rules());
    assert.equal(result.hitCost, 0); assert.equal(result.nextFreeTransfers, 2);
  }
  const custom = { ...rules(), maxFreeTransfers: 7 }; state.freeTransfers = 6;
  assert.equal(validateTransfers(state, roll, custom).nextFreeTransfers, 7);
});
test("Wildcard changes the permanent squad without transfer hits", () => {
  const moves = action(); moves.chips = ["WILDCARD"]; moves.transfers.push({ ...action(2).transfers[0], incoming: incoming(2, 70, 102) });
  const result = projectPlan(plan([moves]), 13, [], now);
  assert.equal(result.weeks[0].hitCost, 0); assert.equal(result.weeks[1].players[0].id, 101);
});
test("Free Hit restores permanent squad, purchase values and bank next week", () => {
  const moves = action(); moves.chips = ["FREE_HIT"];
  const scenario = plan([moves]); const before = structuredClone(scenario.baseline);
  const result = projectPlan(scenario, 13, [], now);
  assert.equal(result.weeks[0].temporary, true); assert.equal(result.weeks[0].bankAfter, 5);
  assert.deepEqual(result.weeks[1].players, before.players); assert.equal(result.weeks[1].bankAfter, before.bank);
  assert.deepEqual(scenario.baseline, before);
});
test("Bench Boost and Triple Captain do not waive transfer affordability or hits", () => {
  for (const chip of ["BENCH_BOOST", "TRIPLE_CAPTAIN"] as const) {
    assert.ok(validateTransfers(manager(), { ...action(1, 90), chips: [chip] }, rules()).violations.some(v => v.code === "INSUFFICIENT_FUNDS"));
    const batch = action(); batch.chips = [chip]; batch.transfers.push({ ...action(2).transfers[0], incoming: incoming(2, 70, 102) });
    assert.equal(validateTransfers(manager(), batch, rules()).hitCost, 4);
  }
});
test("one chip per GW, unavailable chips, window boundaries and consecutive Free Hits are enforced", () => {
  assert.ok(validateTransfers(manager(), { ...action(), chips: ["WILDCARD", "BENCH_BOOST"] }, rules()).violations.some(v => v.code === "MULTIPLE_CHIPS_SAME_GAMEWEEK"));
  const state = manager(); state.chips["WILDCARD:a"] = "USED";
  assert.ok(validateTransfers(state, { ...action(), chips: ["WILDCARD"] }, rules()).violations.some(v => v.code === "CHIP_NOT_AVAILABLE"));
  const scenario = plan([{ ...action(1, 75, 19), chips: ["FREE_HIT"] }, { gameweek: 20, chips: ["FREE_HIT"], notes: "", transfers: [] }]);
  assert.ok(projectPlan(scenario, 20, [], now).weeks.at(-1)!.violations.some(v => /consecutive/.test(v.message)));
});
test("multi-GW sequence rolls transfers, carries permanent moves and propagates invalid states", () => {
  const scenario = plan([action(1, 75, 13), { ...action(2, 75, 14), transfers: [{ outId: 2, incoming: incoming(2, 75, 102), sellingPriceUsed: 70, purchasePriceUsed: 75 }] }]);
  const result = projectPlan(scenario, 15, [], now);
  assert.equal(result.weeks[0].nextFreeTransfers, 2); assert.equal(result.weeks[1].freeTransfersRemaining, 1);
  assert.equal(result.weeks[3].players.some(p => p.id === 102), true);
  scenario.actions[0] = action(1, 999, 13);
  assert.ok(projectPlan(scenario, 15, [], now).weeks.at(-1)!.violations.some(v => v.code === "PRIOR_GAMEWEEK_INVALID"));
});
test("price revalidation detects immediate and cumulative multi-GW shortfalls without changing assumptions", () => {
  const scenario = plan([action()]); const original = structuredClone(scenario);
  const live = [incoming(1, 85)];
  const result = projectPlan(scenario, 12, live, now);
  assert.equal(result.weeks[0].status, "INVALID"); assert.ok(result.weeks[0].violations.some(v => v.code === "PRICE_CHANGE_INSUFFICIENT_FUNDS"));
  assert.deepEqual(scenario, original);
  const multi = plan([action(1, 75, 12), { ...action(2, 75, 13), transfers: [{ outId: 2, incoming: incoming(2, 75, 102), sellingPriceUsed: 70, purchasePriceUsed: 75 }] }]);
  const current = [incoming(1, 78), incoming(2, 78, 102)];
  assert.equal(projectPlan(multi, 13, current, now).weeks[1].status, "INVALID");
});
test("independent scenarios and baselines do not mutate when projected or real-state inputs change", () => {
  const a = plan([action()]), b = plan(); const original = JSON.stringify(b);
  projectPlan(a, 14, [], now); assert.equal(JSON.stringify(b), original);
  const changed = manager(); changed.bank = 0;
  assert.equal(a.baseline.bank, 10);
});
test("money arithmetic is exact in tenths; purchase profit is halved and rounded down", () => {
  assert.equal(priceToTenths("7.5"), 75); assert.equal(priceToTenths("0.1") + priceToTenths("0.2"), 3);
  assert.equal(moneyLabel(3), "£0.3m"); assert.equal(sellingPrice(75, 78), 76); assert.equal(sellingPrice(75, 73), 73);
  assert.throws(() => priceToTenths("7.55")); assert.throws(() => priceToTenths(-1));
});
test("canonical fixture horizon represents blank and double Gameweeks, and does not invent blanks from stale data", () => {
  const calendar = { fixturesByTeam: { 1: [1, 2].map(id => ({ fixtureId: id, eventId: 13, kickoffTime: null, opponentName: "Opponent", opponentShortName: "OPP", venue: "H" as const, difficulty: 2 })) }, gameweeks: [13], defaultGameweek: 13, updatedAt: now.toISOString(), status: "CURRENT" as const };
  const context = fixtureHorizon(calendar, [1], 12, 13);
  assert.equal(context.teams[0].gameweeks[0].status, "BLANK"); assert.equal(context.teams[0].gameweeks[1].status, "DOUBLE");
  assert.equal(fixtureHorizon({ ...calendar, status: "STALE" }, [1], 12, 12).teams[0].gameweeks[0].status, "UNAVAILABLE");
});
test("current bootstrap fields define quotas, transfer cap, deadlines and each chip window; unknown seasons fail closed", () => {
  const fixture = { events: rules().events.map(e => ({ id: e.id, deadline_time: e.deadline })), element_types: Object.entries(rules().positions).map(([p, count]) => ({ singular_name_short: p === "GK" ? "GKP" : p, squad_select: count })), game_settings: { squad_squadsize: 15, squad_team_limit: 3, max_extra_free_transfers: 4, transfers_cap: 20 }, chips: rules().chips.map((c, i) => ({ id: i + 1, name: ({ WILDCARD: "wildcard", FREE_HIT: "freehit", BENCH_BOOST: "bboost", TRIPLE_CAPTAIN: "3xc" })[c.kind], start_event: c.from, stop_event: c.to })) };
  const parsed = rulesFromBootstrap(fixture, now.toISOString()); assert.equal(parsed.maxFreeTransfers, 5); assert.equal(parsed.chips.length, 8); assert.equal(parsed.events[18].id, 19);
  fixture.events[0].deadline_time = "2027-08-01T00:00:00Z"; assert.throws(() => rulesFromBootstrap(fixture), /require review/);
});

test("team chips without transfers retain the squad and bank; a second chip use in one half is rejected", () => {
  for (const chip of ["BENCH_BOOST", "TRIPLE_CAPTAIN"] as const) {
    const scenario = plan([{ gameweek: 12, chips: [chip], notes: "", transfers: [] }]);
    const result = projectPlan(scenario, 13, [], now);
    assert.deepEqual(result.weeks[0].players, scenario.baseline.players); assert.equal(result.weeks[0].bankAfter, 10);
    assert.equal(result.weeks[1].freeTransfersRemaining, 2);
  }
  const scenario = plan([{ gameweek: 12, chips: ["WILDCARD"], notes: "", transfers: [] }, { gameweek: 14, chips: ["WILDCARD"], notes: "", transfers: [] }]);
  assert.ok(projectPlan(scenario, 14, [], now).weeks.at(-1)!.violations.some(v => v.code === "CHIP_NOT_AVAILABLE"));
});

test("newly confirmed real finances warn without rewriting an existing scenario's baseline", () => {
  const scenario = plan(); const current = { ...manager(), id: "new-finances", bank: 999 };
  const result = projectPlan(scenario, 12, [], now, current);
  assert.equal(result.weeks[0].bankAfter, 10); assert.equal(result.weeks[0].status, "WARNING");
  assert.ok(result.weeks[0].violations.some(v => v.code === "BASELINE_CHANGED")); assert.equal(scenario.baseline.bank, 10);
});
