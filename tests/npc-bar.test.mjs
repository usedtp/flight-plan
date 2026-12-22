// B67 30F: the GM's NPC style and suggestion on the bar (05f 30.15, 30.16): reading the fight, the marks and the style menu.
// The rules themselves are tests/npc.test.mjs. Run: node --test --test-reporter=spec tests/npc-bar.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld, GRID, MODULE } from "./support/world.mjs";

const env = flightWorld();
const N = await import("../scripts/npc.mjs");
const C = await import("../scripts/coach.mjs");
const { summaryFor } = await import("../scripts/goal-scene.mjs");
// Monsters: dnd5e's own 2024 compendium data from the test kit (SRD 5.2). Characters: the fixture (not in the compendiums).
const PCS = JSON.parse(readFileSync(new URL("./fixtures/npc-2024.json", import.meta.url), "utf8"));
const MONSTERS = { wolf: "Wolf", hound: "Hell Hound", captain: "Bandit Captain", commander: "Hobgoblin Captain", zombie: "Zombie", mummy: "Mummy", dragon: "Adult Red Dragon", kobold: "Kobold Warrior", cloaker: "Cloaker", sahuagin: "Sahuagin Warrior" };
const FIX = new Proxy({}, { get: (_o, key) => (MONSTERS[key] ? dnd5e2024("monsters", MONSTERS[key]) : structuredClone(PCS[key])) });
C.registerCoachSettings(() => {});

let scene, combat;
/** A fresh fight: each entry [key in the fixture, token id, col, row, { disposition, name }]. The first one's turn. */
function fight(entries) {
  for (const s of Array.from(globalThis.game.scenes ?? [])) s.delete?.();
  scene = env.gridScene();
  combat = env.combatOn(scene);
  const made = entries.map(([key, id, col, row, o = {}]) => {
    const data = typeof key === "string" ? FIX[key] : structuredClone(key);
    const npc = data.type === "npc";
    // Each token has its own actor, as an unlinked token does in Foundry (the source _id would make them one).
    const t = env.mover(scene, { id, x: col * GRID, y: row * GRID, disposition: npc ? -1 : 1, owner: !npc, name: o.name ?? data.name, actor: { ...data, _id: `a-${id}` }, ...o });
    for (const it of t.actor.items) env.liveActivities(it); // as a live item holds them
    combat.join(t);
    return t;
  });
  combat.turnOf(made[0]);
  env.setSetting("npcStyles", {});
  env.setSetting("npcSuggest", true);
  globalThis.game.user = globalThis.game.users.get("gm");
  return made;
}
const view = t => { const s = summaryFor(t); return N.npcView(t, s, C.coachView(t, s).tree); };

test("30.15 settings: npcStyles is a world object, npcSuggest is on by default and shows in the settings", () => {
  const def = key => env.settingDefs.get(`${MODULE}.${key}`) ?? env.settingDefs.get(key);
  assert.equal(def("npcStyles").type, Object);
  assert.deepEqual(def("npcStyles").default, {});
  assert.equal(def("npcStyles").scope, "world");
  assert.equal(def("npcStyles").config, false, "set from the bar, not the settings window");
  assert.equal(def("npcSuggest").default, true);
  assert.equal(def("npcSuggest").scope, "world");
  assert.equal(def("npcSuggest").config, true);
});

test("30.16 on the wolf's turn the GM bar suggests Attack with its Pack style line", () => {
  const [wolf] = fight([["wolf", "wolf", 5, 2], ["wolf", "wolf2", 3, 2, { name: "Wolf 2" }], ["fighter", "ft", 2, 2]]);
  const v = view(wolf);
  assert.equal(v.style, "pack");
  assert.equal(v.goal, "attack");
  assert.equal(v.line, "Pack style: Int 3, Wis 12; Shock attacker: strikes hard and fast, often from hiding; Pack Tactics: goes for an enemy an ally is next to (Advantage); wants food and its territory; backs off if outmatched");
  assert.equal(v.kind, "Compendium.dnd5e.actors24.Actor.mmWolf0000000000", "the compendium source is the kind");
  assert.equal(v.name, "Wolf");
});

