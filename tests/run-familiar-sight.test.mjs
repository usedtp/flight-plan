// Node tests with a mocked Foundry (part of the old tests/run.mjs). Run: node --test tests/run-familiar-sight.test.mjs
import assert from "node:assert/strict";
import { flags, combat, makeToken, scene, add, store, L, GT, readFileSync, src, GC, mk, groupOf, ids, allGoals, spellOf, area, goblin, FSC, FSV, test } from "./support/run-env.mjs";

// ---------- 05d section 20: see through a familiar's eyes (B72) ----------
const base20 = { clear: true, inRange: true, needsSight: true, spell: "Mind Spike", youSee: false, mode: "both", looking: false,
  familiar: { feet: 30, awake: true }, familiarSees: true, onTurn: true, bonusFree: true, flagFresh: false };
await test("20 setting default: familiarSightMode is off when nothing is set, and with the master off", () => {
  const had = globalThis.game.settings;
  try {
    globalThis.game.settings = { get: () => { throw new Error("not registered"); } };
    assert.equal(FSV.familiarSightMode(), "off");
    for (const [homebrew, want] of [[true, "both"], [false, "off"]]) {
      globalThis.game.settings = { get: (m, k) => ({ familiarSight: "both", homebrew })[k] };
      assert.equal(FSV.familiarSightMode(), want, `homebrew ${homebrew}`);
    }
  } finally { globalThis.game.settings = had; }
  assert.deepEqual(Object.keys(FSC.FAMILIAR_SIGHT_CHOICES), ["off", "both", "itsEyes"]);
});
await test("20 verdict: you see, rule off, familiar, its eyes only", () => {
  const v = f => FSC.sightVerdict({ ...base20, ...f });
  assert.deepEqual(v({ youSee: true, mode: "off" }), { ok: true, via: "you", why: "" });
  assert.deepEqual(v({ mode: "off" }), { ok: false, via: null, why: "You can't see it" });
  assert.deepEqual(v({}), { ok: true, via: "familiar", why: "" });
  assert.equal(v({ mode: "itsEyes", looking: true, youSee: true, familiarSees: false }).ok, false);
  assert.equal(v({ mode: "itsEyes", looking: true, youSee: true, familiarSees: false }).why, "Neither you nor your familiar sees it");
  const own = v({ mode: "itsEyes", looking: false, youSee: true, familiarSees: false });
  assert.deepEqual([own.ok, own.via], [true, "you"]);
});
await test("20 verdict: clear path kept, 100 ft, Bonus Action spell, off turn, no sight needed, space", () => {
  const v = f => FSC.sightVerdict({ ...base20, ...f });
  assert.equal(v({ clear: false }).why, "No clear path (Total Cover)");
  assert.equal(v({ clear: false, youSee: true }).ok, false, "the clear path comes first");
  assert.equal(v({ familiar: { feet: 110, awake: true } }).why, "You can't see it");
  assert.equal(v({ familiar: { feet: 100, awake: true } }).via, "familiar", "exactly 100 ft counts");
  assert.equal(v({ spell: "Healing Word" }).why, "Seeing through its eyes needs your Bonus Action");
  assert.equal(v({ onTurn: false, flagFresh: true }).via, "familiar");
  assert.equal(v({ onTurn: false, flagFresh: false }).ok, false);
  const fire = v({ needsSight: false, spell: "Fire Bolt", mode: "off" });
  assert.deepEqual([fire.ok, fire.via], [true, null]);
  assert.equal(v({ spell: "Misty Step", needsSight: true }).why, "Seeing through its eyes needs your Bonus Action", "space verdict");
  assert.equal(v({ familiar: null }).why, "You can't see it");
  assert.equal(v({ familiar: { feet: 10, awake: false } }).why, "You can't see it");
});
await test("20 spell list", () => {
  for (const n of ["mind sliver", "healing word", "hold person"]) assert.ok(FSC.SIGHT_SPELLS.has(n), n);
  for (const n of ["fire bolt", "misty step", "heat metal"]) assert.ok(!FSC.SIGHT_SPELLS.has(n), n);
});
await test("20 verdict: Bonus Action already spent, a Bonus Action spell, and the look planned now", () => {
  const v = f => FSC.sightVerdict({ ...base20, ...f });
  assert.equal(v({ bonusFree: false }).why, "Seeing through its eyes needs your Bonus Action");
  assert.equal(v({ bonusFree: false }).ok, false);
  assert.equal(v({ spell: "Shocking Grasp", spellAction: "Bonus Action", needsSight: true }).ok, false, "a Bonus Action spell by its action");
  assert.equal(v({ looking: true, bonusFree: false }).via, "familiar", "the planned look is the Bonus Action");
  assert.equal(v({ looking: true, spell: "Hex" }).why, "Seeing through its eyes needs your Bonus Action", "look and Bonus Action spell: two Bonus Actions");
  assert.equal(v({ onTurn: false, flagFresh: false, looking: true }).via, "familiar");
});
await test("20 the look flag: written on Apply, fresh in the same combat, cleared at the caster's turn start", async () => {
  const flagsOf = new Map();
  const mk = (id, owner) => ({ id, name: id, parent: null, actor: { uuid: `Actor.${id}`, statuses: new Set(), system: { attributes: { hp: { value: 5 } } },
    getFlag: (m, k) => (k === "companion" && owner ? { owner, type: "familiar" } : flagsOf.get(`${id}.${k}`)),
    setFlag: async (m, k, v) => { flagsOf.set(`${id}.${k}`, structuredClone(v)); }, unsetFlag: async (m, k) => { flagsOf.delete(`${id}.${k}`); } } });
  const wiz = mk("wiz"), owl = mk("owl", "Actor.wiz"), other = mk("rat", "Actor.someoneElse");
  const sceneT = { tokens: [wiz, owl, other] }; for (const t of sceneT.tokens) t.parent = sceneT;
  assert.equal(FSV.familiarOf(wiz)?.id, "owl", "the token marked familiar whose owner is the caster");
  assert.equal(FSV.familiarOf(owl), null);
  const had = game.combat;
  game.combat = { id: "c9", started: true, round: 3, turn: 1, scene: null, combatants: [], combatant: null };
  try {
    assert.equal(FSV.fresh(wiz, FSV.lookOf(wiz)), false, "no flag");
    await FSV.writeLook(wiz);
    assert.deepEqual(flagsOf.get("wiz.seeingThrough"), { familiar: "owl", combat: "c9", round: 3, turn: 1 });
    assert.equal(FSV.fresh(wiz, FSV.lookOf(wiz)), true);
    game.combat = { ...game.combat, id: "c10" };
    assert.equal(FSV.fresh(wiz, FSV.lookOf(wiz)), false, "another combat");
    await FSV.clearLook({ actor: wiz.actor });
    assert.equal(flagsOf.has("wiz.seeingThrough"), false, "cleared at turn start");
  } finally { game.combat = had; }
});
await test("20 wiring smoke check (not coverage): the setting, the Table Rules row and the turn-start clear are written in features.mjs", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../scripts/features.mjs", import.meta.url), "utf8");
  assert.ok(src.includes('type: String, default: "both", choices: FAMILIAR_SIGHT_CHOICES,'), "setting: choice, default both, the shared choices");
  assert.ok(src.includes('key: "familiarSight", type: "choice", label: "Seeing through a familiar\'s eyes"'), "Table Rules row");
  assert.ok(src.includes("choices: FAMILIAR_SIGHT_CHOICES\n    }, {\n      key: \"frightenedTeleport\""), "the row uses the same choices object");
  assert.ok(src.includes("await clearLook(cb);"), "the look ends at the caster's turn start");
});
await test("20 wiring smoke check (not coverage): Feather Fall, Attack, Summon and Misty Step call the verdict; live steps prove the behaviour", async () => {
  const { readFileSync } = await import("node:fs");
  const read = f => readFileSync(new URL(`../scripts/${f}`, import.meta.url), "utf8");
  assert.ok(read("spells.mjs").includes("seesFor(caster, faller, { spell: FEATHER_FALL.spell, range: FEATHER_FALL.range }).ok"), "Feather Fall");
  assert.ok(read("goals.mjs").includes("facts.clear = clearPath(from, target, { from: p });"), "Attack clear path");
  assert.ok(read("goals.mjs").includes("facts.unseen = canSee(from, target, { from: p }) === false;"), "Attack unseen");
  assert.ok(read("help.mjs").includes("const v = spaceVerdict(tokenDoc, space,"), "Summon spots");
  assert.ok(read("teleport.mjs").includes('trait.id === "misty-step" && spaceVerdict('), "Misty Step");
});
await test("20 Attack in the dark: an unseen target lights amber with the reason, a blocked one lights nothing", async () => {
  const GCo = await import("../scripts/goal-core.mjs");
  const use = GCo.useOf({ id: "fb", name: "Fire Bolt", type: "spell", system: { level: 0, range: { value: 120, units: "ft" }, activities: [{ type: "attack" }] } }, { character: true });
  const mode = GCo.modeOf("attack", use);
  const sh = o => GCo.shadeFor(mode, { use, feet: 30, ...o });
  assert.deepEqual(sh({ clear: true, unseen: true }), { shade: "amber", why: "can't see it: Disadvantage" });
  assert.equal(sh({ clear: false, unseen: true }), null, "no clear path: not lit");
  assert.equal(sh({ clear: true, unseen: false }).shade, "green");
});

