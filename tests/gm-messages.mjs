// FP-1: player-to-GM messages go through usedtp Logger GM requests, and the GM checks the real sender. Run: node tests/gm-messages.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFoundry, OWNERSHIP } from "usedtp-logger/test-kit";
let pass = 0, failN = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log("ok  ", name); } catch (e) { failN++; console.log("FAIL", name, "\n   ", e.stack); } };

const env = installFoundry({ users: [{ id: "gm1", name: "GM", isGM: true }, { id: "p1", name: "Ann" }, { id: "p2", name: "Bo" }] });
const GR = await import("../node_modules/usedtp-logger/scripts/gm-request.mjs");
globalThis.UsedtpLogger = { gm: { register: GR.registerGMRequest, request: GR.requestGM } };
const docs = new Map();
globalThis.fromUuid = async u => docs.get(u) ?? null;
const mine = env.doc({ id: "mine" }, { ownership: { default: OWNERSHIP.NONE, p1: OWNERSHIP.OWNER } });
const theirs = env.doc({ id: "theirs" }, { ownership: { default: OWNERSHIP.NONE, p2: OWNERSHIP.OWNER } });
for (const d of [mine, theirs]) { d.uuid = `Token.${d.id}`; docs.set(d.uuid, d); }
docs.set("Actor.mine", mine); docs.set("Actor.theirs", theirs);
// A Compel card on the target "theirs", cast by p1's token "mine", in one scene.
theirs.parent = { tokens: new Map([["mine", mine], ["theirs", theirs]]) };
const cards = new Map([["card1", { id: "card1", flags: { "flight-plan": { tokenUuid: "Token.theirs", caster: "mine" } } }]]);
game.messages = { get: id => cards.get(id) ?? null };

const M = await import("../scripts/gm-messages.mjs");
// Every type the active GM handles: main.mjs's own and features.mjs's table.
const src = fs.readFileSync(new URL("../scripts/features.mjs", import.meta.url), "utf8");
const table = src.slice(src.indexOf("const featureMessages = () => ({"), src.indexOf("});", src.indexOf("const featureMessages")));
const featureTypes = [...table.matchAll(/(\w+): on\w+|(\w+): apply\w+/g)].map(m => m[1] ?? m[2]);
const mainSrc = fs.readFileSync(new URL("../scripts/main.mjs", import.meta.url), "utf8");
const mainTypes = [...mainSrc.slice(mainSrc.indexOf("const GM_MESSAGES = {"), mainSrc.indexOf("};", mainSrc.indexOf("const GM_MESSAGES"))).matchAll(/(\w+): msg =>/g)].map(m => m[1]);
const TYPES = [...mainTypes, ...featureTypes];
M.knownTypes(TYPES);

const p1 = game.users.get("p1"), gm = game.users.get("gm1");
const about = (type, who) => ({ type, tokenUuid: `Token.${who}`, source: `Actor.${who}`, actorUuid: `Actor.${who}`, by: `Token.${who}`, messageId: "card1" });

await test("every handled type is listed (main and features)", async () => {
  assert.ok(mainTypes.length >= 5 && featureTypes.length >= 40, `${mainTypes.length} + ${featureTypes.length}`);
  for (const t of ["submit", "back", "hit", "aura", "log"].filter(t => t !== "log")) assert.ok(TYPES.includes(t), t);
});

await test("a player may act only on what they own; for every type", async () => {
  for (const type of TYPES) {
    const card = ["checkResult", "checkAccept"].includes(type);
    if (card) continue;
    const caster = ["command", "direction"].includes(type);
    if (caster) continue;
    assert.equal(await M.mayAct(about(type, "mine"), p1), true, `${type}: own subject`);
    assert.equal(await M.mayAct(about(type, "theirs"), p1), false, `${type}: someone else's subject`);
  }
});

