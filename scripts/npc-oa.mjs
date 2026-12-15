/**
 * When the GM moves an NPC out of a player character's reach, tell only the GM,
 * with a Grant button per character. Nothing is shown to players unless the GM clicks it.
 */
import { warCasterFits } from "./book-moves-core.mjs";
import { MODULE_ID, record } from "./movement-log.mjs";
import { findOpportunityAttacks, isHostile } from "./geometry.mjs";
import { activeCombat, canReact, extraMoveOf, label, reachTester, strip } from "./tokens.mjs";
import { postCard } from "./cards.mjs";
import { isDisengaged } from "./disengage.mjs";
import { reactionUsed } from "./reaction.mjs";
import { getOverride } from "./override.mjs";
import { cantOpportunityAttack, effectsOn, oaDisadvantage } from "./blocks.mjs";
import { draggedBy } from "./grapple.mjs";
import { provokeExempt } from "./hide-core.mjs";
import { reactionSees } from "./hide.mjs";
import { skipLine } from "./oa-skip.mjs";
import { cantAttack } from "./companion-core.mjs";

export async function onMoveToken(tokenDoc, movement, operation, user) {
  if (!game.user.isActiveGM || !activeCombat(tokenDoc.parent)) return;
  if (tokenDoc.hasPlayerOwner) return; // player tokens are handled by their plans
  if (operation?.[MODULE_ID]?.skipNpcCheck) return;
  const passed = movement.passed?.waypoints ?? [];
  if (!passed.length) return;
  if (isDisengaged(tokenDoc)) return record("npc.disengaged", { npc: tokenDoc.uuid, movement: movement.id });

  const override = getOverride(tokenDoc);
  if (override?.noPause || override?.free) return record("npc.override", { npc: tokenDoc.uuid, movement: movement.id });

  // An extra move that provokes nothing, or not from one creature.
  const x = extraMoveOf(tokenDoc);
  if (x?.provokes === "never") return record("npc.extraMove", { npc: tokenDoc.uuid, what: x.id, movement: movement.id });

  // Player characters hostile to this NPC, able to react.
  const along = new Set(draggedBy(tokenDoc).map(d => d.token.id));
  const pcs = tokenDoc.parent.tokens.filter(t => !along.has(t.id) && t.uuid !== x?.from && t.hasPlayerOwner && t.actor && isHostile(t.disposition, tokenDoc.disposition) && canReact(t) && !reactionUsed(t) && !cantOpportunityAttack(t));
  if (!pcs.length) return;

  const start = movement.origin ?? passed[0];
  const steps = tokenDoc.getCompleteMovementPath([strip(start), ...passed.map(strip)]);
  const actions = CONFIG.Token?.movement?.actions ?? {};
  for (const s of steps) s.teleport = !!actions[s.action]?.teleport || s.action === "fall" || s.action === "displace";

  // Reach of each PC, tested against the NPC's position at each step.
  const tests = new Map(pcs.map(pc => [pc.id, reachTester(tokenDoc)]));
  const inReach = (step, pc) => tests.get(pc.id)(step, pc);
  // Flyby and Agile: leaving reach that way provokes nothing.
  const names = Array.from(tokenDoc.actor?.items ?? [], i => i.name);
  const skipped = new Map();
  const exempt = effectsOn() ? (pc, next) => {
    const why = provokeExempt(names, next.action);
    if (why) skipped.set(pc, why);
    return why;
  } : undefined;
  const oas = findOpportunityAttacks(steps, pcs, inReach, steps.length - 1, exempt);

  // An Opportunity Attack needs sight of the creature, where it was just before it left reach (2024 PHB).
  const leavers = [];
  const back = [];
  for (const o of oas) {
    for (const pc of o.hostiles) {
      if (cantAttack(pc)) skipped.set(pc, "familiar: can't attack");
      else if (!reactionSees(pc, tokenDoc, strip(steps[o.index]))) skipped.set(pc, "can't see them");
      else leavers.push(pc);
      back.push({ pc: pc.uuid, pos: { x: steps[o.index].x, y: steps[o.index].y, elevation: steps[o.index].elevation } });
    }
  }
  const left = [...leavers, ...skipped.keys()];
  if (!left.length) return;
  record("npc.leftReach", { npc: tokenDoc.uuid, pcs: leavers.map(p => p.uuid), skipped: [...skipped].map(([p, why]) => `${p.uuid}: ${why}`), movement: movement.id });
  await postCard({
    kind: "npcoa",
    whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id),
    title: leavers.length ? "Possible Opportunity Attack" : "No Opportunity Attack",
    lines: [
      `${label(tokenDoc)} left the reach of ${left.map(label).join(", ")}.`,
      ...(leavers.length ? ["Players were not told. Grant it if a player calls it out."] : []),
      ...(leavers.length && oaDisadvantage(tokenDoc) ? [`The attack has Disadvantage (${oaDisadvantage(tokenDoc)}).`] : [])
    ],
    muted: [...skipped].map(([p, why]) => skipLine(p, why)),
    flags: { npc: tokenDoc.uuid, pcs: left.map(p => p.uuid), back },
    buttons: [
      ...leavers.map(p => ({ action: "fp-grant", label: `Grant to ${label(p)}`, icon: "fa-solid fa-hand-fist", data: p.uuid })),
      ...[...skipped.keys()].map(p => ({ action: "fp-grant", label: `Allow anyway: grant to ${label(p)}`, icon: "fa-solid fa-unlock-keyhole", data: p.uuid })),
      // Reactive Spell (War Caster): a spell instead of the Opportunity Attack.
      ...leavers.filter(p => warCasterFits(Array.from(p.actor?.items ?? [], i => i.name))).map(p => ({ action: "fp-bm-warcast", label: `Cast a spell instead (War Caster): ${label(p)}`, icon: "fa-solid fa-wand-sparkles", data: p.uuid }))
    ]
  });
}
