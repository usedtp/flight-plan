/**
 * Lets the user drag the Flight Plan bar anywhere on screen by its title strip.
 * Position is saved per user (client setting "panelPos") and kept across reloads.
 * Double-click the strip to put the bar back in its default spot. The bar is kept fully on screen
 * when the window is resized.
 */
import { log } from "./diag.mjs";
import { MODULE_ID } from "./movement-log.mjs";

const KEY = "panelPos";

/** Keep a box of size w x h fully inside a viewport of size vw x vh. Pure, tested in Node. */
export function clampPos({ x, y }, { w, h }, { vw, vh }) {
  return {
    x: Math.round(Math.min(Math.max(0, x), Math.max(0, vw - w))),
    y: Math.round(Math.min(Math.max(0, y), Math.max(0, vh - h)))
  };
}

export function registerDragSetting() {
  game.settings.register(MODULE_ID, KEY, { scope: "client", config: false, type: Object, default: null });
  window.addEventListener("resize", () => { const el = document.getElementById("flight-plan-panel"); if (el) applyPos(el); });
}

const saved = () => { try { return game.settings.get(MODULE_ID, KEY); } catch { return null; } };
const viewport = () => ({ vw: window.innerWidth, vh: window.innerHeight });

/** Put the bar where the user left it, or leave the CSS default. */
export function applyPos(el) {
  const pos = saved();
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) {
    el.classList.remove("fp-moved");
    el.style.left = el.style.top = el.style.bottom = "";
    return;
  }
  const r = el.getBoundingClientRect();
  const p = clampPos(pos, { w: r.width, h: r.height }, viewport());
  el.classList.add("fp-moved");
  el.style.left = `${p.x}px`;
  el.style.top = `${p.y}px`;
  el.style.bottom = "auto";
}

/** Put the bar back in its default spot. */
export async function resetPos(el) {
  await game.settings.set(MODULE_ID, KEY, null);
  applyPos(el);
}

/** The title strip is the handle, like a Foundry window: press and hold empty space in it and drag. Call after each render. */
export function addTitleDrag(el) {
  const strip = el.querySelector(".fp-titlebar");
  if (!strip) return;
  strip.title = "Drag to move this bar. Double-click to put it back.";
  strip.addEventListener("dblclick", ev => {
    if (ev.target.closest("button")) return;
    ev.preventDefault();
    log().guard("bar reset", () => resetPos(el));
  });
  strip.addEventListener("pointerdown", ev => {
    if (ev.button !== 0 || ev.target.closest("button")) return;
    ev.preventDefault();
    const r = el.getBoundingClientRect();
    const dx = ev.clientX - r.left;
    const dy = ev.clientY - r.top;
    let last = { x: r.left, y: r.top };
    el.classList.add("fp-moved", "fp-dragging");
    el.style.bottom = "auto";
    const move = e => {
      last = clampPos({ x: e.clientX - dx, y: e.clientY - dy }, { w: r.width, h: r.height }, viewport());
      el.style.left = `${last.x}px`;
      el.style.top = `${last.y}px`;
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      el.classList.remove("fp-dragging");
      log().guard("bar save position", () => game.settings.set(MODULE_ID, KEY, last));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });
}
