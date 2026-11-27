import { chipOptions, projectPlan, validateTransfers } from "./engine";
import { moneyLabel, type Chip, type ManagerState, type PlannerPlayer, type PlannerRules, type TransferPlan, type TransferPlanContext, type Validation } from "./types";

export type ManagerQuestionCheck = { kind: "AFFORDABILITY" | "ROLLOVER" | "CHIP"; status: "VALID" | "INVALID" | "UNRESOLVED"; message: string; gameweek: number; validation?: Validation; freeTransfers?: number };
export type FplManagerContext = {
  evidenceId: string; source: "MANUAL"; updatedAt: string; current: ManagerState;
  planEvidenceId?: string; activePlan: TransferPlanContext | null;
  deterministicChecks: ManagerQuestionCheck[]; rulesVersion: string;
  limitations: string[]; retrievalPlayerNames: string[];
  marketObservations: Array<{ id: number; name: string; marketPrice: number; observedAt: string; source: "API" }>;
  chipWindows: PlannerRules["chips"]; currentChipOptions: ReturnType<typeof chipOptions>;
  transferRules: { maxFreeTransfers: number; hitPoints: number; clubLimit: number; squadSize: number; positions: PlannerRules["positions"]; chipTransfersRetained: boolean };
};
function matchPlayer(text: string, players: PlannerPlayer[]) {
  const phrase = text.toLocaleLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();
  const exact = players.filter(p => phrase === p.name.toLocaleLowerCase());
  if (exact.length === 1) return exact[0];
  const candidates = players.filter(p => p.name.toLocaleLowerCase().split(" ").at(-1) === phrase);
  return candidates.length === 1 ? candidates[0] : null;
}
export function managerQuestionChecks(question: string, manager: ManagerState, rules: PlannerRules, plan: TransferPlan | null, catalog: PlannerPlayer[], now = new Date()): ManagerQuestionCheck[] {
  const chipMatch = question.match(/(?:can|could|should|would).*?\b(wildcard|free hit|bench boost|triple captain)\b/i);
  const rollIntent = /\broll\b/i.test(question) && /transfer|\bft\b/i.test(question);
  const financialIntent = /afford|budget|enough money|shortfall/i.test(question);
  if (!chipMatch && !rollIntent && !financialIntent) return [];
  const explicitGw = question.match(/\bGW\s*(\d{1,2})\b/i);
  const gameweek = explicitGw ? Number(explicitGw[1]) : /next week|next gameweek/i.test(question) ? manager.gameweek + 1 : manager.gameweek;
  if (gameweek < manager.gameweek || gameweek > 38) return [{ kind: "AFFORDABILITY", status: "UNRESOLVED", message: "The requested Gameweek is outside the available financial baseline/season.", gameweek }];
  const deadline = rules.events.find(e => e.id === gameweek)?.deadline;
  if (!deadline || Date.parse(deadline) <= now.getTime()) return [{ kind: chipMatch ? "CHIP" : rollIntent ? "ROLLOVER" : "AFFORDABILITY", status: "UNRESOLVED", gameweek, message: "The target Gameweek deadline has passed. Update current financial state for the next open deadline; historical projections cannot approve an actual transfer now." }];
  const baselinePlan: TransferPlan = plan ?? { id: "current-state-projection", entryId: manager.entryId, name: "Current state only", baseline: manager, rules, startingGameweek: manager.gameweek, actions: [], revision: 0, activeAi: false, archived: false, updatedAt: manager.updatedAt };
  if (chipMatch) {
    if (plan && plan.baseline.id !== manager.id) return [{ kind: "CHIP", status: "UNRESOLVED", gameweek, message: "The plan uses an older financial/chip baseline. Confirm a current scenario before approving chip use." }];
    const kind = chipMatch[1].toUpperCase().replaceAll(" ", "_") as Chip;
    const week = projectPlan(baselinePlan, gameweek, catalog, now).weeks.at(-1)!;
    const validation = validateTransfers({ ...manager, gameweek, players: week.players, bank: week.bankAfter, freeTransfers: week.freeTransfersRemaining, chips: week.chipAvailability, previousFreeHitGameweek: week.previousFreeHitGameweek }, { gameweek, chips: [kind], transfers: [], notes: "Chat chip eligibility check" }, rules);
    return [{ kind: "CHIP", status: validation.status === "INVALID" || week.status === "INVALID" ? "INVALID" : "VALID", gameweek, validation,
      message: validation.status === "INVALID" || week.status === "INVALID" ? `Chip use is not approved for GW${gameweek}: ${[...week.violations, ...validation.violations].map(v => v.message).join(" ")}` : `${kind.replaceAll("_", " ")} is available under the confirmed baseline for GW${gameweek}. This eligibility check is not a recommendation to play it; strategic value depends on fixtures and cited creator evidence.` }];
  }
  if (/\broll\b/i.test(question) && /transfer|\bft\b/i.test(question)) {
    if (plan && plan.baseline.id !== manager.id) return [{ kind: "ROLLOVER", status: "UNRESOLVED", gameweek, message: "The active plan uses an older free-transfer baseline. Create a scenario from confirmed current state to approve rollover figures for your actual team." }];
    const rolled = { ...baselinePlan, actions: baselinePlan.actions.filter(a => a.gameweek !== manager.gameweek) };
    const week = projectPlan(rolled, gameweek, catalog, now).weeks.at(-1)!;
    return [{ kind: "ROLLOVER", status: week.status === "INVALID" ? "INVALID" : "VALID", gameweek, freeTransfers: week.freeTransfersRemaining, message: `If you roll GW${manager.gameweek}, this scenario has ${week.freeTransfersRemaining} free transfer(s) remaining in GW${gameweek}, capped at ${rules.maxFreeTransfers}. Earlier planned actions and chip rules are included.` }];
  }
  if (!/afford|budget|enough money|shortfall/i.test(question)) return [];
  if (plan && plan.baseline.id !== manager.id) return [{ kind: "AFFORDABILITY", status: "UNRESOLVED", gameweek, message: "The active scenario uses an older financial baseline than your confirmed current state. Its historical projection is unchanged; create a new scenario from current finances before approving an actual transfer." }];
  if (now.getTime() - Date.parse(manager.updatedAt) > 86400000) return [{ kind: "AFFORDABILITY", status: "UNRESOLVED", gameweek, message: "Current finances are more than 24 hours old. Confirm a new financial snapshot before approving an actual transfer; saved plans remain hypothetical scenarios." }];
  const pair = question.match(/(?:afford|buy|sign|bring in)\s+(.+?)\s+(?:for|instead of|to replace)\s+(.+?)(?:\s+next week|\s+next gameweek|\s+in\s+GW\s*\d+|\?|$)/i);
  if (!pair) return [{ kind: "AFFORDABILITY", status: "UNRESOLVED", gameweek, message: "Affordability requires an unambiguous incoming and outgoing player. Ask, for example, ‘Can I afford Palmer for Rogers in GW14?’ or add the exact move to a plan. No transfer is approved from prose alone." }];
  const week = projectPlan(baselinePlan, gameweek, catalog, now).weeks.at(-1)!;
  const incoming = matchPlayer(pair[1], catalog), outgoing = matchPlayer(pair[2], week.players);
  if (!incoming || !outgoing || outgoing.sellingPrice == null) return [{ kind: "AFFORDABILITY", status: "UNRESOLVED", gameweek, message: "The incoming/outgoing names or owned selling price are missing or ambiguous. Confirm the players and selling value in Transfer Planner; no transfer has been approved." }];
  const projectedState = { ...manager, gameweek, players: week.players, bank: week.bankAfter, freeTransfers: week.freeTransfersRemaining, chips: week.chipAvailability, previousFreeHitGameweek: week.previousFreeHitGameweek };
  const liveOut = catalog.find(p => p.id === outgoing.id);
  if (liveOut && liveOut.marketPrice !== outgoing.marketPrice) return [{ kind: "AFFORDABILITY", status: "UNRESOLVED", gameweek, message: "The outgoing player's market price changed after its selling value was saved. Confirm the actual selling value in a new financial snapshot or review current-price warnings in the plan; no transfer is approved." }];
  const validation = validateTransfers(projectedState, { gameweek, chips: week.chips, notes: "Explicit chat affordability check", transfers: [{ outId: outgoing.id, incoming, sellingPriceUsed: outgoing.sellingPrice, purchasePriceUsed: incoming.marketPrice }] }, rules);
  if (week.status === "INVALID") { validation.status = "INVALID"; validation.violations.push({ code: "INVALID_EXISTING_PLAN", severity: "INVALID", message: "The active scenario is already invalid in this Gameweek." }); }
  return [{ kind: "AFFORDABILITY", status: validation.status === "INVALID" ? "INVALID" : "VALID", gameweek, validation,
    message: validation.status === "INVALID" ? `Not approved for GW${gameweek}: ${validation.violations.map(v => v.message).join(" ")}` : `At current saved prices, ${incoming.name} for ${outgoing.name} in GW${gameweek} is affordable with ${moneyLabel(validation.bankAfter)} remaining and ${validation.hitCost} additional hit points. Selling value ${moneyLabel(outgoing.sellingPrice)} is used, not market value. Future price changes could invalidate it.` }];
}
export function buildManagerContext(manager: ManagerState, rules: PlannerRules, plan: TransferPlan | null, catalog: PlannerPlayer[], question: string, now = new Date()): FplManagerContext {
  const highestRequested = Math.max(manager.gameweek + 5, ...Array.from(question.matchAll(/\bGW\s*(\d{1,2})\b/gi)).map(m => Number(m[1])));
  const through = Math.min(38, Math.min(manager.gameweek + 11, highestRequested));
  const activePlan = plan ? projectPlan(plan, Math.max(plan.startingGameweek, through), catalog, now, manager) : null;
  return { evidenceId: `manager-state:${manager.id}`, source: "MANUAL", updatedAt: manager.updatedAt, current: manager, planEvidenceId: plan ? `transfer-plan:${plan.id}` : undefined,
    activePlan, deterministicChecks: managerQuestionChecks(question, manager, rules, plan, catalog, now), rulesVersion: rules.version,
    limitations: ["Financial values and squad are manually confirmed, not authenticated FPL data.", "Future prices are saved planning assumptions, not predictions.", "The real squad and the immutable plan baseline may differ. No automatic rebasing.", "Only explicit, unambiguous transfer pairs are approved by deterministic chat checks; other recommendations need planner validation."],
    retrievalPlayerNames: [...new Set([...manager.players.map(p => p.name), ...(plan?.actions.flatMap(a => a.transfers.map(t => t.incoming.name)) ?? [])])].slice(0, 60),
    marketObservations: catalog.filter(p => manager.players.some(m => m.id === p.id) || plan?.actions.some(a => a.transfers.some(t => t.incoming.id === p.id))).slice(0, 60).map(p => ({ id: p.id, name: p.name, marketPrice: p.marketPrice, observedAt: p.observedAt, source: "API" })),
    chipWindows: rules.chips, currentChipOptions: chipOptions(manager, manager.gameweek, rules),
    transferRules: { maxFreeTransfers: rules.maxFreeTransfers, hitPoints: rules.hitPoints, clubLimit: rules.clubLimit, squadSize: rules.squadSize, positions: rules.positions, chipTransfersRetained: rules.chipTransfersRetained } };
}

