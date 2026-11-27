import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { buildFixtureContext, unavailableFixtureContext, type OfficialFixtureContext } from "../../lib/research/fixture-context";
import { findStrongFixtureRuns, type TeamFixture } from "../../lib/fpl/fixture-runs";
import { FplResearchService } from "../../lib/research/service";
import type { ResearchAnswerGenerator } from "../../lib/research/models";
import type { ResearchRepository } from "../../lib/research/repository";
import type { ResearchAnswer, ResearchQueryPlan, ResearchResponse, RetrievedInsight } from "../../lib/research/schema";
import type { AnalysisLookup, AnalysisSave, ResearchAnalysisStore } from "../../lib/research/analysis-repository";
import type { StoredAnalysis } from "../../lib/research/analysis-cache";
import type { CurrentSquadContext, CurrentSquadContextService } from "../../lib/fpl-entry/context";
import { creatorBreadth } from "../../lib/research/presentation";

const now = new Date("2026-11-21T12:00:00Z");
const plan: ResearchQueryPlan = { playerEntities: [], teamEntities: [], categories: ["FIXTURES"], creators: [], dateFrom: null, dateTo: null, gameweeks: [], searchTerms: [], maxResults: 20, chronologicalComparison: false, currentDecision: true, splitFocus: false, includeTranscriptEvidence: false };
const fixtures = (difficulties = [2, 3, 1, 4, 2, 3, 2, 5, 1, 3]): TeamFixture[] => difficulties.map((difficulty, i) => ({ fixtureId: i + 1, eventId: i < 2 ? 12 : 11 + i, kickoffTime: `2026-12-${String(i + 1).padStart(2, "0")}T12:00:00Z`, opponentName: `Opponent ${i + 1}`, opponentShortName: `O${i + 1}`, venue: i % 2 ? "A" : "H", difficulty }));
const schedule = (matches = fixtures()) => ({ schedules: [{ teamId: 1, teamName: "Arsenal", shortName: "ARS", fixtures: matches }], updatedAt: "2026-11-21T10:00:00Z" });
const official = () => buildFixtureContext(schedule(), now);
const officialId = "official-fixtures:team:1";
const answer = (ids = [officialId]): ResearchAnswer => ({ answerSummary: "Arsenal has a favourable three-match run in the saved schedule.", answerSummaryEvidenceIds: ids, findings: [{ type: "ANSWER", statement: "Two green and one neutral.", explanation: "Calculated from saved official FDR.", evidenceIds: ids }], insufficientEvidence: null });
const creator = { id: "creator-insight", episodeId: "episode-1", sourceId: "creator-1", sourceName: "Creator", episodeTitle: "Episode", sourceUrl: "https://example.com", publishedAt: "2026-11-20", claim: "Creator claim", reasoning: "Creator reasoning", entities: [] } as unknown as RetrievedInsight;
function repo(insights: RetrievedInsight[] = []): ResearchRepository {
  return { async searchInsights() { return insights; }, async searchSplits() { return []; }, async loadInsightsByIds() { return []; } };
}
class Answerer implements ResearchAnswerGenerator {
  calls = 0;
  contexts: unknown[] = [];
  repairs: Array<{ error: string; validEvidenceIds: string[] } | undefined> = [];
  constructor(private outputs = [answer()]) {}
  async answer(...args: Parameters<ResearchAnswerGenerator["answer"]>) {
    this.contexts.push(args[4]?.domainContext); this.repairs.push(args[3]);
    return this.outputs[Math.min(this.calls++, this.outputs.length - 1)];
  }
}
class Store implements ResearchAnalysisStore {
  rows: Array<{ lookup: AnalysisLookup; analysis: StoredAnalysis }> = [];
  async findReusable(input: AnalysisLookup) {
    return this.rows.find(row => row.lookup.evidenceFingerprint === input.evidenceFingerprint && row.lookup.queryFingerprint === input.queryFingerprint)?.analysis ?? null;
  }
  async save(input: AnalysisSave) {
    const analysis: StoredAnalysis = { id: `saved-${this.rows.length}`, contextMode: input.contextMode, question: input.question, normalizedQuestion: input.question, scope: input.scope, response: input.response, createdAt: now.toISOString(), reuseCount: 0 };
    this.rows.push({ lookup: input, analysis }); return analysis;
  }
  async list() { return this.rows.map(row => row.analysis); }
}
const interpreter = { async interpret() { return plan; } };

