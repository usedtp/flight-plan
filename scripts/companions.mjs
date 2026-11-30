/**
 * Companions: marking, Initiative placement, skipping the tracker entry, and the player's token switch.
 */
import { log } from "./diag.mjs";
import { MODULE_ID, record } from "./movement-log.mjs";
import { activeCombat, label } from "./tokens.mjs";
import { companionInfo, companionsMovingWith, companionsOn, movesWith, placements, TYPES, wentBack } from "./companion-core.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/** GM: mark (type and owner) or unmark (type empty) a creature as a companion. */
export async function setCompanion(tokenDoc, ownerUuid, type) {
  if (!game.user.isGM || !tokenDoc?.actor) return;
  if (!type) {
    await tokenDoc.actor.unsetFlag(MODULE_ID, "companion");
    return record("companion.cleared", { token: tokenDoc.uuid });
  }
  if (!TYPES[type] || !ownerUuid || ownerUuid === tokenDoc.actor.uuid) {
    return ui.notifications.warn("Flight Plan: pick a type and an owner other than the creature itself.");
  }
  await tokenDoc.actor.setFlag(MODULE_ID, "companion", { owner: ownerUuid, type });
  record("companion.set", { token: tokenDoc.uuid, owner: ownerUuid, type });
  const owner = await fromUuid(ownerUuid);
  // The owner's player can only move a token they own.
  const without = Array.from(game.users ?? []).filter(u => !u.isGM && owner?.testUserPermission?.(u, "OWNER") && !tokenDoc.testUserPermission?.(u, "OWNER"));
  if (without.length) ui.notifications.warn(`Flight Plan: give ${without.map(u => u.name).join(", ")} Owner permission on ${label(tokenDoc)}.`);
  const combat = activeCombat(tokenDoc.parent);
  if (combat) await placeCompanions(combat);
}

/** Active GM: put placed companions right after their owners in Initiative. */
export async function placeCompanions(combat) {
  if (!game.user.isActiveGM || !combat?.started) return;
  const changes = placements(combat);
  if (!changes.length) return;
  // Reordering must not hand the turn to someone else (the same way core does it when rolling Initiative).
  const current = combat.combatant?.id;
  await combat.updateEmbeddedDocuments("Combatant", changes.map(p => ({ _id: p.id, initiative: p.initiative })), { turnEvents: false });
  const turn = combat.turns?.findIndex(c => c.id === current) ?? -1;
  if (turn >= 0 && turn !== combat.turn) await combat.update({ turn }, { turnEvents: false });
  record("companion.initiative", { changes });
}

/** Is this combatant's tracker entry passed over because its creature moves on its owner's turn? */
export const isSkipped = (combat, combatant) => !!(combatant?.token && (movesWith(combat, combatant.token)
  // House rule: a mount its rider has just left waits until the next round.
  || (combatant.getFlag?.(MODULE_ID, "waitRound") ?? -1) === combat.round));

/** Active GM, at a turn change: pass over a companion's own entry. */
export async function skipEntry(combat, prior, current) {
  if (!game.user.isActiveGM || !isSkipped(combat, combat.combatant)) return false;
  record("companion.skipped", { token: combat.combatant.token.uuid });
  if (wentBack(prior, current)) await combat.previousTurn();
  else await combat.nextTurn();
  return true;
}

/** The combatant's token and every companion that moves on its turn. Empty for a skipped entry. */
export function turnGroup(combat, combatant) {
  if (!combatant?.token || isSkipped(combat, combatant)) return [];
  return [combatant.token, ...companionsMovingWith(combat, combatant)];
}

/** The other tokens this user can switch to on the current turn: owner and companions. */
export function switchTargets(tokenDoc) {
  const combat = activeCombat(tokenDoc?.parent);
  return turnGroup(combat, combat?.combatant).length > 1 && turnGroup(combat, combat.combatant).some(t => t.id === tokenDoc.id)
    ? turnGroup(combat, combat.combatant).filter(t => t.id !== tokenDoc.id && t.isOwner) : [];
}

export function switchTo(tokenDoc) {
  if (!tokenDoc?.object) return ui.notifications.warn(`Flight Plan: ${label(tokenDoc)} is not on this scene.`);
  tokenDoc.object.control({ releaseOthers: true });
}

/** The owner a summoned creature came from, by dnd5e's summon flag. */
function summonerUuid(actor) {
  const origin = actor?.flags?.dnd5e?.summon?.origin;
  return origin ? fromUuidSync(origin)?.actor?.uuid ?? null : null;
}

/** GM bar: "Companion of...". */
export async function openCompanionMenu(tokenDoc) {
  const info = companionInfo(tokenDoc);
  const combat = activeCombat(tokenDoc.parent);
  const owners = new Map();
  for (const t of tokenDoc.parent.tokens) if (t.actor && t.actor.uuid !== tokenDoc.actor?.uuid) owners.set(t.actor.uuid, t.name);
  for (const a of game.actors ?? []) if (a.type === "character" && a.hasPlayerOwner && a.uuid !== tokenDoc.actor?.uuid) owners.set(a.uuid, a.name);
  const chosen = info?.owner ?? summonerUuid(tokenDoc.actor);
  const option = (value, text, on) => `<option value="${esc(value)}"${on ? " selected" : ""}>${esc(text)}</option>`;
  const inTracker = !!combat?.combatants.find(c => c.tokenId === tokenDoc.id);
  const content = `<div class="fp-form">
    <label>Type <select name="type">${option("", "Not a companion", !info)}${Object.entries(TYPES).map(([k, v]) => option(k, v.label, info?.type === k)).join("")}</select></label>
    <label>Owner <select name="owner">${[...owners].map(([k, v]) => option(k, v, k === chosen)).join("")}</select></label>
    ${combat && !inTracker ? '<label class="fp-report-row"><input type="checkbox" name="add" checked> Add to this combat (movement is only counted for creatures in it)</label>' : ""}
    </div>`;
  const result = await foundry.applications.api.DialogV2.prompt({
    window: { title: `Companion: ${label(tokenDoc)}` },
    content,
    ok: { label: "Apply", callback: (event, button) => {
      const f = button.form.elements;
      return { type: f.type.value, owner: f.owner.value, add: !!f.add?.checked };
    } },
    rejectClose: false
  });
  if (!result) return;
  if (result.type && result.add) {
    await combat.createEmbeddedDocuments("Combatant", [{ tokenId: tokenDoc.id, sceneId: tokenDoc.parent.id, actorId: tokenDoc.actorId }]);
  }
  await setCompanion(tokenDoc, result.owner, result.type);
}

export function registerCompanionHooks() {
  const hook = (name, fn) => Hooks.on(name, (...args) => log().guard(name, () => fn(...args)));
  hook("updateCombatant", async (cb, change) => { if ("initiative" in change) await placeCompanions(cb.parent); });
  hook("createCombatant", async cb => { await placeCompanions(cb.parent); });
  hook("combatStart", async combat => { setTimeout(() => log().guard("companion start", () => placeCompanions(combat)), 0); });
}
