// Node tests with a mocked Foundry (part of the old tests/run.mjs). Run: node --test tests/run-moves.test.mjs
import assert from "node:assert/strict";
import { settle } from "./support/settle.mjs";
import { catchGMRequests } from "./support/foundry.mjs";
import { flags, chat, sheetsOpened, combat, makeToken, scene, add, G, T, E, R, PR, src, goblin, test } from "./support/run-env.mjs";

// ---------- geometry ----------
await test("hostility: friendly vs hostile, neutral never", () => {
  assert.equal(G.isHostile(1, -1), true); assert.equal(G.isHostile(1, -2), true);
  assert.equal(G.isHostile(1, 1), false); assert.equal(G.isHostile(0, -1), false);
});
await test("last reachable step stops at movement left", () => {
  assert.equal(G.lastReachableIndex([0, 5, 10, 20, 25], 15), 2);
  assert.equal(G.lastReachableIndex([0, 5, 10], 30), 2);
  assert.equal(G.lastReachableIndex([0, 10], 5), 0);
  assert.equal(G.lastReachableIndex([0, 5, Infinity, 15], 30), 1);
});
await test("opportunity attack when leaving reach, not when teleporting, once per hostile", () => {
  const steps = [{ p: 0 }, { p: 1 }, { p: 2, teleport: true }, { p: 3 }];
  const h = { r: [0] };
  assert.deepEqual(G.findOpportunityAttacks(steps, [h], (s, x) => x.r.includes(s.p)).map(o => o.index), [0]);
  const h2 = { r: [1] };
  assert.equal(G.findOpportunityAttacks(steps, [h2], (s, x) => x.r.includes(s.p)).length, 0, "teleport out of reach never provokes");
  const h3 = { r: [0, 2] };
  assert.equal(G.findOpportunityAttacks([{ p: 0 }, { p: 1 }, { p: 2 }, { p: 3 }], [h3], (s, x) => x.r.includes(s.p)).length, 1, "one per hostile");
});
await test("segments pause at each attack", () => {
  assert.deepEqual(G.segmentsFor([3, 1], 6), [{ from: 0, to: 1, pause: true }, { from: 1, to: 3, pause: true }, { from: 3, to: 6, pause: false }]);
  assert.deepEqual(G.segmentsFor([0], 4), [{ from: 0, to: 0, pause: true }, { from: 0, to: 4, pause: false }]);
});
await test("stand up costs half speed rounded down, impossible at 0", () => {
  assert.equal(G.standUpCost(30), 15); assert.equal(G.standUpCost(25), 12); assert.equal(G.standUpCost(0), null);
});