await test("missing sender, unknown type and missing subject are refused (fail closed)", async () => {
  for (const type of TYPES) assert.equal(await M.mayAct(about(type, "mine"), null), false, `${type}: no sender`);
  assert.equal(await M.mayAct({ type: "notify", tokenUuid: "Token.mine" }, p1), false, "notify is not a GM message");
  assert.equal(await M.mayAct({ type: "toString", tokenUuid: "Token.mine" }, p1), false, "prototype name");
  assert.equal(await M.mayAct({ type: "back" }, p1), false, "no token named");
  assert.equal(await M.mayAct({ type: "back", tokenUuid: "Token.nope" }, p1), false, "token not found");
  assert.equal(await M.mayAct({ type: "unknownThing", tokenUuid: "Token.mine" }, gm), false, "a GM can't send an unknown type either");
  assert.equal(await M.mayAct({ type: "back", tokenUuid: "Token.theirs" }, gm), true, "a GM may act on any token");
});

await test("Compel cards: the caster's owner may answer, the target's owner may not", async () => {
  for (const type of ["command", "direction"]) {
    assert.equal(await M.mayAct({ type, messageId: "card1", tokenUuid: "Token.theirs" }, p1), true, `${type}: caster`);
    assert.equal(await M.mayAct({ type, messageId: "card1", tokenUuid: "Token.theirs" }, game.users.get("p2")), false, `${type}: target`);
    assert.equal(await M.mayAct({ type, messageId: "nope" }, p1), false, `${type}: no card`);
  }
  assert.equal(await M.mayAct({ type: "checkResult", messageId: "card1" }, p1), true, "check cards: the handler checks the card's token");
  assert.equal(await M.mayAct({ type: "checkResult", messageId: "nope" }, p1), false, "check card must exist");
});

const handled = [], logged = [];
M.registerMessages(msg => { handled.push(msg); return "done"; }, entry => logged.push(entry));

await test("through the GM request: a spoofed from is replaced by the real sender; a refused one never reaches the handler", async () => {
  env.setUser("p1");
  // One at a time: the kit's query switches game.user while a handler runs.
  assert.equal(M.sendToGM({ type: "back", tokenUuid: "Token.mine", from: "gm1" }), "sent");
  await new Promise(r => setTimeout(r, 20));
  assert.equal(M.sendToGM({ type: "back", tokenUuid: "Token.theirs", from: "gm1" }), "sent");
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(handled, [{ type: "back", tokenUuid: "Token.mine", from: "p1" }]);
  assert.ok(env.notes.some(n => /refused/.test(n.message)), `the player is told: ${JSON.stringify(env.notes)}`);
});

await test("movement-log entries: user comes from the sender; bad shape and oversize are dropped", async () => {
  env.setUser("p1");
  for (const e of [{ event: "plan.submit", user: "GM", userId: "gm1", data: { a: 1 } }, { nope: true }, { event: "big", data: "x".repeat(5000) }]) {
    M.sendLog(e);
    await new Promise(r => setTimeout(r, 20));
  }
  assert.deepEqual(logged, [{ event: "plan.submit", user: "Ann", userId: "p1", data: { a: 1 } }]);
});

await test("notices: only a GM may send one, and only the token's owner sees it", async () => {
  env.setUser("p1");
  env.notes.length = 0;
  assert.equal(await M.showNotice({ tokenUuid: "Token.mine", text: "hi" }, p1), false, "from a player");
  assert.equal(await M.showNotice({ tokenUuid: "Token.theirs", text: "hi" }, gm), false, "not mine");
  assert.equal(await M.showNotice({ tokenUuid: "Token.mine", text: "hi" }, gm), true, "from the GM, my token");
  assert.deepEqual(env.notes.map(n => n.message), ["hi"]);
  env.setUser("gm1");
  const sent = [];
  for (const u of game.users.contents) u.query = (name, data) => { sent.push([u.id, name, data]); return Promise.resolve(true); };
  assert.equal(M.notifyOwners(mine, "go", true), 1);
  assert.deepEqual(sent, [["p1", "flight-plan.notify", { tokenUuid: "Token.mine", text: "go", openSheet: true }]]);
});

await test("no socket listener or socket send is left in shipped code", async () => {
  for (const f of fs.readdirSync(new URL("../scripts/", import.meta.url))) {
    const s = fs.readFileSync(new URL(`../scripts/${f}`, import.meta.url), "utf8");
    assert.doesNotMatch(s, /game\.socket\.(on|emit)\(/, f);
  }
  const m = JSON.parse(fs.readFileSync(new URL("../module.json", import.meta.url), "utf8"));
  assert.equal(m.socket, undefined, "module.json asks for no socket");
});

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