test("30.16 the suggestion is only for the GM, an NPC, its turn, and with the setting on", () => {
  const [wolf, wolf2, ft] = fight([["wolf", "wolf", 5, 2], ["wolf", "wolf2", 3, 2], ["fighter", "ft", 2, 2]]);
  assert.ok(N.suggestsFor(wolf));
  assert.equal(N.suggestsFor(wolf2), false, "not its turn");
  combat.turnOf(ft);
  assert.equal(N.suggestsFor(ft), false, "a character never gets one");
  combat.turnOf(wolf);
  env.setSetting("npcSuggest", false);
  assert.equal(N.suggestsFor(wolf), false, "turned off");
  assert.equal(view(wolf), null);
  env.setSetting("npcSuggest", true);
  globalThis.game.user = globalThis.game.users.get("p1");
  assert.equal(N.suggestsFor(wolf), false, "a player never sees it");
  assert.equal(N.npcAim(wolf, "attack"), null, "nor its target");
  globalThis.game.user = globalThis.game.users.get("gm");
});

test("30.16 a Legendary row opens the NPC's bar with its suggestion, until the turn changes", () => {
  const [wolf, wolf2, ft] = fight([["wolf", "wolf", 5, 2], ["wolf", "wolf2", 3, 2], ["fighter", "ft", 2, 2]]);
  combat.turnOf(ft);
  assert.equal(N.suggestsFor(wolf2), false);
  N.legendaryOpened(wolf2.id);
  assert.ok(N.suggestsFor(wolf2), "opened from its Legendary row");
  assert.equal(N.suggestsFor(wolf), false, "only that creature");
  combat.round += 1;
  assert.equal(N.suggestsFor(wolf2), false, "the next turn ends it");
  void wolf;
});

test("30.16 target: the wolf goes for the fighter next to Wolf 2, with the Pack Tactics reason; only on Attack", () => {
  const [wolf] = fight([["wolf", "wolf", 5, 2], ["wolf", "wolf2", 3, 2, { name: "Wolf 2" }], ["fighter", "ft", 2, 2], ["wizard", "wiz", 6, 2]]);
  assert.deepEqual(N.npcAim(wolf, "attack"), { tokenId: "ft", reason: "Pack Tactics: Wolf 2 is next to it (Advantage)" });
  assert.equal(N.npcAim(wolf, "retreat"), null, "no target mark on a goal without enemy targets");
});

test("30.16 target: an enemy out of reach after a full move, or down, is never suggested", () => {
  const [captain, wiz] = fight([["captain", "cap", 0, 0], ["wizard", "wiz", 15, 0]]);
  assert.equal(N.npcAim(captain, "attack"), null, "75 ft away: out of 30 ft Speed plus 5 ft reach");
  wiz.x = 7 * GRID;
  assert.deepEqual(N.npcAim(captain, "attack"), { tokenId: "wiz", reason: "alone" }, "35 ft: in reach after its move");
  wiz.actor.system.attributes.hp.value = 0;
  assert.equal(N.npcAim(captain, "attack"), null, "down");
});

test("30.16 enemy facts: distance, Bloodied, alone, concentrating, AC and the NPC's allies next to it", () => {
  const [wolf, , ft, wiz] = fight([["wolf", "wolf", 5, 2], ["wolf", "wolf2", 3, 2, { name: "Wolf 2" }], ["fighter", "ft", 2, 2], ["wizard", "wiz", 2, 3]]);
  wiz.actor.concentration = { effects: new Set([{ name: "Concentrating: Web" }]) };
  ft.actor.system.attributes.hp.value = 15;
  const ctx = { combat, feet: 40, reach: 5 };
  const f = N.enemyFacts(wolf, ft, ctx);
  assert.deepEqual([f.distance, f.reach, f.bloodied, f.alone, f.ac], [15, true, true, false, 18]);
  assert.deepEqual(f.npcAlliesNear, [{ name: "Wolf 2", incapacitated: false }]);
  const w = N.enemyFacts(wolf, wiz, ctx);
  assert.deepEqual([w.concentrating, w.alone, w.bloodied], ["Web", false, false]);
  // 0.78.0: below full Hit Points, and has spells (for Blood Frenzy and Magic Resistance): a 2024 Mage on the wolf's enemies' side.
  const [wolf2, mage] = fight([["wolf", "wolf", 5, 2], [dnd5e2024("monsters", "Mage"), "mage", 6, 2, { disposition: 1 }], ["fighter", "ft", 2, 2]]);
  const m = N.enemyFacts(wolf2, mage, ctx);
  assert.deepEqual([f.hurt, f.caster, w.hurt, m.caster, m.hurt], [true, false, false, true, false]);
  assert.equal(N.enemyFacts(mage, wolf2, ctx).caster, false, "a Wolf has items but no spells");
  wiz.x = 9 * GRID; wiz.y = 9 * GRID;
  const far = N.enemyFacts(wolf, wiz, { ...ctx, feet: 0 });
  assert.deepEqual([far.alone, far.reach, far.npcAlliesNear], [true, false, []]);
});

