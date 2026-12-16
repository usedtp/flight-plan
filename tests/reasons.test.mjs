// B67 30E: target reasons for players (05f 30.14). Run: node --test --test-reporter=spec tests/reasons.test.mjs
// Shapes the build fills from the game (creatures.mjs creatureView), all plain data:
//   viewer = { actorId, name, features: [item names], uses: [{ name, kind: "weapon"|"spell", finesse, ranged, damage: [types] }], statuses: [] }
//   target = { tokenId, name, statuses: [], concealed: [], effects: [{ name, origin: actorId }], concentrating: spell name or null,
//              type: dnd5e creature type, traits: { [type]: "vulnerability"|"resistance"|"immunity" } (learned by this viewer only),
//              alliesNear: [{ name, incapacitated }] (the viewer's allies within 5 ft of it that an eye sees, the viewer left out) }
//   view = { casts: { [tokenId]: spell name } } (usage cards an eye saw posted, seen flag 30.6)
import assert from "node:assert/strict";
import { test } from "node:test";

const C = await import("../scripts/coach-core.mjs");

const rapier = { name: "Rapier", kind: "weapon", finesse: true, ranged: false, damage: ["piercing"] };
const club = { name: "Greatclub", kind: "weapon", finesse: false, ranged: false, damage: ["bludgeoning"] };
const rogue = (extra = {}) => ({ actorId: "rog", name: "Test Rogue", features: ["Sneak Attack"], uses: [rapier], statuses: [], ...extra });
const goblin = (extra = {}) => ({ tokenId: "gob", name: "Test Goblin", statuses: [], concealed: [], effects: [], concentrating: null, type: "fey", traits: {}, alliesNear: [], ...extra });
const fighterNear = [{ name: "Test Fighter", incapacitated: false }];
const texts = list => list.map(r => r.text);

test("30.14 sneak: an ally next to the target, not Incapacitated, and no Disadvantage you can see", () => {
  assert.deepEqual(C.reasonsFor(rogue(), goblin({ alliesNear: fighterNear }), {}),
    [{ kind: "sneak", text: "Sneak Attack works: Test Fighter is next to it" }]);
  assert.deepEqual(C.reasonsFor(rogue(), goblin({ alliesNear: [{ name: "Test Fighter", incapacitated: true }] }), {}), [], "ally Incapacitated");
  assert.deepEqual(C.reasonsFor(rogue({ statuses: ["poisoned"] }), goblin({ alliesNear: fighterNear }), {}), [], "rogue Poisoned: Disadvantage");
  assert.deepEqual(C.reasonsFor(rogue({ statuses: ["blinded"] }), goblin({ alliesNear: fighterNear }), {}), [], "rogue Blinded: Disadvantage");
  assert.deepEqual(C.reasonsFor(rogue({ uses: [club] }), goblin({ alliesNear: fighterNear }), {}), [], "no Finesse or Ranged weapon");
  assert.deepEqual(C.reasonsFor(rogue({ features: [] }), goblin({ alliesNear: fighterNear }), {}), [], "no Sneak Attack");
});

test("30.14 sneak: Advantage from the target's condition, only when the player can see the condition", () => {
  assert.deepEqual(texts(C.reasonsFor(rogue(), goblin({ statuses: ["restrained"] }), {})), ["Sneak Attack works: Advantage (Restrained)"]);
  assert.deepEqual(C.reasonsFor(rogue(), goblin({ statuses: ["restrained"], concealed: ["restrained"] }), {}), [], "concealed condition");
  assert.deepEqual(C.reasonsFor(rogue(), goblin({ statuses: ["prone"] }), {}), [], "Prone is not on the Advantage list (Disadvantage beyond 5 ft)");
});

test("30.14 mark: only the viewer's own Hunter's Mark or Hex on the target", () => {
  assert.deepEqual(texts(C.reasonsFor(rogue({ features: [] }), goblin({ effects: [{ name: "Hex", origin: "rog" }] }), {})), ["Your Hex is on it: +1d6"]);
  assert.deepEqual(texts(C.reasonsFor(rogue({ features: [] }), goblin({ effects: [{ name: "Hunter's Mark", origin: "rog" }] }), {})), ["Your Hunter's Mark is on it: +1d6"]);
  assert.deepEqual(C.reasonsFor(rogue({ features: [] }), goblin({ effects: [{ name: "Hunter's Mark", origin: "someone else" }] }), {}), [], "another caster's mark");
});

test("30.14 two at most, in order mark, sneak, conc", () => {
  const target = goblin({ effects: [{ name: "Hex", origin: "rog" }], alliesNear: fighterNear, concentrating: "Web" });
  const out = C.reasonsFor(rogue(), target, { casts: { gob: "Web" } });
  assert.deepEqual(out.map(r => r.kind), ["mark", "sneak"]);
});

test("30.14 conc: only when an eye saw the spell's card posted", () => {
  const wizard = { actorId: "wiz", name: "Test Wizard", features: [], uses: [{ name: "Fire Bolt", kind: "spell", damage: ["fire"] }], statuses: [] };
  assert.deepEqual(C.reasonsFor(wizard, goblin({ concentrating: "Web" }), { casts: {} }), [], "card not seen");
  assert.deepEqual(C.reasonsFor(wizard, goblin({ concentrating: "Web" }), { casts: { other: "Web" } }), [], "another creature's card");
  assert.deepEqual(texts(C.reasonsFor(wizard, goblin({ concentrating: "Web" }), { casts: { gob: "Web" } })), ["Concentrating on Web: damage can end it"]);
  assert.deepEqual(C.reasonsFor(wizard, goblin({ concentrating: null }), { casts: { gob: "Web" } }), [], "concentration over");
});

