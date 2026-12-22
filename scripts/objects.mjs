/**
 * Attacking an object (PHB 2024 Breaking Objects; DMG 2024 Doors). Foundry has no object with AC and Hit Points, so the GM
 * marks a tile as an object (the tile HUD button), and Flight Plan judges the attack and keeps the Hit Points on the tile.
 * A token would be taken for a creature by dnd5e and by other modules.
 * Player's browser: the attack roll at the object picked on the bar (object-aim.mjs) goes to the GM, and so does its damage.
 * GM's browser: Hit or Miss against the object's AC, the damage with Poison and Psychic immunity and the damage threshold,
 * the Hit Points left (GM only), and at 0 the object is destroyed (a linked door opens).
 */
import { log } from "./diag.mjs";
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { postCard } from "./cards.mjs";
import { tokenOfActor } from "./spells.mjs";
import { clearObjectAims, objectAimOf, setObjectAim } from "./object-aim.mjs";
import { damageObject, DOORS, hitsObject, OBJECT_AC, OBJECT_HP, objectStats, readObject } from "./object-core.mjs";

const gmIds = () => UsedtpLogger.doors.gmIds();
const ownerIds = t => [...new Set([...gmIds(), ...(game.users?.filter?.(u => t.testUserPermission?.(u, "OWNER")).map(u => u.id) ?? [])])];
const objectOf = tile => readObject(tile?.flags?.[MODULE_ID]?.object);
const tileIn = (token, id) => (typeof id === "string" && id.length <= 64 ? token?.parent?.tiles?.get(id) ?? null : null);

/* ---- the attacker's browser ---- */

const rolling = new Map(); // activity uuid -> { token, tile }

/** dnd5e.preRollAttackV2: an attack with no creature targeted, by a creature aiming at an object. */
export function onPreRollObject(config) {
  const activity = config?.subject;
  const t = activity?.actor ? tokenOfActor(activity.actor) : null;
  const tile = t && !game.user.targets.size ? objectAimOf(t.uuid) : null;
  if (!tile) { rolling.delete(activity?.uuid); return; }
  rolling.set(activity.uuid, { token: t, tile });
}

/** dnd5e.rollAttackV2: the GM says Hit or Miss. */
export function onRollObject(rolls, data) {
  const activity = data?.subject;
  const at = rolling.get(activity?.uuid);
  if (!at) return;
  rolling.delete(activity.uuid);
  setObjectAim(at.token.uuid, null); // one attack per pick on the bar
  const roll = rolls?.[0];
  const natural = roll?.dice?.[0]?.results?.find(r => r.active)?.result ?? null;
  const sent = sendToGM({ type: "objectAttack", tokenUuid: at.token.uuid, tile: at.tile, total: roll?.total, natural, activity: activity.uuid });
  if (sent !== "sent") ui.notifications.warn("Flight Plan: no GM is online to say Hit or Miss.");
}