test("30.16 flee: a Bloodied wolf whose pack is mostly down, with no enemy down, is suggested Retreat", () => {
  const [wolf, w2, w3] = fight([["wolf", "wolf", 5, 2], ["wolf", "w2", 3, 2], ["wolf", "w3", 9, 9], ["wolf", "w4", 9, 7], ["fighter", "ft", 2, 2]]);
  wolf.actor.system.attributes.hp.value = 5;
  w2.actor.system.attributes.hp.value = 0;
  w3.actor.system.attributes.hp.value = 0;
  const s = N.fleeState(wolf, "pack", 12);
  assert.deepEqual([s.hurt, s.alliesDown, s.alliesTotal, s.enemiesDown, s.frightened], ["Bloodied", 2, 3, 0, false]);
  assert.ok(s.items.includes("Pack Tactics"), "its stat block items, for the traits that fight on");
  assert.equal(N.fleeState(w2, "pack", 12).hurt, "Down", "a monster at 0 is Down, never Dying (no death saves)");
  const v = view(wolf);
  assert.equal(v.goal, "retreat");
  assert.equal(v.line, "Pack style: Int 3, Wis 12, likely to flee (DMG), or DC 10 Wisdom save; Shock attacker: strikes hard and fast, often from hiding; Pack Tactics: goes for an enemy an ally is next to (Advantage); wants food and its territory; backs off if outmatched");
});

const breathArea = t => summaryFor(t).abilities.find(a => a.name === "Fire Breath").area;

test("0.77.0 the Hell Hound's ready Fire Breath (15 ft Cone: 2 targets by the DMG table) catching two enemies is suggested on its own button", () => {
  const [hound] = fight([["hound", "hh", 2, 2], ["fighter", "ft", 3, 2], ["wizard", "wiz", 3, 3]]);
  const s = summaryFor(hound);
  assert.deepEqual(s.abilities.map(x => [x.name, x.goal, x.choice]), [["Fire Breath", "spellDamage", "aoe"]]);
  assert.equal(N.areaBest(hound, breathArea(hound)), 2);
  const v = view(hound);
  assert.deepEqual([v.goal, v.ability, v.line], ["spellDamage", "Fire Breath", "Pack style: Int 6, Wis 13, catches 2; Brute: closes in and trades blows; Pack Tactics: goes for an enemy an ally is next to (Advantage); wants to spread corruption; backs off if outmatched"]);
  assert.equal(N.goalMark(v, "spellDamage", "Fire Breath")?.cls, " fp-suggested", "the mark sits on the ability's button");
  assert.equal(N.goalMark(v, "spellDamage"), null, "and not on a Spell damage goal button");
  hound.actor.items.find(i => i.name === "Fire Breath").system.uses.spent = 1;
  assert.deepEqual([view(hound).goal, view(hound).ability], ["attack", undefined], "spent: not recharged");
});

test("30.16 special: an area placed at range is counted from where it lands, not from the creature", () => {
  const [hound] = fight([["hound", "hh", 0, 0], ["fighter", "ft", 20, 0], ["wizard", "wiz", 20, 1]]);
  const burst = [...hound.actor.items.find(i => i.name === "Fire Breath").system.activities][0];
  Object.assign(burst, { range: { units: "ft", value: 60 }, target: { template: { type: "sphere", size: "10" } } });
  assert.equal(N.areaBest(hound, breathArea(hound)), 2, "100 ft off: a move of 50 ft and a 60 ft range reach them");
});

