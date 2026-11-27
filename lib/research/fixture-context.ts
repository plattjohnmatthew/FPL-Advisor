import { findStrongFixtureRuns, fixtureDataStatus, isUpcomingFixture, type FixtureDataStatus, type StrongFixtureRun, type TeamFixture } from "@/lib/fpl/fixture-runs";
import { FPL_FIXTURES_URL } from "@/lib/fpl/endpoints";

export type OfficialFixtureTeam = {
  evidenceId: string; teamId: number; teamName: string; shortName: string;
  fixtures: TeamFixture[]; strongRuns: StrongFixtureRun[];
};
export type OfficialFixtureContext = {
  version: "official-fixtures-v1";
  sourceUrl: string; updatedAt: string | null; asOfDate: string;
  status: FixtureDataStatus; temporalScope: "LATEST_SAVED_UPCOMING_NOT_HISTORICAL";
  maxFixturesPerTeam: number; teams: OfficialFixtureTeam[];
};

export function unavailableFixtureContext(now = new Date()): OfficialFixtureContext {
  return { version: "official-fixtures-v1", sourceUrl: FPL_FIXTURES_URL, updatedAt: null,
    asOfDate: now.toISOString().slice(0, 10), status: "UNAVAILABLE",
    temporalScope: "LATEST_SAVED_UPCOMING_NOT_HISTORICAL", maxFixturesPerTeam: 8, teams: [] };
}

export function buildFixtureContext(data: { schedules: Array<{ teamId: number; teamName: string; shortName: string; fixtures: TeamFixture[] }>; updatedAt: string | null }, now = new Date()): OfficialFixtureContext {
  const context = unavailableFixtureContext(now);
  const status = fixtureDataStatus(data.updatedAt, now);
  if (status === "UNAVAILABLE" || !data.updatedAt || Date.parse(data.updatedAt) > now.getTime()) return context;
  const teams = data.schedules.filter(team => Number.isSafeInteger(team.teamId) && team.teamId > 0).sort((a, b) => a.teamId - b.teamId).slice(0, 20).map(team => {
    const fixtures = team.fixtures.filter(fixture =>
      Number.isSafeInteger(fixture.fixtureId) && fixture.fixtureId > 0 &&
      Number.isInteger(fixture.difficulty) && fixture.difficulty >= 1 && fixture.difficulty <= 5 &&
      isUpcomingFixture({ finished: false, kickoffTime: fixture.kickoffTime }, now),
    ).slice(0, context.maxFixturesPerTeam);
    return { evidenceId: `official-fixtures:team:${team.teamId}`, teamId: team.teamId, teamName: team.teamName, shortName: team.shortName, fixtures, strongRuns: findStrongFixtureRuns(fixtures) };
  });
  return { ...context, updatedAt: data.updatedAt, status: teams.some(team => team.fixtures.length) ? status : "UNAVAILABLE", teams };
}

export function citedFixtureTeams(context: OfficialFixtureContext | undefined, ids: string[]) {
  const cited = new Set(ids);
  return context?.teams.filter(team => team.fixtures.length > 0 && cited.has(team.evidenceId)) ?? [];
}
