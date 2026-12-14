/**
 * The readied actions on the bar (05 section 25): the GM's list with the Waiting for you lines, and a creature's own
 * readied action. Three client settings: each browser keeps its own screen.
 */
import { MODULE_ID } from "./movement-log.mjs";
import { activeCombat } from "./tokens.mjs";
import { readyOf } from "./extra.mjs";
import { playerReadiedText, playerTriggerWords, readiedList } from "./ready-core.mjs";
import { esc } from "./panel-state.mjs";

const LAYOUTS = { rows: "Two folding rows (default)", box: "One box" };
const VIEWS = { line: "Its own line (default)", mark: "A short mark on the name line" };
const FOLDS = { wait: true, readied: false };

export function registerReadySettings(rerender = () => {}) {
  const add = (key, data) => {
    if (game.settings.settings?.has?.(`${MODULE_ID}.${key}`)) return;
    game.settings.register(MODULE_ID, key, { scope: "client", onChange: () => rerender(), ...data });
  };
  add("gmReadiedLayout", { name: "Readied actions on the GM's bar", hint: "How the bar lists what waits for the GM and what creatures have readied.",
    config: true, type: String, default: "rows", choices: LAYOUTS });
  add("playerReadiedView", { name: "Your readied action on the bar", hint: "How the bar shows what this creature has readied.",
    config: true, type: String, default: "line", choices: VIEWS });
  add("barFolds", { config: false, type: Object, default: { wait: true, readied: false } });
}

export const readiedView = () => (game.settings.get(MODULE_ID, "playerReadiedView") === "mark" ? "mark" : "line");
export const barFolds = () => ({ ...FOLDS, ...(game.settings.get(MODULE_ID, "barFolds") ?? {}) });

/** Every token on the viewed scene with something readied. */
function sceneReadied() {
  const turns = Array.from(activeCombat()?.turns ?? []);
  return Array.from(canvas?.scene?.tokens ?? []).flatMap(t => {
    const ready = readyOf(t);
    if (!ready) return [];
    const turnIndex = turns.findIndex(c => c.tokenId === t.id);
    return [{ tokenUuid: t.uuid, id: t.id, name: t.name, playerOwned: !!t.hasPlayerOwner, turnIndex: turnIndex < 0 ? null : turnIndex, ready }];
  });
}

const waitLine = (w, label) => `<div class="fp-row fp-wait" data-row="wait" data-msg="${w.id}">${label ? `<span class="fp-k">Waiting for you</span>` : ""}<span class="fp-wait-text">${esc(w.text)}</span>`
  + w.buttons.map(b => `<button type="button" data-fp="wait" data-action="${b.action}" data-msg="${w.id}">${esc(b.label)}</button>`).join("") + `</div>`;
const GM_BUTTONS = [["readied-show", "Show", "Select the token and go to it."], ["readied-now", "Now", "The trigger happened: use it, with the Reaction."],
  ["readied-letgo", "Let go", "Drop it without using the Reaction."]];
const readiedLine = l => `<div class="fp-row fp-readied-gm" data-row="readied-gm" data-token="${esc(l.id)}"><span class="fp-readied-text"><span class="fp-showname" role="button" tabindex="0" data-fp="showname" data-token="${esc(l.id)}" title="Open the sheet and show the token">${esc(l.name)}</span>${esc(l.text.slice(l.name.length))}</span>`
  + GM_BUTTONS.map(([fp, text, title]) => `<button type="button" data-fp="${fp}" data-token="${esc(l.id)}" title="${title}">${text}</button>`).join("") + `</div>`;
const subhead = text => `<div class="fp-subhead">${text}</div>`;
const group = (title, lines) => (lines.length ? subhead(title) + lines.map(readiedLine).join("") : "");
const list = (key, html) => `<div class="fp-list" data-fp-list="${key}">${html}</div>`;
const foldRow = (key, text, open) => `<div class="fp-row fp-listhead" data-row="fold-${key}"><button type="button" data-fp="fold-${key}" aria-expanded="${!!open}">`
  + `<i class="fa-solid fa-caret-${open ? "down" : "right"}"></i> ${esc(text)}</button></div>`;

/** The GM's part above the bar: nothing to show draws nothing. */
function gmLists(waiting, readied, layout, folds) {
  const count = readied.players.length + readied.npcs.length;
  if (layout === "box") {
    const html = waiting.map(w => waitLine(w, true)).join("") + group("Readied: players", readied.players) + group("Readied: NPCs", readied.npcs);
    return html ? list("box", html) : "";
  }
  let out = "";
  if (waiting.length) out += foldRow("wait", `Waiting for you (${waiting.length})`, folds.wait) + (folds.wait ? list("wait", waiting.map(w => waitLine(w, false)).join("")) : "");
  if (count) out += foldRow("readied", `Readied (${count})`, folds.readied) + (folds.readied ? list("readied", group("Players", readied.players) + group("NPCs", readied.npcs)) : "");
  return out;
}

/**
 * What the bar about `t` adds: the GM's lists (top), and the creature's own readied action as a line under its name
 * (row) or a mark on the name line (suffix). A player only ever gets their own creature's.
 */
export function readiedBar(t, { gm = game.user.isGM, waiting = [], entries = sceneReadied, layout = game.settings.get(MODULE_ID, "gmReadiedLayout"),
  view = readiedView(), folds = barFolds(), planning = false } = {}) {
  const top = gm ? gmLists(waiting, readiedList(entries()), layout, { ...FOLDS, ...folds }) : "";
  const ready = t.isOwner ? readyOf(t) : null;
  if (!ready) return { top, row: "", suffix: "" };
  if (view === "mark") return { top, row: "", suffix: ` · <span data-fp-mark title="When ${esc(playerTriggerWords(ready.trigger))}">Readied: ${esc(ready.label)}</span>` };
  if (planning) return { top, row: "", suffix: "" }; // as the old button: not while a path is being drawn
  const row = `<div class="fp-row" data-row="readied"><span class="fp-k">Readied</span> <span class="fp-readied-text">${esc(playerReadiedText(ready))}</span>`
    + ` <button type="button" class="fp-primary" data-fp="readied" title="The trigger happened. Uses the Reaction.">Now</button></div>`;
  return { top, row, suffix: "" };
}
