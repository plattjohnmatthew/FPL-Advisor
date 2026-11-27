import Link from "next/link";
import { notFound } from "next/navigation";
import { getAppCapabilities } from "@/lib/app-config";
import { plannerBootstrap } from "@/lib/planner/repository";
import PlannerWorkspace from "./workspace";
export const dynamic = "force-dynamic";
export default async function PlannerPage({ searchParams }: { searchParams: Promise<{ playerId?: string }> }) {
  if (!getAppCapabilities().canWriteData) notFound();
  const search = await searchParams;
  let initial;
  try { initial = await plannerBootstrap(); } catch { initial = null; }
  if (!initial) return <main className="detail-shell"><h1>Transfer Planner</h1><p>The planner foundation is not ready or its database is temporarily unavailable. Apply the planner migration and refresh official FPL data, then reload. Existing squad and research data are unchanged.</p><Link href="/settings">FPL data settings</Link><p><Link href="/planner">Try again</Link></p></main>;
  return <PlannerWorkspace initial={initial} incomingPlayerId={Number(search.playerId) || undefined} />;
}
