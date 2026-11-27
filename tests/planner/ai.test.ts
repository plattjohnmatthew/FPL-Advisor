import test from "node:test";
import assert from "node:assert/strict";
import { buildManagerContext, managerModelContext, managerQuestionChecks, selectAiPlan } from "../../lib/planner/ai-context";
import { FplResearchService } from "../../lib/research/service";
import type { ResearchAnswerGenerator } from "../../lib/research/models";
import type { ResearchRepository } from "../../lib/research/repository";
import type { ResearchQueryPlan } from "../../lib/research/schema";
import { rules, manager, now, plan, incoming, action } from "./fixtures";

const query: ResearchQueryPlan = { playerEntities: [], teamEntities: [], categories: [], creators: [], dateFrom: null, dateTo: null, gameweeks: [], searchTerms: [], maxResults: 20, chronologicalComparison: false, currentDecision: true, splitFocus: false, includeTranscriptEvidence: false };
function sample(price = 75) {
  const state = manager(); state.players[5].name = "Morgan Rogers";
  const player = { ...incoming(6, price, 201), name: "Cole Palmer" };
  return { state, catalog: [...state.players, player] };
}
test("financial context separates manual bank/selling/purchase from API market observations, FTs and chip windows", () => {
  const { state, catalog } = sample(); const context = buildManagerContext(state, rules(), null, catalog, "What are my finances?", now);
  assert.equal(context.current.bank, 10); assert.equal(context.current.players[5].sellingPrice, 70); assert.equal(context.current.players[5].purchasePrice, 65);
  assert.equal(context.marketObservations[5].marketPrice, 75); assert.equal(context.marketObservations[5].source, "API");
  assert.equal(context.current.freeTransfers, 1); assert.equal(context.currentChipOptions.length, 4); assert.equal(context.chipWindows.length, 8);
});
test("only the active plan is selected, unless a different plan is named explicitly", () => {
  const a = plan(); a.name = "Haaland route"; const b = { ...plan(), id: "other", name: "Palmer route", activeAi: false };
  assert.equal(selectAiPlan("How does my plan look?", [a, b])?.id, a.id);
  assert.equal(selectAiPlan("Compare Palmer route with my squad", [a, b])?.id, b.id);
  assert.throws(() => selectAiPlan('Use plan "Unknown"', [a, b]), /not found/);
  assert.throws(() => selectAiPlan("Haaland route versus Palmer route", [a, b]), /one uniquely/);
});
test("affordability is calculated deterministically with selling value and a clear future-price caveat", () => {
  const { state, catalog } = sample(); const [result] = managerQuestionChecks("Can I afford Palmer for Rogers next week?", state, rules(), null, catalog, now);
  assert.equal(result.status, "VALID"); assert.equal(result.gameweek, 13); assert.equal(result.validation?.bankAfter, 5);
  assert.match(result.message, /Future price changes/);
  const expensive = sample(85); const [invalid] = managerQuestionChecks("Can I afford Palmer for Rogers in GW14?", expensive.state, rules(), null, expensive.catalog, now);
  assert.equal(invalid.status, "INVALID"); assert.equal(invalid.validation?.violations.find(v => v.code === "INSUFFICIENT_FUNDS")?.meta?.shortfall, 5);
});
test("ambiguous, missing-outgoing and stale selling values never result in an approval", () => {
  const { state, catalog } = sample();
  assert.equal(managerQuestionChecks("Can I afford Haaland?", state, rules(), null, catalog, now)[0].status, "UNRESOLVED");
  catalog[5] = { ...catalog[5], marketPrice: 74 };
  assert.equal(managerQuestionChecks("Can I afford Palmer for Rogers?", state, rules(), null, catalog, now)[0].status, "UNRESOLVED");
  assert.equal(managerQuestionChecks("Can I afford Palmer for Rogers?", state, rules(), null, catalog, new Date("2026-11-24"))[0].status, "UNRESOLVED");
});
test("rolling transfers uses the rules engine and planned incoming names enter corpus retrieval context", () => {
  const { state, catalog } = sample(); const scenario = { ...plan([action(6, 75, 14)]), baseline: state };
  scenario.actions[0].transfers[0].incoming.name = "Planned Arrival";
  const context = buildManagerContext(state, rules(), scenario, catalog, "If I roll, how many free transfers in GW13?", now);
  assert.equal(context.deterministicChecks[0].freeTransfers, 2); assert.ok(context.retrievalPlayerNames.includes("Planned Arrival"));
  assert.ok(context.activePlan?.weeks.some(w => w.gameweek === 14));
});
test("the engine runs before model reasoning and overrides a generated claim of affordability", async () => {
  const { state, catalog } = sample(85); const context = buildManagerContext(state, rules(), null, catalog, "Can I afford Palmer for Rogers?", now);
  let received: ResearchQueryPlan | null = null; let modelCalls = 0;
  const repo: ResearchRepository = { async searchInsights(value) { received = value; return []; }, async searchSplits() { return []; }, async loadInsightsByIds() { return []; } };
  const answerer: ResearchAnswerGenerator = { async answer(_q, _e, _s, _r, details) {
    modelCalls++; assert.equal((details?.domainContext as { manager: typeof context }).manager.deterministicChecks[0].status, "INVALID");
    return { answerSummary: "This is definitely affordable", answerSummaryEvidenceIds: [context.evidenceId], findings: [], insufficientEvidence: null };
  } };
  const result = await new FplResearchService({ async interpret() { return query; } }, repo, answerer, undefined, undefined, undefined, undefined, async () => context).ask("Can I afford Palmer for Rogers?");
  assert.equal(modelCalls, 1); assert.match(result.answer.answerSummary, /Not approved/); assert.doesNotMatch(result.answer.answerSummary, /definitely affordable/);
  assert.ok((received as ResearchQueryPlan | null)?.playerEntities.includes("Morgan Rogers")); assert.equal(result.sources.length, 0);
});
test("missing manual finance prevents approval without running the answer model", async () => {
  const repo: ResearchRepository = { async searchInsights() { return []; }, async searchSplits() { return []; }, async loadInsightsByIds() { return []; } };
  const answerer: ResearchAnswerGenerator = { async answer() { throw new Error("Must not generate financial approval"); } };
  const result = await new FplResearchService({ async interpret() { return query; } }, repo, answerer, undefined, undefined, undefined, undefined, async () => null).ask("Can I afford Palmer?");
  assert.match(result.answer.insufficientEvidence!, /No transfer has been approved/);
});
test("public mode rejects planner reads/writes and chat before processing their bodies", async () => {
  const saved = process.env.APP_MODE; process.env.APP_MODE = "public_read_only";
  try {
    const route = await import("../../app/api/planner/route");
    assert.equal((await route.GET(new Request("https://local/api/planner"))).status, 403);
    assert.equal((await route.POST(new Request("https://local/api/planner", { method: "POST", body: "not JSON" }))).status, 403);
    const chat = await import("../../app/api/research-query/route");
    assert.equal((await chat.POST(new Request("https://local/api/research-query", { method: "POST", body: "not JSON" }))).status, 403);
  } finally { if (saved === undefined) delete process.env.APP_MODE; else process.env.APP_MODE = saved; }
});

