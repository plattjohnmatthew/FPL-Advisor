import Link from "next/link";
import { getAppCapabilities } from "@/lib/app-config";
import { FplSelectedEntryRepository } from "@/lib/fpl-entry/selection-repository";
import { listPlans, loadManagerState } from "@/lib/planner/repository";
export async function PlayerPlanStatus({ playerId }: { playerId: number }) {
  if (!getAppCapabilities().canWriteData) return null;
  let labels: string[] = [];
  try {
    const entryId = await new FplSelectedEntryRepository().getSelectedEntryId();
    const [manager, plans] = await Promise.all([loadManagerState(entryId), listPlans(entryId)]);
    if (manager?.players.some(p => p.id === playerId)) labels.push("In your confirmed team");
    const active = plans.find(p => p.activeAi);
    if (active) for (const action of active.actions) {
      if (action.transfers.some(t => t.incoming.id === playerId)) labels.push(`Planned for GW${action.gameweek}`);
      if (action.transfers.some(t => t.outId === playerId)) labels.push(`Planned sale GW${action.gameweek}`);
    }
  } catch { labels = ["Plan status unavailable"]; }
  return <aside className="planner-player-status">{labels.map(label => <span key={label}>{label} · </span>)}<Link prefetch={false} href={`/planner?playerId=${playerId}`}>Add to active transfer plan</Link></aside>;
}
