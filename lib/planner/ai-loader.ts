import "server-only";
import { FplSelectedEntryRepository } from "@/lib/fpl-entry/selection-repository";
import { listPlans, loadManagerState, loadPlannerPlayers, loadPlannerRules } from "./repository";
import { buildManagerContext, selectAiPlan } from "./ai-context";
import { loadPlannerFixtureCalendar } from "./fixtures";
import { fixtureHorizon } from "./fixture-model";
export async function loadFplManagerContext(question: string) {
  const entryId = await new FplSelectedEntryRepository().getSelectedEntryId();
  const [manager, rules, plans, catalog] = await Promise.all([loadManagerState(entryId), loadPlannerRules(), listPlans(entryId), loadPlannerPlayers()]);
  if (!manager) return null;
  const selected = selectAiPlan(question, plans);
  const context = buildManagerContext(manager, rules, selected, catalog, question);
  if (context.activePlan) {
    const ids = context.activePlan.weeks.flatMap(w => w.players.map(p => p.teamId));
    const calendar = await loadPlannerFixtureCalendar();
    context.activePlan.fixtureHorizon = fixtureHorizon(calendar, ids, context.activePlan.weeks[0].gameweek, context.activePlan.weeks.at(-1)!.gameweek);
  }
  return context;
}
