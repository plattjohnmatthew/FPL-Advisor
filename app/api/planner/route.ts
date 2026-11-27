import { z } from "zod";
import { disabledResponse } from "@/lib/app-config";
import { FplSelectedEntryRepository } from "@/lib/fpl-entry/selection-repository";
import { ActionInputSchema } from "@/lib/planner/types";
import { freezeActions, getPlan, listPlans, loadManagerState, loadPlannerPlayers, loadPlannerRules, plannerBootstrap, saveFinances, savePlan } from "@/lib/planner/repository";

export async function GET(request: Request) {
  const denied = disabledResponse("canWriteData"); if (denied) return denied;
  try {
    const query = new URL(request.url).searchParams;
    const id = query.get("planId") || undefined;
    if (id) z.uuid().parse(id);
    const horizon = z.coerce.number().int().min(1).max(12).parse(query.get("horizon") ?? 6);
    return Response.json(await plannerBootstrap(id, horizon), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  const denied = disabledResponse("canWriteData"); if (denied) return denied;
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ error: "Planner writes require the same application origin." }, { status: 403 });
  try {
    const text = await request.text(); if (text.length > 150000) return Response.json({ error: "Planner request is too large." }, { status: 413 });
    const body = z.object({ operation: z.enum(["finances", "create", "save", "rename", "duplicate", "archive", "active"]), planId: z.uuid().optional(), revision: z.number().int().positive().optional(), name: z.string().trim().min(1).max(100).optional(), actions: z.array(ActionInputSchema).max(38).optional(), state: z.unknown().optional() }).strict().parse(JSON.parse(text));
    const entryId = await new FplSelectedEntryRepository().getSelectedEntryId();
    if (body.operation === "finances") { await saveFinances(body.state, entryId); return Response.json({ saved: true }); }
    if (body.operation === "create") {
      const [manager, rules, plans] = await Promise.all([loadManagerState(entryId), loadPlannerRules(), listPlans(entryId)]);
      if (!manager) throw new Error("Save confirmed financial state before creating a plan.");
      if (manager.season !== rules.season) throw new Error("Financial state belongs to a different season.");
      if (Date.parse(rules.events.find(e => e.id === manager.gameweek)?.deadline ?? "") <= Date.now()) throw new Error("Confirm current finances for the next open deadline before creating a new plan.");
      if (plans.length >= 50) throw new Error("Archive a scenario before creating more than 50 plans.");
      const name = body.name ?? "New transfer plan";
      if (plans.some(p => p.name.toLowerCase() === name.toLowerCase())) throw new Error("Choose a distinct name for the new scenario.");
      const plan = await savePlan({ id: crypto.randomUUID(), entryId, name, baseline: manager, rules, startingGameweek: manager.gameweek, actions: [], revision: 0, archived: false, activeAi: false, updatedAt: new Date().toISOString() }, 0);
      return Response.json({ saved: true, planId: plan.id });
    }
    if (!body.planId) throw new Error("Choose a saved plan.");
    let plan = await getPlan(body.planId, entryId);
    if (body.revision !== plan.revision) throw new Error("PLAN_CONFLICT: This plan changed in another window. Reload before saving.");
    if (body.operation === "duplicate") {
      if ((await listPlans(entryId)).length >= 50) throw new Error("Archive a scenario before creating more plans.");
      const existing = await listPlans(entryId); let name = body.name ?? `${plan.name.slice(0, 85)} copy`; let counter = 2;
      while (existing.some(p => p.name.toLowerCase() === name.toLowerCase())) name = `${plan.name.slice(0, 80)} copy ${counter++}`;
      plan = await savePlan({ ...plan, id: crypto.randomUUID(), name, archived: false, activeAi: false }, 0);
    } else {
      if (plan.archived) throw new Error("This plan is archived. Create or duplicate another scenario.");
      if (body.operation === "save") plan = { ...plan, actions: freezeActions(body.actions ?? [], plan, await loadPlannerPlayers()) };
      if (body.operation === "rename") plan = { ...plan, name: body.name ?? plan.name };
      if (body.operation === "archive") plan = { ...plan, archived: true, activeAi: false };
      if (body.operation === "active") plan = { ...plan, activeAi: true };
      plan = await savePlan(plan, body.revision);
    }
    return Response.json({ saved: true, planId: plan.archived ? null : plan.id });
  } catch (error) { return failure(error); }
}
function failure(error: unknown) {
  const message = error instanceof Error ? error.message : "Planner request failed.";
  return Response.json({ error: message }, { status: message.includes("PLAN_CONFLICT") ? 409 : error instanceof z.ZodError || error instanceof SyntaxError ? 400 : 422, headers: { "Cache-Control": "private, no-store" } });
}