test("0.77.0 with the wizard far off, the breath catches one of two enemies and the Hell Hound attacks", () => {
  const [hound] = fight([["hound", "hh", 2, 2], ["fighter", "ft", 3, 2], ["wizard", "wiz", 15, 15]]);
  assert.equal(N.areaBest(hound, breathArea(hound)), 1);
  assert.equal(view(hound).goal, "attack");
});

test("0.77.0 the breath counts every creature in the fight, also one the GM's own screen does not draw (the NPC's view, not the GM's)", () => {
  const [hound, ft] = fight([["hound", "hh", 2, 2], ["fighter", "ft", 3, 2], ["wizard", "wiz", 3, 3]]);
  assert.ok(ft.object, "the fighter is drawn on the canvas");
  ft.object.isVisible = false;
  assert.equal(N.areaBest(hound, breathArea(hound)), 2);
});

test("0.77.0 a Cunning Mummy aims Dreadful Glare (a Wisdom save) at the enemy with the lowest Wisdom save", () => {
  // The zombie is 60 ft off: out of a melee reach after a 20 ft move, within Dreadful Glare's 60 ft.
  const [mummy, wolf, zombie] = fight([["mummy", "mu", 2, 2], ["wolf", "w1", 3, 2, { disposition: 1 }], ["zombie", "z1", 14, 2, { disposition: 1 }]]);
  // dnd5e prepares each save's total on the live actor; the compendium data has none (KIT-GAP: derived data).
  wolf.actor.system.abilities.wis.save = { value: 3 };
  zombie.actor.system.abilities.wis.save = { value: -2 };
  env.setSetting("npcStyles", { [N.npcKind(mummy.actor)]: "cunning" });
  assert.deepEqual(N.npcAim(mummy, "control", "Dreadful Glare"), { tokenId: "z1", reason: "lowest WIS save" });
  assert.equal(N.npcAim(mummy, "control", null), null, "no ability picked: no target suggestion on Control");
  assert.notEqual(N.npcAim(mummy, "attack", null)?.reason, "lowest WIS save", "its attacks aim as before");
  env.setSetting("npcStyles", {});
});

test("30.15 leader: an ally feature makes a Leader; with no bar row for it the suggestion goes on to Attack", () => {
  const [cmd] = fight([["commander", "hc", 2, 2], ["fighter", "ft", 3, 2]]);
  assert.equal(N.npcFacts(cmd).helpsAllies, true);
  const v = view(cmd);
  assert.equal(v.style, "leader");
  assert.equal(N.allyGoal(cmd, C.coachView(cmd, summaryFor(cmd)).tree, summaryFor(cmd)), null);
  assert.equal(v.goal, "attack");
});

test("30.15 facts: same-name allies in the combat, mindless type and a kind by name with no compendium source", () => {
  const zombie0 = { ...FIX.zombie, _stats: {} }; // an actor made in the world, not taken from a compendium
  const [zombie] = fight([[zombie0, "z1", 2, 2], [zombie0, "z2", 9, 2], [zombie0, "z3", 9, 4], [zombie0, "z4", 9, 6], ["fighter", "ft", 3, 2]]);
  const f = N.npcFacts(zombie);
  assert.deepEqual([f.kind, f.type, f.int, f.wis, f.sameName], ["Zombie", "undead", 3, 6, 3]);
  assert.equal(view(zombie).style, "mindless", "Mindless comes before Pack by numbers");
});

test("30.15 the GM picks Cunning for the wolf's kind; Auto goes back to Pack", async () => {
  const [wolf] = fight([["wolf", "wolf", 5, 2], ["wolf", "wolf2", 3, 2], ["fighter", "ft", 2, 2]]);
  const kind = N.npcKind(wolf.actor);
  await N.pickStyle(wolf, "cunning");
  assert.deepEqual(globalThis.game.settings.get(MODULE, "npcStyles"), { [kind]: "cunning" });
  assert.equal(view(wolf).line, "Cunning style: Int 3, Wis 12; Shock attacker: strikes hard and fast, often from hiding; Pack Tactics: goes for an enemy an ally is next to (Advantage); wants food and its territory; backs off if outmatched");
  await N.pickStyle(wolf, "auto");
  assert.deepEqual(globalThis.game.settings.get(MODULE, "npcStyles"), {});
  assert.equal(view(wolf).style, "pack");
});

