/** The turn row at the top of the bar (05 29.3 to 29.5): drawn from the steps and from where the tokens are now. */
import { log } from "./diag.mjs";
import { isTurnOf, tokenDistance } from "./tokens.mjs";
import { esc, renderPanel } from "./panel-state.mjs";
import { reactionUsed } from "./reaction.mjs";
import { attackNote, budgetLine, chipLabel, moveFeet } from "./turn-core.mjs";
import { answerHit, moveInTurn, openStep, removeFromTurn, swapInTurn, turnFeet, turnView } from "./turn.mjs";

let swapping = null; // the If you hit step whose other choices are open
let refused = null; // { token, text }: the drag rule's line, for 5 seconds
const REFUSED_MS = 5000;

const at = d => d?._source ?? d;
const distance = (a, b) => tokenDistance(a, b, { posA: at(a), posB: at(b) });

/** A move to a creature follows it: once the target has moved, the feet are what it takes to reach it now. */
function stepWords(t, s, target) {
  if (s.kind !== "move" || s.done || !target || !s.targetAt) return chipLabel(s);
  const p = at(target);
  if (p.x === s.targetAt.x && p.y === s.targetAt.y) return chipLabel(s);
  return chipLabel({ ...s, feet: moveFeet(distance(t, target), s.reach ?? 5) });
}

/** The row's HTML, or "" off the creature's turn and while planning. */
export function turnRow(t, { planning = false } = {}) {
  if (planning || !t?.isOwner || !isTurnOf(t)) return "";
  const { steps } = turnView(t);
  const feet = turnFeet(t);
  const next = steps.find(s => !s.done)?.id;
  const button = (fp, s, text, more = "") => `<button type="button" data-fp="${fp}" data-step="${s.id}"${more}>${text}</button>`;
  const chips = steps.map((s, i) => {
    const target = s.target ? t.parent?.tokens.get(s.target) : null;
    let words = stepWords(t, s, target);
    if (s.id === next) words = `Next: ${words}`;
    let notes = "";
    if (s.kind === "attack" && !s.done && target) {
      const moveBefore = steps.slice(0, i).some(x => x.kind === "move" && !x.done);
      const note = attackNote({ prone: !!target.actor?.statuses?.has("prone"), distance: distance(t, target), range: s.range ?? 5, moveBefore });
      if (note.line) notes += `<small class="fp-step-note">${esc(note.line)}</small>`;
      if (note.out) notes += `<small class="fp-step-red">${esc(note.out)}</small>`;
    }
    if (s.warn) notes += `<small class="fp-step-red">${esc(s.warn)}</small>`;
    if (s.ask) notes += `<span class="fp-step-ask">${button("ifhit-yes", s, "Hit")}${button("ifhit-no", s, "Missed")}</span>`;
    if (s.id === swapping && !s.result) {
      notes += (s.others ?? []).map(o => button("ifhit-pick", s, esc(o.label), ` data-key="${esc(o.key)}"`)).join("");
    }
    const state = s.done ? "fp-done" : s.id === next ? "fp-todo fp-next" : "fp-todo";
    return `<div class="fp-step ${state}" data-step="${s.id}" data-index="${i}"${s.done ? "" : ' draggable="true"'}>`
      + `<i class="fa-solid ${s.done ? "fa-check" : "fa-grip-vertical"}"></i>`
      + button("step", s, `<span class="fp-step-label">${esc(words)}</span>`, ' class="fp-step-btn"')
      + (s.done ? "" : button("stepx", s, "x", ' class="fp-step-x" title="Remove this step"'))
      + `${notes}</div>`;
  }).join("");
  const line = budgetLine(steps, { ...feet, reaction: !!reactionUsed(t) });
  return `<div class="fp-turn" data-fp="turnrow"><div class="fp-turn-head"><span class="fp-pill">Your turn</span><span class="fp-budget">${esc(line)}</span></div>`
    + `<div class="fp-steps">${chips}<button type="button" class="fp-step-add" data-fp="stepadd" title="Pick what comes next">Add</button></div>`
    + `${refused?.token === t.id ? `<div class="fp-step-red" data-fp-refused>${esc(refused.text)}</div>` : ""}</div>`;
}

function refuse(t, text) {
  refused = { token: t.id, text };
  setTimeout(() => { refused = null; renderPanel(); }, REFUSED_MS);
  return renderPanel();
}

export function wireTurn(el, t) {
  if (!el.querySelector("[data-fp=turnrow]")) return;
  const each = (fp, fn) => {
    for (const b of el.querySelectorAll(`[data-fp=${fp}]`)) b.addEventListener("click", () => log().guard(`panel.${fp}`, () => fn(b.dataset.step, b)));
  };
  each("stepx", id => removeFromTurn(t, id));
  each("step", async id => {
    if (await openStep(t, id)) return;
    // An If you hit step still to happen: the other things that fit.
    swapping = swapping === id ? null : id;
    return renderPanel();
  });
  each("ifhit-yes", id => answerHit(t, id, true));
  each("ifhit-no", id => answerHit(t, id, false));
  each("ifhit-pick", (id, b) => { swapping = null; return swapInTurn(t, id, b.dataset.key); });
  each("stepadd", () => {
    const rows = Array.from(el.querySelectorAll('[data-row^="g-"]'));
    rows[0]?.scrollIntoView?.({ block: "nearest" });
    for (const r of rows) r.classList.add("fp-outline");
    setTimeout(() => { for (const r of rows) r.classList.remove("fp-outline"); }, 2000);
  });
  let dragged = null;
  for (const chip of el.querySelectorAll(".fp-step")) {
    chip.addEventListener("dragstart", ev => { dragged = chip.dataset.step; ev.dataTransfer?.setData("text/plain", dragged); });
    chip.addEventListener("dragover", ev => ev.preventDefault());
    chip.addEventListener("drop", ev => {
      ev.preventDefault();
      const id = ev.dataTransfer?.getData("text/plain") || dragged;
      if (!id || id === chip.dataset.step) return;
      log().guard("panel.stepdrop", async () => {
        const error = await moveInTurn(t, id, Number(chip.dataset.index));
        if (error) return refuse(t, error);
      });
    });
  }
}
