// FP-12: private Foundry and dnd5e calls in one place. Run: node --test tests/compat.test.mjs
import assert from "node:assert/strict";
import { settle } from "./support/settle.mjs";
import { test } from "node:test";
const notes = [];
const logger = { error() {}, warn: (m) => notes.push(m), info() {}, debug() {}, unclear: (k, m) => notes.push(m), guard: async (l, fn) => fn() };
globalThis.UsedtpLogger = { forModule: () => logger };
globalThis.game = { release: { generation: 14 }, system: { id: "dnd5e", version: "6.0.6" } };
const C = await import("../scripts/compat.mjs");

await test("tested versions pass; another major logs once", () => {
  assert.equal(C.checkVersions(), true);
  assert.equal(C.checkVersions({ release: { generation: 15 }, system: { id: "dnd5e", version: "7.0.0" } }), false);
  C.checkVersions({ release: { generation: 15 } });
  assert.equal(notes.filter(m => m.includes("untested")).length, 1, "once per session");
  assert.ok(notes[0].includes("Foundry 15 and dnd5e 7"));
  assert.equal(C.checkVersions({}), true, "unknown versions pass");
});

await test("present members are called through", async () => {
  const token = { _getVisionBlindedStates: () => ({ blind: true }), _getVisionSourceData: () => ({ radius: 5 }) };
  globalThis.canvas = { visibility: { _createVisibilityTestConfig: (points, o) => ({ points, ...o }) } };
  assert.deepEqual(C.visionBlindedStates(token), { blind: true });
  assert.deepEqual(C.visionSourceData(token), { radius: 5 });
  assert.deepEqual(C.visibilityTestConfig([1], { tolerance: 0 }), { points: [1], tolerance: 0 });
  const doc = { _findSupportingSurface: ({ position }) => ({ elevation: position.elevation - 10 }), _isFalling: o => o?.position?.elevation > 0 };
  assert.equal(C.supportingSurface(doc, { elevation: 30 }), 20);
  assert.equal(C.hasFalling(doc), true);
  assert.equal(C.isFalling(doc, { position: { elevation: 5 } }), true);
  let settled = false;
  await C.fallSettled({ _falling: settle(3).then(() => { settled = true; }) });
  assert.equal(settled, true, "waits for dnd5e's fall");
  // The underscore members only; the _del row is checked on kit v2 in tests/deletion.test.mjs (this file has no kit).
  assert.deepEqual(C.privateApis({ token, tokenDoc: doc }).filter(([n]) => !n.startsWith("_del")).map(([, ok]) => ok), [true, true, true, true, true]);
});

await test("missing members give the safe answer and are named once", async () => {
  notes.length = 0;
  globalThis.canvas = { visibility: {} };
  assert.deepEqual(C.visionBlindedStates({}), {});
  assert.equal(C.visionSourceData({}), null, "no source data: no sight test");
  assert.equal(C.visibilityTestConfig([], {}), null);
  assert.equal(C.supportingSurface({}, { elevation: 30 }), 0);
  assert.equal(C.hasFalling({}), false);
  assert.equal(C.isFalling({}), false);
  C.visionSourceData({});
  assert.equal(notes.filter(m => m.includes("_getVisionSourceData")).length, 1, "once");
  assert.equal(notes.filter(m => m.includes("missing")).length, 5);
  await C.fallSettled(undefined);
  assert.deepEqual(C.privateApis({ token: {}, tokenDoc: {} }).filter(([n, ok]) => !ok && !n.startsWith("_del")).length, 5);
});

