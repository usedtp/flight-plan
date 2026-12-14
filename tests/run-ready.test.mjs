// Node tests with a mocked Foundry (part of the old tests/run.mjs). Run: node --test tests/run-ready.test.mjs
import assert from "node:assert/strict";
import { combat, R, GT, labels, ids, test } from "./support/run-env.mjs";

// ---- B69 Ready any action (05 section 23) ----
const readyFighter = (o = {}) => ({ canReady: true, spells: [], items: [{ name: "Longsword", kind: "weapon" }], ...o });
await test("B69 When shown: the steps end with When, then The path; rows are Now (picked) and Ready", () => {
  const labels = GT.stepsFor("attack", "single", { name: "Longsword" }, readyFighter()).map(s => s.label);
  assert.deepEqual(labels.slice(-2), ["When", "The path"], labels.join(" | "));
  assert.deepEqual(GT.whenRows().map(r => r.label), ["Now", "Ready"]);
  assert.deepEqual(GT.whenRows().map(r => r.line2), ["your Action this turn", "your Reaction when the trigger happens"]);
  assert.equal(GT.whenRows()[0].id, GT.WHEN_DEFAULT);
});
await test("B69 When not shown: Reaction used, Bonus Action attack, Healing Word, Dodge, Arms of Hadar", () => {
  const ids = (...a) => GT.stepsFor(...a).map(s => s.id);
  const now = { combat: true, ownTurn: true, reactionUsed: null, cantReact: null };
  assert.equal(GT.canReadyNow(now), true);
  assert.equal(GT.canReadyNow({ ...now, reactionUsed: "Shield" }), false);
  assert.equal(GT.canReadyNow({ ...now, cantReact: "Arms of Hadar" }), false);
  assert.equal(GT.canReadyNow({ ...now, combat: false }), false);
  assert.equal(GT.canReadyNow({ ...now, ownTurn: false }), false);
  assert.ok(ids("attack", "single", null, readyFighter()).includes("when"), "control: it is there when allowed");
  assert.ok(!ids("attack", "single", null, readyFighter({ canReady: false })).includes("when"));
  assert.ok(!ids("baAttack", "Shortsword", null, readyFighter()).includes("when"));
  assert.ok(!ids("healing", "single", { name: "Healing Word", action: "Bonus Action" }, readyFighter()).includes("when"));
  assert.ok(!ids("dodge", null, null, readyFighter()).includes("when"));
  for (const g of ["retreat", "sneakAway", "hazard", "escape", "standUp", "mount", "dismount", "hide", "cover"]) assert.ok(!ids(g, null, null, readyFighter()).includes("when"), g);
  assert.deepEqual(ids("movement", "walk", null, readyFighter()), ["how", "when", "path", "rest"]);
  assert.deepEqual(ids("control", "single", { name: "Hold Person", action: "Action" }, readyFighter()), ["targets", "range", "movement", "when", "rest"]);
});
await test("B69 Ready on a spell: it is held with Concentration, and the old Concentration ends", () => {
  assert.deepEqual(GT.readyWarnings("Hold Person", { concentratingOn: "Bless" }),
    ["Ready holds Hold Person with Concentration until your next turn", "Bless will end"]);
  assert.deepEqual(GT.readyWarnings("Hold Person", { concentratingOn: null }), ["Ready holds Hold Person with Concentration until your next turn"]);
});
await test("B69 ready flag: from the picks, and a 0.16.0 flag reads as a move", async () => {
  const R = await import("../scripts/ready-core.mjs");
  const made = R.readyFrom({ goal: "attack", choice: "single", weapon: "Longsword", use: "Item.x", trigger: { type: "reach" } });
  assert.deepEqual({ kind: made.kind, goal: made.goal, label: made.label, use: made.use, trigger: made.trigger },
    { kind: "action", goal: "attack", label: "Longsword attack", use: "Item.x", trigger: { type: "reach" } });
  assert.equal(R.readyFrom({ goal: "control", card: "Hold Person", trigger: { type: "reach" } }).label, "Hold Person");
  assert.equal(R.readyFrom({ goal: "movement", trigger: { type: "reach" } }).label, "move");
  assert.equal(R.readyFrom({ goal: "movement", trigger: { type: "reach" } }).kind, "move");
  assert.equal(R.readyFrom({ goal: "help", choice: "check", trigger: { type: "text", text: "the door opens" } }).label, "Help");
  const a = { x: 1, y: 2 };
  const old = R.normalizeReady({ waypoints: [a], trigger: "door" });
  assert.deepEqual({ kind: old.kind, waypoints: old.waypoints, trigger: old.trigger }, { kind: "move", waypoints: [a], trigger: { type: "text", text: "door" } });
  assert.equal(R.normalizeReady(null), null);
});
await test("B69 enters reach: the first square inside; a teleport's landing; not an ally; not unseen", async () => {
  const R = await import("../scripts/ready-core.mjs");
  const readier = { id: "r", x: 0 };
  const inReach = (step, h) => Math.abs(step.x - h.x) <= 5;
  const walk = [20, 15, 10, 5].map(x => ({ x }));
  const at = (steps, o = {}) => [...R.readyStops(steps, [readier], { inReach, hostile: () => true, sees: () => true, end: steps.length - 1, ...o }).keys()];
  assert.deepEqual(at(walk), [3]);
  assert.deepEqual(at([{ x: 60 }, { x: 5, action: "blink" }]), [1]);
  assert.deepEqual(at(walk, { hostile: () => false }), []);
  assert.deepEqual(at(walk, { sees: () => false }), []);
});

