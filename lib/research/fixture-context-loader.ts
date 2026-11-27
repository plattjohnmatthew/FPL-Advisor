import "server-only";
import { loadFixtureDifficulty } from "@/lib/fpl/fixtures-repository";
import { buildFixtureContext, unavailableFixtureContext } from "./fixture-context";

export async function loadResearchFixtureContext() {
  const now = new Date();
  try {
    // Load the saved season schedule before removing elapsed kickoffs and taking
    // the next eight matches. No upstream FPL fetch, sync or database write.
    return buildFixtureContext(await loadFixtureDifficulty(80), now);
  } catch {
    // Fixture availability must not prevent an otherwise grounded creator answer.
    return unavailableFixtureContext(now);
  }
}