// ---------- execution ----------
await test("plan within speed: moves whole path, clears plan", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc", x: 0, y: 0 }));
  await pc.setFlag("flight-plan", "plan", { waypoints: [{ x: 300, y: 0 }] });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 300, y: 0 }], fromPlan: true, from: "player" });
  assert.equal(pc.moves.length, 1);
  assert.equal(pc._source.x, 300);
  assert.equal(pc.getFlag("flight-plan", "plan"), undefined);
});
await test("over speed: stops when movement runs out, keeps the rest as next plan, warns GM", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0; chat.length = 0;
  const pc = add(makeToken({ id: "pc2", x: 0, y: 0, speed: 15 }));
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 600, y: 0 }], from: "player" });
  assert.equal(pc._source.x, 300, "15 ft = 3 squares");
  assert.deepEqual(pc.getFlag("flight-plan", "plan").legs[0].waypoints.at(-1), { x: 600, y: 0 });
  assert.ok(chat.some(c => c.flags["flight-plan"].kind === "overspeed"));
});
await test("difficult terrain costs double and shortens the move", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc3", x: 0, y: 0, speed: 20 }));
  pc.difficultCols = [2, 3];
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "player" });
  // col1 5 ft, col2 10 ft (total 15), col3 10 ft (total 25 > 20): stops at col 2
  assert.equal(pc._source.x, 200);
});
await test("opportunity attack: pauses before leaving reach, opens attacker sheet, continues on GM click", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0; chat.length = 0; sheetsOpened.length = 0;
  const pc = add(makeToken({ id: "pc4", x: 0, y: 0, speed: 30 }));
  add(makeToken({ id: "goblin", x: 100, y: 100, disposition: -1, owner: false }));
  const run = E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "player" });
  await settle();
  // Goblin at (1,1) reaches cols 0..2 of row 0. Leaving reach = step from col 2 to col 3. Pause at col 2.
  assert.equal(pc._source.x, 200, "paused at the last square inside reach");
  assert.deepEqual(sheetsOpened, ["goblin"]);
  const card = chat.find(c => c.flags["flight-plan"].kind === "oa");
  assert.ok(card, "GM card posted");
  assert.ok(E.resolvePause(card.flags["flight-plan"].planId, "continue"));
  await run;
  assert.equal(pc._source.x, 500, "finished the path after Continue");
});
await test("opportunity attack: Stop here ends the move and drops the rest", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0; chat.length = 0;
  const pc = add(makeToken({ id: "pc5", x: 0, y: 0 }));
  add(makeToken({ id: "orc", x: 100, y: 100, disposition: -1, owner: false }));
  const run = E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "player" });
  await settle();
  E.resolvePause(chat.find(c => c.flags["flight-plan"].kind === "oa").flags["flight-plan"].planId, "stop");
  await run;
  assert.equal(pc._source.x, 200);
});
await test("Disengage: no Opportunity Attack pause for the rest of the turn", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0; chat.length = 0;
  const pc = add(makeToken({ id: "pc6", x: 0, y: 0, speed: 30 }));
  add(makeToken({ id: "gob2", x: 100, y: 100, disposition: -1, owner: false }));
  const T2 = await import("../scripts/tokens.mjs");
  await T2.updateLedger(pc, { disengaged: true, note: "Disengage" });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "player" });
  assert.equal(pc._source.x, 500, "walked the whole path");
  assert.ok(!chat.some(c => c.flags["flight-plan"].kind === "oa"), "no Opportunity Attack card");
});
await test("Disengage names: Disengage and Step of the Wind count, Nimble Escape asks, Dash does not", async () => {
  const { disengageKind } = await import("../scripts/disengage.mjs");
  assert.equal(disengageKind(["Disengage", "Cunning Action"]), "yes");
  assert.equal(disengageKind([null, "Step of the Wind"]), "yes");
  assert.equal(disengageKind(["Nimble Escape", "Nimble Escape"]), "ask");
  assert.equal(disengageKind(["Dash", "Cunning Action"]), null);
});
await test("Escape Artist is Disengage when grappling is off; with it on, grapple handles it", async () => {
  const D = await import("../scripts/disengage.mjs");
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc8", x: 0, y: 0 }));
  const saved = { get: game.settings.get, user: game.user };
  const sent = [];
  game.user = { id: "p1", name: "Player", isGM: false, isActiveGM: false };
  const undo = catchGMRequests(sent);
  const use = grapple => {
    game.settings.get = (m, k) => (k === "grapple" ? grapple : saved.get(m, k));
    D.onActivityUsed({ name: "Escape Artist", item: { name: "Boon of Speed" }, actor: pc.actor });
  };
  try {
    use(true);
    assert.equal(sent.length, 0, "grappling on: nothing from Disengage detection");
    use(false);
    assert.equal(sent.length, 1, "grappling off: Disengage sent");
    assert.equal(sent[0].type, "disengage");
    assert.equal(sent[0].tokenUuid, pc.uuid);
  } finally { Object.assign(game, { user: saved.user }); game.settings.get = saved.get; undo(); }
});
await test("Patient Defense and Evasive Footwork set Disengaged (B47: they grant it without the name)", async () => {
  const D = await import("../scripts/disengage.mjs");
  assert.equal(D.disengageKind(["Patient Defense", "Monk's Focus"]), "yes", "free Patient Defense");
  assert.equal(D.disengageKind(["Patient Defense (Focus Point)", "Monk's Focus"]), "yes", "Focus Point Patient Defense");
  assert.equal(D.disengageKind([null, "Evasive Footwork"]), "yes", "Evasive Footwork item");
  assert.equal(D.disengageKind(["Maneuver: Evasive Footwork", "Battle Master"]), "yes", "Evasive Footwork activity");
  assert.equal(D.disengageKind(["Flurry of Blows", "Monk's Focus"]), null, "another Monk's Focus activity");
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc9", x: 0, y: 0 }));
  const saved = { user: game.user };
  const sent = [];
  game.user = { id: "p1", name: "Player", isGM: false, isActiveGM: false };
  const undo = catchGMRequests(sent);
  try {
    D.onActivityUsed({ name: "Patient Defense", consumption: { targets: [] }, item: { name: "Monk's Focus" }, actor: pc.actor });
    assert.equal(sent.length, 1, `Patient Defense sent Disengage: ${JSON.stringify(sent)}`);
    assert.equal(sent[0].type, "disengage");
    assert.equal(sent[0].kind, "yes");
    assert.equal(sent[0].tokenUuid, pc.uuid);
  } finally { Object.assign(game, { user: saved.user }); undo(); }
});
await test("free Step of the Wind (Dash only) is not Disengage; Focus Point versions are", async () => {
  const { isFreeStepOfTheWind } = await import("../scripts/disengage.mjs");
  const itemUses = [{ type: "itemUses", value: "1" }];
  assert.equal(isFreeStepOfTheWind({ name: "Step of the Wind", consumption: { targets: [] }, item: { name: "Monk's Focus" } }), true, "free activity");
  assert.equal(isFreeStepOfTheWind({ name: "Step of the Wind", consumption: { targets: itemUses }, item: { name: "Monk's Focus" } }), false, "Focus Point costs a use");
  assert.equal(isFreeStepOfTheWind({ name: "Step of the Wind (Focus Point)", consumption: { targets: itemUses } }), false, "named Focus Point");
  assert.equal(isFreeStepOfTheWind({ name: "Step of the Wind (Focus Point, Heightened)", consumption: { targets: itemUses } }), false, "heightened Focus Point");
  assert.equal(isFreeStepOfTheWind({ name: "Disengage", consumption: { targets: [] } }), false, "Disengage activity");
  assert.equal(isFreeStepOfTheWind(null), false, "no activity");
});
await test("unconscious or allied creatures never trigger", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0; chat.length = 0;
  const pc = add(makeToken({ id: "pc6", x: 0, y: 0 }));
  add(makeToken({ id: "ko", x: 100, y: 100, disposition: -1, owner: false, statuses: ["unconscious"] }));
  add(makeToken({ id: "ally", x: 100, y: 100, disposition: 1 }));
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "player" });
  assert.equal(pc._source.x, 500);
  assert.equal(chat.filter(c => c.flags["flight-plan"].kind === "oa").length, 0);
});
await test("reach weapon (10 ft) extends where the pause happens", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0; chat.length = 0;
  const pc = add(makeToken({ id: "pc7", x: 0, y: 0, speed: 40 }));
  add(makeToken({ id: "pike", x: 100, y: 100, disposition: -1, owner: false, weapons: [{ type: "weapon", system: { range: { reach: 10 } } }] }));
  const run = E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 700, y: 0 }], from: "player" });
  await settle();
  assert.equal(pc._source.x, 300, "10 ft reach covers cols 0..3");
  E.resolvePause(chat.find(c => c.flags["flight-plan"].kind === "oa").flags["flight-plan"].planId, "continue");
  await run;
});
await test("prone mover crawls (action set to crawl)", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc8", x: 0, y: 0, statuses: ["prone"] }));
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 200, y: 0, action: "walk" }], from: "player" });
  assert.equal(pc.moves[0].at(-1).action, "crawl");
});
await test("Dash bonus from the GM adds movement", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc9", x: 0, y: 0, speed: 10 }));
  await T.updateLedger(pc, { bonus: 10, note: "Dash" });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 400, y: 0 }], from: "player" });
  assert.equal(pc._source.x, 400);
});
await test("rollback reverts recorded moves in reverse and restores the plan", async () => {
  const pc = add(makeToken({ id: "pc10", x: 0, y: 0 }));
  await E.rollback(pc.uuid, ["a", "b"], [{ x: 300, y: 0 }], [{ waypoints: [{ x: 300, y: 300 }] }]);
  assert.deepEqual(pc.reverted, ["b", "a"]);
  const p = pc.getFlag("flight-plan", "plan");
  assert.deepEqual(p.legs.map(l => l.waypoints), [[{ x: 300, y: 0 }], [{ x: 300, y: 300 }]]);
});

