/*
 * What spell areas and spell walls do to a move (05e 28.3a, 28.3b). Rules: area-core.mjs. The Regions are dnd5e's
 * cast areas (areas.mjs removes them when the spell ends). The active GM's browser adds Difficult Terrain, asks what
 * a cast card needs, moves the areas that move and asks for the saves.
 */
import {
  areaExtra, areaRuleFor, awayShift, barrierFor, barrierStop, countsFor, damageCount, damageTypesOf, entryStops,
  entryText, shiftShapes
} from "./area-core.mjs";
import { log } from "./diag.mjs";
import { MODULE_ID, record } from "./movement-log.mjs";
import { markAllowed, postCard } from "./cards.mjs";
import { checkHandlers, postCheckCard, sourceOf } from "./checks.mjs";
import { activeCombat, label, spaceCenters } from "./tokens.mjs";
import { webProof } from "./book-moves-core.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const gmIds = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const SAMPLES = 5;
export const PICK_TYPES = ["celestial", "elemental", "fey", "fiend", "undead"];

const flagsOf = region => region.flags?.[MODULE_ID] ?? {};
/** The spell a Region came from: the item's name when Flight Plan saw the cast, else the Region's own. */
export const spellName = region => {
  const uuid = flagsOf(region).area?.itemUuid ?? flagsOf(region).cast?.itemUuid;
  return (uuid ? fromUuidSync(uuid)?.name : null) ?? region.name;
};
const itemOf = region => {
  const uuid = flagsOf(region).area?.itemUuid;
  return uuid ? fromUuidSync(uuid) : null;
};

/** The caster's token on the Region's scene, or null. */
export function casterOf(region) {
  const tokens = Array.from(region.parent?.tokens ?? []);
  const origin = region.flags?.dnd5e?.origin;
  const actorUuid = flagsOf(region).area?.actorUuid ?? flagsOf(region).cast?.actorUuid;
  return tokens.find(t => t.uuid === origin) ?? tokens.find(t => actorUuid && t.actor?.uuid === actorUuid) ?? null;
}

/** Every Region on a scene that Flight Plan has a rule for. */
export function sceneAreas(scene) {
  return Array.from(scene?.regions ?? []).flatMap(region => {
    const name = spellName(region);
    const rule = areaRuleFor(name), barrier = barrierFor(name);
    if (!rule && !barrier) return [];
    return [{ region, id: region.id, name: String(name).replace(/\s*\[[^\]]*\]\s*$/, ""), rule, barrier }];
  });
}

const testPoint = (region, point) => !!region.polygonTree?.testPoint(point);
export const insideAt = (tokenDoc, region, pos) => spaceCenters(tokenDoc, pos).some(p => testPoint(region, p));

/** For each step, whether points along it are inside the area. */
function along(tokenDoc, region, steps) {
  return steps.map((s, i) => {
    if (!i) return [insideAt(tokenDoc, region, s)];
    const a = steps[i - 1];
    return Array.from({ length: SAMPLES }, (_, k) => {
      const t = (k + 1) / SAMPLES;
      return insideAt(tokenDoc, region, { ...s, x: a.x + (s.x - a.x) * t, y: a.y + (s.y - a.y) * t });
    });
  });
}

const moverOf = (tokenDoc, action) => ({
  type: tokenDoc.actor?.system?.details?.type?.value || "humanoid",
  size: tokenDoc.actor?.system?.traits?.size ?? "med",
  flying: action === "fly"
});

/**
 * The first step a spell wall stops: {index, id, name, barrier} or null. A teleport passes, except out of or into
 * a Forcecage or a Resilient Sphere.
 */
export function barrierCut(tokenDoc, steps) {
  let first = null;
  const passing = tokenDoc.getFlag?.(MODULE_ID, "barrierPass");
  for (const { region, id, name, barrier } of sceneAreas(tokenDoc.parent)) {
    if (!barrier || passing === id) continue;
    const insider = casterOf(region)?.id === tokenDoc.id || !!flagsOf(region).insiders?.includes(tokenDoc.id);
    const points = along(tokenDoc, region, steps);
    const teleport = i => steps[i]?.action === "blink";
    // A teleport has no path: only where it starts and ends counts.
    const seen = points.map((samples, i) => (i && teleport(i)
      ? (barrier.teleport === "blocked" ? [samples.at(-1)] : [points[i - 1].at(-1)])
      : samples));
    let index = barrierStop(seen, barrier, moverOf(tokenDoc, steps.at(-1)?.action), { types: flagsOf(region).types ?? [], insider });
    // After a teleport that passes, the walk goes on from where it landed.
    for (let i = 1; index === null && i < steps.length; i++) {
      if (teleport(i) && barrier.teleport !== "blocked") {
        const rest = [[points[i].at(-1)], ...seen.slice(i + 1)];
        const after = barrierStop(rest, barrier, moverOf(tokenDoc, steps.at(-1)?.action), { types: flagsOf(region).types ?? [], insider });
        if (after !== null) index = i + after;
        break;
      }
    }
    if (index !== null && (!first || index < first.index)) first = { index, id, name, barrier };
  }
  return first;
}

