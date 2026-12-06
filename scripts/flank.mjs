/** The Flanking house rule on the scene (05b 18.8): whether it is on, and which allies can flank with you. */
import { incapacitated } from "./companion-core.mjs";
import { MODULE_ID } from "./movement-log.mjs";

export function flankingOn() {
  try { return !!game.settings.get(MODULE_ID, "flanking") && !!game.settings.get(MODULE_ID, "homebrew"); }
  catch { return false; /* not registered: off */ }
}

/** An ally flanks only while it can act (not Incapacitated, not at 0 Hit Points). */
export const canFlank = tokenDoc => !incapacitated(tokenDoc?.actor);
