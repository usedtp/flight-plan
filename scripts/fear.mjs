/**
 * Frightened (2024 PHB): while the source of fear is within line of sight, Disadvantage on ability checks and
 * attacks; you can't willingly move closer to the source. Immunity and Aura of Courage lift it.
 */
import { MODULE_ID, record } from "./movement-log.mjs";
import { postCard, markAllowed } from "./cards.mjs";
import { activeCombat, label, origin, spaceCenters, tokenDistance } from "./tokens.mjs";
import { sourceActor } from "./sources.mjs";
import { FEAR_SUPPRESSORS } from "./movement-traits.mjs";

export function effectsEnabled() {
  try { return game.settings.get(MODULE_ID, "movementEffects") !== false; } catch { return false; }
}

const norm = s => String(s ?? "").trim().toLowerCase();
export const activeEffects = actor => Array.from(actor?.appliedEffects ?? actor?.effects ?? []).filter(e => !e.disabled && !e.isSuppressed);
const fearEffects = actor => activeEffects(actor).filter(e => Array.from(e.statuses ?? []).includes("frightened"));
const hasItem = (actor, name) => Array.from(actor?.items ?? []).some(i => norm(i.name) === norm(name));
export const incapacitated = t => ["incapacitated", "unconscious", "dead"].some(s => t.actor?.statuses?.has(s));

/** Immune, or inside an ally's Aura of Courage. */
export function fearLifted(tokenDoc) {
  if (tokenDoc.actor?.system?.traits?.ci?.value?.has?.("frightened")) return "immune";
  for (const rule of FEAR_SUPPRESSORS) {
    for (const p of Array.from(tokenDoc.parent?.tokens ?? [])) {
      if (p.disposition !== tokenDoc.disposition || !hasItem(p.actor, rule.feature) || incapacitated(p)) continue;
      const radius = (Number(p.actor.classes?.paladin?.system?.levels) || 0) >= 18 ? rule.radiusAt18 : rule.radius;
      if (p.id === tokenDoc.id || tokenDistance(p, tokenDoc) <= radius) return rule.feature;
    }
  }
  return null;
}

/** The tokens this creature is afraid of. Empty when it is not (effectively) Frightened. */
export function fearSources(tokenDoc) {
  if (!effectsEnabled() || !tokenDoc?.actor?.statuses?.has("frightened") || fearLifted(tokenDoc)) return [];
  const tokens = Array.from(tokenDoc.parent?.tokens ?? []).filter(t => t.id !== tokenDoc.id);
  const out = new Set();
  for (const e of fearEffects(tokenDoc.actor)) {
    const picked = e.getFlag?.(MODULE_ID, "source");
    const actor = picked ? null : sourceActor(e);
    for (const t of tokens) {
      if (picked ? t.id === picked : actor && t.actor?.uuid === actor.uuid) out.add(t);
    }
  }
  return [...out];
}

/** Is there a line of sight between two tokens (walls only)? */
export function inSight(a, b) {
  const test = CONFIG.Canvas?.polygonBackends?.sight?.testCollision;
  if (!test) return true;
  const from = spaceCenters(a, origin(a))[0];
  return spaceCenters(b, origin(b)).some(to => !CONFIG.Canvas.polygonBackends.sight.testCollision(from, to, { type: "sight", mode: "any" }));
}

export const fearInSight = tokenDoc => fearSources(tokenDoc).some(s => inSight(tokenDoc, s));

/** GM side: a Frightened effect nobody recorded a source for. Ask once. */
export async function askFearSource(effect) {
  const actor = effect.parent?.documentName === "Actor" ? effect.parent : effect.parent?.actor;
  if (!effectsEnabled() || !actor || !Array.from(effect.statuses ?? []).includes("frightened")) return;
  if (sourceActor(effect) && sourceActor(effect).uuid !== actor.uuid) return;
  const combat = activeCombat();
  const mine = Array.from(combat?.combatants ?? []).find(c => c.token?.actor?.uuid === actor.uuid)?.token;
  if (!mine) return;
  const others = Array.from(combat.combatants, c => c.token).filter(t => t && t.id !== mine.id);
  if (!others.length) return;
  await postCard({
    kind: "fearsource", whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id), title: "Source of fear?",
    lines: [`${label(mine)} is Frightened. Of whom?`, "No pick: no movement limit."],
    flags: { tokenUuid: mine.uuid, effect: effect.uuid },
    buttons: others.map(t => ({ action: "fp-fearsource", label: label(t), icon: "fa-solid fa-ghost", data: t.id, gm: true }))
  });
}

export async function pickFearSource(message, button) {
  const effect = await fromUuid(message.getFlag(MODULE_ID, "effect"));
  const id = button.dataset.value;
  if (!effect) return;
  await effect.setFlag(MODULE_ID, "source", id);
  record("fear.source", { effect: effect.uuid, source: id });
  await markAllowed(message, ["fp-fearsource"], "Source saved.");
}
