/**
 * Where every bar button goes (05 section 17a, 17d, 17h, 17i). Pure: no Foundry calls, so Node tests can check that
 * each data-fp name has exactly one place and that closed menus keep their buttons in the page (hidden).
 */

/** Rows in drawing order, with the label shown at their left. */
export const ROWS = {
  now: "Now",
  move: "Move",
  action: "Action",
  ask: "Ask GM",
  act: "Act on",
  survive: "Survive",
  help: "Help, go",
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
  // Planning bar (17d, 17g): How row, Lower, Raise | Avoid row | Undo point ... Dismount here | Done last.
  how: "travel", lower: "travel", raise: "travel",
  avoid: "avoid",
  // Goals with lit squares (17i, 0.26.0): which weapon or spell, the Dash toggle, which creature.
  use: "what", goaldash: "what", aim: "target",
  undo: "edit", leg: "edit", wipe: "edit", drophere: "edit", standhere: "edit", bring: "edit", mounthere: "edit", dismounthere: "edit",
  done: "finish"
};
export const placeOf = item => item.place ?? PLACE[item.fp] ?? null;

/** Hold buttons: where each kind goes (17a). */
export const HOLD_PLACE = { escape: "now", slip: "now", escapeArtist: "now", free: "now", drag: "action", letGo: "action", putDown: "action", carry: "position", over: "position", set: "setup" };

/** The player's goals (17i): why you move, then how. Lit squares and their rows: goal-core.mjs LIT_GOALS (0.26.0). */
export const GOALS = [
  { id: "next", row: "act", label: "Get next to", steps: ["What: pick the melee weapon or touch spell, then the creature (enemy or ally).", "Stand: click a square within your reach of them.", "Then (optional): a second square to get back to."] },
  { id: "range", row: "act", label: "Get in range", steps: ["What: pick the ranged weapon or spell, then the target.", "Stand: click a square with a shot. Long range, or an enemy within 5 ft, gives Disadvantage.", "Then (optional): a second square to get back to, then Hide if you can."] },
  { id: "area", row: "act", label: "Place an area", steps: ["What: pick the cone, line, burst or aura.", "Stand: click a square, aim it, see who is inside."] },
  { id: "away", row: "survive", label: "Break away", steps: ["Who holds you: the enemies whose reach you are in.", "Way out: Disengage or a teleport, if you have one.", "Go: click where to keep fighting from."] },
  { id: "retreat", row: "survive", label: "Retreat", steps: ["Way out: Dash, Disengage, a teleport or Dodge.", "Go: click a square far from enemies, or out of their sight."] },
  { id: "hide", row: "survive", label: "Hide", steps: ["Spot: click a square out of every enemy's sight.", "Cover: the GM confirms it.", "Roll: DC 15 Stealth."] },
  { id: "hazard", row: "survive", label: "Leave a hazard", steps: ["What hurts you: the area you are in.", "Go: click a square outside it (Dash, jump or teleport if needed)."] },
  { id: "free", row: "survive", label: "Break free", steps: ["Pick one: escape a grapple, escape a restraint, or stand up."] },
  { id: "protect", row: "help", label: "Protect", steps: ["Ally: pick who you protect.", "Stand: click a square within 5 ft of them, or in the way.", "Guard: Dodge, Protection, Interception, Sentinel or a readied move."] },
  { id: "there", row: "help", label: "Go there", steps: ["Path: click the place, door or object.", "How: walk, climb, swim, jump, fly or teleport; Dash or drop prone if needed."] }
];
export const goalById = id => GOALS.find(g => g.id === id) ?? null;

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
  const goals = GOALS.map(g => ({ fp: `goal-${g.id}`, goal: g.id, row: g.row, label: g.label }));
  for (const g of goals) by.get(g.row).push(g);

  const row = (id, menu = null, open = true) => ({ id, label: ROWS[id], items: by.get(id), menu, hidden: !!menu && !open });
  let rows;
  const toggles = [];
  if (planning) {
    rows = [row("now"), row("what"), row("target"), row("travel"), row("avoid"), row("edit"), row("finish")];
  } else if (gm) {
    // GM (17a): Now, Move, Action with Goals and Fix at its right; goal rows and the Fix menu open below.
    rows = [row("now"), row("move"), row("action"),
      row("act", "goals", goalsOpen), row("survive", "goals", goalsOpen), row("help", "goals", goalsOpen),
      row("speed", MENU.speed, fixOpen), row("position", MENU.position, fixOpen), row("setup", MENU.setup, fixOpen)];
    toggles.push("goals", "fix");
  } else {
    // Player (17a, 17i): goal rows replace Move, Action and Ask GM, which stay in the page under More.
    rows = [row("now"), row("act"), row("survive"), row("help"),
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
