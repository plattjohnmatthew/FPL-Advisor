import { z } from "zod";
import type { PlannerRules, Chip } from "./types";

const chipNames: Record<string, Chip> = { wildcard: "WILDCARD", freehit: "FREE_HIT", bboost: "BENCH_BOOST", "3xc": "TRIPLE_CAPTAIN" };
export function rulesFromBootstrap(raw: unknown, observedAt = new Date().toISOString()): PlannerRules {
  const parsed = z.object({
    events: z.array(z.object({ id: z.number().int().positive(), deadline_time: z.string().datetime(), overrides: z.object({ rules: z.record(z.string(), z.unknown()) }).optional() })).length(38),
    element_types: z.array(z.object({ singular_name_short: z.string(), squad_select: z.number().int().positive() })).length(4),
    game_settings: z.object({ squad_squadsize: z.number().int().positive(), squad_team_limit: z.number().int().positive(), max_extra_free_transfers: z.number().int().nonnegative(), transfers_cap: z.number().int().positive() }),
    chips: z.array(z.object({ id: z.number().int(), name: z.string(), start_event: z.number().int(), stop_event: z.number().int() })),
  }).parse(raw);
  const year = new Date(parsed.events[0].deadline_time).getUTCFullYear();
  // Narrative semantics are explicitly verified for this season. New seasons fail
  // closed until their rules are reviewed, rather than silently inheriting them.
  if (year !== 2026 || parsed.events.some(e => Object.keys(e.overrides?.rules ?? {}).length)) throw new Error("Season rules or event overrides require review before planning.");
  const chips = parsed.chips.map(c => { const kind = chipNames[c.name]; if (!kind) throw new Error("Unsupported FPL chip"); return { key: `${kind}:${c.id}`, kind, from: c.start_event, to: c.stop_event }; });
  if (chips.length !== 8) throw new Error("Expected the verified eight-chip season configuration.");
  return { season: "2026/27", version: "2026-27-verified-2026-11-21", verifiedAt: observedAt, source: "API",
    squadSize: parsed.game_settings.squad_squadsize, positions: Object.fromEntries(parsed.element_types.map(p => [p.singular_name_short === "GKP" ? "GK" : p.singular_name_short, p.squad_select])) as PlannerRules["positions"],
    clubLimit: parsed.game_settings.squad_team_limit, maxFreeTransfers: 1 + parsed.game_settings.max_extra_free_transfers,
    hitPoints: 4, maxTransfers: parsed.game_settings.transfers_cap, chipTransfersRetained: true, consecutiveFreeHitForbidden: true,
    chips, events: parsed.events.map(e => ({ id: e.id, deadline: e.deadline_time })) };
}