export function selectAiPlan(question: string, plans: TransferPlan[]) {
  const named = plans.filter(p => {
    const escaped = p.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return p.name.length < 4 ? new RegExp(`(?:plan\\s+|["“])${escaped}(?:["”]|\\b)`, "i").test(question) : new RegExp(`(?:^|\\W)${escaped}(?:$|\\W)`, "i").test(question);
  });
  if (named.length > 1) throw new Error("Please reference one uniquely named transfer plan at a time.");
  const quoted = question.match(/\bplan\s+["“]([^"”]+)["”]/i);
  if (quoted && !named.length) throw new Error("The explicitly named plan was not found.");
  return named[0] ?? plans.find(p => p.activeAi) ?? null;
}

// Keep database lineage/full evidence in saved responses, but send only useful
// objective fields to the model. Never send the catalog or every saved scenario.
export function managerModelContext(context: FplManagerContext) {
  const player = (p: PlannerPlayer) => ({ id: p.id, name: p.name, teamId: p.teamId, position: p.position, marketPrice: p.marketPrice, purchasePrice: p.purchasePrice, sellingPrice: p.sellingPrice, slot: p.slot, captain: p.captain, vice: p.vice });
  return { evidenceId: context.evidenceId, source: context.source, updatedAt: context.updatedAt,
    current: { entryId: context.current.entryId, gameweek: context.current.gameweek, bank: context.current.bank, freeTransfers: context.current.freeTransfers, players: context.current.players.map(player), chips: context.current.chips },
    planEvidenceId: context.planEvidenceId, activePlan: context.activePlan ? { planId: context.activePlan.planId, name: context.activePlan.name, baseGameweek: context.activePlan.baseGameweek, priceAssumptions: context.activePlan.priceAssumptions,
      weeks: context.activePlan.weeks.map(w => ({ gameweek: w.gameweek, players: w.players.map(player), bankAfter: w.bankAfter, currentPriceBankAfter: w.currentPriceBankAfter, freeTransfersRemaining: w.freeTransfersRemaining, hitCost: w.hitCost, chips: w.chips, temporary: w.temporary, status: w.status, violations: w.violations,
        transfers: w.transfers.map(t => ({ outId: t.outId, inId: t.incoming.id, incomingName: t.incoming.name, sellingPriceUsed: t.sellingPriceUsed, purchasePriceUsed: t.purchasePriceUsed })) })), fixtureHorizon: context.activePlan.fixtureHorizon } : null,
    deterministicChecks: context.deterministicChecks.map(c => ({ kind: c.kind, status: c.status, message: c.message, gameweek: c.gameweek, freeTransfers: c.freeTransfers, validation: c.validation ? { status: c.validation.status, bankAfter: c.validation.bankAfter, hitCost: c.validation.hitCost, violations: c.validation.violations } : undefined })),
    chipWindows: context.chipWindows, currentChipOptions: context.currentChipOptions, marketObservations: context.marketObservations, transferRules: context.transferRules, limitations: context.limitations };
}