// ---- B124 Readied actions list (05 section 25) ----
const reachSword = { kind: "action", goal: "attack", label: "Longsword attack", trigger: { type: "reach" } };
const doorBow = { kind: "action", goal: "attack", label: "Shortbow attack", trigger: { type: "text", text: "the door opens" } };
const entry = (name, playerOwned, turnIndex, ready) => ({ tokenUuid: `Scene.s1.Token.${name.replace(/ /g, "")}`, id: name.replace(/ /g, ""), name, playerOwned, turnIndex, ready });
const readiedToken = (name, ready, { isOwner = true } = {}) => ({ id: name.replace(/ /g, ""), uuid: `Scene.s1.Token.${name.replace(/ /g, "")}`, name, isOwner, getFlag: (m, k) => (k === "ready" ? ready : undefined) });
const sample = () => [entry("Test Fighter", true, 2, reachSword), entry("Goblin 2", false, 1, doorBow),
  entry("Goblin 1", false, 0, { kind: "action", goal: "help", label: "Help", trigger: { type: "text", text: "x" } }),
  entry("Test Cleric", true, null, reachSword)];
/** The text a person reads: tags out, one line per block. */
const words = html => html.replace(/<\/(div|button|span)>/g, "$&\n").replace(/<[^>]*>/g, "").split("\n").map(l => l.trim()).filter(Boolean);
const rowsOf = html => [...html.matchAll(/data-row="([^"]+)"/g)].map(m => m[1]);

await test("B124 readiedList: players and NPCs, by turn then name, the combatant-less last", async () => {
  const R = await import("../scripts/ready-core.mjs");
  const out = R.readiedList(sample());
  assert.deepEqual(out.players.map(l => l.name), ["Test Fighter", "Test Cleric"]);
  assert.deepEqual(out.npcs.map(l => l.name), ["Goblin 1", "Goblin 2"]);
  assert.equal(out.players[0].text, "Test Fighter: Longsword attack. When an enemy enters their reach");
  assert.equal(out.npcs[1].text, "Goblin 2: Shortbow attack. When the door opens");
  const same = R.readiedList([entry("Zed", false, 1, doorBow), entry("Ann", false, 1, doorBow)]);
  assert.deepEqual(same.npcs.map(l => l.name), ["Ann", "Zed"], "same turn: by name");
});

await test("B124 player words", async () => {
  const R = await import("../scripts/ready-core.mjs");
  assert.equal(R.playerReadiedText(reachSword), "Longsword attack. When an enemy enters your reach");
  assert.equal(R.playerReadiedText(doorBow), "Shortbow attack. When the door opens");
});

