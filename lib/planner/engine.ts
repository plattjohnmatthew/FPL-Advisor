import { sellingPrice, moneyLabel, type Chip, type ManagerState, type PlanAction, type PlannedLineup, type PlannerPlayer, type PlannerRules, type TransferPlan, type TransferPlanContext, type Validation, type Violation } from "./types";

// Reviewed 2026/27 formation rules. Slots 1–11 start; 12 is the reserve
// goalkeeper; 13–15 are the ordered outfield substitutes.
export function validateLineup(players: PlannerPlayer[], lineup: PlannedLineup): Violation[] {
  const invalid = (message: string): Violation[] => [{ code: "INVALID_LINEUP", message, severity: "INVALID" }];
  if (lineup.playerIds.length !== 15 || new Set(lineup.playerIds).size !== 15 || players.length !== 15 || lineup.playerIds.some(id => !players.some(p => p.id === id))) return invalid("Select each of the 15 projected squad players exactly once. A transfer may have changed a saved lineup; update it for this Gameweek.");
  const ordered = lineup.playerIds.map(id => players.find(p => p.id === id)!);
  const starters = ordered.slice(0, 11);
  if (ordered[0].position !== "GK" || ordered[11].position !== "GK" || starters.filter(p => p.position === "GK").length !== 1 || starters.filter(p => p.position === "DEF").length < 3 || starters.filter(p => p.position === "MID").length < 2 || starters.filter(p => p.position === "FWD").length < 1 || ordered.slice(12).some(p => p.position === "GK")) return invalid("Starting XI must contain one goalkeeper, at least three defenders, two midfielders and one forward. Keep the reserve goalkeeper in its bench slot.");
  if (lineup.captainId === lineup.viceCaptainId || !starters.some(p => p.id === lineup.captainId) || !starters.some(p => p.id === lineup.viceCaptainId)) return invalid("Choose a distinct captain and vice-captain from the starting XI before benching either player.");
  return [];
}

export function lineupFromPlayers(players: PlannerPlayer[]): PlannedLineup {
  return { playerIds: [...players].sort((a, b) => a.slot - b.slot).map(p => p.id), captainId: players.find(p => p.captain)?.id ?? 0, viceCaptainId: players.find(p => p.vice)?.id ?? 0 };
}

export function swapLineupPlayers(players: PlannerPlayer[], firstId: number, secondId: number): PlannedLineup | null {
  const lineup = lineupFromPlayers(players);
  const first = lineup.playerIds.indexOf(firstId), second = lineup.playerIds.indexOf(secondId);
  if (first < 0 || second < 0 || first === second) return null;
  [lineup.playerIds[first], lineup.playerIds[second]] = [lineup.playerIds[second], lineup.playerIds[first]];
  return validateLineup(players, lineup).length ? null : lineup;
}