/** The card's damage button (the attacker's owner): roll it, and the GM's browser applies it to the object. */
export async function rollObjectDamage(message) {
  const flags = message.flags?.[MODULE_ID] ?? {};
  const activity = await fromUuid(flags.activity);
  if (!activity?.actor?.isOwner) return ui.notifications.warn("Flight Plan: only the attacker can roll this damage.");
  const rolls = await activity.rollDamage({ isCritical: !!flags.critical }, { configure: false });
  if (!rolls?.length) return;
  const parts = rolls.map(r => ({ value: r.total, type: r.options?.type ?? "" }));
  if (sendToGM({ type: "objectDamage", tokenUuid: flags.tokenUuid, messageId: message.id, parts }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online to apply the damage.");
}

/* ---- the GM's side ---- */

const hits = new Map(); // player card id -> { tile, attacker }: only in the GM's browser

/** An attack at an object: the player is told Hit or Miss; the GM also sees the roll against the AC. */
export async function onObjectAttack(msg) {
  const attacker = await fromUuid(msg.tokenUuid);
  const activity = await fromUuid(msg.activity);
  const tile = tileIn(attacker, msg.tile);
  const obj = objectOf(tile);
  if (!attacker?.parent || !activity || activity.actor?.uuid !== attacker.actor?.uuid || !obj || obj.hp <= 0) return;
  const hit = hitsObject({ total: msg.total, natural: msg.natural, ac: obj.ac });
  const name = activity.item?.name ?? "Attack";
  const card = await postCard({
    kind: "object-result", whisper: ownerIds(attacker), title: name, lines: [`${name} at ${obj.name}: ${hit ? "Hit" : "Miss"} (AC ${obj.ac})`],
    ...(hit ? { buttons: [{ action: "fp-object-damage", label: "Roll damage", icon: "fa-solid fa-burst", owner: attacker.uuid }] } : {}),
    flags: { tokenUuid: attacker.uuid, activity: msg.activity, critical: Number(msg.natural) === 20, tile: tile.id }
  });
  if (hit && card) hits.set(card.id, { tile, attacker: attacker.uuid });
  record("object.attack", { token: attacker.uuid, tile: tile.id, hit });
}

/** The damage of a hit: the Hit Points left go to the GM only; at 0 everyone hears it broke, and a linked door opens. */
export async function onObjectDamage(msg) {
  const hit = hits.get(msg.messageId);
  const obj = objectOf(hit?.tile);
  if (!hit || hit.attacker !== msg.tokenUuid || !obj) return ui.notifications.warn("Flight Plan: the object hit is not known here any more. Change its Hit Points by hand.");
  hits.delete(msg.messageId);
  const parts = Array.from(msg.parts ?? [], p => ({ value: Math.min(9999, Math.max(0, Number(p.value) || 0)), type: String(p.type ?? "").slice(0, 20) })).slice(0, 12);
  const out = damageObject(obj, parts);
  await hit.tile.setFlag(MODULE_ID, "object", { ...hit.tile.flags[MODULE_ID].object, hp: out.hp });
  await postCard({ kind: "object-hp", whisper: gmIds(), title: obj.name,
    lines: [`${obj.name}: ${out.taken} damage${out.why ? ` (${out.why})` : ""}, ${out.hp} of ${obj.max} HP left`] });
  if (out.destroyed) {
    await postCard({ kind: "object-broken", title: obj.name, lines: [`${obj.name} is destroyed.`] });
    const wall = obj.wall ? hit.tile.parent?.walls?.get(obj.wall) : null;
    if (wall?.door) await wall.update({ ds: CONST.WALL_DOOR_STATES.OPEN });
  }
  record("object.damage", { tile: hit.tile.id, taken: out.taken, hp: out.hp });
}

/* ---- marking a tile (GM) ---- */

/** A door wall whose middle is inside the tile: the door a broken door tile opens. */
export function doorUnder(tile) {
  const inside = w => { const x = (w.c[0] + w.c[2]) / 2, y = (w.c[1] + w.c[3]) / 2; return x >= tile.x && x <= tile.x + tile.width && y >= tile.y && y <= tile.y + tile.height; };
  return Array.from(tile.parent?.walls ?? []).find(w => w.door && inside(w)) ?? null;
}

/**
 * Mark a tile as an object, or clear it (kind "none"). picks: { kind: a DOORS key or "object", name, substance, size,
 * fragile, threshold }. Returns the object written, or null.
 */
export async function markObject(tile, picks = {}) {
  if (!game.user.isGM || !tile) return null;
  if (picks.kind === "none") { await tile.unsetFlag(MODULE_ID, "object"); return null; }
  const stats = objectStats({ name: picks.name, door: DOORS[picks.kind] ? picks.kind : null, substance: picks.substance, size: picks.size, fragile: !!picks.fragile, threshold: picks.threshold });
  if (!stats) return null;
  const wall = stats.door ? doorUnder(tile)?.id ?? null : null;
  const flag = { ...stats, wall };
  await tile.setFlag(MODULE_ID, "object", flag);
  record("object.mark", { tile: tile.id, ...flag });
  return flag;
}

const option = (value, label, on) => `<option value="${value}"${on ? " selected" : ""}>${label}</option>`;
/** The GM's form for a tile. */
export async function askObject(tile) {
  const now = objectOf(tile);
  const kinds = [...Object.entries(DOORS).map(([k, d]) => option(k, `${d.label} (AC ${d.ac}, ${d.hp} HP)`, false)), option("object", "Other object (pick below)", true), option("none", "Not an object", false)];
  const content = `<p>PHB 2024 Breaking Objects and DMG 2024 Doors.${now ? ` Now: ${now.name}, AC ${now.ac}, ${now.hp} of ${now.max} HP.` : ""}</p>
    <div class="form-group"><label>What it is</label><select name="kind">${kinds.join("")}</select></div>
    <div class="form-group"><label>Name</label><input type="text" name="name" value="${foundry.utils.escapeHTML(now?.name ?? "")}"></div>
    <div class="form-group"><label>Made of</label><select name="substance">${Object.entries(OBJECT_AC).map(([k, a]) => option(k, `${a.label} (AC ${a.ac})`, k === "wood")).join("")}</select></div>
    <div class="form-group"><label>Size</label><select name="size">${Object.entries(OBJECT_HP).map(([k, h]) => option(k, `${h.label}: ${h.fragile} or ${h.resilient} HP`, k === "medium")).join("")}</select></div>
    <div class="form-group"><label>Fragile</label><input type="checkbox" name="fragile"></div>
    <div class="form-group"><label>Damage threshold</label><input type="number" name="threshold" value="0" min="0"></div>`;
  // DialogV2.input gives the form's values (checkbox as true or false, number as a number), or null when closed.
  const picks = await foundry.applications.api.DialogV2.input({ window: { title: "Flight Plan: object" }, content, rejectClose: false, ok: { label: "Save" } });
  if (picks) await markObject(tile, picks);
}

/** renderTileHUD (GM): a button that marks the tile as an object. */
export function onTileHud(hud, html) {
  const tile = hud.object?.document ?? hud.document;
  if (!game.user.isGM || !tile) return;
  const root = typeof html?.querySelector === "function" ? html : html?.[0];
  const column = root.querySelector(".col.right") ?? root;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "control-icon";
  b.dataset.fp = "object";
  b.title = objectOf(tile) ? "Flight Plan: object (change)" : "Flight Plan: make this an object to attack";
  b.innerHTML = '<i class="fa-solid fa-box-open"></i>';
  b.addEventListener("click", ev => log().guard("hud.object", () => { ev.preventDefault(); return askObject(tile); }));
  column.append(b);
}

export function registerObjectHooks() {
  const hook = (name, fn) => Hooks.on(name, (...args) => log().guard(name, () => fn(...args), { notify: false }));
  hook("dnd5e.preRollAttackV2", onPreRollObject);
  hook("dnd5e.rollAttackV2", onRollObject);
  hook("renderTileHUD", onTileHud);
  hook("deleteCombat", () => { rolling.clear(); clearObjectAims(); });
}