await test("multi-leg plan: Execute runs leg 1, leg 2 stays saved, Run-on-my-turn resets", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc11", x: 0, y: 0 }));
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 200, y: 0 }] }, { waypoints: [{ x: 200, y: 200 }] }], armed: true, by: "player" });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 200, y: 0 }], fromPlan: true, from: "player" });
  assert.equal(pc._source.x, 200);
  const p = pc.getFlag("flight-plan", "plan");
  assert.deepEqual(p.legs.map(l => l.waypoints), [[{ x: 200, y: 200 }]]);
  assert.equal(p.armed, false);
  assert.equal(p.by, "player");
});
await test("leg longer than movement: unreached part stays in front of later legs", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc12", x: 0, y: 0, speed: 10 }));
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 400, y: 0 }] }, { waypoints: [{ x: 400, y: 400 }] }] });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 400, y: 0 }], fromPlan: true, from: "player" });
  assert.equal(pc._source.x, 200);
  const p = pc.getFlag("flight-plan", "plan");
  assert.equal(p.legs.length, 2);
  assert.deepEqual(p.legs[0].waypoints.at(-1), { x: 400, y: 0 });
});
await test("drag on own turn does not touch a saved multi-leg plan", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc13", x: 0, y: 0 }));
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 0, y: 400 }] }] });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 100, y: 0 }], fromPlan: false, from: "player" });
  assert.deepEqual(pc.getFlag("flight-plan", "plan").legs[0].waypoints, [{ x: 0, y: 400 }]);
});

