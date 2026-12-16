/**
 * The creature list on the documents (05f 30.6 to 30.10, B67 30B): who sees whom, what each character remembers and has
 * learned, the Creatures window and targeting from a row. The words are creatures-core.mjs.
 */
import { log } from "./diag.mjs";
import { MODULE_ID, sendToGM } from "./movement-log.mjs";
import { activeCombat, isTurnOf, tokenDistance, tokenSpeed } from "./tokens.mjs";
import { canSee } from "./sight.mjs";
import { familiarOf, familiarSightMode } from "./familiar-sight.mjs";
import { usesFor } from "./goals.mjs";
import { level3 } from "./goal-tree.mjs";
import { summaryFor } from "./goal-scene.mjs";
import { coachLeft, hintState, learnHints } from "./coach.mjs";
import { CONDITION_LINES, conditionKeys, hintShown } from "./coach-core.mjs";
import { releaseTargets, setFocus, targetedByPlan, targetOnly, untargetOne } from "./fp-targets.mjs";
import { allyLine2, allyRows, hurtWord, listFor, memoryNext, reachLine, rowLine2, traitKey, traitsFrom } from "./creatures-core.mjs";

const WIDTH = 340;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const setting = (key, fallback) => { try { return game.settings.get(MODULE_ID, key) ?? fallback; } catch { return fallback; } };

export const creatureListOn = () => setting("creatureList", "window") === "window";

/* ---- who sees whom ---- */

/** The character tokens in this combat that this user owns. */
export function eyesFor(user, combat = activeCombat()) {
  return Array.from(combat?.combatants ?? [], c => c.token).filter(t => t?.actor?.type === "character" && t.actor.testUserPermission(user, "OWNER"));
}

/** Seen now by any of the eyes, or by a familiar under the familiar sight rule. */
export function seenBy(eyes, target) {
  const familiars = familiarSightMode() === "off" ? [] : eyes.map(familiarOf).filter(Boolean);
  return [...eyes, ...familiars].some(e => canSee(e, target) === true);
}

const concealedOf = actor => {
  const shown = new Set(), hidden = new Set();
  for (const e of Array.from(actor?.appliedEffects ?? [])) for (const s of Array.from(e.statuses ?? [])) (e.isConcealed ? hidden : shown).add(s);
  return new Set([...hidden].filter(s => !shown.has(s)));
};

/** One creature record for creatures-core. */
function record(t, combatant, gm) {
  const actor = t.actor;
  const attr = actor.system?.attributes ?? {};
  const hp = attr.hp ?? {};
  return {
    tokenId: t.id, name: t.name, img: t.texture?.src ?? null, hidden: !!combatant.hidden || !!t.hidden,
    friendly: t.disposition === 1 || !!actor.hasPlayerOwner, hp: Number(hp.value), max: Number(hp.effectiveMax ?? hp.max),
    npc: actor.type === "npc", death: attr.death, dead: !!actor.statuses?.has("dead"), defeated: !!combatant.defeated,
    statuses: Array.from(actor.statuses ?? []), concealed: gm ? new Set() : concealedOf(actor), exhaustion: Number(attr.exhaustion) || 0,
    x: t._source.x, y: t._source.y, doc: t
  };
}

/** Damage traits: the GM reads the stat block, a player what their characters learned. */
function traitsOf(rows, eyes, gm) {
  const out = {};
  for (const c of rows) {
    if (gm) {
      const all = {};
      for (const [key, kind] of [["dr", "resistance"], ["di", "immunity"], ["dv", "vulnerability"]]) {
        for (const type of Array.from(c.doc.actor.system?.traits?.[key]?.value ?? [])) all[type] = kind;
      }
      if (Object.keys(all).length) out[c.tokenId] = all;
    } else {
      const learned = Object.assign({}, ...eyes.map(e => e.actor.getFlag(MODULE_ID, "traits")?.[traitKey(c.doc.actor.uuid)] ?? {}));
      if (Object.keys(learned).length) out[c.tokenId] = learned;
    }
  }
  return out;
}

/* ---- memory ---- */

const memoryOf = eyes => eyes[0]?.actor.getFlag(MODULE_ID, "seen") ?? {};

