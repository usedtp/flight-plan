/**
 * The AoE steps of a goal on the open planner (05b 18.2, B60): Must hit, You, Allies, Spots best first. The picks live
 * here; area-core.mjs works out the spots; the planner draws the preview and the player clicks the square.
 */
import { log } from "./diag.mjs";
import { activeCombat, gridFeet, reachOf, remainingFor } from "./tokens.mjs";
import { isHostile } from "./geometry.mjs";
import { PLAYER_REACH } from "./avoid-core.mjs";
import { areaKind, aoeSpots, FEET } from "./area-core.mjs";
import { allyChoices, stepsFor } from "./goal-tree.mjs";

const SPOTS = 5;

export const freshAoe = () => ({ must: null, mustSel: [], you: null, allies: null, picking: null, allySel: [], avoid: [], safe: [], spot: null, cache: null });

/** The creatures an area can be about: others in the combat on this scene that this user can see. */
export function areaCreatures(tokenDoc, { gm = !!game.user?.isGM } = {}) {
  const size = canvas.grid.size;
  const combat = activeCombat(tokenDoc.parent);
  const inCombat = new Set(Array.from(combat?.combatants ?? [], c => c.tokenId));
  return Array.from(tokenDoc.parent?.tokens ?? [])
    .filter(t => t.id !== tokenDoc.id && t.actor && !t.hidden && inCombat.has(t.id) && (gm || t.object?.isVisible !== false))
    .map(t => {
      const enemy = isHostile(tokenDoc.disposition, t.disposition);
      return { t, id: t.id, name: t.name, side: enemy ? "enemy" : "ally", x: Math.round(t._source.x / size), y: Math.round(t._source.y / size), width: t.width, height: t.height,
        reach: enemy ? (gm ? reachOf(t.actor) : PLAYER_REACH) : FEET };
    })
    // A fallen enemy is not worth an area; a fallen ally still must not be hit.
    .filter(c => c.side === "ally" || !(Number(c.t.actor.system?.attributes?.hp?.value) <= 0 && Number(c.t.actor.system?.attributes?.hp?.max) > 0));
}

/** The step the picks have reached. */
export function stepNow(a, ids) {
  if (a.must === null) return "mustHit";
  if (a.you === null) return "you";
  if (ids.includes("allies") && a.allies === null) return "allies";
  return "spots";
}

const toggle = (list, id) => (list.includes(id) ? list.filter(x => x !== id) : [...list, id]);

/** One press in the AoE card. kind: must, skip, ok, you, allies, ally, spot. */
export function aoePick(a, kind, value) {
  if (kind === "must") a.mustSel = toggle(a.mustSel, value);
  else if (kind === "skip") a.must = [];
  else if (kind === "ok") {
    if (a.picking === "pick") { a.allies = "pick"; a.avoid = a.allySel; }
    else if (a.picking === "careful") a.safe = a.allySel;
    else a.must = a.mustSel;
    a.picking = null; a.allySel = [];
  } else if (kind === "you") a.you = value;
  else if (kind === "allies") {
    if (value === "pick" || value === "careful") { a.picking = value; a.allySel = value === "careful" ? [...a.safe] : []; }
    else { a.allies = value; a.picking = null; }
  } else if (kind === "ally") a.allySel = toggle(a.allySel, value);
  else if (kind === "spot") a.spot = Number(value);
  if (kind !== "spot") a.spot = null;
}

/** The spots for the picks so far, best first. */
function spotsFor(tokenDoc, spell, a, ids, creatures) {
  const size = canvas.grid.size;
  const key = JSON.stringify([spell.name, a.must, a.you, a.allies, a.avoid, a.safe, tokenDoc._source.x, tokenDoc._source.y, creatures.map(c => [c.id, c.x, c.y])]);
  if (a.cache?.key === key) return a.cache.spots;
  const px = p => ({ x: p.x * size, y: p.y * size });
  const walls = (canvas.walls?.placeables?.length ?? 0) > 0;
  const blocked = walls ? (from, to) => !!CONFIG.Canvas.polygonBackends.move.testCollision(px(from), px(to), { type: "move", mode: "any" }) : null;
  const skipped = !ids.includes("allies"); // you choose who is affected: no ally counts
  const t0 = performance.now();
  const spots = aoeSpots({
    area: spell.area, self: spell.area.self, range: spell.area.range,
    caster: { x: Math.round(tokenDoc._source.x / size), y: Math.round(tokenDoc._source.y / size), width: tokenDoc.width, height: tokenDoc.height },
    speed: remainingFor(tokenDoc, ["walk"]), creatures, mustHit: a.must ?? [], you: a.you ?? "any",
    allies: { mode: skipped ? "max" : a.allies ?? "avoid", avoid: a.avoid, safe: skipped ? creatures.filter(c => c.side === "ally").map(c => c.id) : a.safe },
    blocked, bounds: { width: Math.floor(canvas.dimensions.width / size), height: Math.floor(canvas.dimensions.height / size) }, limit: SPOTS,
    feet: gridFeet,
  });
  log().debug("aoe spots", { spell: spell.name, spots: spots.length, ms: Math.round(performance.now() - t0) });
  a.cache = { key, spots };
  return spots;
}