await test("B124 GM rows: two folding rows, Waiting open, Readied closed, only when there is something", async () => {
  const P = await import("../scripts/ready-panel.mjs");
  const waiting = [{ id: "m1", text: "Route: Test Fighter", buttons: [{ action: "fp-route-yes", label: "Approve" }] }];
  const bar = (o = {}) => P.readiedBar(readiedToken("Test Cleric", null), { gm: true, waiting, entries: sample, layout: "rows", view: "line", folds: {}, ...o });
  const closed = bar().top;
  assert.match(closed, /data-fp="fold-wait" aria-expanded="true"/);
  assert.match(closed, /data-fp="fold-readied" aria-expanded="false"/);
  assert.ok(words(closed).includes("Waiting for you (1)") && words(closed).includes("Readied (4)"), words(closed).join(" | "));
  assert.deepEqual(rowsOf(closed).filter(r => r !== "fold-wait" && r !== "fold-readied"), ["wait"], "Readied closed: no readied lines");
  const open = bar({ folds: { readied: true, wait: false } }).top;
  assert.deepEqual(rowsOf(open).filter(r => r === "wait"), [], "Waiting closed: no wait lines");
  assert.equal(rowsOf(open).filter(r => r === "readied-gm").length, 4);
  assert.ok(open.indexOf(">Players<") > 0 && open.indexOf(">Players<") < open.indexOf(">NPCs<"), "Players then NPCs");
  assert.match(open, /data-fp-list="readied"/);
  const npcOnly = bar({ entries: () => [sample()[1]], folds: { readied: true }, waiting: [] }).top;
  assert.ok(!npcOnly.includes(">Players<") && npcOnly.includes(">NPCs<"), "a subhead only with lines");
  assert.ok(!npcOnly.includes("fold-wait"), "no Waiting row with nothing waiting");
  assert.equal(bar({ waiting: [], entries: () => [] }).top, "", "nothing: nothing drawn");
  for (const label of ["Show", "Now", "Let go"]) assert.ok(words(open).includes(label), label);
});

await test("B124 GM box: one list, waiting then players then NPCs, no fold rows", async () => {
  const P = await import("../scripts/ready-panel.mjs");
  const waiting = [{ id: "m1", text: "Route: Test Fighter", buttons: [] }];
  const { top } = P.readiedBar(readiedToken("Test Cleric", null), { gm: true, waiting, entries: () => sample().slice(0, 2), layout: "box", view: "line", folds: {} });
  assert.equal(top.split("data-fp-list=").length - 1, 1, "one list");
  // 05 26.2: the name is its own click part; the line reads the same.
  const read = top.replace(/<span class="fp-showname"[^>]*>([^<]*)<\/span>/g, "$1");
  const order = [read.indexOf("Route: Test Fighter"), read.indexOf(">Readied: players<"), read.indexOf("Test Fighter: Longsword"), read.indexOf(">Readied: NPCs<"), read.indexOf("Goblin 2: Shortbow")];
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), order.join(","));
  assert.ok(!top.includes("fold-"), "no fold buttons");
  assert.equal(P.readiedBar(readiedToken("Test Cleric", null), { gm: true, waiting: [], entries: () => [], layout: "box", view: "line", folds: {} }).top, "");
});

await test("B124 a player sees only their own: no GM list, its own line with Now", async () => {
  const P = await import("../scripts/ready-panel.mjs");
  const entries = () => { throw new Error("the GM list was asked for a player"); };
  const opts = { gm: false, waiting: [], entries, layout: "rows", view: "line", folds: {} };
  const out = P.readiedBar(readiedToken("Test Fighter", reachSword), opts);
  assert.equal(out.top, "");
  assert.equal(out.suffix, "");
  assert.deepEqual(rowsOf(out.row), ["readied"]);
  assert.deepEqual(words(out.row), ["Readied", "Longsword attack. When an enemy enters your reach", "Now"]);
  assert.equal(out.row.split('data-fp="readied"').length - 1, 1);
  assert.equal(P.readiedBar(readiedToken("Test Fighter", reachSword), { ...opts, planning: true }).row, "", "no Now button while a path is being drawn");
  assert.equal(P.readiedBar(readiedToken("Test Fighter", null), opts).row, "", "nothing readied");
  assert.equal(P.readiedBar(readiedToken("Goblin 2", doorBow, { isOwner: false }), opts).row, "", "another creature's");
});

