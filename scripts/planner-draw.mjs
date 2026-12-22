/** Drawing the planned path on the canvas: lines, marks, labels, lit squares, reach rings and the reach menu. */
import { log } from "./diag.mjs";
import { legStart } from "./plan.mjs";
import { watchersAt } from "./hide.mjs";
import { pathOAs } from "./avoid.mjs";
import { drawArea } from "./aoe.mjs";
import { hinderLit } from "./hinder.mjs";
import { assistLit } from "./help.mjs";
import { awayLit } from "./away.mjs";
import { exploreLit } from "./explore.mjs";
import { menuLayout, reachRings, thoughtReach } from "./reach.mjs";
import { AMBER, LIT, lockedPoints, OK, OVER, session } from "./planner-state.mjs";
import { measureLeg, startingAt } from "./planner-measure.mjs";
import { aimOf, areaShown, litForGuess } from "./unseen.mjs";
import { aidNow, areaNow, exploreNow, heldNow, outNow, relight } from "./planner-view.mjs";

let gfx = null;
let labels = null;
let reachLayer = null; // the reach rings (05a 17j), its own drawing "flight-plan-reach"

/** Draw the lit squares under the path. */
function drawLit(size) {
  gfx.fpFlanks = []; // squares with the Flanking mark (05b 18.8)
  if (!session.lit?.length) return;
  const fill = { green: OK, amber: AMBER, lit: LIT };
  for (const sq of session.lit) {
    gfx.lineStyle({ width: 2, color: fill[sq.shade] ?? LIT, alpha: 0.8 });
    gfx.beginFill(fill[sq.shade] ?? LIT, 0.22);
    gfx.drawRect(sq.x + 3, sq.y + 3, size - 6, size - 6);
    gfx.endFill();
    if (!sq.flank) continue;
    gfx.lineStyle({ width: 3, color: 0xffffff, alpha: 0.9 }); // the double outline
    gfx.drawRect(sq.x + 9, sq.y + 9, size - 18, size - 18);
    gfx.fpFlanks.push({ x: sq.x, y: sq.y });
  }
  gfx.lineStyle(0);
}

/** The reach rings: a dashed red outline round the squares in each seen enemy's reach, labelled with it. */
function drawReach(size) {
  if (!reachLayer || reachLayer.destroyed) { reachLayer = new PIXI.Container(); reachLayer.name = "flight-plan-reach"; (canvas.interface ?? canvas.stage).addChild(reachLayer); }
  reachLayer.removeChildren().forEach(c => c.destroy());
  reachLayer.fpLabels = [];
  let rings = [];
  try { rings = reachRings(session.tokenDoc); } catch (err) { log().warn("planner: could not work out the reach rings", { message: err.message }); }
  const g = new PIXI.Graphics();
  reachLayer.addChild(g);
  const style = new PIXI.TextStyle({ fontSize: Math.max(12, size / 5), fill: 0xff9a9a, stroke: 0x000000, strokeThickness: 4, fontWeight: "bold", align: "center" });
  for (const ring of rings) {
    const key = (x, y) => `${Math.round(x / size)},${Math.round(y / size)}`;
    const inside = new Set(ring.squares.map(q => key(q.x, q.y)));
    for (let dx = 0; dx < ring.width; dx++) for (let dy = 0; dy < ring.height; dy++) inside.add(key(ring.at.x + dx * size, ring.at.y + dy * size));
    // The outline is the edges of the ring's squares that face a square outside it.
    for (const q of ring.squares) {
      const edges = [[0, -1, q.x, q.y, q.x + size, q.y], [1, 0, q.x + size, q.y, q.x + size, q.y + size], [0, 1, q.x, q.y + size, q.x + size, q.y + size], [-1, 0, q.x, q.y, q.x, q.y + size]];
      for (const [nx, ny, ax, ay, bx, by] of edges) {
        if (inside.has(key(q.x + nx * size, q.y + ny * size))) continue;
        drawSegment({ x: ax, y: ay }, { x: bx, y: by }, OVER, 3, 0.9, true, g);
      }
    }
    const text = `${ring.name} ${ring.feet} ft`;
    const label = new PIXI.Text(text, style.clone());
    label.anchor.set(0.5, 1); label.position.set(ring.at.x + (ring.width * size) / 2, ring.at.y - 4);
    reachLayer.addChild(label);
    reachLayer.fpLabels.push(text);
  }
}

/** The open menu: the enemy's name and one button per reach, the one now thought marked. */
function drawReachMenu(size, note) {
  const m = session.reachMenu;
  if (!m) return;
  const now = thoughtReach(session.tokenDoc, m.hostile, { gm: false });
  const box = menuLayout(m.hostile, size);
  note(`${m.hostile.name} reach you think`, { x: box.title.x + (size * 1.2) / 2, y: box.title.y + 8 }, 0xffffff, 0.5);
  for (const i of box.items) {
    const marked = i.feet === now;
    gfx.lineStyle({ width: 2, color: 0xffffff, alpha: 1 });
    gfx.beginFill(marked ? OK : 0x222222, 0.9);
    gfx.drawRect(i.x, i.y, i.w, i.h);
    gfx.endFill();
    note(`${i.feet} ft`, { x: i.x + i.w / 2, y: i.y + i.h / 2 }, 0xffffff, 0.5);
  }
  gfx.lineStyle(0);
}