test("fixture context uses the existing run rules, bounds the horizon and retains home/away, doubles and unknown scheduling", () => {
  const matches = fixtures(); matches[2].kickoffTime = null; matches[2].eventId = null;
  const context = buildFixtureContext(schedule(matches), now);
  const team = context.teams[0];
  assert.equal(context.status, "CURRENT"); assert.equal(context.updatedAt, schedule().updatedAt);
  assert.equal(team.fixtures.length, 8); assert.equal(team.fixtures[0].venue, "H"); assert.equal(team.fixtures[1].venue, "A");
  assert.equal(team.fixtures[0].eventId, team.fixtures[1].eventId);
  assert.equal(team.fixtures[2].eventId, null); assert.equal(team.fixtures[2].kickoffTime, null);
  assert.deepEqual(team.strongRuns, findStrongFixtureRuns(team.fixtures));
  assert.equal(context.temporalScope, "LATEST_SAVED_UPCOMING_NOT_HISTORICAL");
});

test("elapsed kickoffs and invalid FDR are excluded before taking eight and detecting runs", () => {
  const matches = fixtures(); matches[0].kickoffTime = "2026-10-01T12:00:00Z"; matches[1].difficulty = 0;
  const team = buildFixtureContext(schedule(matches), now).teams[0];
  assert.equal(team.fixtures.length, 8); assert.equal(team.fixtures[0].fixtureId, 3);
  assert.deepEqual(team.strongRuns, findStrongFixtureRuns(matches.slice(2)));
});

test("stale, missing, invalid and future observation times are explicitly classified, with no invented blanks", () => {
  assert.equal(buildFixtureContext({ ...schedule(), updatedAt: "2026-11-19T10:00:00Z" }, now).status, "STALE");
  for (const updatedAt of [null, "invalid", "2027-01-01T00:00:00Z"]) {
    const context = buildFixtureContext({ ...schedule(), updatedAt }, now);
    assert.equal(context.status, "UNAVAILABLE"); assert.deepEqual(context.teams, []);
  }
  assert.equal(buildFixtureContext(schedule([]), now).status, "UNAVAILABLE");
  assert.equal(buildFixtureContext({ schedules: [], updatedAt: schedule().updatedAt }, now).status, "UNAVAILABLE");
});

test("Ask can answer official fixture questions without creator insights, saving separate official evidence", async () => {
  const answerer = new Answerer(); const store = new Store();
  const result = await new FplResearchService(interpreter, repo(), answerer, undefined, undefined, store, async () => official()).ask("Which teams have favourable runs?");
  assert.equal(answerer.calls, 1); assert.deepEqual(result.sources, []);
  assert.deepEqual(store.rows[0].analysis.response.officialFixtureContext, official());
  assert.deepEqual((store.rows[0].lookup as AnalysisSave).citedInsightIds, []);
  assert.deepEqual((store.rows[0].lookup as AnalysisSave).sourceEpisodeIds, []);
  assert.deepEqual(answerer.contexts[0], { officialFixtures: official() });
});

test("a mixed answer preserves creator provenance, and official data never counts as a creator", async () => {
  const answerer = new Answerer([answer([officialId, "insight:creator-insight"])]);
  const result = await new FplResearchService(interpreter, repo([creator]), answerer, undefined, undefined, undefined, async () => official()).ask("Compare creator opinions with Arsenal's fixtures");
  assert.equal(result.sources.length, 1); assert.deepEqual(result.sources[0].evidenceIds, ["insight:creator-insight"]);
  assert.equal(creatorBreadth([officialId, "insight:creator-insight"], result.sources), 1);
  assert.equal(creatorBreadth([officialId], result.sources), null);
});

test("invented and empty-team official IDs are rejected and repair receives the real canonical IDs", async () => {
  const answerer = new Answerer([answer(["official-fixtures:team:999"]), answer()]);
  await new FplResearchService(interpreter, repo(), answerer, undefined, undefined, undefined, async () => official()).ask("Which teams have good runs?");
  assert.equal(answerer.calls, 2); assert.deepEqual(answerer.repairs[1]?.validEvidenceIds, [officialId]);
  assert.deepEqual(answerer.contexts[0], answerer.contexts[1]);
  const bad = new Answerer([answer(["official-fixtures:team:2"])]);
  await assert.rejects(() => new FplResearchService(interpreter, repo(), bad, undefined, undefined, undefined, async () => ({ ...official(), teams: [...official().teams, { ...official().teams[0], teamId: 2, evidenceId: "official-fixtures:team:2", fixtures: [], strongRuns: [] }] })).ask("Who has good fixtures?"), /unknown evidence ID/);
});

test("official fixture data alone cannot establish creator consensus, disagreement or historical change", async () => {
  for (const type of ["CONSENSUS", "DISAGREEMENT", "CHANGE_OVER_TIME"] as const) {
    const invalid = answer(); invalid.findings[0].type = type;
    const answerer = new Answerer([invalid]);
    await assert.rejects(() => new FplResearchService(interpreter, repo(), answerer, undefined, undefined, undefined, async () => official()).ask("What do creators think of the fixtures?"), /must cite creator evidence/);
    assert.equal(answerer.calls, 2);
  }
});