// ---------- 05d section 21: the player's view of familiar sight (B111) ----------
await test("21 player Targets card: the screen rule, the owl's vision switch, and the GM list", () => {
  const saved = { canvas: globalThis.canvas, config: globalThis.CONFIG.Canvas, combat: game.combat, user: game.user, get: game.settings.get };
  const scene = { id: "s1", tokens: [] };
  const pos = (x, y) => ({ x, y, elevation: 0, width: 1, height: 1, shape: 0 });
  const seen = new Set();
  const tok = (id, x, y, { visible = true, companion = null, vision = true } = {}) => {
    const t = { id, name: id, uuid: `Token.${id}`, parent: scene, hidden: false, _source: pos(x, y), width: 1, height: 1, shape: 0, sight: { enabled: vision },
      actor: { uuid: `Actor.${id}`, statuses: new Set(), system: { attributes: { hp: { value: 5 } } }, getFlag: (m, k) => (k === "companion" ? companion : null) },
      getVisionOrigin: p => ({ x: p.x, y: p.y, elevation: p.elevation ?? 0 }), getVisibilityTestPoints: p => [{ x: p.x, y: p.y }] };
    t.object = { id, isVisible: visible, _getVisionBlindedStates: () => ({}), _getVisionSourceData: () => ({}) };
    return t;
  };
  const wiz = tok("wiz", 0, 0), owl = tok("owl", 100, 0, { companion: { owner: "Actor.wiz", type: "familiar" } });
  const gobA = tok("gobA", 600, 0, { visible: false }), gobB = tok("gobB", 0, 600, { visible: true });
  scene.tokens = [wiz, owl, gobA, gobB];
  globalThis.canvas = { ...saved.canvas, ready: true, scene, dimensions: { maxR: 100000 }, visibility: { _createVisibilityTestConfig: (points, o) => ({ points, object: o.object }) } };
  globalThis.CONFIG.Canvas = {
    visionSourceClass: class { constructor(o) { this.object = o.object; this.blinded = {}; } initialize() {} destroy() {} },
    detectionModes: { lightPerception: { testVisibility: (source, m, cfg) => seen.has(`${source.object.id}>${cfg.object?.id}`) } },
    polygonBackends: { sight: { testCollision: () => false } }
  };
  game.combat = { id: "c1", started: true, scene: null, round: 1, turn: 0, combatants: scene.tokens.filter(t => t.id !== "owl").map(t => ({ id: `c-${t.id}`, tokenId: t.id })), // the owl is left out so the rows are the goblins only
    combatant: { id: "c-wiz", tokenId: "wiz" } };
  game.settings.get = (m, k) => ({ homebrew: true, familiarSight: "both" })[k];
  const ids = rows => rows.map(r => r.id);
  try {
    // Ray of Sickness needs no sight: the screen decides for a player.
    seen.add("wiz>gobB");
    const ray = { name: "Ray of Sickness", action: "Action", range: 60 };
    assert.deepEqual(ids(FSV.sightTargets(wiz, ray, { gm: false })), ["gobB"], "player: only what is on the screen");
    assert.deepEqual(ids(FSV.sightTargets(wiz, ray, { gm: true })).sort(), ["gobA", "gobB"], "gm: both goblins, as before");
    // Mind Sliver needs sight: gobA only through the owl.
    const sliver = { name: "Mind Sliver", action: "Action", range: 60 };
    seen.add("owl>gobA");
    const withVision = FSV.sightTargets(wiz, sliver, { gm: false });
    assert.deepEqual(ids(withVision).sort(), ["gobA", "gobB"], "owl vision on: the owl's row is listed");
    const rowA = withVision.find(r => r.id === "gobA");
    assert.equal(rowA.via, "familiar");
    assert.ok(rowA.line2.includes(FSC.FAMILIAR_LINE), "line 2 names the familiar's eyes");
    owl.sight.enabled = false;
    assert.deepEqual(ids(FSV.sightTargets(wiz, sliver, { gm: false })), ["gobB"], "owl vision off: the owl's row is hidden");
    assert.deepEqual(ids(FSV.sightTargets(wiz, sliver, { gm: true })).sort(), ["gobA", "gobB"], "the GM still sees it");
  } finally { Object.assign(globalThis, { canvas: saved.canvas }); globalThis.CONFIG.Canvas = saved.config; game.combat = saved.combat; game.user = saved.user; game.settings.get = saved.get; }
});

