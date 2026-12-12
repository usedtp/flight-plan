import assert from "node:assert/strict";
import { test } from "node:test";
globalThis.window = { addEventListener() {} };
const { clampPos } = await import("../scripts/drag.mjs");
await test("the bar is clamped onto the screen", () => {
const box = { w: 300, h: 60 }, vp = { vw: 1000, vh: 800 };
  assert.deepEqual(clampPos({ x: 100, y: 100 }, box, vp), { x: 100, y: 100 }, "inside stays");
  assert.deepEqual(clampPos({ x: -50, y: -10 }, box, vp), { x: 0, y: 0 }, "off top-left clamped");
  assert.deepEqual(clampPos({ x: 900, y: 790 }, box, vp), { x: 700, y: 740 }, "off bottom-right clamped");
  assert.deepEqual(clampPos({ x: 10, y: 10 }, { w: 1200, h: 60 }, vp), { x: 0, y: 10 }, "wider than screen pins left");
});