async function remember(eyes, combat, seenRecords, traits) {
  const actor = eyes[0]?.actor;
  if (!actor?.isOwner) return memoryOf(eyes);
  const was = memoryOf(eyes);
  const next = memoryNext(was, seenRecords, combat.round, combat.id, traits);
  if (JSON.stringify(next) !== JSON.stringify(was)) {
    await actor.unsetFlag(MODULE_ID, "seen"); // setFlag merges: an old entry's fields would stay
    await actor.setFlag(MODULE_ID, "seen", next);
  }
  return next;
}

/* ---- the rows ---- */

const enemiesBy = (ally, records) => records.filter(c => !c.friendly && c.tokenId !== ally.tokenId && tokenDistance(ally.doc, c.doc) <= 5).length;

/** The first healing row of this creature that is a spell with a range. */
function healRow(eye) {
  const summary = summaryFor(eye);
  for (const row of level3("healing", "single", summary)) {
    const spell = summary.spells.find(s => s.name === row.name);
    if (spell && (spell.touch || spell.range)) return { name: row.name, range: spell.touch ? 5 : spell.range };
  }
  return null;
}

/** The longest melee reach, else the longest ranged weapon's range. */
function reachOf(eye) {
  const uses = usesFor(eye, "attack");
  const melee = uses.filter(u => u.melee).map(u => u.reach ?? 5);
  if (melee.length) return Math.max(...melee);
  return Math.max(0, ...uses.map(u => u.normal ?? 0)) || 5;
}

const feetLeft = eye => (isTurnOf(eye) ? coachLeft(eye).feet : tokenSpeed(eye, ["walk"]));

function meaning(conditions, state) {
  return conditions.filter(k => hintShown(`cond:${k}`, state)).map(k => CONDITION_LINES[k]);
}

/**
 * What a viewer sees: {combat, danger, rows, now, next}. view: {gm, eyes}. Null when not in combat.
 */
export async function creatureView({ gm = game.user.isGM, eyes = null } = {}) {
  const combat = activeCombat();
  if (!combat?.started) return null;
  const mine = gm ? [] : eyes ?? eyesFor(game.user, combat); // the GM owns every character: none of them is "you"
  const turns = Array.from(combat.turns ?? []).filter(c => c.token?.actor);
  const records = turns.map(c => record(c.token, c, gm));
  const seen = new Set(records.filter(c => !gm && (c.friendly || (!c.hidden && seenBy(mine, c.doc)))).map(c => c.tokenId));
  const traits = traitsOf(records, mine, gm);
  const live = records.filter(c => !c.hidden && seen.has(c.tokenId));
  const memory = gm || !mine.length ? {} : await remember(mine, combat, live, traits);
  const rows = listFor({ gm, seen, memory, round: combat.round, traits }, records);
  const byId = new Map(records.map(c => [c.tokenId, c]));
  const own = new Set(mine.map(e => e.id));
  const viewer = mine.find(e => isTurnOf(e)) ?? mine[0] ?? null;
  const danger = allyRows(records.filter(c => c.friendly && !own.has(c.tokenId) && !c.hidden));
  const inDanger = new Set(danger.map(d => d.tokenId));
  const heal = viewer && !gm ? healRow(viewer) : null;
  const state = viewer && !gm ? hintState(viewer, combat) : null;
  for (const row of rows) {
    const c = byId.get(row.tokenId);
    const extra = [];
    if (inDanger.has(row.tokenId)) {
      extra.push(allyLine2({
        heal, distance: viewer ? tokenDistance(viewer, c.doc) : 0, feet: viewer ? feetLeft(viewer) : 0, enemies: enemiesBy(c, records.filter(r => gm || seen.has(r.tokenId)))
      }));
    } else if (row.live && state) extra.push(...meaning(row.conditions, state));
    if (row.live && viewer && !row.friendly && !gm) extra.push(reachLine({ reach: reachOf(viewer), distance: tokenDistance(viewer, c.doc), feet: feetLeft(viewer) }));
    row.line2 = [row.line2, ...extra].filter(Boolean).join(" · ") || null;
    row.enemy = !row.friendly;
    row.urgent = inDanger.has(row.tokenId) && !["Bloodied", "Stable"].includes(danger.find(d => d.tokenId === row.tokenId).hurt);
    row.danger = inDanger.has(row.tokenId);
  }
  const order = danger.map(d => rows.find(r => r.tokenId === d.tokenId)).filter(Boolean);
  const ids = turns.map(c => c.tokenId);
  const at = ids.indexOf(combat.combatant?.tokenId);
  return {
    combat, danger: order, rows: rows.filter(r => !inDanger.has(r.tokenId)),
    now: combat.combatant?.tokenId ?? null, next: ids.length > 1 ? ids[(at + 1) % ids.length] : null
  };
}

