"use client";
import { useState } from "react";
import type { PlannerBootstrap } from "@/lib/planner/repository";
import { moneyLabel, priceToTenths } from "@/lib/planner/types";
import { Button, Input, Select } from "@/components/ui/primitives";

export function FinanceForm({ data, onSave, busy }: { data: PlannerBootstrap; onSave: (state: unknown) => Promise<void>; busy: boolean }) {
  const state = data.manager;
  const next = data.nextGameweek;
  const [gameweek, setGameweek] = useState(state?.gameweek ?? next);
  const [bank, setBank] = useState(state ? (state.bank / 10).toFixed(1) : "");
  const [freeTransfers, setFreeTransfers] = useState(state?.freeTransfers == null ? "" : String(state.freeTransfers));
  const [previousFreeHit, setPreviousFreeHit] = useState(state?.previousFreeHitGameweek ? String(state.previousFreeHitGameweek) : "");
  const [chips, setChips] = useState(state?.chips ?? {});
  const [confirmed, setConfirmed] = useState(false);
  const [captainId, setCaptainId] = useState(String(state?.players.find(p => p.captain)?.id ?? data.squad?.picks.find(p => p.isCaptain)?.fplPlayerId ?? ""));
  const [viceCaptainId, setViceCaptainId] = useState(String(state?.players.find(p => p.vice)?.id ?? data.squad?.picks.find(p => p.isViceCaptain)?.fplPlayerId ?? ""));
  const [error, setError] = useState<string | null>(null);
  const [players, setPlayers] = useState(Array.from({ length: 15 }, (_, index) => {
    const owned = state?.players[index];
    return { id: String(owned?.id ?? data.squad?.picks[index]?.fplPlayerId ?? ""), purchase: owned?.purchasePrice == null ? "" : (owned.purchasePrice / 10).toFixed(1), selling: owned?.sellingPrice == null ? "" : (owned.sellingPrice / 10).toFixed(1) };
  }));
  return <details className="panel planner-finances" open={!state}>
    <summary><strong>Current squad & financial state</strong> · {state ? `MANUAL · saved ${state.updatedAt}` : "Confirmation required"}</summary>
    <p>Public picks are post-deadline and may omit your latest moves. Confirm all 15 current players and the remaining transfers for the Gameweek below. No FPL passwords or cookies are required. Saving creates a new financial snapshot; existing plans keep their original baseline.</p>
    <form onSubmit={async event => { event.preventDefault(); setError(null); try { if (!freeTransfers.trim()) throw new Error("Enter remaining free transfers; zero is permitted."); await onSave({ gameweek, bank: priceToTenths(bank), freeTransfers: Number(freeTransfers), previousFreeHitGameweek: previousFreeHit ? Number(previousFreeHit) : null, chips, confirmed, captainId: Number(captainId), viceCaptainId: Number(viceCaptainId), players: players.map(p => ({ id: Number(p.id), purchasePrice: p.purchase ? priceToTenths(p.purchase) : null, sellingPrice: priceToTenths(p.selling) })) }); setConfirmed(false); } catch (e) { setError(e instanceof Error ? e.message : "Financial state could not be saved."); } }}>
      <div className="planner-fields"><label>Financial snapshot Gameweek<Select value={gameweek} onChange={e => setGameweek(Number(e.target.value))}>{data.rules.events.map(e => <option key={e.id} value={e.id}>GW{e.id} · {e.deadline.slice(0, 10)}</option>)}</Select></label><label>Bank (£m, MANUAL)<Input required inputMode="decimal" value={bank} onChange={e => setBank(e.target.value)} placeholder="0.4" /></label><label>Free transfers remaining (MANUAL)<Input required type="number" min={0} max={data.rules.maxFreeTransfers} value={freeTransfers} onChange={e => setFreeTransfers(e.target.value)} /></label><label>Previous Free Hit GW (if any)<Input type="number" min={1} max={38} value={previousFreeHit} onChange={e => setPreviousFreeHit(e.target.value)} /></label></div>
      <p>Enter purchase/selling values in £m, e.g. 7.5. Selling value is what FPL actually returns, not the market price. Purchase price is optional if the selling price is confirmed; future selling-value revalidation will then be limited.</p>
      <datalist id="planner-player-ids">{data.players.map(p => <option key={p.id} value={p.id}>{p.name} · {p.position} · {p.teamName}</option>)}</datalist>
      <div className="planner-finance-players">{players.map((p, index) => { const canonical = data.players.find(c => c.id === Number(p.id)); return <fieldset key={index}><legend>Slot {index + 1}{index > 10 ? " · Bench" : " · Starting XI"}</legend><label>FPL player ID<Input list="planner-player-ids" inputMode="numeric" required value={p.id} onChange={e => setPlayers(old => old.map((v, i) => i === index ? { id: e.target.value, purchase: "", selling: "" } : v))} /></label><p>{canonical ? `${canonical.name} · ${canonical.position} · ${canonical.teamName}` : "Select a valid player ID"}</p><p>Market: {canonical ? moneyLabel(canonical.marketPrice) : "Unknown"} · API {canonical?.observedAt.slice(0, 10)}</p><label>Purchase £m · MANUAL<Input inputMode="decimal" value={p.purchase} onChange={e => setPlayers(old => old.map((v, i) => i === index ? { ...v, purchase: e.target.value } : v))} placeholder="Optional" /></label><label>Selling £m · MANUAL<Input required inputMode="decimal" value={p.selling} onChange={e => setPlayers(old => old.map((v, i) => i === index ? { ...v, selling: e.target.value } : v))} /></label></fieldset>; })}</div>
      <div className="planner-fields"><label>Current captain<Select required value={captainId} onChange={e => setCaptainId(e.target.value)}><option value="">Choose captain</option>{players.filter(p => p.id).map((p, i) => <option key={i} value={p.id}>{data.players.find(c => c.id === Number(p.id))?.name ?? p.id}</option>)}</Select></label><label>Current vice-captain<Select required value={viceCaptainId} onChange={e => setViceCaptainId(e.target.value)}><option value="">Choose vice-captain</option>{players.filter(p => p.id).map((p, i) => <option key={i} value={p.id}>{data.players.find(c => c.id === Number(p.id))?.name ?? p.id}</option>)}</Select></label></div>
      <h3>Chip availability · MANUAL</h3><div className="planner-fields">{data.rules.chips.map(c => <label key={c.key}>{c.kind.replaceAll("_", " ")} · GW{c.from}–{c.to}<Select value={chips[c.key] ?? "UNKNOWN"} onChange={e => setChips(old => ({ ...old, [c.key]: e.target.value as "AVAILABLE" | "USED" | "UNKNOWN" }))}><option value="UNKNOWN">Unconfirmed</option><option value="AVAILABLE">Available in this window</option><option value="USED">Used / unavailable</option></Select></label>)}</div>
      <label className="planner-confirm"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />I confirm these are my current 15 players, finances and chip states for this Gameweek.</label>
      <Button type="submit" disabled={!confirmed || busy} loading={busy}>Save financial snapshot</Button>{error && <p role="alert">{error}</p>}
    </form>
  </details>;
}
