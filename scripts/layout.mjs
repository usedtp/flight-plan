import { GROUPS } from "./goal-tree.mjs";

/**
 * Where every bar button goes (05 section 17a, 17d, 17h; goal rows 05b 18.1). Pure: no Foundry calls, so Node tests can check that
 * each data-fp name has exactly one place and that closed menus keep their buttons in the page (hidden).
 */

/** Rows in drawing order, with the label shown at their left. */
export const ROWS = {
  now: "Now",
  move: "Move",
  action: "Action",
  ask: "Ask GM",
  // Goal groups (05b 18.1), one row each, filled by the goal items' own place "g-<group>".
  ...Object.fromEntries(GROUPS.map(g => [`g-${g.id}`, g.label])),
  speed: "Speed",
  position: "Position",
  setup: "Setup",
  what: "With",
  target: "Target",
  travel: "How",
  avoid: "Avoid",
  edit: "",
  finish: ""
};

const GROUP_ROWS = GROUPS.map(g => `g-${g.id}`);

/** The menu a row belongs to: closed menus stay in the page, hidden (17b.4). */
const MENU = { speed: "fix", position: "fix", setup: "fix" };

/** One place per data-fp name. Hold buttons (hold0, hold1...) carry their own place (holdPlace). */
export const PLACE = {
  // Header.
  reaction: "header", dismiss: "header",
  // Now: only when it applies.
  go: "now", readied: "now", skipextra: "now", mount: "now", influence: "now", beyond: "now", amberok: "now",
  accept: "now", edit: "now", decline: "now", choosestand: "now", choosecrawl: "now", takeback: "now", undash: "now",
  found: "now", noise: "now", climb: "now", obstacle: "now",
  // Move.
  plan: "move", arm: "move", back: "move", gmback: "move", clear: "move", send: "move", withdraw: "move",
  // Action. (The planner's How row is the buttons data-fp "how" (17g.1, 0.25.0); it goes in the travel row below.)
  dash: "action", disengage: "action", hide: "action", ready: "action", drop: "action", stand: "action",
  retreat: "action", dismount: "action", mountdash: "action",
  // Ask GM (player).
  ask: "ask", extra: "ask",
  // GM Fix menu.
  plus: "speed", minus: "speed", extramove: "speed", jumpx: "speed", override: "speed",
  forced: "position", teleport: "position", swap: "position", compel: "position",
  effects: "setup", companion: "setup", accepts: "setup",
  // Planning bar (17d, 17g): How row, Lower, Raise | Avoid row | Set waypoint, Undo ... Dismount here | Apply last.
  how: "travel", lower: "travel", raise: "travel",
  avoid: "avoid",
  // Goals with lit squares (17i, 0.26.0): which weapon or spell, the Dash toggle, which creature.
  use: "what", goaldash: "what", aim: "target",
  setpoint: "edit", undo: "edit", leg: "edit", wipe: "edit", drophere: "edit", standhere: "edit", bring: "edit", mounthere: "edit", dismounthere: "edit",
  apply: "finish"
};
export const placeOf = item => item.place ?? PLACE[item.fp] ?? null;

/** Hold buttons: where each kind goes (17a). */
export const HOLD_PLACE = { escape: "now", slip: "now", escapeArtist: "now", free: "now", drag: "action", letGo: "action", putDown: "action", carry: "position", over: "position", set: "setup" };

/**
 * Sections of the bar, in drawing order.
 * @param {{fp: string, place?: string}[]} items  buttons the bar would show now
 * @param {{gm: boolean, planning: boolean, fixOpen?: boolean, goalsOpen?: boolean, moreOpen?: boolean}} o
 * @returns {{header: object[], rows: {id: string, label: string, items: object[], menu: string|null, hidden: boolean}[], toggles: string[]}}
 *   toggles: the menu buttons to draw (fix, goals, more); each sits at the right of its row.
 */
export function layoutBar(items, { gm, planning, fixOpen = false, goalsOpen = false, moreOpen = false } = {}) {
  const by = new Map(Object.keys(ROWS).map(r => [r, []]));
  const header = [];
  for (const item of items) {
    const place = placeOf(item);
    if (place === "header") header.push(item);
    else if (by.has(place)) by.get(place).push(item);
  }

  const row = (id, menu = null, open = true) => ({ id, label: ROWS[id], items: by.get(id), menu, hidden: !!menu && !open });
  let rows;
  const toggles = [];
  if (planning) {
    rows = [row("now"), row("what"), row("target"), row("travel"), row("avoid"), row("edit"), row("finish")];
  } else if (gm) {
    // GM (17a): Now, Move, Action with Goals and Fix at its right; goal rows (05b 18.1) and the Fix menu open below.
    rows = [row("now"), row("move"), row("action"),
      ...GROUP_ROWS.map(id => row(id, "goals", goalsOpen)),
      row("speed", MENU.speed, fixOpen), row("position", MENU.position, fixOpen), row("setup", MENU.setup, fixOpen)];
    toggles.push("goals", "fix");
  } else {
    // Player (17a, 05b 18.1): goal rows replace Move, Action and Ask GM, which stay in the page under More.
    rows = [row("now"), ...GROUP_ROWS.map(id => row(id)),
      row("move", "more", moreOpen), row("action", "more", moreOpen), row("ask", "more", moreOpen)];
    toggles.push("more");
  }
  return { header, rows: rows.filter(r => r.items.length), toggles };
}

/**
 * Creature picker (17h). `entries` are the combat's creatures in initiative order:
 * {id, name, pc, owned, defeated, turn}. Same names are numbered; defeated NPCs are left out.
 * GM: two rows, NPCs and PCs. Player: one row "You run", only owned creatures, hidden when there is only one.
 */
export function pickerRows(entries, { gm }) {
  const shown = entries.filter(e => (gm ? !(e.defeated && !e.pc) : e.owned));
  const seen = new Map();
  const named = shown.map(e => {
    const n = (seen.get(e.name) ?? 0) + 1;
    seen.set(e.name, n);
    return { ...e, text: n > 1 ? `${e.name} ${n}` : e.name };
  });
  if (gm) {
    return [
      { id: "npcs", label: "NPCs", items: named.filter(e => !e.pc) },
      { id: "pcs", label: "PCs", items: named.filter(e => e.pc) }
    ].filter(r => r.items.length);
  }
  return named.length > 1 ? [{ id: "mine", label: "You run", items: named }] : [];
}

/** Put the finished bar in place only after every row is in it (17e: the report row was added after applyPos). */
export function finishBar(el, slot, reportRow, place) {
  (slot ?? el).append(reportRow);
  place(el);
}