/* ---- B114 walk fixes (05 section 22) ---- */
const b114Spell = (name, { damage = false, range = 60 } = {}) => ({ id: name, name, type: "spell", system: { range: { value: range, units: "ft" }, target: {}, activities: [damage ? { type: "save", damage: { parts: [{}] } } : { type: "utility", damage: { parts: [] } }] } });
await test("B114 Attack With: weapons and damage spells only, no heal, buff or control", () => {
  const mace = { id: "Mace", name: "Mace", type: "weapon", system: { equipped: true, type: { value: "simpleM" }, range: { reach: 5, units: "ft" }, activities: [] } };
  const items = [mace, b114Spell("Sacred Flame", { damage: true }), b114Spell("Healing Word"), b114Spell("Bless", { range: 30 }), b114Spell("Command")];
  assert.deepEqual(GC.attackUses(items).map(u => u.name), ["Mace", "Sacred Flame"]);
  const uses = items.map(i => GC.useOf(i));
  assert.deepEqual(GC.usesForGoal(uses, "range").map(u => u.name), ["Sacred Flame"]);
  const touch = [b114Spell("Cure Wounds", { range: null }), b114Spell("Shocking Grasp", { damage: true, range: null })];
  for (const i of touch) i.system.range = { units: "touch" };
  assert.deepEqual(GC.usesForGoal(touch.map(i => GC.useOf(i)), "next").map(u => u.name), ["Shocking Grasp"]);
});
await test("B114 Attack Target side: hostile only; Protect keeps the friendly one only", () => {
  const others = [{ id: "friend", disposition: 1 }, { id: "foe", disposition: -1 }, { id: "neutral", disposition: 0 }];
  const keep = goal => GC.sideFilter(GC.targetSide(goal), 1, others).map(t => t.id);
  assert.deepEqual(keep("attack"), ["foe"]);
  assert.deepEqual(keep("next"), ["foe"]);
  assert.deepEqual(keep("range"), ["foe"]);
  assert.deepEqual(keep("protect"), ["friend"]);
});
await test("B114 Targets card side: Healing and Buff list you and allies, Spell damage, Debuff, Control enemies only", async () => {
  const FS = await import("../scripts/familiar-sight.mjs");
  assert.deepEqual(["healing", "buff", "spellDamage", "debuff", "control"].map(g => FS.sideOf(g)), ["ally", "ally", "enemy", "enemy", "enemy"]);
  const rows = (goal, spell = {}) => FS.sideRows(goal, { id: "me", disposition: 1, name: "Me" }, [{ id: "foe", disposition: -1 }, { id: "friend", disposition: 1 }], spell).map(r => r.id);
  assert.deepEqual(rows("healing"), ["me", "friend"]);
  assert.deepEqual(rows("buff", { otherOnly: true }), ["friend"], "another creature only: no You");
  assert.deepEqual(rows("debuff"), ["foe"]);
});
await test("B114 spells for another creature only are marked", () => {
  // Real pack values (knowledge/dnd5e-api.md, 2026-12-08): Warding Bond, Aura of Life, Healing Word (dnd5e.spells24).
  const actor = (name, type, text) => ({ type: "character", system: { attributes: {} }, statuses: new Set(), items: [{ id: name, name, type: "spell", system: { level: 1, prepared: 1, target: { affects: { type } }, description: { value: text }, range: { value: 30, units: "ft" }, activities: [] } }] });
  const other = (...a) => !!GT.summarise(actor(...a)).spells[0]?.otherOnly;
  assert.equal(other("Warding Bond", "willing", "<p>You touch another creature that is willing and create a mystic connection.</p>"), true);
  assert.equal(other("Aura of Life", "ally", ""), true);
  assert.equal(other("Healing Word", "creature", "<p>A creature of your choice that you can see within range regains Hit Points.</p>"), false);
});
await test("B114 AoE words: the first step is Which enemy must be hit", () => {
  assert.equal(GT.stepsFor("spellDamage", "aoe")[0].label, "Which enemy must be hit");
});
await test("B114 Retreat rows: one Disengage and one Dash, mapped to the old choice ids", () => {
  assert.deepEqual(GT.level2("retreat", { speeds: { walk: 30 } }).map(r => [r.label, r.line2]),
    [["Disengage", "Action: no Opportunity Attacks"], ["Dash", "Action: move your Speed again"]]);
  assert.equal(GT.retreatChoice({ disengage: true, dash: true }), "disengageDash");
  assert.equal(GT.retreatChoice({ dash: true }), "dash");
  assert.equal(GT.retreatChoice({ disengage: true }), "disengageMove");
  assert.equal(GT.retreatChoice({}), null);
});
await test("B114 fold: finished levels fold into one line, no step list, Next once", async () => {
  const P = await import("../scripts/panel.mjs");
  const summary = { speeds: { walk: 30 }, spells: [{ name: "Burning Hands", level: 1, tags: ["damage"], scopes: ["aoe"], range: 0, action: "Action", area: { type: "cone", size: 15, self: true } }], items: [], features: [] };
  const area = { step: "you", picks: { must: [], you: null, allies: null, avoid: [], safe: [], mustSel: [], allySel: [] }, ids: ["mustHit", "you", "allies", "spots"], creatures: [], allyRows: [], spots: [] };
  const html = P.goalCards(GT.goalById("spellDamage"), summary, { choice: "aoe", pick: { card: "Burning Hands" }, area });
  const text = html.replace(/<[^>]*>/g, "|");
  assert.ok(text.includes("Hurt enemies › Spell damage › AoE › Burning Hands"), text);
  assert.ok(!html.includes('data-fp="choice"') && !html.includes('data-fp="card"') && !html.includes("<ol"), html);
  assert.equal(text.split("Next: You").length - 1, 1, text);
  assert.ok(text.includes("Any enemy") && !text.includes("Must hit") && !text.includes("Skip"), text);
  const open = P.goalCards(GT.goalById("spellDamage"), summary, { choice: null, pick: { card: null } });
  assert.ok(open.includes('data-fp="choice"') && !open.includes("Next:"), `the open level 2 card is the next thing, no Next line: ${open}`);
});
await test("B114 heading: What do you want to do? once above the goals, GM and player, not while planning", async () => {
  const P = await import("../scripts/panel.mjs");
  const PL = await import("../scripts/planner.mjs");
  const { log } = await import("../scripts/diag.mjs");
  const lg = log();
  const saved = { guard: lg.guard, doc: globalThis.document, controlled: canvas.tokens, scene: canvas.scene.tokens, user: game.user };
  const errors = [];
  lg.guard = async (label, fn) => { try { return await fn(); } catch (err) { errors.push([label, err.message]); } };
  let html = "";
  const element = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, querySelector: () => ({ hidden: true, addEventListener() {}, setAttribute() {}, contains: () => false, querySelector: () => null }), querySelectorAll: () => [],
    append() {}, appendChild() {}, prepend() {}, addEventListener() {}, setAttribute() {}, remove() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
    set innerHTML(v) { if (v.includes("fp-main")) html = v; } });
  try {
    globalThis.document = { createElement: element, body: element(), getElementById: () => null };
    scene.tokens.length = 0; combat.combatants.length = 0;
    canvas.scene.tokens = scene.tokens; canvas.tokens = { controlled: [] };
    await P.renderPanel(); // drop the bar an earlier test left, so this one draws into its own element
    const pc = add(makeToken({ id: "pcAsk", x: 0, y: 0 }));
    pc.isOwner = true;
    canvas.scene.tokens = scene.tokens;
    canvas.tokens = { controlled: [{ document: pc }] };
    store.barHidden = null;
    for (const user of [saved.user, { id: "p1", name: "Player", isGM: false }]) {
      game.user = user; html = "";
      await P.renderPanel();
      assert.deepEqual(errors, []);
      assert.equal(html.split("What do you want to do?").length - 1, 1, `${user.name}: ${html.slice(0, 600)}`);
      assert.ok(html.indexOf("data-fp-ask") > -1 && html.indexOf("data-fp-ask") < html.indexOf('data-row="g-hurt"'), `${user.name}: heading above the goals`);
    }
    game.user = saved.user; html = "";
    // The planner draws on the map: a stand-in whose every drawing call does nothing.
    const noop = () => new Proxy(function () {}, { set: () => true, get: (o, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : k === "children" ? [] : noop()), apply: () => noop(), construct: () => noop() });
    Object.assign(canvas, { app: { view: noop() }, interface: noop(), stage: noop() });
    globalThis.PIXI = noop();
    window.removeEventListener ??= () => {};
    Object.assign(globalThis.document, { addEventListener() {}, removeEventListener() {} });
    PL.startPlanning(pc, () => {});
    await P.renderPanel();
    assert.ok(html.includes('data-fp="apply"'), "planning bar drawn");
    assert.ok(!html.includes("What do you want to do?"), "no heading while planning");
    await PL.stopPlanning(false);
  } finally { delete globalThis.PIXI; delete canvas.app; delete canvas.interface; delete canvas.stage; lg.guard = saved.guard; globalThis.document = saved.doc; canvas.tokens = saved.controlled; canvas.scene.tokens = saved.scene; game.user = saved.user; }
});