/** Web Walker, or a worn Cloak of Arachnida: webs don't catch it. */
export function freeOfArea(tokenDoc, rule) {
  if (rule?.terrain !== "web") return false;
  const actor = tokenDoc?.actor;
  const items = Array.from(actor?.items ?? []);
  const worn = items.filter(i => i.system?.equipped && (i.system?.attunement !== "required" || i.system?.attuned)).map(i => i.name);
  return webProof({ items: items.map(i => i.name), ignored: Array.from(actor?.system?.attributes?.movement?.ignoredDifficultTerrain ?? []), worn });
}

/** The areas a path goes into, with where it is inside each. */
export function areasOn(tokenDoc, steps) {
  const combat = activeCombat(tokenDoc.parent);
  return sceneAreas(tokenDoc.parent).flatMap(({ region, id, name, rule }) => {
    if (!rule || freeOfArea(tokenDoc, rule)) return [];
    const caster = casterOf(region);
    const inside = steps.map(s => insideAt(tokenDoc, region, s));
    if (!inside.some(Boolean)) return [];
    const enemy = !!caster && caster.id !== tokenDoc.id && caster.disposition !== tokenDoc.disposition;
    const ticked = !!flagsOf(region).affected?.includes(tokenDoc.id);
    // The caster is not stopped by their own area that moves with them.
    const own = caster?.id === tokenDoc.id && rule.move === "caster";
    return [{ region, id, name, rule: own ? { ...rule, onEnter: false } : rule, inside, pays: countsFor(rule, { enemy, ticked }), round: combat?.round ?? 0 }];
  });
}

/** Extra movement the areas cost: 4 ft a foot, or Difficult Terrain for only the creatures it counts for. */
export function areaCosts(costs, distances, areas) {
  let out = costs;
  for (const { rule, inside, pays } of areas) {
    if (!pays) continue;
    if (rule.perFoot) out = areaExtra(out, distances, inside, rule.perFoot);
    // Foundry's terrain can't tell creatures apart: these are priced here, and only once.
    else if (rule.enemiesOnly || rule.perCreature) out = areaExtra(out, distances, inside, 2);
  }
  return out;
}

/** The areas already saved against on this turn. */
function savedThisTurn(tokenDoc, key = turnMark(tokenDoc)) {
  const flag = tokenDoc.getFlag?.(MODULE_ID, "areaSaved");
  return new Set(key && flag?.turn === key ? flag.ids : []);
}
const turnMark = (tokenDoc, at = null) => {
  const c = activeCombat(tokenDoc.parent);
  return c ? `${c.id}:${at?.round ?? c.round}:${at?.turn ?? c.turn}` : null;
};
async function markSaved(tokenDoc, id, key = turnMark(tokenDoc)) {
  if (!key) return;
  const ids = [...savedThisTurn(tokenDoc, key), id];
  await tokenDoc.unsetFlag(MODULE_ID, "areaSaved");
  await tokenDoc.setFlag(MODULE_ID, "areaSaved", { turn: key, ids });
}

/** Where this path stops for a save: step index -> areas. */
export function saveStops(tokenDoc, areas, end) {
  const stops = entryStops(areas, savedThisTurn(tokenDoc));
  return new Map([...stops].filter(([i]) => i <= end).map(([i, ids]) => [i, ids.map(id => areas.find(a => a.id === id))]));
}