export function validateTransfers(state: ManagerState, action: PlanAction, rules: PlannerRules, allowHits = true): Validation {
  const violations: Violation[] = [];
  const invalid = (code: string, message: string, meta?: Violation["meta"]) => violations.push({ code, message, meta, severity: "INVALID" });
  if (!state.confirmed || !Number.isSafeInteger(state.bank) || state.bank < 0 || !Number.isInteger(state.freeTransfers) || state.freeTransfers < 0 || state.freeTransfers > rules.maxFreeTransfers) invalid("FINANCIAL_STATE_REQUIRED", "Confirm current squad, bank and free transfers before validating.");
  if (!rules.events.some(e => e.id === action.gameweek) || action.gameweek < state.gameweek) invalid("INVALID_GAMEWEEK", "Select a Gameweek at or after the financial baseline.");
  if (action.chips.length > 1) invalid("MULTIPLE_CHIPS_SAME_GAMEWEEK", "Only one chip may be used in a Gameweek.", { actual: action.chips.length, maximum: 1 });
  for (const chip of action.chips) {
    const window = rules.chips.find(c => c.kind === chip && c.from <= action.gameweek && c.to >= action.gameweek);
    if (!window || state.chips[window.key] !== "AVAILABLE") invalid("CHIP_NOT_AVAILABLE", `${chip.replaceAll("_", " ")} is unavailable or unconfirmed for GW${action.gameweek}.`);
    if (chip === "FREE_HIT" && rules.consecutiveFreeHitForbidden && state.previousFreeHitGameweek === action.gameweek - 1) invalid("CHIP_NOT_AVAILABLE", "Free Hit cannot be used in consecutive Gameweeks, including GW19/20.");
  }
  const unlimited = action.chips.length === 1 && ["WILDCARD", "FREE_HIT"].includes(action.chips[0]);
  if (!unlimited && action.transfers.length > rules.maxTransfers) invalid("TRANSFER_LIMIT", `At most ${rules.maxTransfers} transfers are permitted without Wildcard/Free Hit.`);
  const outgoing = action.transfers.map(t => t.outId); const incoming = action.transfers.map(t => t.incoming.id);
  if (new Set(outgoing).size !== outgoing.length || new Set(incoming).size !== incoming.length) invalid("DUPLICATE_TRANSFER", "A player can only be bought or sold once per Gameweek batch.");
  let proceeds = 0; let cost = 0;
  for (const transfer of action.transfers) {
    const owned = state.players.find(p => p.id === transfer.outId);
    if (!owned || incoming.includes(transfer.outId) || transfer.incoming.id === transfer.outId) invalid("INVALID_TRANSFER", "Each outgoing player must be owned before this Gameweek's transfers; circular moves are not supported.");
    if (owned && owned.position !== transfer.incoming.position) invalid("INVALID_POSITION_COUNTS", "The incoming player must have the outgoing player's position.");
    if (!transfer.incoming.canTransact) invalid("PLAYER_UNAVAILABLE", `${transfer.incoming.name} cannot currently be bought in FPL.`);
    if (owned?.sellingPrice == null || !Number.isSafeInteger(transfer.sellingPriceUsed) || transfer.sellingPriceUsed < 0 || transfer.sellingPriceUsed !== owned?.sellingPrice) invalid("SELLING_PRICE_REQUIRED", "Use the confirmed selling value of the owned player; market price is not a substitute.");
    if (!Number.isSafeInteger(transfer.purchasePriceUsed) || transfer.purchasePriceUsed < 0 || transfer.incoming.marketPrice !== transfer.purchasePriceUsed) invalid("INVALID_PRICE", "Incoming price assumptions must use integer £0.1m units.");
    proceeds += transfer.sellingPriceUsed; cost += transfer.purchasePriceUsed;
  }
  const bankAfter = state.bank + proceeds - cost;
  if (bankAfter < 0) invalid("INSUFFICIENT_FUNDS", `${moneyLabel(-bankAfter)} short. Required ${moneyLabel(cost)}; available ${moneyLabel(state.bank + proceeds)}.`, { required: cost, available: state.bank + proceeds, shortfall: -bankAfter });
  let players = state.players.map(p => {
    const move = action.transfers.find(t => t.outId === p.id);
    return move ? { ...move.incoming, slot: p.slot, captain: p.captain, vice: p.vice, purchasePrice: move.purchasePriceUsed, sellingPrice: move.purchasePriceUsed } : { ...p };
  });
  if (action.lineup) {
    const lineupViolations = validateLineup(players, action.lineup);
    violations.push(...lineupViolations);
    if (!lineupViolations.length) players = action.lineup.playerIds.map((id, index) => ({ ...players.find(p => p.id === id)!, slot: index + 1, captain: id === action.lineup!.captainId, vice: id === action.lineup!.viceCaptainId }));
  }
  if (players.length !== rules.squadSize || new Set(players.map(p => p.id)).size !== rules.squadSize) invalid("INVALID_SQUAD_SIZE", `The squad must contain ${rules.squadSize} distinct players.`, { required: rules.squadSize, actual: new Set(players.map(p => p.id)).size });
  for (const [position, count] of Object.entries(rules.positions)) if (players.filter(p => p.position === position).length !== count) invalid("INVALID_POSITION_COUNTS", `The squad requires ${count} ${position} players.`, { position, required: count, actual: players.filter(p => p.position === position).length });
  const clubs = new Map<number, PlannerPlayer[]>(); for (const player of players) clubs.set(player.teamId, [...(clubs.get(player.teamId) ?? []), player]);
  for (const club of clubs.values()) if (club.length > rules.clubLimit) invalid("TOO_MANY_PLAYERS_FROM_CLUB", `${club.length} players from ${club[0].teamName}; maximum ${rules.clubLimit}.`, { teamId: club[0].teamId, count: club.length, maximum: rules.clubLimit });
  const extras = unlimited ? 0 : Math.max(0, action.transfers.length - state.freeTransfers);
  if (extras && !allowHits) invalid("INSUFFICIENT_FREE_TRANSFERS", `${extras} additional transfer(s) require a ${extras * rules.hitPoints}-point hit.`, { extraTransfers: extras, hitCost: extras * rules.hitPoints });
  const remaining = unlimited ? state.freeTransfers : Math.max(0, state.freeTransfers - action.transfers.length);
  return { status: violations.length ? "INVALID" : "VALID", violations, players, bankAfter, freeTransfersRemaining: remaining,
    nextFreeTransfers: unlimited && rules.chipTransfersRetained ? state.freeTransfers : Math.min(rules.maxFreeTransfers, remaining + 1), hitCost: extras * rules.hitPoints, temporary: action.chips.length === 1 && action.chips[0] === "FREE_HIT" };
}