/** Everything the bar and the map need for the picked area spell, or null when it has no area Flight Plan can place. */
export function aoeInfo(tokenDoc, goal, spell, a, summary) {
  if (!spell?.area?.size || !areaKind(spell.area.type)) return null;
  const ids = stepsFor(goal, "aoe", spell, summary).map(s => s.id);
  const creatures = areaCreatures(tokenDoc);
  const step = stepNow(a, ids);
  let spots = [];
  if (step === "spots") {
    try { spots = spotsFor(tokenDoc, spell, a, ids, creatures); }
    catch (err) { log().error("aoe spots", err, { token: tokenDoc.uuid, spell: spell.name }); }
  }
  const shown = spots[a.spot ?? 0] ?? null;
  return { spell, ids, step, picks: a, spots, shown, creatures: creatures.map(({ id, name, side }) => ({ id, name, side })), allyRows: allyChoices(summary, spell) };
}

/** Draw the area: the counted squares filled, the shape dashed (not a Region: the spell is not cast yet). */
export function drawArea(layer, info, size, line) {
  const spot = info.shown;
  if (!spot) return;
  const g = new PIXI.Graphics();
  g.name = "flight-plan-area";
  g.fpArea = { squares: spot.squares, enemies: spot.enemies, allies: spot.allies, stand: spot.stand };
  const color = 0xd9534f;
  for (const s of spot.squares) { g.beginFill(color, 0.2); g.drawRect(s.x * size + 2, s.y * size + 2, size - 4, size - 4); g.endFill(); }
  const kind = areaKind(info.spell.area.type);
  const r = (info.spell.area.size / FEET) * size;
  const path = [];
  if (kind === "circle") for (let i = 0; i <= 48; i++) path.push({ x: spot.origin.x * size + r * Math.cos((i / 48) * 2 * Math.PI), y: spot.origin.y * size + r * Math.sin((i / 48) * 2 * Math.PI) });
  else if (kind === "rect") { const o = { x: spot.origin.x * size, y: spot.origin.y * size }; path.push(o, { x: o.x + r, y: o.y }, { x: o.x + r, y: o.y + r }, { x: o.x, y: o.y + r }, o); }
  else if (kind === "cone" || kind === "line") {
    const o = { x: spot.origin.x * size, y: spot.origin.y * size };
    const d = (spot.direction * Math.PI) / 180;
    const at = (along, across) => ({ x: o.x + along * Math.cos(d) - across * Math.sin(d), y: o.y + along * Math.sin(d) + across * Math.cos(d) });
    if (kind === "line") { const w = ((info.spell.area.width || FEET) / FEET / 2) * size; path.push(at(0, -w), at(r, -w), at(r, w), at(0, w), at(0, -w)); }
    else { path.push(o); for (let i = -6; i <= 6; i++) { const half = Math.atan(0.5) * (i / 6); path.push(at(r * Math.cos(half), r * Math.sin(half))); } path.push(o); }
  } else {
    const xs = spot.squares.map(s => s.x), ys = spot.squares.map(s => s.y);
    const x0 = Math.min(...xs) * size, y0 = Math.min(...ys) * size, x1 = (Math.max(...xs) + 1) * size, y1 = (Math.max(...ys) + 1) * size;
    path.push({ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }, { x: x0, y: y0 });
  }
  path.slice(1).forEach((b, i) => line(path[i], b, color, 3, 1, true, g));
  layer.addChild(g);
}
