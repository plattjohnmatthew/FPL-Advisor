"use client";

import { lineupFromPlayers, validateLineup } from "@/lib/planner/engine";
import type { PlannedLineup, PlannerPlayer } from "@/lib/planner/types";
import { Select } from "@/components/ui/primitives";

export function LineupEditor({ players, lineup, onChange }: { players: PlannerPlayer[]; lineup?: PlannedLineup; onChange: (lineup: PlannedLineup) => void }) {
  const selected = lineup ?? lineupFromPlayers(players);
  const errors = validateLineup(players, selected);
  function swap(slot: number, id: number) {
    const playerIds = [...selected.playerIds];
    const other = playerIds.indexOf(id);
    if (other < 0) return;
    [playerIds[slot], playerIds[other]] = [playerIds[other], playerIds[slot]];
    onChange({ ...selected, playerIds });
  }
  const starters = selected.playerIds.slice(0, 11).map(id => players.find(p => p.id === id)).filter((p): p is PlannerPlayer => !!p);
  return <section aria-label="Starting XI and bench editor">
    <p>Choose your XI and substitute priority, then Save plan. Selections carry forward until changed. To bench your captain or vice-captain, choose another starter for that role first. This only changes your scenario.</p>
    {errors.length > 0 && <div role="alert">{errors.map(v => <p key={v.message}>{v.message}</p>)}<button type="button" onClick={() => onChange(lineupFromPlayers(players))}>Reset to projected player order</button></div>}
    <div className="planner-fields">
      <label>Lineup captain<Select value={selected.captainId} onChange={e => onChange({ ...selected, captainId: Number(e.target.value) })}>{starters.map(p => <option key={p.id} value={p.id} disabled={p.id === selected.viceCaptainId}>{p.name}</option>)}</Select></label>
      <label>Lineup vice-captain<Select value={selected.viceCaptainId} onChange={e => onChange({ ...selected, viceCaptainId: Number(e.target.value) })}>{starters.map(p => <option key={p.id} value={p.id} disabled={p.id === selected.captainId}>{p.name}</option>)}</Select></label>
    </div>
    <div className="planner-lineup-slots">{selected.playerIds.map((id, index) => <label key={index}>{index === 0 ? "Starting goalkeeper" : index < 11 ? `Starter ${index + 1}` : index === 11 ? "Reserve goalkeeper" : `Outfield bench ${index - 11}`}<Select aria-label={index === 0 ? "Starting goalkeeper" : index < 11 ? `Starter ${index + 1}` : index === 11 ? "Reserve goalkeeper" : `Outfield bench ${index - 11}`} value={id} onChange={e => swap(index, Number(e.target.value))}>
      {!players.some(p => p.id === id) && <option value={id}>Player no longer in squad</option>}
      {players.map(p => { const order = [...selected.playerIds]; const other = order.indexOf(p.id); if (other >= 0) [order[index], order[other]] = [order[other], order[index]]; return <option key={p.id} value={p.id} disabled={p.id !== id && (other < 0 || validateLineup(players, { ...selected, playerIds: order }).length > 0)}>{p.name} · {p.position}</option>; })}
    </Select></label>)}</div>
  </section>;
}