await test("Back: undoes the last leg this turn and puts it back first in the plan", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc14", x: 0, y: 0 }));
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 200, y: 0 }] }, { waypoints: [{ x: 200, y: 200 }] }] });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 200, y: 0 }], fromPlan: true, from: "player" });
  assert.equal(R.movedLegs(pc).length, 1);
  await R.onBack({ tokenUuid: pc.uuid });
  assert.deepEqual(pc.reverted, ["pc14-mv1"]);
  assert.deepEqual(pc.getFlag("flight-plan", "plan").legs.map(l => l.waypoints), [[{ x: 200, y: 0 }], [{ x: 200, y: 200 }]]);
  assert.equal(R.movedLegs(pc).length, 0);
});
await test("Back after an Opportunity Attack needs the GM", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0; chat.length = 0;
  const pc = add(makeToken({ id: "pc15", x: 0, y: 0 }));
  add(makeToken({ id: "gob2", x: 100, y: 100, disposition: -1, owner: false }));
  const run = E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], fromPlan: true, from: "player" });
  await settle();
  E.resolvePause(chat.find(c => c.flags["flight-plan"].kind === "oa").flags["flight-plan"].planId, "continue");
  await run;
  await R.onBack({ tokenUuid: pc.uuid });
  assert.equal(pc.reverted, undefined, "nothing undone yet");
  assert.ok(chat.some(c => c.flags["flight-plan"].kind === "back"), "GM asked");
});
await test("Extra movement approved for this turn adds to movement left", async () => {
  const pc = add(makeToken({ id: "pc16", x: 0, y: 0, speed: 30 }));
  const msg = { flags: { "flight-plan": { tokenUuid: pc.uuid, amount: 10, reason: "Dash", duration: { units: "turn", value: 1 } } }, content: '<div class="fp-buttons">x</div>', update: async () => {} };
  await R.approveExtra(msg);
  assert.equal(T.remainingFor(pc, ["walk"]), 40);
});
await test("Extra movement approved for 10 rounds creates a movement bonus effect", async () => {
  const pc = add(makeToken({ id: "pc17", x: 0, y: 0 }));
  let created; pc.actor.uuid = "Actor.pc17"; pc.actor.createEmbeddedDocuments = async (t, d) => { created = d[0]; };
  const msg = { flags: { "flight-plan": { tokenUuid: pc.uuid, amount: 10, reason: "Longstrider", duration: { units: "rounds", value: 10 } } }, content: "", update: async () => {} };
  await R.approveExtra(msg);
  assert.equal(created.system.changes[0].key, "system.attributes.movement.bonus");
  assert.deepEqual(created.duration, { value: 10, units: "rounds" });
});