/* ---- the bar's Who and Targets rows ---- */

/** Picture and second line of a creature in the bar's Who or Targets step: condition meanings, reach, knock-out. */
export function aimInfo(t, targetId, { goal = null, useId = null } = {}) {
  const target = t.parent?.tokens.get(targetId);
  if (!target?.actor) return { img: null, line2: null };
  const enemy = target.disposition !== 1 && !target.actor.hasPlayerOwner;
  const state = game.user.isGM ? null : hintState(t);
  const extra = state ? meaning(conditionKeys(Array.from(target.actor.statuses ?? []), { concealed: concealedOf(target.actor) }), state) : [];
  if (enemy && !game.user.isGM) extra.push(reachLine({ reach: reachOf(t), distance: tokenDistance(t, target), feet: feetLeft(t) }));
  const weapon = useId ? usesFor(t, goal).find(u => u.id === useId) ?? null : null;
  const hp = target.actor.system?.attributes?.hp ?? {};
  const knock = rowLine2({ hurt: hurtWord({ hp: Number(hp.value), max: Number(hp.effectiveMax ?? hp.max), npc: target.actor.type === "npc" }), goal, weapon });
  if (knock && (!state || hintShown("knockout", state))) extra.push(knock);
  return { img: target.texture?.src ?? null, line2: extra.join(" · ") || null };
}

/** The crosshair on a row, shift-click adds. */
export const crosshair = (id, add) => onCrosshair(id, add);

/** A tick box of a Multiple target spell: adds or releases one, up to the spell's count. */
export function tickTarget(id, max) {
  const t = tokenOf(id);
  if (!t?.object) return;
  if (Array.from(game.user.targets).some(o => o.id === id)) return untargetOne(t);
  if (max && game.user.targets.size >= max) return void ui.notifications.warn(`Flight Plan: this spell takes up to ${max} targets.`);
  targetOnly(t, { add: true });
}

/* ---- the window ---- */

let view = {}; // what the window was opened with: {gm, eyes}

function rowHtml(r, data) {
  const tag = r.tokenId === data.now ? "now" : r.tokenId === data.next ? "next" : null;
  const cls = ["fp-crow", r.danger ? "fp-danger" : "", r.urgent ? "fp-urgent" : "", r.live ? "" : "fp-past"].filter(Boolean).join(" ");
  return `<div class="${cls}" data-fp-row="${esc(r.tokenId)}">`
    + `<button type="button" class="fp-cface" data-fp="cface" data-token="${esc(r.tokenId)}" title="${esc(r.name)}">${r.img ? `<img src="${esc(r.img)}" alt="">` : ""}</button>`
    + `<button type="button" class="fp-cwords" data-fp="cwords" data-token="${esc(r.tokenId)}" title="What you can still do about ${esc(r.name)}"><span class="fp-cline1">${esc(r.line1)}</span>`
    + `${r.line2 ? `<small class="fp-cline2">${esc(r.line2)}</small>` : ""}</button>`
    + `${tag ? `<span class="fp-tag">${tag}</span>` : ""}`
    + `${r.enemy && r.live ? `<button type="button" class="fp-ctarget" data-fp="ctarget" data-token="${esc(r.tokenId)}" title="Target ${esc(r.name)} (shift-click adds)" aria-label="Target ${esc(r.name)}"><i class="fa-solid fa-crosshairs"></i></button>` : ""}`
    + `</div>`;
}

export function viewHtml(data) {
  if (!data) return "<p>Not in combat.</p>";
  const danger = data.danger.length ? `<div class="fp-cgroup">Allies in danger</div>${data.danger.map(r => rowHtml(r, data)).join("")}<div class="fp-cgroup">Turn order</div>` : "";
  return `<div class="fp-creatures">${danger}${data.rows.map(r => rowHtml(r, data)).join("") || "<p>No creatures seen yet.</p>"}</div>`;
}

const tokenOf = id => canvas.scene?.tokens.get(id) ?? null;

