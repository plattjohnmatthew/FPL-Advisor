import Link from "next/link";
import type { ResearchResponse } from "@/lib/research/schema";
import { moneyLabel } from "@/lib/planner/types";
export function ManagerContextSources({ response }: { response: ResearchResponse }) {
  const context = response.managerContext;
  if (context === undefined) return null;
  if (!context) return <aside className="ask-note">Manager finances were not available. <Link href="/planner">Confirm financial state</Link> before relying on budget or transfer advice.</aside>;
  const current = context.current;
  return <section className="answer-sources" aria-label="Financial and plan context"><h3>Current facts · manually confirmed</h3><p>GW{current.gameweek} · bank {moneyLabel(current.bank)} · {current.freeTransfers} FT · MANUAL saved {context.updatedAt}. Market prices are separate saved API observations.</p>
    {context.deterministicChecks.map((check, index) => <p key={index}><strong>Rules engine: {check.status}</strong> · {check.message}</p>)}
    {context.activePlan && <details><summary>Planned state · {context.activePlan.name}</summary><p>Immutable baseline GW{context.activePlan.baseGameweek}; not automatically rebased to your current team.</p><ul>{context.activePlan.weeks.map(w => <li key={w.gameweek}>GW{w.gameweek}: {moneyLabel(w.bankAfter)} ITB · {w.freeTransfersRemaining} FT · −{w.hitCost} points · {w.status} {w.chips.join(", ")}{w.temporary ? " · Temporary Free Hit squad" : ""}{w.violations.map(v => <p key={`${v.code}-${v.message}`}>{v.message}</p>)}</li>)}</ul></details>}
    <p>Future prices are assumptions. Creator opinions and AI interpretation do not override these deterministic checks. <Link href="/planner">Inspect Transfer Planner</Link></p></section>;
}