await test("NPC plan run by the GM never pauses for player Opportunity Attacks", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0; chat.length = 0;
  const npc = add(makeToken({ id: "wolf", x: 0, y: 0, disposition: -1, owner: false }));
  add(makeToken({ id: "pcA", x: 100, y: 100, disposition: 1 }));
  await E.executePlan({ tokenUuid: npc.uuid, waypoints: [{ x: 500, y: 0 }], fromPlan: true, from: "gm" });
  assert.equal(npc._source.x, 500);
  assert.equal(chat.filter(c => c.flags["flight-plan"].kind === "oa").length, 0);
});

await test("GM proposal: GM's path is a proposal for a PC; player's plan untouched until Accept", async () => {
  const pc = add(makeToken({ id: "pc18", x: 0, y: 0 }));
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 0, y: 100 }] }], by: "player" });
  assert.equal(PR.plansAsProposal(pc), true);
  await PR.saveProposal(pc, [{ waypoints: [{ x: 300, y: 0 }] }], "draft");
  await PR.sendProposal(pc);
  assert.equal(PR.getProposal(pc).status, "sent");
  assert.deepEqual(pc.getFlag("flight-plan", "plan").legs[0].waypoints, [{ x: 0, y: 100 }], "player's plan kept");
  await PR.acceptProposal(pc);
  assert.deepEqual(pc.getFlag("flight-plan", "plan").legs[0].waypoints, [{ x: 300, y: 0 }]);
  assert.equal(PR.getProposal(pc), null);
});
await test("GM proposal: Decline keeps the player's own plan", async () => {
  const pc = add(makeToken({ id: "pc19", x: 0, y: 0 }));
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 0, y: 100 }] }] });
  await PR.saveProposal(pc, [{ waypoints: [{ x: 300, y: 0 }] }], "sent");
  await PR.declineProposal(pc);
  assert.equal(PR.getProposal(pc), null);
  assert.deepEqual(pc.getFlag("flight-plan", "plan").legs[0].waypoints, [{ x: 0, y: 100 }]);
});
await test("B59 GM proposal: the Avoid pick and the note go with the suggestion and become the plan on Accept", async () => {
  const pc = add(makeToken({ id: "pc59", x: 0, y: 0 }));
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 0, y: 100 }] }], avoid: { id: "old", label: "Old", kind: "x" }, note: "player note" });
  const pick = { id: "disengage", label: "Disengage", cost: "Action", kind: "disengage" };
  await PR.saveProposal(pc, [{ waypoints: [{ x: 300, y: 0 }] }], "draft", { avoid: pick, note: "swing on the chandelier" });
  assert.deepEqual(PR.getProposal(pc).avoid, pick, "pick kept in the draft");
  assert.equal(PR.getProposal(pc).note, "swing on the chandelier", "note kept in the draft");
  await PR.sendProposal(pc);
  assert.deepEqual(PR.getProposal(pc).avoid, pick, "pick kept when sent");
  assert.equal(PR.getProposal(pc).note, "swing on the chandelier", "note kept when sent");
  await PR.acceptProposal(pc);
  assert.deepEqual(pc.getFlag("flight-plan", "plan").avoid, pick, "the plan has the GM's pick, not the player's old one");
  assert.equal(pc.getFlag("flight-plan", "plan").note, "swing on the chandelier");
  // A suggestion with neither replaces the player's old pick and note.
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 0, y: 100 }] }], avoid: { id: "old", label: "Old", kind: "x" }, note: "player note" });
  await PR.saveProposal(pc, [{ waypoints: [{ x: 300, y: 0 }] }], "sent");
  await PR.acceptProposal(pc);
  assert.equal(pc.getFlag("flight-plan", "plan").avoid, null, "no pick in the suggestion: no pick in the plan");
  assert.equal(pc.getFlag("flight-plan", "plan").note, "");
});
await test("B59 GM proposal: Edit loads the pick and the note into the player's plan", async () => {
  const pc = add(makeToken({ id: "pc59b", x: 0, y: 0 }));
  const pick = { id: "disengage", label: "Disengage", cost: "Action", kind: "disengage" };
  await PR.saveProposal(pc, [{ waypoints: [{ x: 300, y: 0 }] }], "sent", { avoid: pick, note: "over the table" });
  await PR.takeProposalForEdit(pc);
  assert.deepEqual(pc.getFlag("flight-plan", "plan").avoid, pick);
  assert.equal(pc.getFlag("flight-plan", "plan").note, "over the table");
  assert.equal(PR.getProposal(pc), null);
});
await test("NPCs never get proposals (GM plans them directly)", async () => {
  const npc = add(makeToken({ id: "npc20", x: 0, y: 0, owner: false, disposition: -1 }));
  assert.equal(PR.plansAsProposal(npc), false);
});

