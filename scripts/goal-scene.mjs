/**
 * What the scene says about a creature for the goal tree (05b 18.1): a mount near or under it, a hazard it stands in,
 * ally conditions. summaryFor joins that with the actor's own data (goal-tree.mjs summarise).
 */
import { log } from "./diag.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { betweenTurns, activeCombat, isTurnOf, tokenDistance } from "./tokens.mjs";
import { reactionUsed } from "./reaction.mjs";
import { cantReact } from "./blocks.mjs";
import { featureMovesOn } from "./spells.mjs";
import { isHostile } from "./geometry.mjs";
import { accepts, controlOf, mountOf, rideable } from "./mounts.mjs";
import { companionInfo, incapacitated } from "./companion-core.mjs";
import { summarise, canReadyNow, chainFacts, hasSummonBeast } from "./goal-tree.mjs";
import { holdsOn } from "./grapple.mjs";
import { teleportOn, teleportsOf } from "./teleport.mjs";
import { answerOf } from "./walls-core.mjs";
import { baseName } from "./teleport-core.mjs";
import { objectLine, readObject } from "./object-core.mjs";

/** Conditions of allies the goal End a condition can ask about (05b 18.4). */
const ENDABLE = ["poisoned", "blinded", "deafened", "paralyzed", "grappled", "charmed", "frightened", "stunned", "petrified", "exhaustion"];
/** Spells that put a creature out until someone shakes it awake (05b 18.4), and their effect names in the packs. */
const SLEEP_SPELLS = ["sleep", "hypnotic pattern", "eyebite", "symbol"];
const SLEEP_EFFECTS = ["sleeping", "asleep", "hypnotized"];
const lower = s => String(s ?? "").trim().toLowerCase();

/** Unconscious or Incapacitated by a spell, with Hit Points left. At 0 Hit Points it is Stabilize instead. */
function spellbound(actor) {
  if (Number(actor.system?.attributes?.hp?.value) <= 0) return false;
  return Array.from(actor.effects ?? []).some(e => {
    if (e.disabled || !["unconscious", "incapacitated"].some(s => e.statuses?.has?.(s))) return false;
    if (SLEEP_EFFECTS.includes(lower(e.name))) return true;
    let origin = null;
    try { origin = e.origin ? fromUuidSync(e.origin) : null; } catch { origin = null; /* not readable from here */ }
    return [origin?.name, origin?.parent?.name].some(n => SLEEP_SPELLS.includes(lower(n)));
  });
}

/** What can be ended on one ally. */
const conditionsOf = actor => [...Array.from(actor.statuses ?? [], lower).filter(s => ENDABLE.includes(s)), ...(spellbound(actor) ? ["spellbound"] : [])];

/**
 * Is the token's centre inside an area that hurts (its spell has a damage activity)? A cast area in dnd5e 6.1.2 on v14
 * is a Region with flags.dnd5e.item (template-placement.mjs:132-177). Guarded: an area that cannot be read says no.
 */
export function inHazard(tokenDoc) {
  try {
    const pos = tokenDoc._source; // the saved square: doc.x follows the animation
    const size = canvas.grid.size;
    const at = { x: pos.x + (tokenDoc.width * size) / 2, y: pos.y + (tokenDoc.height * size) / 2, elevation: pos.elevation ?? 0 };
    return Array.from(tokenDoc.parent?.regions ?? []).some(region => {
      // flags.dnd5e.item is the item's uuid; activity and origin are other things (knowledge/dnd5e-api.md).
      const uuid = region.flags?.dnd5e?.item;
      if (!uuid || !region.polygonTree?.testPoint(at)) return false;
      const item = fromUuidSync(uuid);
      return Array.from(item?.system?.activities ?? []).some(a => Array.from(a.damage?.parts ?? []).length);
    });
  } catch (err) {
    log().warn("goal-scene: could not read the areas", { message: err.message });
    return false;
  }
}

/** The Allies step for spells where you choose who is affected: a house rule setting, off by default (05b 18.2). */
function choiceAllies() {
  try { return !!game.settings.get(MODULE_ID, "choiceAllies") && !!game.settings.get(MODULE_ID, "homebrew"); }
  catch { return false; /* not registered: off */ }
}