/** A stand-in for the drawn bar: buttons found by data-fp, each keeping its click listeners. */
function barOf(html) {
  const buttons = [...html.matchAll(/data-fp="(npcstyle|npcstyle-pick)"(?: data-style="(\w+)")?/g)].map(m => ({
    fp: m[1], dataset: { style: m[2] }, on: [], addEventListener(type, fn) { this.on.push(fn); },
    async click() { const ev = { stopped: false, stopPropagation() { this.stopped = true; } }; for (const fn of this.on) await fn(ev); return ev; }
  }));
  return { buttons, querySelectorAll: sel => buttons.filter(b => sel.includes(`=${b.fp}]`)) };
}

test("30.15 marks and menu: the style words open the menu without starting the goal; a pick saves the kind's style", async () => {
  const [wolf] = fight([["wolf", "wolf", 5, 2], ["wolf", "wolf2", 3, 2, { name: "Wolf 2" }], ["fighter", "ft", 2, 2]]);
  const v = view(wolf);
  const mark = N.goalMark(v, "attack");
  assert.equal(N.goalMark(v, "dodge"), null, "only the suggested goal");
  assert.equal(N.goalMark(null, "attack"), null);
  assert.equal(mark.cls, " fp-suggested");
  assert.match(mark.mark, /data-fp="suggest"/);
  assert.match(mark.line, /data-fp="npcstyle"[^>]*>Pack style: Int 3, Wis 12; Shock attacker: strikes hard and fast, often from hiding; Pack Tactics: goes for an enemy an ally is next to \(Advantage\); wants food and its territory; backs off if outmatched</);
  const aim = N.aimMark(N.npcAim(wolf, "attack"), "ft");
  assert.deepEqual([/data-fp="suggest"/.test(aim.mark), aim.line], [true, "Pack Tactics: Wolf 2 is next to it (Advantage)"]);
  assert.equal(N.aimMark(N.npcAim(wolf, "attack"), "wolf2"), null, "only the suggested target");
  assert.equal(N.styleMenu(v), "", "closed");

  let redraws = 0;
  const words = barOf(mark.line);
  N.wireNpc(words, wolf, () => { redraws++; });
  const ev = await words.buttons[0].click();
  assert.ok(ev.stopped, "the goal button under the words is not pressed");
  assert.equal(redraws, 1);
  const menu = N.styleMenu(v);
  assert.deepEqual([...menu.matchAll(/data-style="(\w+)"/g)].map(m => m[1]), ["auto", "mindless", "instinct", "pack", "cunning", "leader"]);
  assert.match(menu, /class="fp-on" data-fp="npcstyle-pick" data-style="pack"/, "the style now is pressed");
  assert.deepEqual([...menu.matchAll(/data-style="\w+">(\w+)</g)].map(m => m[1]), ["Auto", "Mindless", "Instinct", "Pack", "Cunning", "Leader"], "each style by its name");

  const picks = barOf(menu);
  N.wireNpc(picks, wolf, () => { redraws++; });
  await picks.buttons.find(b => b.dataset.style === "cunning").click();
  await env.settle();
  assert.equal(globalThis.game.settings.get(MODULE, "npcStyles")[N.npcKind(wolf.actor)], "cunning");
  assert.equal(N.styleMenu(view(wolf)), "", "the pick closes the menu");
  assert.equal(redraws, 2);
  await words.buttons[0].click();
  await words.buttons[0].click();
  assert.equal(N.styleMenu(view(wolf)), "", "pressed twice: closed again");
});

