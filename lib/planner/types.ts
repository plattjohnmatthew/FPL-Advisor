import { z } from "zod";
import type { FplPosition } from "@/lib/fpl/types";

export const ChipSchema = z.enum(["WILDCARD", "FREE_HIT", "BENCH_BOOST", "TRIPLE_CAPTAIN"]);
export type Chip = z.infer<typeof ChipSchema>;
export type ChipWindow = { key: string; kind: Chip; from: number; to: number };
export type PlannerRules = {
  season: string; version: string; verifiedAt: string; source: "API";
  squadSize: number; positions: Record<FplPosition, number>; clubLimit: number;
  maxFreeTransfers: number; hitPoints: number; maxTransfers: number;
  chipTransfersRetained: boolean; consecutiveFreeHitForbidden: boolean;
  chips: ChipWindow[]; events: Array<{ id: number; deadline: string }>;
};
export type PlannerPlayer = {
  id: number; name: string; teamId: number; teamName: string; position: FplPosition;
  marketPrice: number; purchasePrice: number | null; sellingPrice: number | null;
  observedAt: string; canTransact: boolean; slot: number; captain: boolean; vice: boolean;
};
export type ManagerState = {
  id: string; entryId: number; squadSnapshotId: string | null; season: string; gameweek: number;
  bank: number; freeTransfers: number; previousFreeHitGameweek: number | null;
  chips: Record<string, "AVAILABLE" | "USED" | "UNKNOWN">; players: PlannerPlayer[];
  source: "MANUAL"; updatedAt: string; confirmed: boolean;
};
export type PlannedTransfer = { outId: number; incoming: PlannerPlayer; sellingPriceUsed: number; purchasePriceUsed: number };
export type PlannedLineup = { playerIds: number[]; captainId: number; viceCaptainId: number };
export type PlanAction = { gameweek: number; chips: Chip[]; notes: string; transfers: PlannedTransfer[]; lineup?: PlannedLineup };
export type TransferPlan = {
  id: string; entryId: number; name: string; baseline: ManagerState; rules: PlannerRules;
  startingGameweek: number; actions: PlanAction[]; revision: number; archived: boolean; activeAi: boolean; updatedAt: string;
};
export type Violation = { code: string; message: string; meta?: Record<string, string | number>; severity: "WARNING" | "INVALID" };
export type Validation = { status: "VALID" | "WARNING" | "INVALID"; violations: Violation[]; bankAfter: number; currentPriceBankAfter?: number; currentPriceSellingValues?: Record<number, number | null>; freeTransfersRemaining: number; nextFreeTransfers: number; hitCost: number; temporary: boolean; players: PlannerPlayer[] };
export type ProjectedWeek = Validation & { gameweek: number; chips: Chip[]; chipAvailability: ManagerState["chips"]; previousFreeHitGameweek: number | null; transfers: PlannedTransfer[]; notes: string };
export type TransferPlanContext = { planId: string; name: string; baseGameweek: number; startingGameweek: number; revision: number; weeks: ProjectedWeek[]; totalHits: number; priceAssumptions: "SAVED_NOT_PREDICTED"; fixtureHorizon?: ReturnType<typeof import("./fixture-model").fixtureHorizon> };

const money = z.number().int().min(0).max(10000);
export const FinanceInputSchema = z.object({
  gameweek: z.number().int().min(1).max(38), bank: money, freeTransfers: z.number().int().min(0).max(38),
  previousFreeHitGameweek: z.number().int().min(1).max(38).nullable(),
  confirmed: z.literal(true), chips: z.record(z.string().max(60), z.enum(["AVAILABLE", "USED", "UNKNOWN"])),
  captainId: z.number().int().positive().optional(), viceCaptainId: z.number().int().positive().optional(),
  players: z.array(z.object({ id: z.number().int().positive(), purchasePrice: money.nullable(), sellingPrice: money })).length(15),
}).strict();
export const ActionInputSchema = z.object({
  gameweek: z.number().int().min(1).max(38), chips: z.array(ChipSchema).max(4), notes: z.string().max(1000),
  transfers: z.array(z.object({ outId: z.number().int().positive(), inId: z.number().int().positive(), purchasePrice: money.optional() }).strict()).max(30),
  lineup: z.object({ playerIds: z.array(z.number().int().positive()).length(15), captainId: z.number().int().positive(), viceCaptainId: z.number().int().positive() }).strict().optional(),
}).strict();
export type ActionInput = z.infer<typeof ActionInputSchema>;

export function moneyLabel(tenths: number) {
  if (!Number.isSafeInteger(tenths)) return "Unknown";
  return `${tenths < 0 ? "−" : ""}£${Math.floor(Math.abs(tenths) / 10)}.${Math.abs(tenths) % 10}m`;
}
export function priceToTenths(price: string | number) {
  const match = String(price).match(/^(\d+)(?:\.(\d))?$/);
  if (!match) throw new Error("Price must use exact £0.1m units.");
  const value = Number(match[1]) * 10 + Number(match[2] ?? 0);
  if (!Number.isSafeInteger(value)) throw new Error("Price is out of range.");
  return value;
}
export function sellingPrice(purchase: number, market: number) { return market <= purchase ? market : purchase + Math.floor((market - purchase) / 2); }