await test("Error/Unclear form sends through usedtp Logger with messageId and ticked lines", async () => {
  const sent = [];
  game.modules.get = id => id === "usedtp-logger"
    ? { api: { register: () => ({ report: async (c, p) => { sent.push([c, p]); return "logged"; }, error() {}, warn() {}, info() {}, guard: async (l, fn) => fn() }) } }
    : { version: "0.4.0" };
  foundry.applications.api.DialogV2 = { prompt: async o => o.ok.callback(null, { form: { elements: { row0: { checked: false }, row1: { checked: true }, comment: { value: "cost looks wrong" } } } }) };
  const { openReport } = await import("../scripts/report.mjs");
  await openReport("error", { source: "card", messageId: "m42", kind: "oa", text: ["line A", "line B"], flags: { planId: "p1" } });
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], "error");
  assert.equal(sent[0][1].comment, "cost looks wrong");
  assert.equal(sent[0][1].context.messageId, "m42");
  assert.deepEqual(sent[0][1].context.rows, ["line B"]);
});

await test("movement log batches are saved as .json files Foundry accepts", async () => {
  const ML = await import("../scripts/movement-log.mjs");
  const now = new Date("2026-11-16T01:21:21.000Z");
  assert.equal(ML.batchFileName(now, 1), "012121-1.json");
  const parsed = JSON.parse(ML.batchText(now, { module: "0.4.1" }, [{ event: "plan.done" }, { event: "card.oa" }]));
  assert.equal(parsed.event, "batch");
  assert.equal(parsed.data.module, "0.4.1");
  assert.deepEqual(parsed.entries.map(e => e.event), ["plan.done", "card.oa"]);
  const uploads = [];
  const FP = foundry.applications.apps.FilePicker.implementation;
  const before = FP.uploadPersistent;
  const made = new Set(["modules", "modules/flight-plan", "modules/flight-plan/storage"]);
  const before2 = { browse: FP.browse, createDirectory: FP.createDirectory };
  FP.browse = async (src, p) => { if (!made.has(p)) throw new Error("does not exist"); return { files: [] }; };
  FP.createDirectory = async (src, p) => { made.add(p); return {}; };
  FP.uploadPersistent = async (id, path, file) => {
    if (!made.has(`modules/${id}/storage/${path}`)) return false; // Foundry: target directory does not exist
    uploads.push({ id, path, name: file.name, text: await file.text() });
    return { path: `modules/${id}/storage/${path}/${file.name}` };
  };
  game.user.isActiveGM = true;
  ML.record("plan.done", { cost: 30 });
  await ML.flush();
  FP.uploadPersistent = before; Object.assign(FP, before2);
  assert.equal(uploads.length, 1, "the day's log folder is created before the upload");
  assert.ok(made.has("modules/flight-plan/storage/logs"));
  assert.equal(uploads[0].id, "flight-plan");
  assert.match(uploads[0].name, /^\d{6}-\d+\.json$/);
  assert.equal(JSON.parse(uploads[0].text).entries.at(-1).event, "plan.done");
});

