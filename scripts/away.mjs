/**
 * The Get away, Stay safe and Get somewhere steps of a goal on the open planner (05b 18.5, B76): this reads the scene;
 * away-core.mjs works out the spots; the planner lights the square and the player clicks it.
 */
import { remainingFor, speedFor, reachOf } from "./tokens.mjs";
import { hinderScene } from "./hinder.mjs";
import { canSee } from "./sight.mjs";
import { mountCost } from "./mounts-core.mjs";
import { coverLevel, coverSpots, hazardSquares, hideSpots, retreatSpots } from "./away-core.mjs";
import { stepsFor } from "./goal-tree.mjs";

const SPOT_GOALS = ["retreat", "sneakAway", "hazard", "cover", "hide"];
const ACT_GOALS = ["escape", "prone", "standUp", "mount", "dismount"];
export const isAway = goal => SPOT_GOALS.includes(goal) || ACT_GOALS.includes(goal);
export const freshAway = () => ({ spot: null });

const cellOf = t => ({ x: Math.round(t._source.x / canvas.grid.size), y: Math.round(t._source.y / canvas.grid.size) });
const bodyOf = t => ({ ...cellOf(t), width: t.width, height: t.height, name: t.name });

/** Walls, creatures and sight, as the spot searches need them. */
function sceneFor(tokenDoc) {
  const size = canvas.grid.size;
  const { creatures, hazards } = hinderScene(tokenDoc);
  const gm = !!game.user?.isGM;
  // Players only reason about the enemies they can see.
  const enemies = creatures.filter(c => c.side === "enemy" && (gm || c.t.object?.isVisible !== false));
  const occupied = Array.from(tokenDoc.parent?.tokens ?? []).filter(t => t.id !== tokenDoc.id && !t.hidden).map(bodyOf);
  const mid = p => ({ x: (p.x + 0.5) * size, y: (p.y + 0.5) * size });
  const walls = (canvas.walls?.placeables?.length ?? 0) > 0;
  const at = p => ({ x: p.x * size, y: p.y * size, elevation: tokenDoc._source.elevation ?? 0 });
  const sees = (e, s) => canSee(e.t, tokenDoc, { to: at(s), unhidden: true }) !== false;
  const lineBlocked = (from, to) => walls && !!CONFIG.Canvas.polygonBackends.sight.testCollision(
    { x: from.x * size, y: from.y * size }, { x: to.x * size, y: to.y * size }, { type: "sight", mode: "any" });
  return {
    hazards, occupied, sees,
    enemies: enemies.map(c => ({ ...c, reach: gm ? reachOf(c.t.actor) : 5 })),
    cover: (e, s) => (sees(e, s) ? coverLevel(e, s, lineBlocked) : 3),
    blocked: walls ? (from, to) => !!CONFIG.Canvas.polygonBackends.move.testCollision(mid(from), mid(to), { type: "move", mode: "any" }) : null,
    bounds: { width: Math.floor(canvas.dimensions.width / size), height: Math.floor(canvas.dimensions.height / size) }
  };
}

/** The buttons of the goals that need no square. */
function actionsFor(tokenDoc, goal, choice, summary) {
  if (goal === "escape") {
    const hold = (summary.holds ?? []).find(h => h.skill === choice);
    if (!hold) return [];
    const name = { ath: "Athletics", acr: "Acrobatics", slt: "Sleight of Hand" }[hold.skill] ?? hold.skill;
    return [{ id: "escape", label: `Roll ${name}`, line2: `Uses your action, ${hold.dc ? `escape DC ${hold.dc}` : "escape DC set by the GM"}`, effect: hold.effectId, skill: hold.skill }];
  }
  if (goal === "prone") return [{ id: "drop", label: "Drop prone", line2: "Free" }];
  if (goal === "standUp") return [{ id: "standUp", label: "Stand up", line2: stepsFor("standUp", null, null, summary)[0].label }];
  const cost = `Costs ${mountCost(speedFor(tokenDoc.actor, ["walk"]))} ft`;
  return goal === "mount" ? [{ id: "mount", label: "Mount now", line2: cost }] : [{ id: "dismount", label: "Dismount now", line2: cost }];
}

/**
 * Everything the bar and the map need for these goals, or null.
 * @param {{spot: number|null}} picks
 */
export function awayInfo(tokenDoc, goal, choice, picks, summary) {
  if (!isAway(goal)) return null;
  const info = { goal, choice, spots: [], spot: picks.spot, actions: [], title: "Spots, best first", note: null, shown: null };
  if (ACT_GOALS.includes(goal)) {
    info.actions = actionsFor(tokenDoc, goal, choice, summary);
    return info.actions.length ? info : null;
  }
  if (!choice) return null;
  const s = sceneFor(tokenDoc);
  const dash = choice === "dash" || choice === "disengageDash";
  const speed = remainingFor(tokenDoc, ["walk"]) + (dash ? speedFor(tokenDoc.actor, ["walk"]) : 0);
  const base = { you: bodyOf(tokenDoc), speed, occupied: s.occupied, blocked: s.blocked, bounds: s.bounds, enemies: s.enemies };
  if (goal === "retreat") info.spots = retreatSpots({ ...base, sees: s.sees });
  if (goal === "hide" || goal === "sneakAway") info.spots = hideSpots({ ...base, sees: s.sees });
  if (goal === "hazard") info.spots = hazardSquares({ ...base, hazards: s.hazards });
  if (goal === "cover") info.spots = coverSpots({ ...base, cover: s.cover });
  if (dash) info.note = "Take the Dash (bar or sheet).";
  if (goal === "cover" && choice === "prone") info.note = "Click the square, then Drop prone here.";
  if (goal === "hide" || goal === "sneakAway") info.actions = [{ id: "hide", label: "Ask to Hide", line2: "DC 15 Dexterity (Stealth), once you are there" }];
  info.shown = picks.spot === null ? null : info.spots[picks.spot] ?? null;
  return info;
}

/** The square to light for the picked spot. */
export function awayLit(info) {
  const size = canvas.grid.size;
  if (!info?.shown) return null;
  return [{ x: info.shown.stand.x * size, y: info.shown.stand.y * size, shade: "lit", why: "go here" }];
}