/** What walls within a move say is beyond them: water to swim, something to climb (the GM's wall answers). */
function terrainNear(tokenDoc) {
  const size = canvas.grid.size;
  const at = { x: tokenDoc._source.x + (tokenDoc.width * size) / 2, y: tokenDoc._source.y + (tokenDoc.height * size) / 2 };
  const reach = 8 * size;
  const near = ([ax, ay, bx, by]) => {
    const dx = bx - ax, dy = by - ay;
    const k = Math.max(0, Math.min(1, ((at.x - ax) * dx + (at.y - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(at.x - ax - k * dx, at.y - ay - k * dy) <= reach;
  };
  const types = new Set();
  for (const wall of tokenDoc.parent?.walls ?? []) {
    const ground = wall.getFlag?.(MODULE_ID, "ground");
    if (!ground || !near(wall.c)) continue;
    for (const side of Object.values(ground)) { const a = answerOf(side); if (a) types.add(a.type); }
  }
  return { water: types.has("swim"), climbable: types.has("climb") };
}

/** The checks that end a grapple or restraint on this creature, one per skill (as the bar's Escape buttons). */
function escapesOf(tokenDoc) {
  return holdsOn(tokenDoc).flatMap(h => (h.skills?.length ? h.skills : h.skills === null ? ["ath"] : []).map(skill => ({ skill, dc: h.dc ?? null, effectId: h.effect.id })));
}

/** The facts for the hows and the checks (05b 18.5). Guarded: what cannot be read is not offered. */
function awayFacts(tokenDoc) {
  const read = (what, fn, none) => { try { return fn(); } catch (err) { log().warn(`goal-scene: could not read ${what}`, { message: err.message }); return none; } };
  return {
    ...read("the walls", () => terrainNear(tokenDoc), {}),
    holds: read("the holds", () => escapesOf(tokenDoc), []),
    teleports: read("teleports", () => (teleportOn() ? teleportsOf(tokenDoc).map(x => x.name) : []), [])
  };
}

/** The nearest door within six squares, as a square, or null. A secret door is the GM's alone. */
export function doorSquare(tokenDoc) {
  const size = canvas.grid.size;
  const at = { x: tokenDoc._source.x / size, y: tokenDoc._source.y / size };
  const doors = Array.from(tokenDoc.parent?.walls ?? []).filter(w => w.door === 1 || (w.door === 2 && game.user?.isGM))
    .map(w => ({ x: Math.floor((w.c[0] + w.c[2]) / 2 / size), y: Math.floor((w.c[1] + w.c[3]) / 2 / size), name: "the door" }))
    .map(d => ({ ...d, far: Math.max(Math.abs(d.x - at.x), Math.abs(d.y - at.y)) }))
    .filter(d => d.far <= 6).sort((a, b) => a.far - b.far);
  return doors[0] ?? null;
}

/**
 * The objects on the scene a creature could attack (PHB 2024 Breaking Objects): tiles the GM marked (objects.mjs), not
 * destroyed, not hidden from this user. Squares: x, y, width, height. A player's row shows the book's numbers only.
 */
export function objectsOn(scene, { gm = !!game.user?.isGM } = {}) {
  const size = canvas.grid.size;
  return Array.from(scene?.tiles ?? []).filter(tile => gm || !tile.hidden).map(tile => ({ tile, o: readObject(tile.flags?.[MODULE_ID]?.object) }))
    .filter(({ o }) => o && o.hp > 0)
    .map(({ tile, o }) => ({ id: tile.id, name: o.name, ac: o.ac, line2: objectLine(o, { gm }),
      x: Math.floor(tile.x / size), y: Math.floor(tile.y / size), width: Math.max(1, Math.round(tile.width / size)), height: Math.max(1, Math.round(tile.height / size)) }));
}

const ATTITUDE = { 1: "friendly", [-1]: "hostile" };
/** The facts for Search, Study, Utilize and Influence (05b 18.6). Guarded: what cannot be read is not offered. */
function exploreFacts(tokenDoc) {
  const read = (what, fn, none) => { try { return fn(); } catch (err) { log().warn(`goal-scene: could not read ${what}`, { message: err.message }); return none; } };
  const gm = !!game.user?.isGM;
  return {
    creatures: read("creatures", () => Array.from(tokenDoc.parent?.tokens ?? [])
      .filter(t => t.id !== tokenDoc.id && t.actor && !t.hidden && (gm || t.object?.isVisible !== false) && tokenDistance(tokenDoc, t) <= 120)
      .map(t => ({ id: t.id, name: t.name, type: t.actor.system?.details?.type?.value ?? (t.actor.type === "character" ? "humanoid" : ""),
        conditions: Array.from(t.actor.statuses ?? [], lower), attitude: ATTITUDE[t.disposition] ?? "indifferent" })), []),
    illusions: read("illusions", () => [...new Set(Array.from(tokenDoc.parent?.regions ?? []).map(r => (r.flags?.dnd5e?.item ? fromUuidSync(r.flags.dnd5e.item) : null))
      .filter(i => i?.system?.school === "ill").map(i => i.name))], []),
    inMaze: read("the effects", () => Array.from(tokenDoc.actor?.effects ?? []).some(e => !e.disabled && lower(e.name).includes("maze")), false),
    objects: read("objects", () => objectsOn(tokenDoc.parent, { gm }), []),
    doorNear: read("doors", () => !!doorSquare(tokenDoc), false)
  };
}

/** A familiar's touch spells reach it within this far of its owner (Find Familiar, PHB). */
const FAMILIAR_REACH = 100;

/** Who the creature is for the goal tree (05b 18.7): a controlled mount, familiar, Primal Companion or beast. */
function helperFacts(tokenDoc) {
  const control = controlOf(tokenDoc);
  if (control === "controlled") return { helper: "controlledMount" };
  const info = companionInfo(tokenDoc);
  const helper = info?.type === "familiar" ? "familiar" : info?.type === "beast" ? "primal" : null;
  const ownerToken = () => Array.from(tokenDoc.parent?.tokens ?? []).find(t => t.actor?.uuid === info?.owner) ?? null;
  // 18.7a: a Bestial Spirit is the Summon Beast spell's creature, or any creature of that name.
  if (!helper && (/bestial spirit/i.test(tokenDoc.actor.name ?? "") || (info?.type === "summon" && hasSummonBeast(ownerToken()?.actor)))) return { helper: "bestial" };
  if (!helper) {
    const beast = control === "independent" || (tokenDoc.actor.type === "npc" && tokenDoc.actor.system?.details?.type?.value === "beast");
    return { helper: beast ? "beast" : null };
  }
  const owner = ownerToken();
  const near = !!owner && tokenDistance(tokenDoc, owner) <= FAMILIAR_REACH;
  return { helper, ...(helper === "familiar" ? chainFacts(owner?.actor) : {}), owner: helper === "familiar" && near ? owner.actor : null, ownerIncapacitated: !!owner && incapacitated(owner.actor) };
}

/** The goal-tree summary of a token (05b 18.0). */
/** Tag Team (05e 28.2b): willing allies within 5 ft a Help action may swap places with. */
function withTagTeam(tokenDoc, summary) {
  const has = Array.from(tokenDoc.actor?.items ?? []).some(i => ["emerald enclave fledgling", "tag team"].includes(baseName(i.name)));
  summary.tagTeam = has ? Array.from(tokenDoc.parent?.tokens ?? []).filter(t => t.id !== tokenDoc.id && t.actor && !t.hidden
    && !isHostile(tokenDoc.disposition, t.disposition) && tokenDistance(tokenDoc, t) <= 5).map(t => ({ id: t.id, name: t.name })) : [];
  return summary;
}

export function summaryFor(tokenDoc) {
  const combat = activeCombat(tokenDoc.parent);
  const inCombat = new Set(Array.from(combat?.combatants ?? [], c => c.tokenId));
  const gm = !!game.user?.isGM;
  const allies = Array.from(tokenDoc.parent?.tokens ?? []).filter(t => t.id !== tokenDoc.id && t.actor && inCombat.has(t.id) && !isHostile(tokenDoc.disposition, t.disposition)
    && tokenDistance(tokenDoc, t) <= 120);
  const allyConditions = [...new Set(allies.flatMap(t => conditionsOf(t.actor)))];
  let who = { helper: null };
  try { who = helperFacts(tokenDoc); } catch (err) { log().warn("goal-scene: could not read the companion or rider", { message: err.message }); }
  let mount = { near: false, mounted: false };
  try { mount = { mounted: !!mountOf(tokenDoc), near: rideable(tokenDoc).some(m => gm || accepts(m, tokenDoc)) }; } catch (err) { log().warn("goal-scene: could not read mounts", { message: err.message }); }
  const downAlly = allies.some(t => Number(t.actor.system?.attributes?.hp?.value) <= 0 && Number(t.actor.system?.attributes?.hp?.max) > 0);
  let canReady = false;
  try {
    canReady = featureMovesOn() && canReadyNow({ combat: !!combat, ownTurn: !!combat && isTurnOf(tokenDoc), reactionUsed: reactionUsed(tokenDoc), cantReact: cantReact(tokenDoc) });
  } catch (err) { log().warn("goal-scene: could not read the Reaction", { message: err.message }); }
  let between = false;
  try { between = betweenTurns(tokenDoc, combat); } catch (err) { log().warn("goal-scene: could not read Legendary Actions", { message: err.message }); }
  return withTagTeam(tokenDoc, summarise(tokenDoc.actor, { canReady, between, mount, hazard: inHazard(tokenDoc), allyConditions, objectNear: false, downAlly, choiceAllies: choiceAllies(), ...who, ...awayFacts(tokenDoc), ...exploreFacts(tokenDoc),
    allies: allies.map(t => ({ id: t.id, name: t.name })) }));
}