test("0.79.0 between its turns the 2024 Adult Red Dragon's bar offers its Legendary Actions with the uses left; on its own turn none", () => {
  const [dragon, ft] = fight([["dragon", "drg", 5, 2], ["fighter", "ft", 2, 2]]);
  dragon.actor.system.resources.legact = { max: 3, spent: 1, value: 2 };
  combat.turnOf(ft);
  const left = C.coachLeft(dragon);
  assert.deepEqual([left.used, left.action, left.bonus, left.reaction, left.legendary], [true, false, false, true, 2]);
  const legendary = C.coachView(dragon, summaryFor(dragon)).tree.abilities.filter(a => a.when === "Legendary");
  assert.deepEqual(legendary.map(a => a.line2), ["Legendary, 2 of 3 left", "Legendary, 2 of 3 left", "Legendary, 2 of 3 left"]);
  assert.ok(legendary.some(a => a.name === "Fiery Rays: Scorching Ray" && a.goal === "spellDamage"), JSON.stringify(legendary.map(a => a.name)));
  assert.equal(C.coachLeft(ft).legendary, undefined, "a character has none");
  combat.turnOf(dragon);
  assert.equal(C.coachLeft(dragon).legendary, undefined, "its own turn: a normal turn");
  assert.deepEqual(C.coachView(dragon, summaryFor(dragon)).tree.abilities.filter(a => a.when === "Legendary"), [], "none on its own turn");
});

test("0.79.0 a legendary monster that is not in the fight gets no Legendary Actions on another creature's turn", () => {
  const [ft] = fight([["fighter", "ft", 2, 2]]);
  const dragon = env.mover(scene, { id: "drg", x: 5 * GRID, y: 2 * GRID, disposition: -1, owner: false, name: "Adult Red Dragon", actor: { ...FIX.dragon, _id: "a-drg" } });
  dragon.actor.system.resources.legact = { max: 3, spent: 0, value: 3 };
  combat.turnOf(ft);
  assert.equal(C.coachLeft(dragon).legendary, undefined);
});

const center = (col, row) => ({ x: col * GRID + GRID / 2, y: row * GRID + GRID / 2 });

test("0.80.0 the 2024 Cloaker on the map goes for the enemy out of a light's Bright Light, not the better target in it", () => {
  const [cloaker] = fight([["cloaker", "clk", 5, 2], ["wizard", "wiz", 6, 2], ["fighter", "ft", 8, 2]]);
  env.light({ bright: [{ ...center(6, 2), bright: GRID / 2 }] });
  try {
    // Int 13, Cunning: by score the wizard (lowest AC, alone) is the better target, but it stands in the light.
    assert.deepEqual(N.npcAim(cloaker, "attack"), { tokenId: "ft", reason: "Light Sensitivity: out of the Bright Light, alone" });
    env.light();
    assert.deepEqual(N.npcAim(cloaker, "attack"), { tokenId: "wiz", reason: "alone" }, "no light: the wizard");
  } finally { env.light(); }
});

test("0.80.0 the 2024 Kobold Warrior's line says when the scene's daylight is on it", () => {
  const [kobold] = fight([["kobold", "kob", 5, 2], ["fighter", "ft", 6, 2]]);
  const line = () => N.npcView(kobold, summaryFor(kobold), C.coachView(kobold, summaryFor(kobold)).tree).line;
  try {
    env.light({ global: true });
    assert.ok(line().includes("Sunlight Sensitivity: in sunlight now (Disadvantage), keeps out of it"), line());
    env.light({ bright: [{ ...center(5, 2), bright: GRID }] });
    assert.ok(line().includes("Sunlight Sensitivity: keeps out of bright light"), `a torch is not sunlight: ${line()}`);
  } finally { env.light(); }
});

test("0.80.0 the 2024 Sahuagin Warrior goes for the fighter beyond a wall the GM answered as water, not the nearer one on land", () => {
  const [sahuagin] = fight([["sahuagin", "sah", 2, 2], ["fighter", "ft", 3, 2], ["wizard", "wiz", 6, 2]]);
  env.setSetting("wallCrossing", true);
  const c = [5 * GRID, 0, 5 * GRID, 10 * GRID];
  const from = { x: 2 * GRID, y: 2 * GRID };
  const side = from.x < c[0] ? "right" : "left";
  env.placeable(scene, "Wall", { c, flags: { [MODULE]: { ground: { [side]: { type: "swim", feet: 0 } } } } });
  assert.deepEqual(N.npcAim(sahuagin, "attack"), { tokenId: "wiz", reason: "Limited Amphibiousness: Wizard is in the water" });
  scene.tokens.get("wiz").actor.system.attributes.movement = { walk: 30, swim: 30 };
  const swims = N.npcAim(sahuagin, "attack");
  assert.ok(!/in the water/.test(swims.reason), `a wizard with a Swim Speed: no edge in the water; seen ${JSON.stringify(swims)}`);
});