test("30.14 weak and resists: learned traits matched against the viewer's own damage", () => {
  const viewer = { actorId: "f", name: "Test Fighter", features: [], statuses: [],
    uses: [{ name: "Longsword", kind: "weapon", finesse: false, ranged: false, damage: ["slashing"] }, { name: "Fire Bolt", kind: "spell", damage: ["fire"] }] };
  const out = C.reasonsFor(viewer, goblin({ traits: { fire: "vulnerability", slashing: "resistance" } }), {});
  assert.deepEqual(texts(out), ["Weak to Fire: your Fire Bolt", "Resists Slashing: your Longsword"]);
  assert.deepEqual(texts(C.reasonsFor(viewer, goblin({ traits: { slashing: "immunity" } }), {})), ["Resists Slashing: your Longsword"], "immunity reads as resists");
  assert.deepEqual(C.reasonsFor(viewer, goblin({ traits: { cold: "vulnerability" } }), {}), [], "no Cold of its own");
  const twoWeapons = { ...viewer, uses: [viewer.uses[0], { name: "Dagger", kind: "weapon", finesse: true, ranged: false, damage: ["piercing"] }] };
  assert.deepEqual(C.reasonsFor(twoWeapons, goblin({ traits: { piercing: "resistance" } }), {}), [], "resists looks at the first weapon row only");
});

test("30.14 type: Undead or Fiend meets Divine Smite, Undead meets Turn Undead", () => {
  const paladin = { actorId: "p", name: "Test Paladin", features: ["Divine Smite"], uses: [], statuses: [] };
  assert.deepEqual(texts(C.reasonsFor(paladin, goblin({ name: "Test Zombie", type: "undead" }), {})), ["Undead: Divine Smite +1d8"]);
  assert.deepEqual(texts(C.reasonsFor(paladin, goblin({ type: "fiend" }), {})), ["Fiend: Divine Smite +1d8"]);
  assert.deepEqual(C.reasonsFor(paladin, goblin({ type: "fey" }), {}), [], "a fey goblin: no line");
  const cleric = { actorId: "c", name: "Test Cleric", features: ["Turn Undead"], uses: [], statuses: [] };
  assert.deepEqual(texts(C.reasonsFor(cleric, goblin({ type: "undead" }), {})), ["Undead: Turn Undead works"]);
});

test("30.14 setting coachReasons: always never fades; ownTurn fades after coachFadeCount uses; hints follows the hint rule (state keys as hintShown)", () => {
  const learned = n => ({ "why:sneak": { n, combats: [] } });
  assert.equal(C.reasonShown("why:sneak", { mode: "always", learned: learned(9), fadeCount: 3, ownTurn: true, when: "waiting" }), true);
  assert.equal(C.reasonShown("why:sneak", { mode: "ownTurn", learned: learned(2), fadeCount: 3, ownTurn: true }), true, "own turn, 2 uses");
  assert.equal(C.reasonShown("why:sneak", { mode: "ownTurn", learned: learned(3), fadeCount: 3, ownTurn: true }), false, "3 uses: faded");
  assert.equal(C.reasonShown("why:sneak", { mode: "hints", learned: learned(0), fadeCount: 3, ownTurn: true, when: "waiting" }), false, "hints: not on the own turn");
  assert.equal(C.reasonShown("why:sneak", { mode: "hints", learned: learned(0), fadeCount: 3, ownTurn: false, when: "waiting" }), true, "hints: while waiting");
  assert.equal(C.reasonShown("why:sneak", { mode: "always", userMode: "Off" }), false, "per player menu Off hides reasons too");
  assert.equal(C.reasonShown("why:sneak", { mode: "always", userMode: "Auto" }), true, "Auto shows them");
});

test("30.14 settings: coachReasons registered (either through coach.mjs add() or a plain register) with three choices, default always", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync(new URL("../scripts/coach.mjs", import.meta.url), "utf8");
  const at = src.search(/(?:register\(MODULE_ID, |add\()"coachReasons", \{/);
  assert.ok(at >= 0, "coach.mjs registers coachReasons");
  const call = src.slice(at, src.indexOf("});", at) + 3);
  assert.match(call, /default: "always"/, call);
  const choices = call.match(/choices: (\{[^}]*\}|[A-Z_]+)/)?.[1];
  assert.ok(choices, `choices in: ${call}`);
  const body = choices.startsWith("{") ? choices : src.match(new RegExp(`const ${choices} = (\\{[^}]*\\})`))?.[1];
  assert.ok(body, `the choices object ${choices}`);
  for (const k of ["always", "ownTurn", "hints"]) assert.match(body, new RegExp(`\\b${k}:`), k);
  assert.equal((body.match(/\w+:/g) ?? []).length, 3, `three choices: ${body}`);
});

test("30.14 casts: a public usage card from a creature an eye sees now is remembered; a whisper or an unseen caster is not", () => {
  const card = { tokenId: "gob", spell: "Web", concentration: true, public: true, seen: true };
  assert.deepEqual(C.castsNext({}, card), { gob: "Web" });
  assert.deepEqual(C.castsNext({}, { ...card, public: false }), {}, "whispered to the GM");
  assert.deepEqual(C.castsNext({}, { ...card, seen: false }), {}, "caster not seen");
  assert.deepEqual(C.castsNext({ gob: "Web" }, { ...card, spell: "Hold Person" }), { gob: "Hold Person" }, "a newer Concentration spell replaces it");
  assert.deepEqual(C.castsNext({ gob: "Web" }, { ...card, spell: "Fire Bolt", concentration: false }), { gob: "Web" }, "a spell without Concentration leaves it");
});