/** The lines the plan shows about areas, up to where the move stops. */
export function areaNotes(tokenDoc, steps, distances, areas, end) {
  const notes = [];
  for (const [, ids] of entryStops(areas, savedThisTurn(tokenDoc))) {
    for (const id of ids) {
      const a = areas.find(x => x.id === id);
      notes.push(entryText(a.name, a.rule.save));
    }
  }
  for (const a of areas) {
    const count = a.rule.damage ? damageCount(distances.slice(0, end + 1), a.inside) : 0;
    if (count) notes.push(`${a.name}: ${count} x ${a.rule.damage}`);
  }
  const last = steps[end];
  for (const { region, name, barrier } of sceneAreas(tokenDoc.parent)) {
    if (barrier?.move !== "caster" || casterOf(region)?.id !== tokenDoc.id || !last) continue;
    const dx = last.x - tokenDoc._source.x, dy = last.y - tokenDoc._source.y;
    const moved = { polygonTree: { testPoint: p => testPoint(region, { x: p.x - dx, y: p.y - dy }) } };
    const forced = Array.from(tokenDoc.parent.tokens).some(t => t.id !== tokenDoc.id && t.actor && (dx || dy)
      && barrierStop([[insideAt(t, region, t._source)], [insideAt(t, moved, t._source)]], barrier, moverOf(t)) !== null);
    if (forced) notes.push(`${name} ends`);
  }
  return notes;
}

/* -------------------------------------------- */
/*  Saves                                       */
/* -------------------------------------------- */

const dcOf = region => {
  const item = itemOf(region);
  const activity = Array.from(item?.system?.activities ?? []).find(a => a.type === "save");
  return activity?.save?.dc?.value ?? casterOf(region)?.actor?.system?.attributes?.spell?.dc ?? 10;
};

/** GM: ask a creature for an area's save. */
export async function postAreaSave(tokenDoc, area, { planId = null } = {}) {
  const { region, id, name, rule } = area;
  const caster = casterOf(region);
  const fails = rule.fail ? `On a failure: ${rule.fail[0].toUpperCase()}${rule.fail.slice(1)}.` : "Apply the spell's damage or effect.";
  return postCheckCard(tokenDoc, {
    roll: { type: "save", key: rule.save }, dc: dcOf(region), title: name, purpose: "areaSave",
    reason: `${fails}${rule.endsConcentration ? " Concentration ends." : ""}`,
    data: { planId, regionId: id, name, fail: rule.fail ?? null, saved: rule.saved ?? null, endsConcentration: !!rule.endsConcentration },
    source: caster ? sourceOf(caster, damageTypesOf(itemOf(region)?.system?.activities)) : null
  });
}

checkHandlers.areaSave = async (message, check) => {
  const tokenDoc = await fromUuid(check.tokenUuid);
  if (!tokenDoc?.actor) return;
  const { fail, saved, name, endsConcentration } = check.data ?? {};
  if (!check.result?.success) {
    if (fail && !tokenDoc.actor.statuses.has(fail)) await tokenDoc.actor.toggleStatusEffect(fail, { active: true });
    if (endsConcentration) await tokenDoc.actor.endConcentration?.();
  } else if (saved === "half") {
    const { addSpeedEffect } = await import("./blocks.mjs");
    await addSpeedEffect(tokenDoc, { kind: "half", until: "targetStart", source: tokenDoc, magical: true, name: `${name}: Speed halved` });
  }
};

/** A move has entered an area: mark it for this turn, ask for the save, and offer to go on when the move waits. */
export async function enterArea(tokenDoc, area, { planId = null, wait = false } = {}) {
  await markSaved(tokenDoc, area.id);
  await postAreaSave(tokenDoc, area, { planId });
  if (!wait) return;
  await postCard({
    kind: "areapause", whisper: gmIds(), title: area.name,
    lines: [`${label(tokenDoc)} entered ${area.name}. Roll the save, then go on.`],
    flags: { planId, tokenUuid: tokenDoc.uuid },
    buttons: [
      { action: "fp-continue", label: "Go on", icon: "fa-solid fa-play" },
      { action: "fp-stop", label: "Stop here", icon: "fa-solid fa-stop" }
    ]
  });
}

/** After a move: damage to roll for the distance moved inside (Spike Growth). */
export async function postAreaDamage(tokenDoc, distances, areas, reached) {
  for (const a of areas) {
    const count = a.rule.damage ? damageCount(distances.slice(0, reached + 1), a.inside) : 0;
    if (!count) continue;
    await postCard({
      kind: "areadamage", whisper: gmIds(), title: a.name,
      lines: [`${label(tokenDoc)}: ${a.name}: ${count} x ${a.rule.damage}. Roll it and apply the damage.`],
      flags: { tokenUuid: tokenDoc.uuid, count, dice: a.rule.damage }
    });
  }
}

