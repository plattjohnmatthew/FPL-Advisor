import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fixtureDataStatus } from "@/lib/fpl/fixture-runs";
import type { SquadFixtureCalendar, TeamFixture } from "@/lib/fpl/fixture-runs";

export async function loadPlannerFixtureCalendar(): Promise<SquadFixtureCalendar> {
  const db = createSupabaseServerClient();
  const [fixtures, teams, sync] = await Promise.all([
    db.from("fpl_fixtures").select("*").not("event_id", "is", null).order("event_id").order("kickoff_time"),
    db.from("fpl_teams").select("fpl_team_id,name,short_name"),
    db.from("fpl_sync_runs").select("completed_at").eq("status", "COMPLETED").order("completed_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (fixtures.error || teams.error || sync.error) throw new Error("Planner fixtures unavailable.");
  const fixturesByTeam = Object.fromEntries(teams.data.map(team => [Number(team.fpl_team_id), fixtures.data.filter(f => f.home_team_id === team.fpl_team_id || f.away_team_id === team.fpl_team_id).map((f): TeamFixture => {
    const home = f.home_team_id === team.fpl_team_id; const opponent = teams.data.find(t => t.fpl_team_id === (home ? f.away_team_id : f.home_team_id));
    return { fixtureId: f.fpl_fixture_id, eventId: f.event_id, kickoffTime: f.kickoff_time, opponentName: opponent?.name ?? "Unknown", opponentShortName: opponent?.short_name ?? "?", venue: home ? "H" : "A", difficulty: home ? f.home_difficulty : f.away_difficulty };
  })]));
  const gameweeks = [...new Set(fixtures.data.map(f => Number(f.event_id)))].sort((a, b) => a - b);
  return { fixturesByTeam, gameweeks, defaultGameweek: gameweeks[0] ?? null, updatedAt: sync.data?.completed_at ?? null, status: fixtureDataStatus(sync.data?.completed_at ?? null) };
}

export async function fixturesByTeam(teamId: number, fromGameweek: number, toGameweek: number) {
  if (!Number.isInteger(teamId) || teamId < 1 || !Number.isInteger(fromGameweek) || !Number.isInteger(toGameweek) || fromGameweek < 1 || toGameweek > 38 || fromGameweek > toGameweek) throw new Error("Invalid fixture horizon.");
  const db = createSupabaseServerClient();
  const [fixtures, teams, sync] = await Promise.all([
    db.from("fpl_fixtures").select("*").or(`home_team_id.eq.${teamId},away_team_id.eq.${teamId}`).gte("event_id", fromGameweek).lte("event_id", toGameweek).order("kickoff_time"),
    db.from("fpl_teams").select("fpl_team_id,name,short_name"),
    db.from("fpl_sync_runs").select("completed_at").eq("status", "COMPLETED").order("completed_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (fixtures.error || teams.error || sync.error) throw new Error("Canonical fixture data is unavailable.");
  const freshness = fixtureDataStatus(sync.data?.completed_at ?? null);
  return Array.from({ length: toGameweek - fromGameweek + 1 }, (_, i) => {
    const gameweek = fromGameweek + i;
    const matches = fixtures.data.filter(f => f.event_id === gameweek).map(f => {
      const home = f.home_team_id === teamId;
      const opponent = teams.data.find(t => t.fpl_team_id === (home ? f.away_team_id : f.home_team_id));
      return { fixtureId: f.fpl_fixture_id, opponent: opponent?.name ?? "Unknown", opponentShortName: opponent?.short_name ?? "?", venue: home ? "H" : "A", gameweek, kickoff: f.kickoff_time, difficulty: home ? f.home_difficulty : f.away_difficulty };
    });
    return { gameweek, freshness, status: matches.length > 1 ? "DOUBLE" : matches.length === 1 ? "SINGLE" : freshness === "CURRENT" ? "BLANK" : "UNAVAILABLE", matches };
  });
}