/* ---- 05b 18.11 Most used row (B71) ---- */
const rankUses = { spellDamage: 9, healing: 7, movement: 6, dodge: 4, retreat: 3, attack: 2 };
const rankShown = ["attack", "spellDamage", "healing", "retreat", "dodge", "movement"];
await test("18.11 ranking: the 4 most used goals, most used first", () => {
  assert.deepEqual(GT.mostUsedIds(rankUses, rankShown), ["spellDamage", "healing", "movement", "dodge"]);
});
await test("18.11 tie: the goal earlier in the 18.1 order wins", () => {
  assert.deepEqual(GT.mostUsedIds({ dodge: 4, retreat: 4, attack: 4, healing: 4, movement: 4 }, [...rankShown].reverse()), ["attack", "healing", "retreat", "dodge"]);
});
await test("18.11 a goal not shown now is skipped and the next one fills its place", () => {
  assert.deepEqual(GT.mostUsedIds(rankUses, rankShown.filter(id => id !== "healing")), ["spellDamage", "movement", "dodge", "retreat"]);
});
await test("18.11 the row grows one goal at a time", () => {
  assert.deepEqual(GT.mostUsedIds({ spellDamage: 1 }, rankShown), ["spellDamage"]);
  assert.deepEqual(GT.mostUsedIds({}, rankShown), []);
});
const usedCleric = () => mk({ spells: [spellOf("Fire Bolt", 0), spellOf("Cure Wounds", 1, { tags: ["healing"] })] });
await test("18.11 a Most used goal moves there, never twice; its row is first on the bar", () => {
  const tree = GT.withMostUsed(GT.goalTree(usedCleric()), ["spellDamage", "healing", "movement", "dodge"]);
  assert.deepEqual([tree.groups[0].id, tree.groups[0].label, tree.groups[0].goals.map(g => g.id)], ["used", "Most used", ["spellDamage", "healing", "movement", "dodge"]]);
  const all = allGoals(tree).map(g => g.id);
  assert.equal(all.length, new Set(all).size, `no goal twice: ${all}`);
  assert.equal(all.length, allGoals(GT.goalTree(usedCleric())).length, `no goal lost: ${all}`);
  assert.ok(!ids(tree, "help").includes("healing"), "help has no healing");
  assert.equal(groupOf(tree, "somewhere"), undefined, "an empty group is left out");
  const bar = L.layoutBar(GT.goalItems(tree), { gm: false, planning: false });
  assert.deepEqual([bar.rows[0].id, bar.rows[0].label], ["g-used", "Most used"]);
});
await test("18.11 no uses, no row: the tree is goalTree's", () => {
  assert.deepEqual(GT.withMostUsed(GT.goalTree(usedCleric()), []), GT.goalTree(usedCleric()));
});
const MU = await import("../scripts/most-used.mjs").catch(() => ({}));
const usedActor = (owned, start = {}) => {
  const f = structuredClone(start);
  return { hasPlayerOwner: owned, f, getFlag: (_m, k) => f[k], setFlag: async (_m, k, v) => { f[k] = v && typeof v === "object" && !Array.isArray(v) ? { ...f[k], ...v } : v; } };
};
await test("18.11 the bar's tree: a player character gets the row, a goblin keeps the 18.1 order", () => {
  const flags = { goalUses: { attack: 5 }, mostUsed: ["attack"] };
  assert.equal(MU.barTree(usedActor(true, flags), mk()).groups[0].id, "used");
  assert.deepEqual(MU.barTree(usedActor(false, flags), mk()), GT.goalTree(mk()));
});
await test("18.11 a use counts once per goal per turn, player characters only", async () => {
  const fight = { id: "c", round: 1, started: true, combatant: { id: "a" } };
  const pc = usedActor(true);
  await MU.countUse(pc, "retreat", fight);
  await MU.countUse(pc, "retreat", fight);
  await MU.countUse(pc, "dodge", fight);
  assert.deepEqual(pc.f.goalUses, { retreat: 1, dodge: 1 });
  await MU.countUse(pc, "retreat", { ...fight, round: 2 });
  assert.equal(pc.f.goalUses.retreat, 2, "a new turn counts again");
  await MU.countUse(pc, "retreat", null);
  assert.equal(pc.f.goalUses.retreat, 3, "outside combat each Apply counts");
  const npc = usedActor(false);
  await MU.countUse(npc, "attack", fight);
  assert.deepEqual(npc.f, {});
});
await test("18.11 the row is a snapshot: taken when the bar opens outside combat, not mid-combat", async () => {
  const actor = usedActor(true, { goalUses: { dodge: 4, retreat: 5 }, mostUsed: ["dodge"] });
  const token = { id: "t1", actor, isOwner: true };
  const fight = { started: true, combatants: [{ tokenId: "t1" }] };
  await MU.barOpened(token, mk(), fight);
  assert.deepEqual(actor.f.mostUsed, ["dodge"], "in the combat: the turn start takes it");
  await MU.barOpened({ ...token, isOwner: false }, mk(), null);
  assert.deepEqual(actor.f.mostUsed, ["dodge"], "not the owner: nothing written");
  await MU.barOpened(token, mk(), null);
  assert.deepEqual(actor.f.mostUsed, ["retreat", "dodge"]);
});


