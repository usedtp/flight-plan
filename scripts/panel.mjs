/**
 * The Flight Plan bar at the bottom of the screen.
 * Player: Plan path (click the map), New leg, Execute / Run on my turn, Stand up, report.
 * GM: movement left for the current combatant, Dash, +5, -5, Run their plan.
 * This file draws the bar. The parts: panel-state (who, menus, redraw scheduler), panel-cards (goal cards),
 * panel-items (buttons and status), panel-wire (what the buttons do).
 */
import { log } from "./diag.mjs";
import { activeCombat, label } from "./tokens.mjs";
import { isDismissed } from "./dismiss.mjs";
import { isPlanning, session, stopPlanning, goalState } from "./planner.mjs";
import { describeOverride } from "./override.mjs";
import { allMessages, waitingList } from "./approval.mjs";
import { layoutBar, pickerRows } from "./layout.mjs";
import { abilityLook, goalById, goalItems, level3, stepsFor } from "./goal-tree.mjs";
import { barOpened } from "./most-used.mjs";
import { coachView, legendaryFor } from "./coach.mjs";
import { summaryFor } from "./goal-scene.mjs";
import { enabled, esc, menus, pickerEntries, setDrawer, subject, TOGGLES } from "./panel-state.mjs";
import { goalCards } from "./panel-cards.mjs";
import { barItems } from "./panel-items.mjs";
import { wireBar } from "./panel-wire.mjs";
import { wireAbilities } from "./statblock.mjs";
import { refreshView } from "./familiar-view.mjs";
import { attackCount } from "./attacks.mjs";
import { readiedBar } from "./ready-panel.mjs";
import { turnRow, wireTurn } from "./turn-panel.mjs";
import { cardBox, creatureListOn, fillCard } from "./creatures.mjs";
import { focusedUnseen, lineFor, unseenTree } from "./unseen.mjs";
import { goalMark, npcView, styleMenu, wireNpc } from "./npc.mjs";

let el = null;

let barFor = null; // the token the bar is about

