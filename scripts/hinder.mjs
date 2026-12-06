/**
 * The Grapple and Shove steps of a goal on the open planner (05b 18.3, B75): Who, And after, Spots best first. This reads
 * the scene; hinder-core.mjs works out the spots; the planner lights the square and the player clicks it.
 */
import { log } from "./diag.mjs";
import { gridFeet, remainingFor } from "./tokens.mjs";
import { floorAt } from "./pricing.mjs";
import { areaCreatures } from "./aoe.mjs";
import { dragExtra, parseEscapeDC, unarmedDC } from "./hold-core.mjs";
import { dragSpots, feetBetween, grappleTargets, oaNote, shoveSpots } from "./hinder-core.mjs";

const SPOTS = 5;
/** Squares around the token that are read for areas: farther than anyone drags a creature in one turn. */
const AROUND = 15;
const norm = s => String(s ?? "").trim().toLowerCase();
const hasItem = (actor, name) => Array.from(actor?.items ?? []).some(i => norm(i.name) === norm(name));
const sizeOf = t => t.actor?.system?.traits?.size ?? "med";

export const isHinder = goal => goal === "grapple" || goal === "shove";
export const freshHinder = () => ({ after: null, spot: null });

const cellOf = t => ({ x: Math.round(t._source.x / canvas.grid.size), y: Math.round(t._source.y / canvas.grid.size) });
const bodyOf = t => ({ ...cellOf(t), width: t.width, height: t.height, size: sizeOf(t), name: t.name });

/** The areas near a creature that hurt (a cast area is a Region with flags.dnd5e.item, as in goal-scene.mjs). */
function hazardsNear(tokenDoc) {
  const size = canvas.grid.size;
  const at = cellOf(tokenDoc);
  const out = [];
  for (const region of tokenDoc.parent?.regions ?? []) {
    try {
      const uuid = region.flags?.dnd5e?.item;
      const item = uuid ? fromUuidSync(uuid) : null;
      if (!Array.from(item?.system?.activities ?? []).some(a => Array.from(a.damage?.parts ?? []).length)) continue;
      const squares = [];
      for (let x = at.x - AROUND; x <= at.x + AROUND; x++) {
        for (let y = at.y - AROUND; y <= at.y + AROUND; y++) {
          if (region.polygonTree?.testPoint({ x: (x + 0.5) * size, y: (y + 0.5) * size, elevation: tokenDoc._source.elevation ?? 0 })) squares.push({ x, y });
        }
      }
      if (squares.length) out.push({ name: item.name, squares });
    } catch (err) {
      log().warn("hinder: could not read an area", { message: err.message, region: region.id });
    }
  }
  return out;
}

/** What the scene says: the creatures in the combat with their size, and the areas that hurt. */
export function hinderScene(tokenDoc) {
  return { creatures: areaCreatures(tokenDoc).map(c => ({ ...c, size: sizeOf(c.t) })), hazards: hazardsNear(tokenDoc) };
}

/** The enemies this creature can Grapple from where it stands. A stat block's own attack has its own reach. */
export function grappleTargetsFor(tokenDoc, reach = 5, { own = false } = {}) {
  const { creatures } = hinderScene(tokenDoc);
  const you = bodyOf(tokenDoc);
  return own ? creatures.filter(c => c.side === "enemy" && feetBetween(you, c, gridFeet) <= reach) : grappleTargets(you, creatures, reach, gridFeet);
}

/** Feet a creature would fall if put on a square: the floor under it now, less the floor there. */
function ledgeFor(targetDoc) {
  const size = canvas.grid.size;
  const source = targetDoc._source;
  const here = floorAt(targetDoc, source);
  return cell => Math.max(0, here - floorAt(targetDoc, { ...source, x: cell.x * size, y: cell.y * size }));
}

/** What both kinds of spot need from the scene. */
function spotInput(tokenDoc, targetDoc) {
  const size = canvas.grid.size;
  const { creatures, hazards } = hinderScene(tokenDoc);
  const occupied = [];
  for (const t of tokenDoc.parent?.tokens ?? []) {
    if (t.id === tokenDoc.id || t.id === targetDoc.id || t.hidden) continue;
    const c = cellOf(t);
    for (let x = 0; x < Math.max(1, t.width); x++) for (let y = 0; y < Math.max(1, t.height); y++) occupied.push({ x: c.x + x, y: c.y + y });
  }
  const centre = p => ({ x: (p.x + 0.5) * size, y: (p.y + 0.5) * size });
  const walls = (canvas.walls?.placeables?.length ?? 0) > 0;
  return {
    you: bodyOf(tokenDoc), target: bodyOf(targetDoc), speed: remainingFor(tokenDoc, ["walk"]), hazards, ledge: ledgeFor(targetDoc),
    allies: creatures.filter(c => c.side === "ally" && c.id !== targetDoc.id), occupied,
    blocked: walls ? (from, to) => !!CONFIG.Canvas.polygonBackends.move.testCollision(centre(from), centre(to), { type: "move", mode: "any" }) : null,
    bounds: { width: Math.floor(canvas.dimensions.width / size), height: Math.floor(canvas.dimensions.height / size) }, limit: SPOTS, feet: gridFeet
  };
}

const extraFor = (tokenDoc, targetDoc) => dragExtra(sizeOf(tokenDoc), sizeOf(targetDoc), { grapplerFeat: hasItem(tokenDoc.actor, "Grappler") });

