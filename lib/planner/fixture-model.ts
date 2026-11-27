import type { SquadFixtureCalendar } from "@/lib/fpl/fixture-runs";
export function fixtureHorizon(calendar: SquadFixtureCalendar, teamIds: number[], from: number, to: number) {
  return { from, to, freshness: calendar.status, observedAt: calendar.updatedAt, teams: [...new Set(teamIds)].map(teamId => ({ teamId,
    gameweeks: Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => {
      const gameweek = from + i; const matches = (calendar.fixturesByTeam[teamId] ?? []).filter(f => f.eventId === gameweek);
      return { gameweek, status: matches.length > 1 ? "DOUBLE" : matches.length === 1 ? "SINGLE" : calendar.status === "CURRENT" && Object.hasOwn(calendar.fixturesByTeam, teamId) ? "BLANK" : "UNAVAILABLE", matches };
    }),
  })) };
}