test("fixture read failure preserves ordinary creator answers and exposes unavailable metadata", async () => {
  const answerer = new Answerer([answer(["insight:creator-insight"])]);
  const result = await new FplResearchService(interpreter, repo([creator]), answerer, undefined, undefined, undefined, async () => { throw new Error("database unavailable"); }).ask("What are creators saying?");
  assert.equal(result.sources.length, 1); assert.equal(result.officialFixtureContext?.status, "UNAVAILABLE");
  assert.equal(answerer.calls, 1);
  const noEvidence = new Answerer();
  const unavailable = await new FplResearchService(interpreter, repo(), noEvidence, undefined, undefined, undefined, async () => unavailableFixtureContext(now)).ask("Which teams have good fixtures?");
  assert.equal(noEvidence.calls, 0); assert.match(unavailable.answer.insufficientEvidence!, /Official fixture data is unavailable/);
});

test("saved answers are reused only while fixture contents, observation, freshness and day remain unchanged", async () => {
  let context = official(); const store = new Store(); const answerer = new Answerer();
  const service = new FplResearchService(interpreter, repo(), answerer, undefined, undefined, store, async () => context);
  await service.ask("Which teams have good runs?");
  const reused = await service.ask("Which teams have good runs?"); assert.equal(reused.analysis?.reused, true); assert.equal(answerer.calls, 1);
  context = structuredClone(context); context.teams[0].fixtures[0].difficulty = 5;
  await service.ask("Which teams have good runs?"); assert.equal(answerer.calls, 2);
  context = { ...context, updatedAt: "2026-11-21T11:00:00Z" };
  await service.ask("Which teams have good runs?"); assert.equal(answerer.calls, 3);
  context = { ...context, status: "STALE" };
  await service.ask("Which teams have good runs?"); assert.equal(answerer.calls, 4);
  context = { ...context, asOfDate: "2026-11-22" };
  await service.ask("Which teams have good runs?"); assert.equal(answerer.calls, 5);
});

test("My Team joins to official schedules by team ID, and changed lineup metadata prevents reuse", async () => {
  const player = { playerName: "Owned", fplPlayerId: 7, fplTeamId: 1, isStarter: true, isCaptain: true, isViceCaptain: true, position: "MID", teamName: "Arsenal", currentPrice: 7.5 };
  const squad = { entryId: 1, snapshotId: "snapshot", gameweek: 12, entryName: "My team", players: [player], playerIds: [7], captain: player, viceCaptain: player } as unknown as CurrentSquadContext;
  const squads = { async getCurrent() { return squad; } } as CurrentSquadContextService;
  const answerer = new Answerer(); const store = new Store();
  const service = new FplResearchService(interpreter, repo(), answerer, squads, undefined, store, async () => official());
  await service.ask("Which of my players has the best fixture run?", undefined, "MY_TEAM");
  const context = answerer.contexts[0] as { players: Array<{ fplTeamId: number }>; officialFixtures: OfficialFixtureContext };
  assert.equal(context.players[0].fplTeamId, context.officialFixtures.teams[0].teamId);
  player.currentPrice = 8; await service.ask("Which of my players has the best fixture run?", undefined, "MY_TEAM");
  assert.equal(answerer.calls, 2);
});

test("official citations and stale warnings render without leaking IDs or turning fixtures into creator sources; legacy answers still render", () => {
  const response: ResearchResponse = { question: "Who has good runs?", scope: { preset: "LAST_7_DAYS", label: "Last 7 days", dateFrom: null, dateTo: null }, answer: answer(), sources: [], officialFixtureContext: { ...official(), status: "STALE" } };
  const code = `const React=require('react');const {renderToStaticMarkup}=require('react-dom/server');const {ResearchAnswer}=require('./app/ask/workspace.tsx');const {OfficialFixtureSources}=require('./components/official-fixture-sources.tsx');const response=JSON.parse(process.argv[1]);console.log(JSON.stringify({answer:renderToStaticMarkup(React.createElement(ResearchAnswer,{response,mode:'GLOBAL'})),legacy:renderToStaticMarkup(React.createElement(OfficialFixtureSources,{response:{...response,officialFixtureContext:undefined}})),missing:renderToStaticMarkup(React.createElement(OfficialFixtureSources,{response:{...response,officialFixtureContext:{...response.officialFixtureContext,status:'UNAVAILABLE',teams:[]}}}))}));`;
  const result = JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "-e", code, JSON.stringify(response)], { encoding: "utf8" }));
  assert.match(result.answer, /Official FPL.*Arsenal/); assert.match(result.answer, /saved fixtures are stale/);
  assert.match(result.answer, /Opponent 1/); assert.match(result.answer, /Inspect the saved fixture evidence/);
  assert.match(result.answer, /href="\/fixtures"/); assert.doesNotMatch(result.answer, /official-fixtures:team:|distinct creator/);
  assert.equal(result.legacy, ""); assert.match(result.missing, /Missing data does not establish a blank/);
});