// ---------- 05d section 24: the player's screen shows what the familiar sees (B122) ----------
const base24 = { selected: true, mode: "both", targetsOpen: true, sightSpell: true, famUsable: true, famHasSight: true, bonusOk: true, lookFresh: false };
const want24 = f => FSC.viewWanted({ ...base24, ...f });
await test("24 Targets step shows the familiar", () => assert.deepEqual(want24({}), { familiar: true, own: true }));
await test("24 the look lasts", () => assert.deepEqual(want24({ targetsOpen: false, lookFresh: true, bonusOk: false }), { familiar: true, own: true }));
await test("24 no look, no view", () => {
  assert.deepEqual(want24({ targetsOpen: false }), { familiar: false, own: true });
  assert.deepEqual(want24({ sightSpell: false }), { familiar: false, own: true });
});
await test("24 never when", () => {
  for (const off of [{ mode: "off" }, { famUsable: false }, { famHasSight: false }, { selected: false }])
    for (const way of [{}, { targetsOpen: false, lookFresh: true }])
      assert.deepEqual(want24({ ...off, ...way }), { familiar: false, own: true }, JSON.stringify({ ...off, ...way }));
  assert.equal(want24({ bonusOk: false }).familiar, false, "no Bonus Action and no look");
});
await test("24 its eyes only", () => {
  assert.deepEqual(want24({ mode: "itsEyes", targetsOpen: false, lookFresh: true }), { familiar: true, own: false });
  assert.deepEqual(want24({ mode: "itsEyes", lookFresh: true }), { familiar: true, own: true });
  assert.deepEqual(want24({ mode: "itsEyes" }), { familiar: true, own: true });
  for (const off of [{ famUsable: false }, { famHasSight: false }, { selected: false }])
    assert.deepEqual(want24({ mode: "itsEyes", targetsOpen: false, lookFresh: true, ...off }), { familiar: false, own: true }, `no familiar view: your own sight stays (${JSON.stringify(off)})`);
});