function onCrosshair(id, add) {
  const t = tokenOf(id);
  if (t && !targetOnly(t, { add })) ui.notifications.warn(`Flight Plan: target ${t.name} by hand.`);
}

/** The row's words: the bar becomes about your character with this creature picked. */
async function onWords(id) {
  const combat = activeCombat();
  const mine = view.eyes ?? (game.user.isGM ? [combat?.combatant?.token].filter(Boolean) : eyesFor(game.user, combat));
  const t = mine.find(e => isTurnOf(e)) ?? mine[0] ?? null;
  const target = tokenOf(id);
  if (!target) return;
  setFocus(id);
  if (target.disposition !== 1) targetOnly(target);
  if (t?.object) t.object.control({ releaseOthers: true });
  await (await import("./panel.mjs")).showBar();
}

function onFace(id, type) {
  const t = tokenOf(id);
  const o = t?.object;
  if (!o) return;
  if (type === "dblclick") {
    if (t.actor?.testUserPermission(game.user, "OBSERVER")) t.actor.sheet?.render(true);
    return;
  }
  if (type === "click") {
    if (t.isOwner) o.control({ releaseOthers: true });
    canvas.animatePan({ x: o.center.x, y: o.center.y });
  }
  if (type === "mouseover") o._onHoverIn?.({}, { hoverOutOthers: true });
  if (type === "mouseout") o._onHoverOut?.({});
}

function wire(element) {
  const at = ev => ev.target.closest?.("[data-fp]");
  for (const type of ["click", "dblclick", "mouseover", "mouseout"]) {
    element.addEventListener(type, ev => log().guard("creatures", async () => {
      const b = at(ev);
      if (!b || !element.contains(b)) return;
      const { fp, token } = b.dataset;
      if (fp === "cface") onFace(token, type);
      else if (type !== "click") return;
      else if (fp === "ctarget") onCrosshair(token, ev.shiftKey);
      else if (fp === "cwords") await onWords(token);
    }, { notify: false }));
  }
}

let Window = null;
let app = null;

function windowClass() {
  const Base = foundry.applications.api.ApplicationV2;
  return class CreaturesWindow extends Base {
    static DEFAULT_OPTIONS = {
      id: "flight-plan-creatures", tag: "div", classes: ["fp-creatures-window"],
      window: { title: "Creatures", icon: "fa-solid fa-users", resizable: true }, position: { width: WIDTH, height: "auto" }
    };

    async _renderHTML() { return viewHtml(await creatureView(view)); }

    _replaceHTML(result, content) { content.innerHTML = result; }

    _onFirstRender() { wire(this.element); }

    setPosition(position) {
      const out = super.setPosition(position);
      if (this.rendered && position && ("left" in position || "top" in position)) savePosition(out);
      return out;
    }

    async close(options = {}) {
      if (!options.silent) {
        const combat = activeCombat();
        if (combat) await game.settings.set(MODULE_ID, "creaturesClosed", combat.id);
      }
      return super.close(options);
    }
  };
}

let saveTimer = null;
function savePosition(p) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => log().guard("creatures position", () => game.settings.set(MODULE_ID, "creaturesPosition", { left: p.left, top: p.top }), { notify: false }), 500);
}

/** Open (or redraw) the window. {gm, eyes} is who it is drawn for; the default is this user. */
export async function openCreatures(who = {}) {
  if (!creatureListOn() || !foundry.applications?.api?.ApplicationV2) return null;
  view = who;
  Window ??= windowClass();
  const fresh = !app?.rendered;
  app ??= new Window();
  const at = setting("creaturesPosition", null);
  await app.render({ force: true, ...(fresh && at?.left !== undefined ? { position: at } : {}) });
  return app;
}

export async function closeCreatures() {
  view = {};
  await app?.close({ silent: true });
}

/** A combat started: open for the GM and for players with a character in it, unless they closed it for this combat. */
export async function autoOpenCreatures(combat) {
  if (!combat || !creatureListOn() || setting("creaturesClosed", "") === combat.id) return null;
  if (!game.user.isGM && !eyesFor(game.user, combat).length) return null;
  return openCreatures();
}

/** The bar button. */
export async function toggleCreatures() {
  if (app?.rendered) return app.close();
  await game.settings.set(MODULE_ID, "creaturesClosed", "");
  return openCreatures();
}