test("confirmed manual squad and planned arrivals drive My Team retrieval without reading stale public picks", async () => {
  const { state, catalog } = sample(); const scenario = { ...plan([action(6)]), baseline: state };
  scenario.actions[0].transfers[0].incoming.name = "Planned Arrival";
  const context = buildManagerContext(state, rules(), scenario, catalog, "What do creators say about players I plan to buy?", now);
  let names: string[] = [];
  const repo: ResearchRepository = { async searchInsights(value) { names = value.playerEntities; return []; }, async searchSplits() { return []; }, async loadInsightsByIds() { return []; } };
  const answerer: ResearchAnswerGenerator = { async answer() { return { answerSummary: "Confirmed context only; no creator claims available.", answerSummaryEvidenceIds: [context.evidenceId], findings: [], insufficientEvidence: "No creator evidence." }; } };
  const publicSquads = { async getCurrent() { throw new Error("Must not read the old public selection when confirmed manager state exists"); } };
  await new FplResearchService({ async interpret() { return query; } }, repo, answerer, publicSquads as never, undefined, undefined, undefined, async () => context).ask("What do creators say about players I plan to buy?", undefined, "MY_TEAM");
  assert.ok(names.includes("Morgan Rogers")); assert.ok(names.includes("Planned Arrival"));
});

test("model context keeps one bounded scenario and omits database lineage and full rule/event records", () => {
  const { state, catalog } = sample(); const context = buildManagerContext(state, rules(), plan(), catalog, "What about my plan?", now);
  const model = managerModelContext(context);
  assert.equal(model.activePlan?.weeks.length, 6); assert.equal("squadSnapshotId" in model.current, false);
  assert.equal("events" in model, false); assert.equal("retrievalPlayerNames" in model, false);
  assert.equal("id" in model.current, false); assert.equal(model.current.players.length, 15);
});

test("cross-origin financial writes are rejected before JSON parsing or database access", async () => {
  const saved = process.env.APP_MODE; process.env.APP_MODE = "private";
  try {
    const { POST } = await import("../../app/api/planner/route");
    assert.equal((await POST(new Request("http://localhost:2001/api/planner", { method: "POST", headers: { Origin: "https://unrelated.example" }, body: "invalid json" }))).status, 403);
  } finally { if (saved === undefined) delete process.env.APP_MODE; else process.env.APP_MODE = saved; }
});

test("chat chip eligibility is deterministic and rejects a consecutive Free Hit across the half-season boundary", () => {
  const state = manager(); state.gameweek = 20; state.previousFreeHitGameweek = 19;
  const [result] = managerQuestionChecks("Can I play Free Hit in GW20?", state, rules(), null, state.players, now);
  assert.equal(result.kind, "CHIP"); assert.equal(result.status, "INVALID"); assert.match(result.message, /consecutive/);
});

test("a passed deadline cannot receive real-transfer approval and unrelated historical research is not replaced by a financial answer", () => {
  const { state, catalog } = sample();
  const past = new Date("2027-07-01T00:00:00Z");
  assert.equal(managerQuestionChecks("Can I afford Palmer for Rogers in GW13?", state, rules(), null, catalog, past)[0].status, "UNRESOLVED");
  assert.deepEqual(managerQuestionChecks("What did creators say in GW13?", state, rules(), null, catalog, past), []);
});
