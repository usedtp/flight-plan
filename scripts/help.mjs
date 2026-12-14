/**
 * The Help, Protect an ally and Summon steps of a goal on the open planner (05b 18.4, B93): this reads the scene;
 * help-core.mjs works out the spots; the planner lights the square and the player clicks it.
 */
import { gridFeet, remainingFor, tokenDistance } from "./tokens.mjs";
import { areaCreatures } from "./aoe.mjs";
import { canFlank, flankingOn } from "./flank.mjs";
import { spaceVerdict } from "./familiar-sight.mjs";
import { FAMILIAR_LINE } from "./familiar-sight-core.mjs";
import { guardSpots, helpAllies, helpSpots, summonSpots } from "./help-core.mjs";

const SUMMON_RANGE = 30;
export const isAssist = goal => goal === "help" || goal === "protect" || goal === "summon";
export const freshAssist = () => ({ enemy: null, spot: null });

const cellOf = t => ({ x: Math.round(t._source.x / canvas.grid.size), y: Math.round(t._source.y / canvas.grid.size) });
const bodyOf = t => ({ ...cellOf(t), width: t.width, height: t.height, name: t.name });
const features = actor => Array.from(actor?.items ?? []).filter(i => i.type === "feat").map(i => i.name);

/** Walls, occupied squares and the map's edge, as the spot searches need them. */
function sceneFor(tokenDoc) {
  const size = canvas.grid.size;
  const creatures = areaCreatures(tokenDoc);
  const occupied = Array.from(tokenDoc.parent?.tokens ?? []).filter(t => t.id !== tokenDoc.id && !t.hidden).map(bodyOf);
  const mid = p => ({ x: (p.x + 0.5) * size, y: (p.y + 0.5) * size });
  const walls = (canvas.walls?.placeables?.length ?? 0) > 0;
  return {
    creatures, occupied, enemies: creatures.filter(c => c.side === "enemy"), allies: creatures.filter(c => c.side === "ally"),
    blocked: walls ? (from, to) => !!CONFIG.Canvas.polygonBackends.move.testCollision(mid(from), mid(to), { type: "move", mode: "any" }) : null,
    bounds: { width: Math.floor(canvas.dimensions.width / size), height: Math.floor(canvas.dimensions.height / size) }
  };
}

/**
 * Everything the bar and the map need for these goals, or null.
 * @param {{ally: string|null, card: string|null}} pick  the planner's picks; Protect's ally is the level 2 choice
 */
export function assistInfo(tokenDoc, goal, choice, pick, picks, summary) {
  if (!isAssist(goal) || !choice || choice === "sharedDistraction" || (goal === "summon" && !pick.card)) return null;
  const s = sceneFor(tokenDoc);
  const you = bodyOf(tokenDoc);
  const speed = remainingFor(tokenDoc, ["walk"]);
  const base = { you, occupied: s.occupied, blocked: s.blocked, bounds: s.bounds, feet: gridFeet };
  const info = { goal, choice, step: "spots", rows: [], spots: [], spot: picks.spot, done: [], title: "Spots, best first" };
  if (goal === "summon") {
    const spell = summary.spells.find(x => x.name === pick.card);
    info.title = "Where it appears";
    const found = summonSpots({ ...base, kind: choice, enemies: s.enemies, range: spell?.range || SUMMON_RANGE, limit: 40 });
    // 05d 20.3 (B72): "an unoccupied space you can see": your own sight, or your familiar's with the house rule.
    const size = canvas.grid.size;
    info.spots = found.map(sp => {
      const space = { x: sp.stand.x * size, y: sp.stand.y * size, elevation: tokenDoc._source.elevation ?? 0 };
      const v = spaceVerdict(tokenDoc, space, { spell: spell?.name ?? "", spellAction: spell?.action ?? "" });
      return v.ok ? (v.via === "familiar" ? { ...sp, line2: `${sp.line2} · ${FAMILIAR_LINE}`, via: "familiar" } : sp) : null;
    }).filter(Boolean).slice(0, 5);
  } else {
    const allyId = goal === "protect" ? choice : pick.ally;
    const ally = s.allies.find(c => c.id === allyId) ?? null;
    if (!ally) {
      if (goal === "protect") return null;
      info.step = "ally"; info.title = "Which ally";
      info.rows = helpAllies(s.allies.map(c => ({ id: c.id, name: c.name, features: features(c.t.actor), feet: tokenDistance(tokenDoc, c.t) })))
        .map(a => ({ id: a.id, name: a.name, line2: [a.features.includes("Sneak Attack") ? "Sneak Attack" : "", `${a.feet} ft`].filter(Boolean).join(" · ") }));
      return info;
    }
    const flankers = flankingOn() ? s.allies.filter(c => canFlank(c.t)) : [];
    if (goal === "protect") {
      const guard = features(tokenDoc.actor).some(n => /^(fighting style: )?(protection|interception)$/i.test(n));
      info.spots = guardSpots({ ...base, ally, enemies: s.enemies, protection: guard, speed, flankers });
    } else {
      info.done.push(`Which ally: ${ally.name}`);
      const others = s.occupied.filter(c => c.name !== ally.name);
      if (choice === "check") info.spots = helpSpots({ ...base, occupied: others, enemy: ally, enemies: s.enemies, speed });
      else {
        const enemy = s.enemies.find(c => c.id === picks.enemy) ?? null;
        if (!enemy) {
          const reach = (Number(ally.t.actor.system?.attributes?.movement?.speeds?.walk ?? ally.t.actor.system?.attributes?.movement?.walk) || 30) + 5;
          info.step = "enemy"; info.title = "Which enemy";
          info.rows = s.enemies.filter(c => tokenDistance(ally.t, c.t) <= reach).map(c => ({ id: c.id, name: c.name, line2: `${tokenDistance(ally.t, c.t)} ft from ${ally.name}` }));
          return info;
        }
        info.done.push(`Which enemy: ${enemy.name}`);
        if (choice === "distract") { info.step = "rest"; return info; }
        info.spots = helpSpots({ ...base, occupied: s.occupied, enemy, ally, enemies: s.enemies, speed, flankers });
      }
    }
  }
  info.shown = picks.spot === null ? null : info.spots[picks.spot] ?? null;
  return info;
}

/** The square to light for the picked spot. */
export function assistLit(info) {
  const size = canvas.grid.size;
  if (!info?.shown) return null;
  return [{ x: info.shown.stand.x * size, y: info.shown.stand.y * size, shade: "lit", why: info.goal === "summon" ? "it appears here" : "stand here" }];
}