/** A move was cut at a spell wall that can be let through or saved against. */
export async function barrierCard(tokenDoc, cut) {
  const { barrier, name, id } = cut;
  if (barrier.save) {
    return postCheckCard(tokenDoc, {
      roll: { type: "save", key: barrier.save }, dc: dcOf(tokenDoc.parent.regions.get(id)), title: name, purpose: "cageSave",
      reason: "A success lets a teleport pass.", data: { regionId: id }
    });
  }
  if (!barrier.pass) return null;
  return postCard({
    kind: "barrier", whisper: gmIds(), title: name, lines: [`${label(tokenDoc)} stops at ${name}.`, barrier.pass],
    flags: { tokenUuid: tokenDoc.uuid, regionId: id },
    buttons: [{ action: "fp-barrier-pass", label: "Let it pass (layers)", icon: "fa-solid fa-person-walking-arrow-right", gm: true }]
  });
}

checkHandlers.cageSave = async (message, check) => {
  const tokenDoc = await fromUuid(check.tokenUuid);
  if (tokenDoc && check.result?.success) await tokenDoc.setFlag(MODULE_ID, "barrierPass", check.data.regionId);
};

/** GM: this creature may cross that wall on its next move. */
export async function letPass(message) {
  const tokenDoc = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  if (!tokenDoc) return;
  await tokenDoc.setFlag(MODULE_ID, "barrierPass", message.getFlag(MODULE_ID, "regionId"));
  await markAllowed(message, ["fp-barrier-pass"], "GM: it may pass once.");
}

/* -------------------------------------------- */
/*  A new area                                  */
/* -------------------------------------------- */

const writes = () => game.users.activeGM === game.user;
const casterAtOf = token => (token ? { x: token._source.x, y: token._source.y } : null);

/** Active GM: remember who was inside, add Difficult Terrain, and ask what the cast card must say. */
export async function onAreaCreated(region) {
  if (!writes()) return;
  const name = spellName(region);
  const rule = areaRuleFor(name), barrier = barrierFor(name);
  if (!rule && !barrier) return;
  const caster = casterOf(region);
  const change = {};
  if (caster) change[`flags.${MODULE_ID}.casterAt`] = casterAtOf(caster);
  if (barrier?.insiders) {
    change[`flags.${MODULE_ID}.insiders`] = Array.from(region.parent.tokens).filter(t => insideAt(t, region, t._source)).map(t => t.id);
  }
  if (Object.keys(change).length) await region.update(change);
  const terrain = Array.from(region.behaviors ?? []).filter(b => b.type === "dnd5e.difficultTerrain");
  if (rule?.difficult && !rule.enemiesOnly && !rule.perCreature && !terrain.length) {
    await region.createEmbeddedDocuments("RegionBehavior", [{ type: "dnd5e.difficultTerrain", name: "Difficult Terrain", ...(rule.terrain ? { system: { types: [rule.terrain] } } : {}) }]);
  }
  // Web: typed, so a creature whose data ignores web terrain (Web Walker) walks through it.
  const untyped = rule?.terrain ? terrain.filter(b => !b.system?.types?.size && !b.system?.types?.length) : [];
  if (untyped.length) await region.updateEmbeddedDocuments("RegionBehavior", untyped.map(b => ({ _id: b.id, "system.types": [rule.terrain] })));
  const ask = barrier?.blocks?.chosen ? "types" : rule?.perCreature ? "who" : null;
  if (!ask) return;
  await postCard({
    kind: "areachoose", whisper: gmIds(), title: String(name),
    lines: [ask === "types" ? "Choose the creature types it keeps out." : "Choose the creatures it is Difficult Terrain for."],
    flags: { regionUuid: region.uuid, ask },
    buttons: [{ action: "fp-area-choose", label: "Choose", icon: "fa-solid fa-list-check", gm: true }]
  });
}

/** GM: the choice a cast card asks for. */
export async function chooseForArea(message) {
  const region = await fromUuid(message.getFlag(MODULE_ID, "regionUuid"));
  if (!region) return;
  const ask = message.getFlag(MODULE_ID, "ask");
  const list = ask === "types"
    ? PICK_TYPES.map(id => ({ id, name: CONFIG.DND5E?.creatureTypes?.[id]?.label ?? id }))
    : Array.from(region.parent.tokens).filter(t => t.actor && !t.hidden).map(t => ({ id: t.id, name: t.name }));
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: message.getFlag(MODULE_ID, "ask") === "types" ? "Creature types kept out" : "Who it slows" },
    content: `<div class="fp-form">${list.map(o => `<label class="fp-report-row"><input type="checkbox" name="${o.id}"> ${esc(o.name)}</label>`).join("")}</div>`,
    ok: { label: "Apply", callback: (event, button) => list.filter(o => button.form.elements[o.id]?.checked).map(o => o.id) },
    rejectClose: false
  });
  if (!picked) return;
  await region.update({ [`flags.${MODULE_ID}.${ask === "types" ? "types" : "affected"}`]: picked });
  await markAllowed(message, ["fp-area-choose"], `GM: ${picked.length} chosen.`);
}