function drawSegment(a, b, color, width, alpha, dashed, g = gfx) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const parts = dashed && length ? Math.max(1, Math.round(length / 16)) : 1;
  for (let k = 0; k < parts; k++) {
    const p = f => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
    const from = p(k / parts), to = p((k + (dashed ? 0.55 : 1)) / parts);
    g.lineStyle({ width: width + 3, color: 0x000000, alpha: 0.45 });
    g.moveTo(from.x, from.y); g.lineTo(to.x, to.y);
    g.lineStyle({ width, color, alpha });
    g.moveTo(from.x, from.y); g.lineTo(to.x, to.y);
  }
}

/** The end square: a dashed outline of the token's whole space. Its own drawing, so it is gone with the next redraw. */
function drawEndSquare(w, h, point, color, name = "flight-plan-end") {
  const g = new PIXI.Graphics();
  g.name = name;
  g.fpColor = color;
  const { x, y } = point;
  const corners = [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
  corners.forEach((a, i) => drawSegment(a, corners[(i + 1) % 4], color, 4, 1, true, g));
  labels.addChild(g);
}

/** The square being attacked: a dashed red outline. */
function drawGuess(guess, size) {
  const [col, row] = guess.split(",").map(Number);
  drawEndSquare(size, size, { x: col * size, y: row * size }, OVER, "flight-plan-guess");
}

/** Planning ended: remove the path, labels and reach rings. */
export function clearDrawings() {
  gfx?.clear(); labels?.removeChildren().forEach(c => c.destroy());
  if (reachLayer && !reachLayer.destroyed) { reachLayer.removeChildren().forEach(c => c.destroy()); reachLayer.fpLabels = []; }
}

/** The reach ring labels this copy drew ("Test Goblin 10 ft"). A dry run's other loaded copy has its own drawing of the same name. */
export const reachLabels = () => (reachLayer && !reachLayer.destroyed ? [...(reachLayer.fpLabels ?? [])] : []);

export function redraw() {
  if (!session || !canvas?.ready) return;
  if (!gfx || gfx.destroyed) { gfx = new PIXI.Graphics(); gfx.name = "flight-plan-planner"; (canvas.interface ?? canvas.stage).addChild(gfx); }
  if (!labels || labels.destroyed) { labels = new PIXI.Container(); (canvas.interface ?? canvas.stage).addChild(labels); }
  gfx.clear(); labels.removeChildren().forEach(c => c.destroy());
  gfx.fpDots = []; // where locked waypoints are drawn (the end square is its own drawing)
  const t = session.tokenDoc;
  const size = canvas.grid.size;
  const center = w => ({ x: w.x + ((w.width ?? t.width) * size) / 2, y: w.y + ((w.height ?? t.height) * size) / 2 });
  const style = new PIXI.TextStyle({ fontSize: Math.max(14, size / 4), fill: 0xffffff, stroke: 0x000000, strokeThickness: 4, fontWeight: "bold", align: "center" });
  const note = (text, at, color, anchorY) => {
    const s = style.clone(); s.fill = color;
    const txt = new PIXI.Text(text, s);
    txt.anchor.set(0.5, anchorY); txt.position.set(at.x, at.y);
    labels.addChild(txt);
  };

  // The range of the teleport being placed.
  if (session.teleport && canvas.grid.distance) {
    const c = center(lockedPoints(session.legs[session.current]).at(-1) ?? legStart(t, session.legs, session.current));
    gfx.lineStyle({ width: 3, color: AMBER, alpha: 0.8 });
    gfx.drawCircle(c.x, c.y, (session.teleport.range / canvas.grid.distance) * size + size / 2);
  }
  try { relight(t); } catch (err) { session.lit = null; log().warn("planner: could not light squares", { message: err.message }); }
  try { session.area = areaNow(t); } catch (err) { session.area = null; log().warn("planner: could not work out the area", { message: err.message }); }
  if (session.area) {
    // A picked spot lights the square to stand on; the player clicks it.
    const spot = session.aoe.spot === null ? null : session.area.shown;
    session.lit = spot ? [{ x: spot.stand.x * size, y: spot.stand.y * size, shade: "lit", why: "stand here" }] : null;
    session.litKey = "";
  }
  try { session.held = heldNow(t); } catch (err) { session.held = null; log().warn("planner: could not work out Grapple or Shove", { message: err.message }); }
  if (session.held) {
    // The picked spot lights the square to stand on, with the route to it.
    session.lit = hinderLit(session.held);
    session.litKey = "";
  }
  try { session.aid = aidNow(t); } catch (err) { session.aid = null; log().warn("planner: could not work out Help, Protect or Summon", { message: err.message }); }
  if (session.aid) {
    session.lit = assistLit(session.aid);
    session.litKey = "";
  }
  try { session.out = outNow(t); } catch (err) { session.out = null; log().warn("planner: could not work out the way out", { message: err.message }); }
  if (session.out?.shown) {
    session.lit = awayLit(session.out);
    session.litKey = "";
  }
  try { session.found = exploreNow(t); } catch (err) { session.found = null; log().warn("planner: could not work out the search or the item", { message: err.message }); }
  if (session.found?.shown) {
    session.lit = exploreLit(session.found);
    session.litKey = "";
  }
  // 05f 30.12: a creature you can't see: the squares to pick from, and the pick drawn dashed.
  const aim = session.unseen ? aimOf(t, session) : null;
  if (aim?.kind === "square") {
    session.lit = litForGuess(t, aim, session.legs.at(-1)?.waypoints.at(-1) ?? t._source);
    session.litKey = "";
  }
  drawLit(size);
  drawReach(size);
  if (aim?.kind === "square") drawGuess(session.unseen.guess, size);
  if (aim?.kind === "area") drawArea(labels, areaShown(aim.item, t, session.unseen.guess), size, drawSegment);
  if (session.area) drawArea(labels, session.area, size, drawSegment);
  session.preview = [];
  session.legs.forEach((leg, li) => {
    if (!leg.waypoints.length) { session.preview.push({ cost: 0, over: false, blocked: false }); return; }
    let m;
    try { m = measureLeg(t, session.legs, li); } catch (err) { log().warn("planner: could not measure a leg", { message: err.message }); return; }
    const pts = m.steps.map(center);
    const width = li === session.current ? 4 : 3;
    const colorAt = i => (i > m.end || (m.occupied && i === m.steps.length - 1) ? OVER : m.amber.length ? AMBER : OK);
    for (let i = 1; i < pts.length; i++) drawSegment(pts[i - 1], pts[i], colorAt(i), width, li === session.current ? 1 : 0.6, ["crawl", "blink"].includes(m.steps[i].action));
    // At each clicked point: running cost of this leg, then what this part costs.
    const open = leg.waypoints.at(-1)?.open ? leg.waypoints.at(-1) : null;
    for (const mark of m.marks) {
      const s = m.steps[mark.step];
      // Hidden: say where an enemy could see the creature.
      const watchers = watchersAt(t, s).map(w => w.name);
      const base = colorAt(mark.step);
      const color = watchers.length && base === OK ? AMBER : base;
      if (open && mark === m.marks.at(-1)) drawEndSquare((open.width ?? t.width) * size, (open.height ?? t.height) * size, open, color);
      else {
        gfx.beginFill(color, 1); gfx.drawCircle(pts[mark.step].x, pts[mark.step].y, 7); gfx.endFill();
        gfx.fpDots.push({ x: pts[mark.step].x, y: pts[mark.step].y });
      }
      const height = s.elevation ? ` · ${s.elevation} ft up` : "";
      const seen = watchers.length ? `\nin sight of ${watchers.join(", ")}` : "";
      note(`${Math.round(mark.cost)} ft${height}\n${mark.text}${mark.prone ? " · Prone" : ""}${seen}`, pts[mark.step], watchers.length ? AMBER : 0xffffff, 1.2);
    }
    // 17g.2: where the path leaves a reach, marked on the map.
    let oa = { list: [], why: null };
    try { oa = pathOAs(li === 0 ? t : startingAt(t, legStart(t, session.legs, li), session.legs, li), m.steps, m.end, { avoid: session.avoid }); }
    catch (err) { log().warn("planner: could not check Opportunity Attacks", { message: err.message }); }
    for (const o of oa.list) {
      const at = pts[o.index];
      gfx.lineStyle({ width: 3, color: OVER, alpha: 1 }); gfx.drawCircle(at.x, at.y, Math.max(12, size / 5));
      note(`Opportunity Attack: ${o.names.join(", ")}`, at, OVER, -0.6);
    }
    const end = pts.at(-1);
    const warnings = [
      m.wallAsk ? "Wall: ask GM" : m.barrier ? m.barrier.name : m.wall || m.walls?.stop ? "Wall" : null,
      m.occupied ? "Occupied" : null,
      m.falls ? `Falls ${m.falls} ft` : null,
      m.walls?.fall && m.steps.length > m.walls.fall.step ? `Drop ${m.walls.fall.feet} ft: falls` : null,
      m.why && m.why !== "movement" ? m.why : null,
      ...m.amber
    ].filter(Boolean);
    if (warnings.length) note(warnings.join("\n"), end, m.wall || m.walls?.stop || m.occupied || m.falls || (m.why && m.why !== "movement") ? OVER : AMBER, -0.4);
    session.preview.push({
      cost: m.cost, over: li === 0 && m.end < m.steps.length - 1, blocked: m.wall, wallAsk: m.wallAsk, remaining: li === 0 ? m.left[m.end] : null,
      falls: m.falls, occupied: m.occupied?.name ?? null, why: m.why, amber: m.amber, marks: m.marks.map(x => x.text),
      oa: oa.list, oaWhy: oa.why
    });
  });
  drawReachMenu(size, note);
}

/** Redraw when the token or movement left changes. */
export function refreshPlanner() {
  if (session) redraw();
}