await test("B124 short mark: on the name line, trigger as the title, no row", async () => {
  const P = await import("../scripts/ready-panel.mjs");
  const out = P.readiedBar(readiedToken("Test Fighter", reachSword), { gm: false, waiting: [], entries: () => [], layout: "rows", view: "mark", folds: {} });
  assert.equal(out.row, "");
  assert.match(out.suffix, /title="When an enemy enters your reach"/);
  assert.equal(out.suffix.replace(/<[^>]*>/g, ""), " · Readied: Longsword attack");
});

await test("B124 settings: each browser's own, rows and line by default", async () => {
  const P = await import("../scripts/ready-panel.mjs");
  const made = {};
  const keep = game.settings.register;
  game.settings.register = (m, k, d) => { made[k] = d; };
  try { P.registerReadySettings(); } finally { if (keep) game.settings.register = keep; else delete game.settings.register; }
  assert.deepEqual(Object.keys(made).sort(), ["barFolds", "gmReadiedLayout", "playerReadiedView"]);
  for (const d of Object.values(made)) assert.equal(d.scope, "client");
  assert.equal(made.gmReadiedLayout.default, "rows");
  assert.deepEqual(Object.keys(made.gmReadiedLayout.choices), ["rows", "box"]);
  assert.equal(made.playerReadiedView.default, "line");
  assert.deepEqual(Object.keys(made.playerReadiedView.choices), ["line", "mark"]);
  assert.equal(made.barFolds.config, false);
  assert.deepEqual(made.barFolds.default, { wait: true, readied: false });
});

await test("B69 AoE: the When card waits for the picked spot, so the AoE steps keep the bar short", () => {
  assert.equal(GT.whenOpen(null), true, "not an AoE");
  assert.equal(GT.whenOpen({ step: "allies", picks: { spot: null } }), false);
  assert.equal(GT.whenOpen({ step: "spots", picks: { spot: null } }), false);
  assert.equal(GT.whenOpen({ step: "spots", picks: { spot: 0 } }), true);
});

await test("FP-2: bar redraws in one burst share one draw; FP-8: self-test code is not imported at load; FP-9: render guards don't toast", async () => {
  const P = await import("../scripts/panel.mjs");
  const a = P.renderPanel(), b = P.renderPanel(), c = P.renderPanel();
  assert.ok(a === b && b === c, "one pending draw for three calls");
  await a;
  assert.notEqual(P.renderPanel(), a, "a later call schedules a new draw");
  const fs = await import("node:fs");
  const main = fs.readFileSync(new URL("../scripts/main.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(main, /^import .* from "\.\/(selftest|scenarios)\.mjs";$/m, "no static import of the self-test or scenarios");
  const panel = fs.readFileSync(new URL("../scripts/panel.mjs", import.meta.url), "utf8");
  assert.match(panel, /const drawPanel = \(\) => log\(\)\.guard\("panel"[\s\S]*?\n\}, \{ notify: false \}\);/, "bar draw: no toast");
  const cards = fs.readFileSync(new URL("../scripts/cards.mjs", import.meta.url), "utf8");
  assert.match(cards, /guard\("renderCard"[\s\S]*?\}, \{ notify: false \}\)\);/, "card render: no toast");
});


await test("the one box live step waits for the request's line, not only the readied lines", async () => {
  const src = await (await import("node:fs/promises")).readFile(new URL("../scripts/selftest-bar.mjs", import.meta.url), "utf8");
  const step = src.slice(src.indexOf("Bar layout: the one box lists the requests"), src.indexOf("Bar layout: six open requests scroll"));
  assert.match(step, /await until\(\(\) => gmLines\(\)\.length === 2 && q\(`\.fp-wait\[data-msg="\$\{msg\.id\}"\]`\),/);
});