/** Redraw the open window; a player with it closed still keeps their memory up to date. */
export async function refreshCreatures() {
  if (app?.rendered) return void await app.render();
  if (!game.user.isGM && activeCombat()?.started) await creatureView();
}

let timer = null;
const soon = () => {
  clearTimeout(timer);
  timer = setTimeout(() => log().guard("creatures refresh", refreshCreatures, { notify: false }), 300);
};

/* ---- damage traits seen ---- */

const parts = new Map(); // actor uuid -> the parts of the damage being applied (calculateDamage also runs for previews)

export function onDamageCalculated(actor, damages) {
  if (actor?.uuid) parts.set(actor.uuid, Array.from(damages ?? []));
}

export function onDamageApplied(actor) {
  const traits = traitsFrom(parts.get(actor?.uuid));
  parts.delete(actor?.uuid);
  const combat = activeCombat();
  if (!combat || !Object.keys(traits).length) return;
  const targets = Array.from(combat.combatants ?? [], c => c.token).filter(t => t?.actor?.uuid === actor.uuid);
  for (const eye of Array.from(combat.combatants ?? [], c => c.token)) {
    if (eye?.actor?.type !== "character" || (!game.user.isGM && !eye.actor.isOwner)) continue;
    if (targets.some(t => t.id !== eye.id && seenBy([eye], t))) sendToGM({ type: "traits", actorUuid: eye.actor.uuid, target: actor.uuid, traits });
  }
}

/** GM side: what this character saw is added to what it knew. */
export async function onTraits(msg) {
  const actor = await fromUuid(msg.actorUuid);
  if (!actor || typeof msg.target !== "string") return;
  const all = actor.getFlag(MODULE_ID, "traits") ?? {};
  const key = traitKey(msg.target);
  await actor.setFlag(MODULE_ID, "traits", { [key]: { ...all[key], ...msg.traits } });
}

/* ---- releasing and learning ---- */

/** A card or an attack roll of the creature: release what Flight Plan targeted; a learned condition hint counts. */
export async function onActivity(activity) {
  if (!activity?.actor?.isOwner) return;
  if (activity.type === "attack" && !game.user.isGM) {
    const targets = Array.from(game.user.targets, o => o.actor);
    const keys = [...new Set(targets.flatMap(a => conditionKeys(Array.from(a?.statuses ?? []))))].map(k => `cond:${k}`);
    const near = targets.some(a => hurtWord({ hp: Number(a?.system?.attributes?.hp?.value), max: Number(a?.system?.attributes?.hp?.max), npc: a?.type === "npc" }) === "Near death");
    if (near && activity.attack?.type?.value === "melee") keys.push("knockout");
    if (keys.length) await learnHints(activity.actor, keys);
  }
  if (targetedByPlan() && activity.type !== "attack") releaseTargets();
}

export function registerCreatureSettings() {
  game.settings.register(MODULE_ID, "creatureList", {
    name: "Creature list", hint: "Where the list of creatures in the fight is shown.", scope: "world", config: true, type: String,
    default: "window", choices: { window: "Creatures window" }, onChange: () => soon()
  });
  game.settings.register(MODULE_ID, "creaturesClosed", { scope: "client", config: false, type: String, default: "" });
  game.settings.register(MODULE_ID, "creaturesPosition", { scope: "client", config: false, type: Object, default: {} });
}

/** main.mjs registers these, and so does a dry run, with the branch's code. */
export function registerCreatureHooks() {
  const hook = (name, fn) => Hooks.on(name, (...args) => log().guard(name, () => fn(...args), { notify: false }));
  hook("combatStart", combat => setTimeout(() => log().guard("creatures open", () => autoOpenCreatures(combat)), 200));
  hook("dnd5e.calculateDamage", onDamageCalculated);
  hook("dnd5e.applyDamage", onDamageApplied);
  hook("dnd5e.postUseActivity", onActivity);
  hook("dnd5e.rollAttackV2", () => releaseTargets());
  for (const name of ["updateCombat", "updateToken", "updateActor", "createActiveEffect", "updateActiveEffect", "deleteActiveEffect", "sightRefresh"]) hook(name, soon);
  hook("deleteCombat", async combat => {
    await closeCreatures();
    if (game.user.isGM) return;
    for (const t of eyesFor(game.user, combat)) await t.actor.unsetFlag(MODULE_ID, "seen");
  });
}