// A bar bug must not toast on every world update mid-combat (FP-9): logged, no notice.
const drawPanel = () => log().guard("panel", () => {
  refreshView(); // 05d 24: what the screen shows follows the selection, the look and the Targets step
  const t = enabled() ? subject() : null;
  if (!t || isDismissed(activeCombat())) {
    if (isPlanning()) stopPlanning(true);
    el?.remove(); el = null; barFor = null; return;
  }
  if (!el) {
    el = document.createElement("div");
    el.id = "flight-plan-panel";
    document.body.append(el);
  }
  const { plan, allWaypoints, left, prone, planning, disengaged, reaction, override, blocked, hiding, hideDc, dashes, status, items, rider, holds, bySpeed } = barItems(t);

  const gm = game.user.isGM;
  // 05b 18.1: level 1, the goals this creature has now, grouped by intent; level 2 and 3 are cards under the picked goal.
  const mine = t.actor ? summaryFor(t) : null;
  const coach = mine ? coachView(t, mine) : { tree: { concentration: null, groups: [] }, left: null, hinted: new Set() };
  // 05f 30.12: the creature picked from the list is out of sight: only what still reaches it.
  const unseen = mine ? focusedUnseen(t) : null;
  const tree = unseen ? unseenTree(coach.tree, t, unseen.target, (goal, scope) => level3(goal, scope, mine)) : coach.tree;
  const unseenHtml = unseen ? `<div class="fp-ask" data-fp="unseen-line">${esc(lineFor(unseen))}</div>` : "";
  // 18.11: the bar has just opened for this creature.
  if (mine && barFor !== t.id) { barFor = t.id; log().guard("mostUsed", () => barOpened(t, mine, activeCombat())); }
  if (!planning) items.push(...goalItems(tree));
  // 05f 30.15, 30.16: on the GM's bar on an NPC's turn, the suggested goal and its style.
  const npc = mine && !planning ? npcView(t, mine, tree) : null;
  const goal = planning ? goalById(session?.goal) : null;
  const layout = layoutBar(items, { gm, planning, fixOpen: menus.fix, moreOpen: menus.more });
  // 05 29.2: with Extra Attack, the With row's heading says which attack this is.
  const count = goal?.id === "attack" ? attackCount(t, goalState()?.pick.use) : null;
  const heading = r => (r.id === "what" && count?.n > 1 ? `<span class="fp-pill">With what · Attack ${count.k} of ${count.n}</span>`
    : r.label ? `<span class="fp-k">${esc(r.label)}</span>` : "");
  const goalHtml = i => {
    const marked = coach.hinted.has(i.goal);
    const sug = goalMark(npc, i.goal ?? i.abilityGoal, i.ability ?? null);
    const sub = [i.line2, marked ? "not used yet" : null].filter(Boolean).join(", ");
    const own = abilityLook(i); // 0.77.0: a monster's own stat block ability
    const title = own?.title ?? (i.grant ? `Use ${i.grant}.` : `Plan with this goal: ${i.label}. ${stepsFor(i.goal)[0]?.label ?? ""}`);
    const cls = `${marked ? "fp-hint" : ""}${own?.cls ?? ""}${sug?.cls ?? ""}`.trim();
    const l3 = [sub ? esc(sub) : "", sug?.line ?? ""].filter(Boolean).join(" · ");
    return `<button type="button" data-fp="${i.fp}"${i.grant ? ` data-item="${esc(i.grant)}"` : ""}${own?.disabled ? " disabled" : ""}${cls ? ` class="${cls}"` : ""} title="${esc(title)}">${esc(i.label)}${sug?.mark ?? ""}${l3 ? `<small class="fp-l3">${l3}</small>` : ""}</button>`;
  };
  const itemHtml = i => i.html ?? goalHtml(i);
  const toggle = id => {
    const [icon, text, title] = TOGGLES[id];
    return `<button type="button" class="fp-toggle${menus[id] ? " fp-on" : ""}" data-fp="${id}" aria-expanded="${!!menus[id]}" title="${esc(title)}"><i class="${icon}"></i> ${esc(text)}</button>`;
  };
  // Menu buttons sit at the right of the last goal row, GM and player (05 22.5).
  const goalRows = layout.rows.filter(r => r.id.startsWith("g-"));
  const toggleRow = goalRows.at(-1)?.id ?? null;
  // 05 22.6: the heading above the goals.
  const askLine = r => (r === goalRows[0] ? `<div class="fp-ask" data-fp-ask>${esc(tree.heading ?? "What do you want to do?")}</div>${unseenHtml}` : "");
  const rowHtml = r => `<div class="fp-row" data-row="${r.id}"${r.menu ? ` data-fp-menu="${r.menu}"` : ""}${r.hidden ? " hidden" : ""}>`
    + `${heading(r)}${r.items.map(itemHtml).join("")}`
    + `${r.id === toggleRow && layout.toggles.length ? `<span class="fp-right">${layout.toggles.map(toggle).join("")}</span>` : ""}</div>`;
  let rows = layout.rows.map(r => askLine(r) + rowHtml(r)).join("");
  if (layout.toggles.length && !layout.rows.some(r => r.id === toggleRow)) rows += `<div class="fp-row"><span class="fp-right">${layout.toggles.map(toggle).join("")}</span></div>`;
  const head = id => layout.header.filter(i => i.fp === id).map(itemHtml).join("");
  const picker = pickerRows(pickerEntries(), { gm }).map(r => `<div class="fp-row fp-picker" data-row="${r.id}"><span class="fp-k">${esc(r.label)}</span><span class="fp-scroll">`
    + r.items.map(e => `<button type="button" class="${e.id === t.id ? "fp-on" : ""}" data-fp="pick" data-token="${e.id}" aria-pressed="${e.id === t.id}" title="Make the bar about ${esc(e.text)}">${esc(e.text)}${e.turn ? " (turn)" : ""}${e.pending ? ` (${e.pending})` : ""}</button>`).join("")
    + `</span></div>`).join("");
  // 17b.2 and 05 25: on the GM's bar, the open requests and what creatures have readied, above everything else;
  // under the name, this creature's own readied action.
  const readied = readiedBar(t, { gm, planning, waiting: gm ? waitingList(allMessages()) : [] });
  const goalBox = goal ? goalCards(goal, mine, goalState(), coach.left) : "";
  const legendary = planning ? "" : legendaryFor().map(r => `<div class="fp-row" data-row="legendary"><button type="button" data-fp="legendary" data-token="${esc(r.tokenId)}">${esc(r.text)}<small class="fp-l3">${esc(r.line2)}</small></button></div>`).join("");
  const concentration = !planning && tree.concentration ? `<div class="fp-conc" data-fp-conc>${esc(tree.concentration)}</div>` : "";

  // Title strip like a Foundry window: title at the left, menu and close at the right, drag by the strip.
  const strip = `<div class="fp-titlebar"><span class="fp-title">Flight Plan</span><span class="fp-bar-tools">`
    + `${creatureListOn() && activeCombat()?.started ? '<button type="button" class="fp-menu-btn" data-fp="creatures" title="Creatures" aria-label="Creatures"><i class="fa-solid fa-users"></i></button>' : ""}`
    + `<button type="button" class="fp-menu-btn" data-fp="menu" aria-haspopup="true" aria-expanded="false" title="Options"><i class="fa-solid fa-ellipsis-vertical"></i></button>${head("dismiss")}</span>`
    + `<div class="fp-menu" hidden><button type="button" data-fp="report-error" title="Report something wrong: cost, path, pause, or numbers.">Report: Error</button>`
    + `<button type="button" data-fp="report-unclear" title="Report something hard to understand.">Report: Unclear</button>`
    + `<button type="button" data-fp="reset-pos" title="Put the bar back in its default spot.">Reset bar position</button></div></div>`;
  el.innerHTML = `
    ${strip}
    ${turnRow(t, { planning })}
    ${cardBox(t, { planning })}
    ${readied.top}
    ${legendary}
    ${picker}
    <div class="fp-main">
      <span class="fp-name" role="button" tabindex="0" data-fp="who" data-token="${esc(t.id)}" title="Open the sheet and show the token">${esc(label(t))}</span>
      <span class="fp-left"><b>${left}</b> ft left${bySpeed ? ` (${esc(bySpeed)})` : ""}${prone ? " · Prone" : ""}${dashes.length ? ` · Dashed${dashes.length > 1 ? ` x${dashes.length}` : ""}` : ""}${disengaged ? " · Disengaged" : ""}${hiding ? ` · Hidden${Number.isFinite(hideDc) ? ` (DC ${hideDc})` : ""}` : ""}${reaction ? " · Reaction used" : ""}${blocked ? ` · ${esc(blocked)}` : ""}${override ? ` · <span title="${esc(describeOverride(override))}">GM override</span>` : ""}${readied.suffix}</span>
      <span class="fp-right fp-head">${head("reaction")}</span>
    </div>
    ${readied.row}${concentration}${planning ? unseenHtml : ""}${goalBox}${styleMenu(npc)}
    <div class="fp-rows">${rows}</div>
    ${status ? `<div class="fp-status">${esc(status)}</div>` : ""}`;
  wireBar(el, { t, plan, allWaypoints, holds, rider, layout, status, left });
  wireTurn(el, t);
  wireNpc(el, t, () => drawPanel());
  wireAbilities(el, t, layout);
  const bar = el;
  log().guard("creature card", () => fillCard(bar, t), { notify: false });
}, { notify: false });
setDrawer(drawPanel);

// The bar's public functions stay importable from this file.
export { renderPanel } from "./panel-state.mjs";
export { goalCards } from "./panel-cards.mjs";
export { hideBar, onToggleKey, pickCreature, showBar } from "./panel-wire.mjs";
