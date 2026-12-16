// M76: a Browser pane that is not painting draws no frames; the live suite then drives the canvas itself.
import assert from "node:assert/strict";
import { test } from "node:test";
const { keepFrames } = await import("../scripts/selftest-frames.mjs");

function rig() {
  const r = { now: 1000, frames: [], ticks: [], tick: null, ended: false };
  r.stop = keepFrames({
    ticker: { update: t => r.ticks.push(t) }, now: () => r.now,
    frame: fn => r.frames.push(fn),
    clock: fn => { r.tick = fn; return () => { r.ended = true; }; }
  });
  r.draw = () => r.frames.splice(0).forEach(fn => fn());
  return r;
}

test("M76: with no frame from the page the clock drives the canvas", () => {
  const r = rig();
  r.now += 300; r.tick();
  assert.deepEqual(r.ticks, [1300]);
});

test("M76: while the page draws frames the clock stays out of the way", () => {
  const r = rig();
  r.now += 300; r.draw(); r.now += 100; r.tick();
  assert.deepEqual(r.ticks, []);
});

test("M76: stop ends the clock and the frame loop", () => {
  const r = rig();
  r.stop();
  assert.equal(r.ended, true);
  r.draw();
  assert.equal(r.frames.length, 0, "no new frame is asked for");
});
