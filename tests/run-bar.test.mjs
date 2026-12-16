// Node tests with a mocked Foundry (part of the old tests/run.mjs). Run: node --test tests/run-bar.test.mjs
import assert from "node:assert/strict";
import { settle } from "./support/settle.mjs";
import { combat, makeToken, scene, add, T, store, settings, gmUser, asPlayer, L, GT, src, baseSummary, AV, GC, labels, ids, area, goblin, hinder, test } from "./support/run-env.mjs";

// ---------- dismissing the bar ----------
const D = await import("../scripts/dismiss.mjs");
const turnOf = (token, id = "c1") => ({ id, combatant: { token } });
const was = { round: 1, combatantId: "a" }, now = { round: 1, combatantId: "b" };

await test("dismiss: hidden in this combat only; the key's restore brings it back", async () => {
  store.barHidden = null;
  assert.equal(D.isDismissed(combat), false);
  await D.dismiss(combat);
  assert.equal(D.isDismissed(combat), true);
  assert.equal(D.isDismissed({ id: "c2" }), false, "a different combat shows the bar");
  await D.restore();
  assert.equal(D.isDismissed(combat), false);
});
await test("dismiss: a player's bar returns on their own turn only", async () => {
  asPlayer();
  await D.dismiss(combat);
  assert.equal(D.turnRestores(turnOf({ isOwner: true, hasPlayerOwner: true }), was, now), true);
  assert.equal(D.turnRestores(turnOf({ isOwner: false, hasPlayerOwner: false }), was, now), false);
  assert.equal(D.turnRestores(turnOf({ isOwner: true }), now, now), false, "turns renumbered, same turn");
  assert.equal(D.turnRestores(turnOf({ isOwner: true }, "c2"), was, now), false, "another combat's turn");
  game.user = gmUser;
});
await test("dismiss: the GM's bar returns on an NPC turn only", async () => {
  await D.dismiss(combat);
  assert.equal(D.turnRestores(turnOf({ isOwner: true, hasPlayerOwner: false }), was, now), true);
  assert.equal(D.turnRestores(turnOf({ isOwner: true, hasPlayerOwner: true }), was, now), false);
});
await test("dismiss: a new GM suggestion shows a player's bar again, one already seen does not", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pcD", x: 0, y: 0 }));
  pc.isOwner = true;
  canvas.scene.tokens = scene.tokens;
  asPlayer();
  await pc.setFlag("flight-plan", "proposal", { status: "sent", t: 1 });
  await D.dismiss(combat);
  assert.equal(D.isDismissed(combat), true, "suggestion already on screen when hidden");
  await pc.setFlag("flight-plan", "proposal", { status: "draft", t: 2 });
  assert.equal(D.isDismissed(combat), true, "a draft is not shown to the player");
  await pc.setFlag("flight-plan", "proposal", { status: "sent", t: 3 });
  assert.equal(D.isDismissed(combat), false);
  game.user = gmUser;
  assert.equal(D.isDismissed(combat), true, "suggestions do not affect the GM");
  delete canvas.scene.tokens;
});
await test("dismiss: a failing hide from the key reaches the logger", async () => {
  const P = await import("../scripts/panel.mjs");
  const { log } = await import("../scripts/diag.mjs");
  const lg = log();
  const guard = lg.guard;
  const errors = [];
  lg.guard = async (label, fn) => { try { return await fn(); } catch (err) { errors.push([label, err.message]); } };
  store.barHidden = { combatId: "c1", seen: [] };
  game.settings.set = async () => { throw new Error("disk full"); };
  assert.equal(P.onToggleKey(), true, "key consumed");
  await settle();
  assert.deepEqual(errors[0], ["bar show", "disk full"]);
  combat.started = false;
  assert.equal(P.onToggleKey(), false, "no combat: key left alone");
  combat.started = true;
  lg.guard = guard;
});
await test("the bar draws for a token that has a saved plan", async () => {
  const P = await import("../scripts/panel.mjs");
  const { log } = await import("../scripts/diag.mjs");
  const lg = log();
  const saved = { guard: lg.guard, doc: globalThis.document, controlled: canvas.tokens, scene: canvas.scene.tokens };
  const errors = [];
  lg.guard = async (label, fn) => { try { return await fn(); } catch (err) { errors.push([label, err.message]); } };
  let html = "";
  const element = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, querySelector: () => ({ hidden: true, addEventListener() {}, setAttribute() {}, contains: () => false, querySelector: () => null }), querySelectorAll: () => [],
    append() {}, appendChild() {}, prepend() {}, addEventListener() {}, setAttribute() {}, remove() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
    set innerHTML(v) { if (v.includes("fp-main")) html = v; } });
  globalThis.document = { createElement: element, body: element(), getElementById: () => null };
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pcBar", x: 0, y: 0 }));
  canvas.scene.tokens = scene.tokens;
  canvas.tokens = { controlled: [{ document: pc }] };
  store.barHidden = null;
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 100, y: 0, action: "walk" }] }] });
  await P.renderPanel();
  assert.deepEqual(errors, []);
  assert.ok(html.includes('data-fp="go"'), "Next button drawn");
  // 0.23.0 GM bar: Move and Action rows open; goal rows and the Fix menu in the page, hidden; Reaction chip in the header.
  const flat = html.replace(/\s+/g, " ");
  assert.ok(/data-row="move" data-fp-menu="more" hidden[^>]*>[\s\S]*?data-fp="plan"/.test(flat), `Plan path in the Move row under More: ${flat.slice(0, 2500)}`);
  assert.ok(/data-row="g-hurt"(?! data-fp-menu)(?![^>]*hidden)[^>]*>[\s\S]*?data-fp="goal-attack"/.test(flat), "goal rows open, no menu");
  assert.ok(/data-row="speed" data-fp-menu="fix" hidden[^>]*>[\s\S]*?data-fp="plus"/.test(flat), "5 ft in the hidden Fix menu");
  assert.ok(/fp-head">[\s\S]*?data-fp="reaction"/.test(flat), "Reaction chip in the header");
  // 0.39.3: a title strip like a Foundry window: title, menu and close in the strip, not in the name row.
  assert.ok(/fp-titlebar">\s*<span class="fp-title">Flight Plan<\/span>[\s\S]*?data-fp="menu"[\s\S]*?data-fp="dismiss"/.test(flat), "title strip has the title, the menu and close");
  const mainRow = flat.slice(flat.indexOf('class="fp-main"'), flat.indexOf('class="fp-rows"'));
  assert.ok(!mainRow.includes('data-fp="dismiss"') && !mainRow.includes("fp-report"), "no close button and no report row in the name row");
  assert.ok(!flat.includes("fp-grip"), "no grip dots");
  assert.ok(!flat.includes('data-fp="goals"') && flat.includes('data-fp="fix"') && flat.includes('data-fp="more"'), "GM toggles: More and Fix");
  assert.ok(!/data-fp="switch/.test(flat), "no Switch to buttons");
  lg.guard = saved.guard; globalThis.document = saved.doc; canvas.tokens = saved.controlled; canvas.scene.tokens = saved.scene;
});
Object.assign(game.settings, settings); game.user = gmUser;

await test("reach uses where a moving hostile ends up, not where it is drawn (Foundry v14)", async () => {
  const mover = makeToken({ id: "rmover", x: 0, y: 0 });
  const h = makeToken({ id: "rgob", x: 100, y: 0, disposition: -1, owner: false });
  Object.defineProperty(h, "x", { get: () => 400 }); // drawn 3 squares further, still sliding in
  h.elevation = 20; // drawn elevation mid-animation; saved elevation is 0
  const inReach = T.reachTester(mover);
  assert.equal(inReach({ x: 0, y: 0, elevation: 0 }, h), true, "adjacent at its saved square");
  assert.equal(inReach({ x: 1000, y: 0, elevation: 0 }, h), false);
});

await test("live self-test suite is a function usedtp Logger can register", async () => {
  const { suite, dryRunSetup } = await import("../scripts/selftest.mjs");
  assert.equal(typeof suite, "function");
  assert.equal(typeof dryRunSetup, "function", "the shared dry run (usedtp Logger 1.3.0) needs dryRunSetup");
});

await test("a second dry run in the same page is refused: the first one's hooks are still listening", async () => {
  const { dryRunSetup } = await import("../scripts/selftest.mjs");
  globalThis.flightPlanDryRunHooks = true;
  try {
    await assert.rejects(() => dryRunSetup(), /reload/i);
    assert.equal(globalThis.flightPlanDryRun, undefined, "nothing was set up");
  } finally { delete globalThis.flightPlanDryRunHooks; }
});

/* ---- 0.23.0 bar layout (05 section 17a, 17d, 17e, 17h, 17i) ---- */
await test("layout: every data-fp the bar draws has one place", () => {
  const panel = src("panel.mjs");
  const names = new Set([...panel.matchAll(/\baddButton\(\s*"([a-z]+)"/g), ...panel.matchAll(/data-fp="([a-z]+)"/g)].map(m => m[1]));
  for (const drawnByLayout of ["pick", "wait", "choice", "card", "aoemust", "reopen", "aoeok", "aoeskip", "aoeyou", "aoeallies", "aoeally", "aoespot", "triggertext", "menu", "report-error", "report-unclear", "reset-pos", "who", "legendary", "creatures", "ctarget", "ctick"]) names.delete(drawnByLayout); // who: the header name (0.49.0); creatures: title strip; ctarget, ctick: inside a creature row (0.61.0) // choice and card sit in the goal cards (05b 18.0), not in a layout row
  assert.ok(names.size > 50, `found ${names.size} names`);
  const missing = [...names].filter(n => !L.PLACE[n]);
  assert.deepEqual(missing, [], "names with no place");
  assert.ok(!/switch\$\{/.test(panel), "no index-named Switch to buttons (picker instead)");
  const kinds = [...src("hold-bar.mjs").matchAll(/\badd\(\s*"([A-Za-z]+)"/g)].map(m => m[1]);
  assert.equal(kinds.length, 10, `hold kinds: ${kinds}`);
  assert.deepEqual(kinds.filter(k => !L.HOLD_PLACE[k]), [], "hold kinds with no place");
  for (const id of ["fix", "goals", "more"]) assert.ok(!L.PLACE[id], `menu toggle ${id} is drawn by the layout, not placed`);
  assert.equal(L.GOALS, undefined, "the 17i goal list is gone (05b 18.0): goals come from goal-tree.mjs");
  for (const g of GT.GROUPS) assert.ok(L.ROWS[`g-${g.id}`] === g.label, `group row ${g.id} has its label`);
});
const every = [...Object.keys(L.PLACE).filter(fp => L.PLACE[fp] !== "header").map(fp => ({ fp, html: fp })), ...GT.goalItems(GT.goalTree(baseSummary))];
const where = (out, fp) => out.rows.filter(r => r.items.some(i => i.fp === fp));
await test("layout: GM bar puts each button in one row; Fix and Goals are closed but in the page", () => {
  const out = L.layoutBar([...every, { fp: "hold0", place: "now" }, { fp: "reaction" }, { fp: "dismiss" }], { gm: true, planning: false });
  for (const fp of Object.keys(L.PLACE).filter(f => !["what", "target", "travel", "avoid", "edit", "finish", "header", "ask"].includes(L.PLACE[f]))) {
    assert.equal(where(out, fp).length, 1, `${fp} in ${where(out, fp).map(r => r.id)}`);
  }
  assert.deepEqual(out.header.map(i => i.fp), ["reaction", "dismiss"]);
  assert.equal(where(out, "hold0")[0].id, "now");
  const plus = where(out, "plus")[0];
  assert.equal(plus.id, "speed"); assert.equal(plus.menu, "fix"); assert.equal(plus.hidden, true, "Fix closed");
  assert.equal(where(out, "teleport")[0].id, "position");
  assert.equal(where(out, "effects")[0].id, "setup");
  assert.equal(where(out, "goal-attack")[0].hidden, false, "goal rows are never hidden");
  assert.equal(where(out, "goal-attack")[0].menu, null, "goal rows have no menu");
  assert.equal(where(out, "goal-attack")[0].id, "g-hurt");
  assert.equal(`${where(out, "disengage")[0].menu}:${where(out, "disengage")[0].hidden}`, "more:true", "Action row under More");
  assert.equal(`${where(out, "plan")[0].menu}:${where(out, "plan")[0].hidden}`, "more:true", "Move row under More");
  assert.equal(where(out, "go")[0].id, "now");
  assert.deepEqual(out.toggles, ["more", "fix"]);
  const order = out.rows.map(r => r.id);
  assert.deepEqual(order.filter(id => !id.startsWith("g-")), ["now", "move", "action", "speed", "position", "setup"]);
  assert.deepEqual([order[0], order[1].slice(0, 2), order.indexOf("move") > order.lastIndexOf("g-social")], ["now", "g-", true], `goals right after Now: ${order}`);
  assert.ok(!out.rows.some(r => ["what", "target", "travel", "avoid", "edit", "finish", "ask"].includes(r.id) && r.items.length), "no planner or player rows");
  const open = L.layoutBar(every, { gm: true, planning: false, fixOpen: true, moreOpen: true });
  assert.equal(where(open, "plus")[0].hidden, false, "Fix open");
  assert.equal(where(open, "plan")[0].hidden, false, "More open");
  assert.equal(where(open, "goal-hide")[0].id, "g-safe");
});
await test("layout: player bar shows goals; Move, Action and Ask GM stay in the page under More", () => {
  const out = L.layoutBar(every, { gm: false, planning: false });
  assert.deepEqual(out.rows.filter(r => !r.hidden).map(r => r.id), ["now", "g-hurt", "g-hinder", "g-help", "g-away", "g-safe", "g-somewhere", "g-explore", "g-social"]);
  assert.deepEqual(out.rows.filter(r => r.hidden).map(r => `${r.id}:${r.menu}`), ["move:more", "action:more", "ask:more"]);
  assert.equal(where(out, "goal-movement")[0].id, "g-somewhere");
  assert.equal(out.rows.filter(r => r.id === "g-hurt")[0].items.map(i => i.label).join(", "), "Attack");
  assert.equal(out.rows.filter(r => r.id === "g-hurt")[0].label, "Hurt enemies");
  assert.deepEqual(out.toggles, ["more"]);
  assert.equal(where(L.layoutBar(every, { gm: false, planning: false, moreOpen: true }), "back")[0].hidden, false, "More open");
});
await test("layout: planning bar is How, Lower, Raise | Avoid | Set waypoint, Undo ... | Apply last", () => {
  const planned = ["apply", "setpoint", "undo", "how", "avoid", "leg", "raise", "wipe", "lower", "drophere", "bring", "beyond"].map(fp => ({ fp }));
  const out = L.layoutBar(planned, { gm: true, planning: true, fixOpen: true });
  assert.deepEqual(out.rows.map(r => `${r.id}:${r.items.map(i => i.fp).join(",")}`),
    ["now:beyond", "travel:how,raise,lower", "avoid:avoid", "edit:setpoint,undo,leg,wipe,drophere,bring", "finish:apply"]);
  assert.deepEqual(out.rows.map(r => r.label), ["Now", "How", "Avoid", "", ""], "row labels");
  assert.ok(!/<option value="">Auto/.test(src("panel.mjs")), "the travel drop-down is gone (How row instead)");
  assert.ok(out.rows.every(r => !r.hidden), "nothing hidden while planning");
  assert.deepEqual(out.toggles, []);
});
await test("picker: GM rows NPCs and PCs in order; defeated NPCs out; same names numbered; player sees only own", () => {
  const e = [
    { id: "a", name: "Test Goblin", pc: false, owned: true, defeated: false, turn: true },
    { id: "b", name: "Test Fighter", pc: true, owned: true, defeated: false, turn: false },
    { id: "c", name: "Test Goblin", pc: false, owned: true, defeated: false, turn: false },
    { id: "d", name: "Test Wolf", pc: false, owned: true, defeated: true, turn: false },
    { id: "e", name: "Test Rogue", pc: true, owned: true, defeated: true, turn: false }
  ];
  const gm = L.pickerRows(e, { gm: true });
  assert.deepEqual(gm.map(r => `${r.label}: ${r.items.map(i => i.text).join(", ")}`), ["NPCs: Test Goblin, Test Goblin 2", "PCs: Test Fighter, Test Rogue"]);
  assert.equal(gm[0].items[0].turn, true, "whose turn it is is marked");
  const mine = e.map(x => ({ ...x, owned: ["b", "d"].includes(x.id) }));
  assert.deepEqual(L.pickerRows(mine, { gm: false }).map(r => `${r.label}: ${r.items.map(i => i.text).join(", ")}`), ["You run: Test Fighter, Test Wolf"]);
  assert.deepEqual(L.pickerRows(mine.map(x => ({ ...x, owned: x.id === "b" })), { gm: false }), [], "hidden with only one");
});
await test("0.39.3: Error and Unclear are in the title strip menu and the bar is placed after the strip is built", () => {
  const panel = src("panel.mjs");
  assert.ok(/data-fp="report-error"[\s\S]*?Report: Error/.test(panel) && /data-fp="report-unclear"[\s\S]*?Report: Unclear/.test(panel) && /data-fp="reset-pos"[\s\S]*?Reset bar position/.test(panel), "menu items");
  assert.ok(!/reportBar\(/.test(panel) && !/fp-report-slot/.test(panel), "no Error and Unclear row in the name row");
  assert.ok(panel.indexOf("addTitleDrag(el)") > panel.indexOf("el.innerHTML") && panel.indexOf("applyPos(el)") > panel.indexOf("addTitleDrag(el)"), "strip built, then dragged, then placed");
});

/* ---- 0.25.0 How row, Opportunity Attack warning, Avoid row (05 section 17g) ---- */
await test("17g.3 Avoid row: only what the creature has, each with its cost; checked names only", () => {
  const ids = c => AV.avoidOptions(c).map(a => a.id);
  assert.deepEqual(ids({ names: [] }), ["disengage"], "everyone can Disengage");
  assert.equal(AV.avoidOptions({}).find(a => a.id === "disengage").cost, "Action");
  // Names that must not match: the Haste spell on the sheet (only the Haste effect counts), an Eagle beast, "Cunning".
  assert.deepEqual(ids({ names: ["Cunning Action", "Haste", "Eagle", "Cunning"] }), ["disengage", "cunning"]);
  assert.equal(AV.avoidOptions({ names: ["Cunning Action"] })[1].cost, "Bonus Action");
  assert.deepEqual(ids({ names: ["Haste"], effects: ["Haste"] }), ["disengage", "haste"], "Haste effect counts");
  assert.deepEqual(ids({ effects: ["Hasted"] }), ["disengage", "haste"], "dnd5e's Haste spell applies an effect named Hasted");
  assert.deepEqual(ids({ names: ["Patient Defense", "Step of the Wind", "Rage of the Wilds", "Evasive Footwork", "Boon of Speed"] }),
    ["disengage", "patient", "wind", "eagle", "footwork", "escape"]);
  assert.equal(AV.avoidOptions({ names: ["Evasive Footwork"] })[1].cost, "Bonus Action, 1 Superiority Die");
  assert.deepEqual(ids({ effects: ["Conjure Woodland Beings"] }), ["disengage", "woodland"]);
  // NPCs (17g.5): Nimble Escape, Flyby (a "(Bat)" suffix is the same trait), Agile Movement is not Flyby or anything.
  assert.deepEqual(ids({ names: ["Nimble Escape", "Flyby (Bat)", "Agile Movement"] }), ["disengage", "nimble", "flyby"]);
  const tp = AV.avoidOptions({ teleports: [{ id: "misty-step", name: "Misty Step", range: 30, cost: "Bonus Action, level 2 spell slot" }, { id: "x", name: "Odd Step", range: 15 }] });
  assert.deepEqual(tp.slice(1), [
    { id: "tp:misty-step", label: "Teleport: Misty Step (30 ft)", cost: "Bonus Action, level 2 spell slot", kind: "teleport", how: "tp:misty-step" },
    { id: "tp:x", label: "Teleport: Odd Step (15 ft)", cost: "see the sheet", kind: "teleport", how: "tp:x" }]);
  assert.equal(AV.activationCost("bonus", 2), "Bonus Action, level 2 spell slot");
  assert.equal(AV.activationCost("action", 0), "Action");
  assert.equal(AV.activationCost("none", 0), null);
  for (const a of AV.AVOID) assert.ok(a.page && a.cost && a.label, `rule ${a.id} cites a page`);
});
await test("17j core: thoughtReachCore gives the picked reach for a kind, 5 ft with no pick", () => {
  assert.equal(AV.thoughtReachCore({}, "ogre"), 5, "no pick");
  assert.equal(AV.thoughtReachCore({ ogre: 10 }, "ogre"), 10, "picked kind");
  assert.equal(AV.thoughtReachCore({ ogre: 10 }, "goblin"), 5, "another kind");
  assert.equal(AV.thoughtReachCore(undefined, "ogre"), 5, "no flag at all");
});
await test("17g.2 and 17g.4: warning and route words", () => {
  assert.equal(AV.PLAYER_REACH, 5, "players assume 5 ft reach");
  assert.equal(AV.warningText(["Test Goblin", "Test Ally"]), "This path provokes an Opportunity Attack: Test Goblin, Test Ally.");
  assert.equal(AV.warningText([]), "");
  const pts = [{ action: "walk" }, { action: "walk" }, { action: "jump", fpJump: "high" }, { action: "blink", fpTeleport: { id: "misty-step" } }, { action: "blink", fpTeleport: { id: "y", name: "Shadow Step" } }];
  assert.equal(AV.howText(pts, id => (id === "misty-step" ? "Misty Step" : "?")), "Walk, High Jump, Teleport: Misty Step, Teleport: Shadow Step");
  assert.equal(AV.routeLine({ how: "Walk" }), "Walk");
  assert.equal(AV.routeLine({ how: "Climb", avoid: { label: "Disengage", cost: "Action" }, note: "rope" }), "Climb · Avoid: Disengage, Action · Note: rope");
});

// ---------- 17i lit squares (0.26.0, B51) ----------
const weapon = (name, type, range, extra = {}) => ({ id: name, name, type: "weapon", system: { equipped: true, type: { value: type, baseItem: extra.base }, range: { units: "ft", ...range }, activities: [] , ...extra.sys } });
const spell = (name, range, { attack = false, template = "" } = {}) => ({ id: name, name, type: "spell", system: { range, target: { template: { type: template } }, activities: attack ? [{ type: "attack", attack: { type: { value: "ranged" } }, damage: { parts: [{}] } }] : [{ type: "heal" }] } });
const longbow = GC.useOf(weapon("Longbow", "martialR", { value: 150, long: 600 }));
const handXbow = GC.useOf(weapon("Hand Crossbow", "simpleR", { value: 30, long: 120 }, { base: "handcrossbow" }));
const fireBolt = GC.useOf(spell("Fire Bolt", { units: "ft", value: "120" }, { attack: true }));
const cure = GC.useOf(spell("Cure Wounds", { units: "touch" }));
await test("17i range rules: long range, enemy within 5 ft, and the three feats (PHB pp36, 276, 256, 262, 263)", () => {
  const none = new Set();
  const shade = (use, d, o = {}) => GC.shadeFor("range", { use, feet: d, ...o })?.shade ?? null;
  assert.equal(shade(longbow, 100), "green");
  assert.equal(shade(longbow, 300), "amber");
  assert.equal(GC.shadeFor("range", { use: longbow, feet: 300 }).why, "long range: Disadvantage");
  assert.equal(shade(longbow, 700), null);
  assert.equal(shade(longbow, 100, { enemyNear: true }), "amber");
  assert.equal(shade(longbow, 100, { clear: false }), null, "no line of sight: not lit");
  const sharp = GC.featsOf(["Sharpshooter"]);
  assert.equal(shade(longbow, 300, { feats: sharp }), "green", "Sharpshooter: long range");
  assert.equal(shade(longbow, 100, { feats: sharp, enemyNear: true }), "green", "Sharpshooter: within 5 ft");
  const xbow = GC.featsOf(["Crossbow Expert"]);
  assert.equal(shade(handXbow, 20, { enemyNear: true }), "amber", "hand crossbow without the feat");
  assert.equal(shade(handXbow, 20, { feats: xbow, enemyNear: true }), "green", "Crossbow Expert with a crossbow");
  assert.equal(shade(longbow, 20, { feats: xbow, enemyNear: true }), "amber", "Crossbow Expert with a Longbow");
  const sniper = GC.featsOf(["Spell Sniper"]);
  assert.deepEqual(GC.rangeOf(fireBolt, "range", sniper), { max: 180, normal: null });
  assert.deepEqual(GC.rangeOf(fireBolt, "range", none), { max: 120, normal: null });
  assert.equal(shade(fireBolt, 10, { feats: sniper, enemyNear: true }), "green", "Spell Sniper: within 5 ft");
  assert.deepEqual(GC.rangeOf(cure, "next", sniper), { max: 5, normal: null }, "touch stays 5 ft");
  assert.equal(GC.featsOf(["Sharpshooter Training", "Spell Sniperish"]).size, 0, "names that must not match");
  const healWord = GC.useOf(spell("Healing Word", { units: "ft", value: "60" }));
  assert.equal(shade(healWord, 30, { enemyNear: true }), "green", "no attack roll: no Disadvantage within 5 ft");
});
await test("17i uses: melee and touch for Get next to, ranged for Get in range; unequipped and area left out", () => {
  const items = [
    weapon("Longsword", "martialM", { value: null, long: null, reach: 5 }), weapon("Longbow", "martialR", { value: 150, long: 600 }),
    { ...weapon("Dagger", "simpleM", { value: 20, long: 60, reach: 5 }), system: { ...weapon("Dagger", "simpleM", { value: 20, long: 60, reach: 5 }).system, equipped: false } },
    spell("Fire Bolt", { units: "ft", value: "120" }, { attack: true }), spell("Cure Wounds", { units: "touch" }),
    spell("Fireball", { units: "ft", value: "150" }, { template: "sphere" }), spell("Shield", { units: "self" })
  ];
  const uses = items.map(i => GC.useOf(i, { character: true }));
  assert.equal(GC.usesForGoal(uses, "next").map(u => u.name).join(", "), "Longsword", "a healing touch spell is not an attack (05 22.1)");
  assert.equal(GC.usesForGoal(uses, "range").map(u => u.name).join(", "), "Longbow, Fire Bolt");
  const npcDagger = GC.useOf(items[2], { character: false });
  assert.equal(npcDagger.melee && npcDagger.ranged, true, "an NPC's thrown dagger is both");
  assert.equal(GC.useOf(weapon("Glaive", "martialM", { reach: 10 })).reach, 10);
  const bite = { id: "b", name: "Bite", type: "weapon", system: { type: { value: "natural" }, range: { reach: 5 }, activities: [{ type: "attack", attack: { type: { value: "melee" } } }] } };
  assert.equal(GC.useOf(bite, { character: false }).melee, true, "natural weapon read from its attack activity");
});
await test("17i other goals and the goal in words", () => {
  assert.equal(GC.shadeFor("next", { use: { reach: 5 }, feet: 5 }).shade, "lit");
  assert.equal(GC.shadeFor("next", { use: { reach: 5 }, feet: 10 }), null);
  assert.equal(GC.shadeFor("away", { inReach: true }), null);
  assert.equal(GC.shadeFor("away", { inReach: false }).shade, "lit");
  assert.equal(GC.shadeFor("hide", { seen: true }), null);
  assert.equal(GC.shadeFor("hide", { seen: false }).shade, "lit");
  assert.equal(GC.shadeFor("retreat", { seen: true }).shade, "amber");
  assert.equal(GC.shadeFor("retreat", { seen: false }).shade, "green");
  assert.equal(GC.shadeFor("retreat", { inReach: true }), null);
  assert.equal(GC.shadeFor("protect", { feet: 5 }).shade, "lit");
  assert.equal(GC.shadeFor("protect", { feet: 10 }), null);
  assert.equal(GC.shadeFor("there", {}), null, "Go there lights nothing");
  assert.equal(GC.goalLine({ id: "attack", label: "Attack", use: "Longbow", target: "Test Goblin" }), "Goal: Attack Test Goblin with Longbow");
  assert.equal(GC.goalLine({ id: "protect", label: "Protect an ally", target: "Test Ally" }), "Goal: Protect an ally: Test Ally");
  assert.equal(GC.goalLine({ id: "retreat", label: "Retreat" }), "Goal: Retreat");
  assert.equal(GC.goalLine({ id: "next", label: "Get next to", use: "Longsword", target: "Test Goblin" }), "Goal: Get next to Test Goblin with Longsword", "a plan saved by 0.26 still reads");
  assert.equal(GC.goalLine(null), "");
  assert.equal(AV.routeLine({ how: "Walk", goal: "Goal: Break away" }), "Walk · Goal: Break away");
  assert.deepEqual(Object.keys(GC.LIT_GOALS), ["attack", "baAttack", "retreat", "hide", "protect"]); // 0.48.0: Bonus Action attack lights squares
  assert.equal(GC.modeOf("attack", { melee: true, ranged: false }), "next");
  assert.equal(GC.modeOf("attack", { melee: false, ranged: true }), "range");
  assert.equal(GC.modeOf("attack", { melee: true, ranged: true }), "next", "thrown melee weapon: reach first");
  assert.equal(GC.modeOf("retreat"), "retreat");
  assert.deepEqual(GC.DASH_GOALS, ["attack"], "the With row Dash toggle goes with Attack only: Retreat has its own Dash row (05 22.4)");
  assert.ok(src("panel.mjs").includes("DASH_GOALS.includes(g.id)"), "the bar uses that list");
  assert.equal(GC.modeOf("movement"), null, "Movement lights nothing");
  assert.equal(GC.modeOf("attack", null), null, "Attack lights nothing until a weapon is picked");
});
await test("17i goals.mjs loads; the bar status for lit squares", async () => {
  const GO = await import("../scripts/goals.mjs");
  assert.equal(GO.litText(null), "");
  assert.equal(GO.litText([{ shade: "lit" }]), "1 square lit. Click one.");
  assert.equal(GO.litText([{ shade: "green" }, { shade: "amber", why: "long range: Disadvantage" }]), "2 squares lit (1 amber: long range: Disadvantage). Click one.");
  assert.ok(GO.litText([]).startsWith("No square serves this goal"));
  assert.deepEqual(GO.targetsFor({ parent: { tokens: [] } }, "away"), [], "a goal without a target lists nobody");
});
await test("18.10 planning bar: Set waypoint only with an end square, then Undo, New leg, Start over, Apply (primary)", () => {
  const panel = src("panel.mjs");
  const add = name => panel.indexOf(`addButton("${name}"`);
  assert.ok(add("setpoint") > 0 && add("setpoint") < add("undo") && add("undo") < add("leg") && add("leg") < add("wipe") && add("wipe") < add("apply"), "order in the planning bar");
  assert.match(panel, /if \(endSquare\(\)\) addButton\("setpoint"/, "Set waypoint only while there is an end square");
  assert.match(panel, /addButton\("undo", "[^"]+", "Undo",/, "label Undo");
  assert.match(panel, /addButton\("apply", "[^"]+", "Apply",.*"fp-primary"\)/, "Apply is primary");
  assert.match(panel, /on\("setpoint", \(\) => setPoint\(\)\);/);
  assert.match(panel, /on\("apply", \(\) => stopPlanning\(true, \{ applied: true \}\)\);/);
  assert.ok(!/addButton\("done"|on\("done"/.test(panel), "no Done button");
  assert.ok(panel.includes("Press Apply before you select another token."), "reminder");
  assert.ok(panel.includes("Click a square: end square. Click it again or Set waypoint to lock it. Right-click or Backspace: Undo. Enter: Apply."), "status line");
});
await test("17i bar names: With, Target and Dash each have one place", () => {
  assert.equal(L.PLACE.use, "what");
  assert.equal(L.PLACE.aim, "target");
  assert.equal(L.PLACE.goaldash, "what");
  const lay = L.layoutBar([{ fp: "use" }, { fp: "aim" }, { fp: "goaldash" }, { fp: "apply" }], { gm: false, planning: true });
  assert.deepEqual(lay.rows.map(r => r.id), ["what", "target", "finish"]);
});


/* ---- 05 29.1 and 29.2 (B68 release 29A): the With row, Attack 1 of N and the next attack on the bar ---- */
await test("29 bar: mastery words, Attack 1 of 2, and after Apply the turn row with If you hit and Attack 2 of 2 until the turn passes", async () => {
  const P = await import("../scripts/panel.mjs");
  const PL = await import("../scripts/planner.mjs");
  const { log } = await import("../scripts/diag.mjs");
  const lg = log();
  const saved = { guard: lg.guard, doc: globalThis.document, controlled: canvas.tokens, scene: canvas.scene.tokens, combatant: combat.combatant, get: game.settings.get };
  // The GM plans for a player's token here: with "GM can propose paths" on, Apply only suggests.
  game.settings.get = (m, k) => (k === "gmProposals" ? false : saved.get(m, k));
  const errors = [];
  lg.guard = async (label, fn) => { try { return await fn(); } catch (err) { errors.push([label, err.message]); } };
  let html = "";
  const element = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, querySelector: () => ({ hidden: true, addEventListener() {}, setAttribute() {}, contains: () => false, querySelector: () => null }), querySelectorAll: () => [],
    append() {}, appendChild() {}, prepend() {}, addEventListener() {}, setAttribute() {}, remove() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
    set innerHTML(v) { if (v.includes("fp-main")) html = v; } });
  const noop = () => new Proxy(function () {}, { set: () => true, get: (o, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : k === "children" ? [] : noop()), apply: () => noop(), construct: () => noop() });
  try {
    globalThis.document = { createElement: element, body: element(), getElementById: () => null, addEventListener() {}, removeEventListener() {} };
    Object.assign(canvas, { app: { view: noop() }, interface: noop(), stage: noop() });
    globalThis.PIXI = noop();
    window.removeEventListener ??= () => {};
    scene.tokens.length = 0; combat.combatants.length = 0;
    canvas.scene.tokens = scene.tokens; canvas.tokens = { controlled: [] };
    await P.renderPanel();
    const weapon = (id, name, mastery) => ({ id, name, type: "weapon", system: { equipped: true, mastery, type: { value: "martialM", baseItem: name.toLowerCase() }, properties: [], range: { reach: 5 }, activities: [{ type: "attack", attack: { type: { value: "melee" } } }] } });
    const items = [weapon("wh", "Warhammer", "push"), weapon("cl", "Club", "slow"), { id: "ea", name: "Extra Attack", type: "feat", system: {} }];
    const pc = add(makeToken({ id: "pc29", x: 0, y: 0, weapons: items }));
    const gob = add(makeToken({ id: "gob29", x: 100, y: 0, disposition: -1, owner: false }));
    gob.name = "Test Goblin";
    pc.isOwner = true;
    pc.actor.system.traits = { weaponProf: { mastery: { value: new Set(["warhammer"]) } } };
    scene.tokens.get = id => scene.tokens.find(x => x.id === id);
    canvas.scene.tokens = scene.tokens;
    canvas.tokens = { controlled: [{ document: pc }] };
    store.barHidden = null;
    combat.combatant = { tokenId: pc.id, token: pc };
    const flat = () => html.replace(/\s+/g, " ");
    const useRow = id => new RegExp(`<button[^>]*data-use="${id}"[\\s\\S]*?</button>`).exec(flat())?.[0] ?? "";
    const open = async () => { PL.startPlanning(pc, () => {}); PL.setGoal("attack"); await P.renderPanel(); };

    await open();
    assert.deepEqual(errors, []);
    assert.ok(useRow("wh").includes('<small class="fp-l3">Push: hit, push it up to 10 ft away (Large or smaller)</small>'), useRow("wh"));
    assert.ok(useRow("cl") && !useRow("cl").includes("fp-l3"), `not mastered, no third line: ${useRow("cl")}`);
    assert.ok(flat().includes('<span class="fp-pill">With what · Attack 1 of 2</span>'), flat().slice(flat().indexOf('data-row="what"'), 400 + flat().indexOf('data-row="what"')));

    const chips = () => [...flat().matchAll(/<span class="fp-step-label">([^<]*)<\/span>/g)].map(m => m[1]);
    const rowAt = () => flat().indexOf('data-fp="turnrow"');
    // Esc saves the path but is not an attack.
    PL.setGoalUse("wh"); PL.setGoalTarget(gob.id);
    await PL.stopPlanning(true);
    await P.renderPanel();
    assert.deepEqual(chips(), [], "no step without Apply");
    // The row is there on the creature's turn, above the question, with nothing in it yet.
    assert.ok(rowAt() >= 0 && rowAt() < flat().indexOf("data-fp-ask"), "turn row above What do you want to do?");
    assert.ok(flat().includes("Action left · Bonus Action left · Reaction left ·"), "budget line");

    await open();
    assert.ok(!flat().includes('data-fp="turnrow"'), "not drawn while planning");
    PL.setGoalUse("wh"); PL.setGoalTarget(gob.id);
    // 29.5: the lit squares of an open step come from where the target is now.
    const litFor = PL.session.litKey;
    assert.ok(litFor, "lit squares worked out for the pick");
    gob._source.x += 100;
    PL.refreshPlanner();
    assert.notEqual(PL.session.litKey, litFor, "worked out again after the target moved");
    gob._source.x -= 100;
    PL.refreshPlanner();
    await PL.stopPlanning(true, { applied: true });
    await P.renderPanel();
    assert.deepEqual(errors, []);
    assert.deepEqual(chips(), ["Attack 1 of 2, Test Goblin", "Next: If you hit: Push 10 ft", "Attack 2 of 2, Test Goblin"]);
    assert.ok(!flat().includes('data-fp="nextattack"'), "the turn row replaces the 29A button");
    const chip = n => flat().split('<div class="fp-step ')[n + 1];
    assert.ok(chip(0).includes("fa-check") && !chip(0).includes('data-fp="stepx"'), "a done step has a check and no x");
    assert.ok(chip(1).includes('data-fp="stepx"') && chip(2).includes('data-fp="stepx"'), "steps still to do can be removed");

    // Pressing a step still to do opens its goal with the picks kept, and the pill counts on.
    const TU = await import("../scripts/turn.mjs");
    const third = TU.turnView(pc).steps[2];
    await TU.openStep(pc, third.id);
    assert.equal(PL.session.goal, "attack");
    assert.equal(PL.session.pick.use, "wh");
    assert.equal(PL.session.pick.target, gob.id);
    await P.renderPanel();
    assert.ok(flat().includes("With what · Attack 2 of 2"), "the second attack");
    await PL.stopPlanning(true, { applied: true });
    await P.renderPanel();
    assert.deepEqual(chips(), ["Attack 1 of 2, Test Goblin", "Next: If you hit: Push 10 ft", "Attack 2 of 2, Test Goblin"]);

    // Removing the If you hit step.
    await TU.removeFromTurn(pc, TU.turnView(pc).steps[1].id);
    await P.renderPanel();
    assert.deepEqual(chips(), ["Attack 1 of 2, Test Goblin", "Attack 2 of 2, Test Goblin"]);

    // A player who does not own the creature gets no row for it (29: players see only their own).
    const TP = await import("../scripts/turn-panel.mjs");
    asPlayer(); pc.isOwner = false;
    const theirs = TP.turnRow(pc);
    pc.isOwner = true;
    const own = TP.turnRow(pc);
    game.user = gmUser;
    assert.equal(theirs, "", "no row for a creature the viewer does not own");
    assert.ok(own.includes('data-fp="turnrow"'), "the owner gets it");

    // A new round: the row and the count start over.
    combat.round = 2;
    await P.renderPanel();
    assert.deepEqual(chips(), [], "cleared at the next turn");

    // Another creature's turn: no row, nothing recorded.
    combat.combatant = { tokenId: gob.id, token: gob };
    await open();
    PL.setGoalUse("wh"); PL.setGoalTarget(gob.id);
    await PL.stopPlanning(true, { applied: true });
    await P.renderPanel();
    assert.ok(!flat().includes('data-fp="turnrow"'), "no row off turn");
    combat.combatant = { tokenId: pc.id, token: pc };
    await P.renderPanel();
    assert.deepEqual(chips(), [], "not on its turn");

    // One attack: no count, no row.
    items.splice(2, 1);
    await open();
    assert.ok(!flat().includes("Attack 1 of"), "no pill with one attack");
    PL.setGoalUse("wh"); PL.setGoalTarget(gob.id);
    combat.round = 3;
    await PL.stopPlanning(true, { applied: true });
    await P.renderPanel();
    assert.deepEqual(chips(), ["Attack, Test Goblin", "Next: If you hit: Push 10 ft"]);
    assert.deepEqual(errors, []);
  } finally {
    await PL.stopPlanning(false);
    combat.round = 1; combat.combatant = saved.combatant; game.settings.get = saved.get; delete scene.tokens.get;
    delete globalThis.PIXI; delete canvas.app; delete canvas.interface; delete canvas.stage; lg.guard = saved.guard; globalThis.document = saved.doc; canvas.tokens = saved.controlled; canvas.scene.tokens = saved.scene;
  }
});
