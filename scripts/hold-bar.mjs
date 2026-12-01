/** Bar buttons for grapples, restraints, dragging and carrying. Each: {fp, place, icon, text, title, on, run}. */
import { draggedBy, heldBy, holdsOn, openCarryMenu, openHoldMenu, requestDrag, requestEscape, slipSource, grappleOn } from "./grapple.mjs";
import { sendToGM } from "./movement-log.mjs";
import { restraintFor } from "./hold-core.mjs";
import { tokenDistance } from "./tokens.mjs";
import { HOLD_PLACE } from "./layout.mjs";

const SKILLS = { ath: "Athletics", acr: "Acrobatics", slt: "Sleight of Hand" };

export function holdBar(t) {
  if (!grappleOn()) return [];
  const out = [];
  const add = (kind, icon, text, run, title = "", on = false) => out.push({ fp: `hold${out.length}`, place: HOLD_PLACE[kind], icon, text, run, title, on });
  const gm = game.user.isGM;
  const send = msg => { if (sendToGM(msg) !== "sent") ui.notifications.warn("Flight Plan: no GM is online."); };

  // Held: escape, or slip free.
  for (const h of holdsOn(t)) {
    const skills = h.skills?.length ? h.skills : h.skills === null ? ["ath"] : [];
    for (const skill of skills) {
      add("escape", "fa-solid fa-person-running", `Escape (${SKILLS[skill] ?? skill})`, () => requestEscape(t, h.effect.id, skill),
        `Uses your action. DC ${h.dc ?? "set by the GM"}.`);
    }
    if (slipSource(t)) add("slip", "fa-solid fa-wind", "Slip free (5 ft)", () => send({ type: "slip", tokenUuid: t.uuid, effectId: h.effect.id }), slipSource(t));
    if (gm) add("set", "fa-solid fa-gear", `Set ${h.effect.name}`, () => openHoldMenu(h.effect.uuid), "Who holds it, the DC, the check and the range.");
  }

  if (holdsOn(t).some(h => h.kind === "grappled") && Array.from(t.actor?.items ?? []).some(i => i.name === "Boon of Speed")) {
    add("escapeArtist", "fa-solid fa-person-walking-arrow-right", "Escape Artist", () => send({ type: "escapeArtist", tokenUuid: t.uuid }), "Bonus Action: Disengage, which ends Grappled.");
  }

  // Holding: Drag and Let go.
  const dragging = new Set(draggedBy(t).map(d => d.token.id));
  for (const { token, hold } of heldBy(t)) {
    if (hold.kind === "grappled") {
      const on = dragging.has(token.id);
      add("drag", "fa-solid fa-link", `Drag ${token.name}`, () => requestDrag(t, { targetId: token.id, on: !on }),
        "It moves with you. Each foot costs 1 extra, unless it is Tiny or two sizes smaller.", on);
    }
    add("letGo", "fa-solid fa-hand", `Let go of ${token.name}`, () => send({ type: "letGo", tokenUuid: t.uuid, targetId: token.id }), "No action.");
  }

  // Carried creatures.
  for (const { token, mode } of draggedBy(t)) {
    if (mode === "carry") add("putDown", "fa-solid fa-link-slash", `Put down ${token.name}`, () => requestDrag(t, { targetId: token.id, on: false, carry: true }));
  }
  if (gm) {
    add("carry", "fa-solid fa-people-carry-box", "Carry", () => openCarryMenu(t), "Take a creature within 5 ft along.");
    if (dragging.size) {
      const over = !!t.getFlag("flight-plan", "drag")?.over;
      add("over", "fa-solid fa-weight-hanging", "Over capacity", () => requestDrag(t, { over: !over }), "Too heavy: Speed at most 5 ft.", over);
    }
  }

  // Helping someone else: a restraint another creature may end (Net, Ensnaring Strike, Iron Bands).
  for (const other of Array.from(t.parent?.tokens ?? [])) {
    if (other.id === t.id || !other.actor || tokenDistance(t, other) > 5) continue;
    for (const h of holdsOn(other)) {
      if (!(h.helper ?? restraintFor([h.effect.name])?.helper)) continue;
      add("free", "fa-solid fa-hand-holding", `Free ${other.name}`, () => requestEscape(other, h.effect.id, h.skills?.[0] ?? "ath", t), `Uses your action. DC ${h.dc}.`);
    }
  }
  return out;
}
