import Link from "next/link";
import type { ResearchResponse } from "@/lib/research/schema";
import { citedFixtureTeams } from "@/lib/research/fixture-context";
import { FPL_FIXTURES_URL } from "@/lib/fpl/endpoints";

export function OfficialFixtureSources({ response }: { response: ResearchResponse }) {
  const context = response.officialFixtureContext;
  if (!context) return null; // Older saved answers have no fixture snapshot.
  const ids = [...response.answer.answerSummaryEvidenceIds, ...response.answer.findings.flatMap(finding => finding.evidenceIds)];
  const teams = citedFixtureTeams(context, ids);
  if (!teams.length && context.status === "CURRENT") return null;
  return <section className="answer-sources" aria-label="Official fixture context">
    <h3>Official FPL fixture context</h3>
    <p>Saved observation: {context.updatedAt ?? "unavailable"}. Upcoming as of {context.asOfDate} (UTC). Separate from creator opinions and the selected creator-research period.</p>
    {context.status === "STALE" && <p role="note">These saved fixtures are stale. Refresh FPL data in Settings before relying on upcoming runs.</p>}
    {context.status === "UNAVAILABLE" && <p role="note">Official fixture data was unavailable for this answer. Missing data does not establish a blank gameweek or the absence of a favourable run.</p>}
    {teams.length > 0 && <><p>Favourable runs are calculated by this app from official difficulty ratings.</p><details><summary>Inspect the saved fixture evidence used</summary><ul>{teams.map(team => <li key={team.evidenceId}><strong>{team.teamName}</strong><ul>{team.fixtures.map((fixture, index) => <li key={fixture.fixtureId}>{index + 1}. GW{fixture.eventId ?? "unconfirmed"}: {fixture.opponentName} ({fixture.venue}), FDR {fixture.difficulty} · {fixture.kickoffTime ?? "Kickoff unconfirmed"}</li>)}</ul>{team.strongRuns.map(run => <p key={`${run.start}-${run.end}-${run.rule}`}>Matches {run.start + 1}–{run.end + 1}: {run.rule === "THREE_TWO_GREEN_ONE_NEUTRAL" ? "2 green + 1 neutral" : run.rule === "FIVE_TWO_GREEN_NO_RED" ? "2+ green, no red" : "3+ green, max 1 red"}</p>)}</li>)}</ul></details></>}
    <p><Link prefetch={false} href="/fixtures">View the current fixture table</Link> · <a href={FPL_FIXTURES_URL} target="_blank" rel="noreferrer">Official FPL fixture source ↗</a></p>
  </section>;
}