export function dragSpotsFor(tokenDoc, targetDoc) {
  return dragSpots({ ...spotInput(tokenDoc, targetDoc), extra: extraFor(tokenDoc, targetDoc) });
}

export function shoveSpotsFor(tokenDoc, targetDoc) {
  return shoveSpots(spotInput(tokenDoc, targetDoc));
}

/** Free squares beside the target that this creature can reach: where to stand to knock it Prone. */
function standSquares(tokenDoc, targetDoc) {
  const input = spotInput(tokenDoc, targetDoc);
  const { you, target, occupied, bounds, speed } = input;
  const out = [];
  for (let x = target.x - 1; x <= target.x + (target.width ?? 1); x++) {
    for (let y = target.y - 1; y <= target.y + (target.height ?? 1); y++) {
      if (x < 0 || y < 0 || x >= bounds.width || y >= bounds.height || occupied.some(c => c.x === x && c.y === y)) continue;
      if (x >= target.x && x < target.x + (target.width ?? 1) && y >= target.y && y < target.y + (target.height ?? 1)) continue;
      if (input.feet(x - you.x, y - you.y) > speed) continue;
      out.push({ x, y });
    }
  }
  return out;
}

/** The save DC of this creature's Unarmed Strike (PHB). */
function unarmedFor(actor) {
  return unarmedDC({
    str: actor?.system?.abilities?.str?.mod, dex: actor?.system?.abilities?.dex?.mod, prof: actor?.system?.attributes?.prof,
    monk: !!actor?.classes?.monk || hasItem(actor, "Martial Arts")
  });
}

function whoRows(tokenDoc, goal, choice) {
  const own = goal === "grapple" && choice !== "unarmed" ? Array.from(tokenDoc.actor?.items ?? []).find(i => i.name === choice) ?? null : null;
  const dc = own ? parseEscapeDC(own.system?.description?.value) : unarmedFor(tokenDoc.actor);
  const line2 = dc ? `${own ? "escape" : "save"} DC ${dc}` : "";
  let list;
  if (goal === "grapple") list = grappleTargetsFor(tokenDoc, Number(own?.system?.range?.reach) || 5, { own: !!own });
  else {
    // Shove: you may walk up to it first.
    const speed = remainingFor(tokenDoc, ["walk"]);
    list = grappleTargetsFor(tokenDoc, speed + 5);
  }
  return list.map(c => ({ id: c.id, name: c.name, line2 }));
}

/** Everything the bar and the map need for a Grapple or Shove with its level 2 picked, or null. */
export function hinderInfo(tokenDoc, goal, choice, who, picks) {
  if (!isHinder(goal) || !choice) return null;
  const target = who ? tokenDoc.parent?.tokens.get(who) ?? null : null;
  const info = { goal, choice, who: target?.id ?? null, whoName: target?.name ?? null, after: picks.after, spot: picks.spot, rows: [], afterRows: [], spots: [], stands: [], note: null, step: "who" };
  if (!target) { info.rows = whoRows(tokenDoc, goal, choice); return info; }
  if (goal === "grapple") {
    info.afterRows = [
      { id: "drag", label: "Drag it", line2: extraFor(tokenDoc, target) ? "Each foot costs 1 extra" : "No extra movement" },
      { id: "keep", label: "Keep attacking" },
      { id: "letgo", label: "Let go" }
    ];
    if (!picks.after) { info.step = "after"; return info; }
    if (picks.after !== "drag") { info.step = "path"; return info; }
    info.spots = dragSpotsFor(tokenDoc, target);
  } else if (choice === "push") info.spots = shoveSpotsFor(tokenDoc, target);
  else info.stands = standSquares(tokenDoc, target);
  info.step = goal === "shove" && choice !== "push" ? "path" : "spots";
  const shown = picks.spot === null ? null : info.spots[picks.spot] ?? null;
  info.shown = shown;
  if (goal === "shove") {
    const path = [bodyOf(target), ...(shown ? [shown.to] : [])];
    info.note = oaNote({ you: shown?.stand ? { ...bodyOf(tokenDoc), ...shown.stand } : bodyOf(tokenDoc), path, ledge: ledgeFor(target), feet: gridFeet });
  }
  return info;
}

/** The corner points of a spot's route: where it turns. The planner puts them in so the path walked is that route. */
export function turns(path = []) {
  return path.slice(1, -1).filter((p, i) => p.x - path[i].x !== path[i + 2].x - p.x || p.y - path[i].y !== path[i + 2].y - p.y);
}

/** The squares to light: the picked spot's stand square with its route, or every square beside a creature to knock Prone. */
export function hinderLit(info) {
  const size = canvas.grid.size;
  const px = p => ({ x: p.x * size, y: p.y * size });
  if (info.stands.length) return info.stands.map(s => ({ ...px(s), shade: "lit", why: "stand here" }));
  if (!info.shown) return null;
  const route = turns(info.shown.path).map(px);
  return [{ ...px(info.shown.stand), shade: "lit", why: "stand here", ...(route.length ? { route } : {}) }];
}

/** What the drag token flag should say after Apply: a request, or null to leave it alone. */
export function dragChange(goal, who, picks, info) {
  if (goal !== "grapple" || !who) return null;
  if (picks.after === "letgo") return { targetId: who, on: false };
  if (picks.after !== "drag") return null;
  const side = info?.shown?.side;
  return { targetId: who, on: true, ...(side ? { side: { dx: side.dx, dy: side.dy } } : {}) };
}