await test("a refused movement-log upload goes to the logger and keeps the entries", async () => {
  const ML = await import("../scripts/movement-log.mjs");
  const FP = foundry.applications.apps.FilePicker.implementation;
  const { log } = await import("../scripts/diag.mjs");
  const lg = log();
  const saved = { up: FP.uploadPersistent, browse: FP.browse, error: lg.error };
  const errors = [];
  lg.error = (m) => errors.push(m);
  FP.browse = async () => ({ files: [] });
  let calls = 0;
  FP.uploadPersistent = async () => { calls++; return calls === 1 ? false : { path: "x" }; };
  ML.record("plan.done", { cost: 5 });
  await ML.flush();
  assert.ok(errors.includes("movement log write failed"), "refused upload is reported");
  await ML.flush();
  assert.equal(calls, 2, "entries kept and retried");
  Object.assign(FP, { uploadPersistent: saved.up, browse: saved.browse }); lg.error = saved.error;
});

await test("FP-11: the movement-log buffer keeps the newest entries when uploads fail, and the next file counts the dropped", async () => {
  const ML = await import("../scripts/movement-log.mjs");
  const FP = foundry.applications.apps.FilePicker.implementation;
  const { log } = await import("../scripts/diag.mjs");
  const lg = log();
  const saved = { up: FP.uploadPersistent, browse: FP.browse, error: lg.error, warn: lg.warn };
  const warns = [], uploads = [];
  lg.error = () => {}; lg.warn = m => warns.push(m);
  FP.browse = async () => ({ files: [] });
  let refuse = true, calls = 0;
  FP.uploadPersistent = async (id, path, file) => { calls++; if (refuse) return false; uploads.push(JSON.parse(await file.text())); return { path: "x" }; };
  try {
    for (let i = 0; i < ML.MAX_BUFFER + 300; i++) ML.record("step", { i });
    await ML.flush();
    assert.equal(calls, 1, "one upload at a time, not one per entry while it runs");
    for (let i = 0; i < 50; i++) ML.record("later", { i });
    assert.equal(calls, 1, "after a refusal no upload until the retry");
    assert.ok(warns.some(m => m.includes("oldest were dropped")), "dropping is logged");
    refuse = false;
    await ML.flush();
    assert.equal(uploads.length, 1);
    const { entries, data } = uploads[0];
    assert.equal(entries.length, ML.MAX_BUFFER, "capped");
    assert.equal(entries.at(-1).event, "later", "the newest are kept");
    assert.equal(data.dropped, 350, "the file says how many were dropped");
    ML.record("after", {});
    await ML.flush();
    assert.equal(uploads[1].data.dropped, undefined, "counted once");
  } finally { Object.assign(FP, { uploadPersistent: saved.up, browse: saved.browse }); Object.assign(lg, { error: saved.error, warn: saved.warn }); }
});

await test("FP-11: the GM's page going away writes the buffer", async () => {
  const ML = await import("../scripts/movement-log.mjs");
  const FP = foundry.applications.apps.FilePicker.implementation;
  const saved = { up: FP.uploadPersistent, browse: FP.browse };
  const listeners = {}, docListeners = {};
  const target = { addEventListener: (n, f) => { listeners[n] = f; },
    document: { visibilityState: "visible", addEventListener: (n, f) => { docListeners[n] = f; } } };
  let calls = 0;
  FP.browse = async () => ({ files: [] });
  FP.uploadPersistent = async () => { calls++; return { path: "x" }; };
  try {
    ML.registerLogFlush(target);
    ML.record("before reload", {});
    await listeners.pagehide();
    await ML.flush();
    assert.equal(calls, 1, "pagehide writes");
    ML.record("tab hidden", {});
    target.document.visibilityState = "hidden";
    docListeners.visibilitychange();
    await ML.flush();
    assert.equal(calls, 2, "hidden tab writes");
  } finally { Object.assign(FP, { uploadPersistent: saved.up, browse: saved.browse }); }
});


await test("a move that starts right beside a spell wall still posts the card that lets it pass", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pcw", x: 0, y: 0 }));
  scene.regions = [{ id: "w1", name: "Prismatic Wall", flags: {}, polygonTree: { testPoint: p => p.x >= 100 && p.x < 200 } }];
  const before = chat.length;
  try {
    await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 300, y: 0 }], from: "player" });
  } finally { delete scene.regions; }
  assert.equal(pc._source.x, 0, "it does not move");
  const card = chat.slice(before).find(c => c.flags?.["flight-plan"]?.kind === "barrier");
  assert.ok(card, "the Prismatic Wall card is posted");
  assert.equal(card.flags["flight-plan"].regionId, "w1");
});