export function projectPlan(plan: TransferPlan, throughGameweek: number, currentPlayers: PlannerPlayer[] = [], now = new Date(), currentManager?: ManagerState): TransferPlanContext {
  if (throughGameweek < plan.startingGameweek || throughGameweek > Math.max(...plan.rules.events.map(e => e.id))) throw new Error("Requested projection is outside this plan's season.");
  let state = structuredClone(plan.baseline); const weeks: TransferPlanContext["weeks"] = [];
  let liveState = structuredClone(plan.baseline);
  liveState.players = liveState.players.map(p => {
    const current = currentPlayers.find(c => c.id === p.id);
    return current ? { ...p, teamId: current.teamId, position: current.position, marketPrice: current.marketPrice, sellingPrice: p.purchasePrice == null ? p.sellingPrice : sellingPrice(p.purchasePrice, current.marketPrice) } : p;
  });
  let blocked = false;
  for (let gameweek = state.gameweek; gameweek <= throughGameweek; gameweek++) {
    const action = plan.actions.find(a => a.gameweek === gameweek) ?? { gameweek, chips: [], notes: "", transfers: [] };
    const result = validateTransfers(state, action, plan.rules);
    const deadline = plan.rules.events.find(e => e.id === gameweek)?.deadline;
    if (deadline && Date.parse(deadline) <= now.getTime()) result.violations.push({ code: "DEADLINE_PASSED", message: `GW${gameweek}'s deadline has passed. This is a historical scenario projection, not approval for a real transfer now.`, severity: "WARNING" });
    if (currentManager && currentManager.id !== plan.baseline.id) result.violations.push({ code: "BASELINE_CHANGED", message: "Your confirmed current financial state changed. This scenario still uses its original baseline; create a new plan to rebase explicitly.", severity: "WARNING" });
    if (blocked) result.violations.push({ code: "PRIOR_GAMEWEEK_INVALID", message: "An earlier Gameweek is invalid; this projection is not an approved future squad.", severity: "INVALID" });
    // Revalidation is separate from frozen assumptions. Never rewrite saved prices.
    const liveAction = { ...action, transfers: action.transfers.map(move => {
      const current = currentPlayers.find(p => p.id === move.incoming.id);
      const out = liveState.players.find(p => p.id === move.outId);
      return { ...move, incoming: current ?? move.incoming, sellingPriceUsed: out?.sellingPrice ?? move.sellingPriceUsed, purchasePriceUsed: current?.marketPrice ?? move.purchasePriceUsed };
    }) };
    const liveResult = validateTransfers(liveState, liveAction, plan.rules);
    result.currentPriceBankAfter = liveResult.bankAfter;
    result.currentPriceSellingValues = Object.fromEntries(liveResult.players.map(p => [p.id, p.sellingPrice]));
    for (const move of action.transfers) {
      const live = currentPlayers.find(p => p.id === move.incoming.id); const outgoing = state.players.find(p => p.id === move.outId);
      const liveOut = currentPlayers.find(p => p.id === move.outId);
      const proceeds = outgoing?.purchasePrice != null && liveOut ? sellingPrice(outgoing.purchasePrice, liveOut.marketPrice) : move.sellingPriceUsed;
      if ((live && live.marketPrice !== move.purchasePriceUsed) || proceeds !== move.sellingPriceUsed) result.violations.push({ code: "PRICE_CHANGED", message: `${move.incoming.name}: prices changed since this move was saved. Future prices are assumptions.`, severity: "WARNING" });
      if (live && (live.teamId !== move.incoming.teamId || live.position !== move.incoming.position || !live.canTransact)) result.violations.push({ code: "PLAYER_DATA_CHANGED", message: `${live.name}: club, position or availability changed; review this move.`, severity: "INVALID" });
    }
    for (const violation of liveResult.violations) if (!result.violations.some(v => v.code === violation.code)) result.violations.push({ ...violation, code: `CURRENT_PRICE_${violation.code}`, message: `At current observed prices: ${violation.message}` });
    if (liveResult.bankAfter < 0 && result.bankAfter >= 0) result.violations.push({ code: "PRICE_CHANGE_INSUFFICIENT_FUNDS", message: `Plan now exceeds available budget by ${moneyLabel(-liveResult.bankAfter)} because player prices changed.`, meta: { shortfall: -liveResult.bankAfter }, severity: "INVALID" });
    if (state.players.some(p => p.purchasePrice == null && currentPlayers.some(c => c.id === p.id && c.marketPrice !== p.marketPrice))) result.violations.push({ code: "SELLING_PRICE_STALE", message: "An owned player's market price changed and its purchase price is unknown. Confirm the actual selling value before acting.", severity: "WARNING" });
    if (state.players.some(p => p.sellingPrice == null)) result.violations.push({ code: "SELLING_PRICE_REQUIRED", message: "Confirm selling prices for every owned player.", severity: "INVALID" });
    if (now.getTime() - Date.parse(plan.baseline.updatedAt) > 86400000) result.violations.push({ code: "BASELINE_AGE", message: "The manual baseline is over 24 hours old. Confirm it still represents your current finances before acting.", severity: "WARNING" });
    result.status = result.violations.some(v => v.severity === "INVALID") ? "INVALID" : result.violations.length ? "WARNING" : "VALID";
    blocked ||= result.status === "INVALID";
    if (gameweek >= plan.startingGameweek) weeks.push({ ...result, gameweek, chips: action.chips, chipAvailability: { ...state.chips }, previousFreeHitGameweek: state.previousFreeHitGameweek, transfers: action.transfers, notes: action.notes });
    const chips = { ...state.chips };
    for (const kind of action.chips) { const window = plan.rules.chips.find(c => c.kind === kind && c.from <= gameweek && c.to >= gameweek); if (window) chips[window.key] = "USED"; }
    state = { ...state, gameweek: gameweek + 1, players: result.temporary ? state.players : result.players, bank: result.temporary ? state.bank : result.bankAfter,
      freeTransfers: result.nextFreeTransfers, chips, previousFreeHitGameweek: action.chips.includes("FREE_HIT") ? gameweek : state.previousFreeHitGameweek };
    liveState = { ...liveState, gameweek: gameweek + 1, players: liveResult.temporary ? liveState.players : liveResult.players, bank: liveResult.temporary ? liveState.bank : liveResult.bankAfter, freeTransfers: liveResult.nextFreeTransfers, chips: { ...chips }, previousFreeHitGameweek: state.previousFreeHitGameweek };
  }
  return { planId: plan.id, name: plan.name, baseGameweek: plan.baseline.gameweek, startingGameweek: plan.startingGameweek, revision: plan.revision,
    weeks, totalHits: weeks.reduce((sum, week) => sum + week.hitCost, 0), priceAssumptions: "SAVED_NOT_PREDICTED" };
}

export function chipOptions(state: ManagerState, gameweek: number, rules: PlannerRules) {
  return (["WILDCARD", "FREE_HIT", "BENCH_BOOST", "TRIPLE_CAPTAIN"] as Chip[]).map(kind => {
    const window = rules.chips.find(c => c.kind === kind && c.from <= gameweek && c.to >= gameweek);
    const available = !!window && state.chips[window.key] === "AVAILABLE" && !(kind === "FREE_HIT" && state.previousFreeHitGameweek === gameweek - 1);
    return { kind, available, reason: available ? "Available" : "Used, unconfirmed, outside its window or unavailable after a Free Hit" };
  });
}