/* -------------------------------------------- */
/*  Moving areas and turn saves                 */
/* -------------------------------------------- */

const insideNow = region => Array.from(region.parent.tokens).filter(t => t.actor && insideAt(t, region, t._source));

/** Move a Region, and ask for the save of each creature it now lands on. */
export async function moveArea(area, dx, dy, extra = {}) {
  const { region, id, rule } = area;
  if (!dx && !dy) return;
  const before = new Set(insideNow(region).map(t => t.id));
  const shapes = shiftShapes(region.shapes.map(s => (s.toObject ? s.toObject() : { ...s })), dx, dy);
  await region.update({ shapes, ...extra });
  record("area.moved", { region: id, dx, dy });
  if (!rule?.save || !rule.onEnter) return;
  const caster = casterOf(region);
  for (const t of insideNow(region)) {
    if (before.has(t.id) || t.id === caster?.id || savedThisTurn(t).has(id)) continue;
    await markSaved(t, id);
    await postAreaSave(t, area);
  }
}

/** Active GM: an area that surrounds its caster goes with them. */
export async function onCasterMoved(tokenDoc, change) {
  if (!writes() || !("x" in change || "y" in change)) return;
  for (const area of sceneAreas(tokenDoc.parent)) {
    if (area.rule?.move !== "caster" && area.barrier?.move !== "caster") continue;
    if (casterOf(area.region)?.id !== tokenDoc.id) continue;
    const was = flagsOf(area.region).casterAt;
    const now = casterAtOf(tokenDoc);
    if (!was) { await area.region.update({ [`flags.${MODULE_ID}.casterAt`]: now }); continue; }
    await moveArea(area, now.x - was.x, now.y - was.y, { [`flags.${MODULE_ID}.casterAt`]: now });
  }
}

const centerOfArea = region => {
  const s = region.shapes[0];
  // A rectangle's x and y are its corner, a circle's its centre.
  if (typeof s?.x === "number") return { x: s.x + (s.width ?? 0) / 2, y: s.y + (s.height ?? 0) / 2 };
  const points = s?.points ?? [];
  const mean = from => points.filter((_, i) => i % 2 === from).reduce((a, b) => a + b, 0) / (points.length / 2 || 1);
  return { x: mean(0), y: mean(1) };
};

/** Active GM, each new turn: clouds move away from their caster, and creatures inside save when the spell says so. */
export async function onAreaTurn(combat, prior, current) {
  if (!writes()) return;
  if (prior && current && prior.round === current.round && prior.combatantId === current.combatantId) return;
  const starting = combat.combatants.get(current?.combatantId)?.token;
  const ending = combat.combatants.get(prior?.combatantId)?.token;
  for (const area of sceneAreas(starting?.parent ?? ending?.parent)) {
    const { region, id, rule } = area;
    if (!rule) continue;
    try {
      const caster = casterOf(region);
      if (rule.move === "away" && caster && starting?.id === caster.id) {
        const size = canvas.grid.size;
        const from = { x: caster._source.x + size / 2, y: caster._source.y + size / 2 };
        const shift = awayShift(from, centerOfArea(region), (10 / canvas.grid.distance) * size);
        await moveArea(area, Math.round(shift.x), Math.round(shift.y));
      }
      // The affected list of a Distorted Distance lasts until each creature's turn ends.
      if (rule.perCreature && ending && flagsOf(region).affected?.includes(ending.id)) {
        await region.update({ [`flags.${MODULE_ID}.affected`]: flagsOf(region).affected.filter(x => x !== ending.id) });
      }
      if (!rule.save) continue;
      for (const [when, token, at] of [["end", ending, prior], ["start", starting, current]]) {
        if (rule.turn !== when || !token?.actor || token.id === caster?.id && rule.move === "caster") continue;
        if (freeOfArea(token, rule)) continue;
        const key = turnMark(token, at);
        if (!insideAt(token, region, token._source) || savedThisTurn(token, key).has(id)) continue;
        await markSaved(token, id, key);
        await postAreaSave(token, area);
      }
    } catch (err) {
      log().warn("areas: turn change failed", { message: err.message, region: id });
    }
  }
}

export function registerSpellAreaHooks(hook) {
  hook("createRegion", onAreaCreated);
  hook("updateToken", onCasterMoved);
  hook("combatTurnChange", onAreaTurn);
}
