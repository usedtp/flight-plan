/**
 * When the GM moves an NPC out of a player character's reach, tell only the GM,
 * with a Grant button per character. Nothing is shown to players unless the GM clicks it.
 */
import { MODULE_ID, record } from "./movement-log.mjs";
import { findOpportunityAttacks, isHostile } from "./geometry.mjs";
import { activeCombat, canReact, label, reachTester, strip } from "./tokens.mjs";
import { postCard } from "./cards.mjs";
import { isDisengaged } from "./disengage.mjs";
import { reactionUsed } from "./reaction.mjs";
import { getOverride } from "./override.mjs";
import { cantOpportunityAttack, oaDisadvantage } from "./blocks.mjs";
import { draggedBy } from "./grapple.mjs";

export async function onMoveToken(tokenDoc, movement, operation, user) {
  if (!game.user.isActiveGM || !activeCombat(tokenDoc.parent)) return;
  if (tokenDoc.hasPlayerOwner) return; // player tokens are handled by their plans
  if (operation?.[MODULE_ID]?.skipNpcCheck) return;
  const passed = movement.passed?.waypoints ?? [];
  if (!passed.length) return;
  if (isDisengaged(tokenDoc)) return record("npc.disengaged", { npc: tokenDoc.uuid, movement: movement.id });

  const override = getOverride(tokenDoc);
  if (override?.noPause || override?.free) return record("npc.override", { npc: tokenDoc.uuid, movement: movement.id });

  // Player characters hostile to this NPC, able to react.
  const along = new Set(draggedBy(tokenDoc).map(d => d.token.id));
  const pcs = tokenDoc.parent.tokens.filter(t => !along.has(t.id) && t.hasPlayerOwner && t.actor && isHostile(t.disposition, tokenDoc.disposition) && canReact(t) && !reactionUsed(t) && !cantOpportunityAttack(t));
  if (!pcs.length) return;

  const start = movement.origin ?? passed[0];
  const steps = tokenDoc.getCompleteMovementPath([strip(start), ...passed.map(strip)]);
  const actions = CONFIG.Token?.movement?.actions ?? {};
  for (const s of steps) s.teleport = !!actions[s.action]?.teleport || s.action === "fall" || s.action === "displace";

  // Reach of each PC, tested against the NPC's position at each step.
  const tests = new Map(pcs.map(pc => [pc.id, reachTester(tokenDoc)]));
  const inReach = (step, pc) => tests.get(pc.id)(step, pc);
  const oas = findOpportunityAttacks(steps, pcs, inReach);
  if (!oas.length) return;

  const leavers = oas.flatMap(o => o.hostiles);
  record("npc.leftReach", { npc: tokenDoc.uuid, pcs: leavers.map(p => p.uuid), movement: movement.id });
  await postCard({
    kind: "npcoa",
    whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id),
    title: "Possible Opportunity Attack",
    lines: [
      `${label(tokenDoc)} left the reach of ${leavers.map(label).join(", ")}.`,
      "Players were not told. Grant it if a player calls it out.",
      ...(oaDisadvantage(tokenDoc) ? [`The attack has Disadvantage (${oaDisadvantage(tokenDoc)}).`] : [])
    ],
    flags: { npc: tokenDoc.uuid, pcs: leavers.map(p => p.uuid) },
    buttons: leavers.map(p => ({ action: "fp-grant", label: `Grant to ${label(p)}`, icon: "fa-solid fa-hand-fist", data: p.uuid }))
  });
}
