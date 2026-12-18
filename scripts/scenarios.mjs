/*
 * Test Bench scenarios (backlog B41, rebuilt on the 0.27.x goal bar): the things that need eyes. Registered only
 * when usedtp Test Bench is active. Each scenario builds its own hidden scene with Test Bench's sandbox helpers.
 *
 * Prepare drives, the GM only looks (M18): every step's prepare() puts the scene back to a known state, picks the
 * creature with the bar's own picker (that selects it and centres the view), presses the bar, clicks the map and fills
 * windows, so Reset step works and nobody has to know the bar. check() confirms what prepare left on screen; the
 * self-test runs every prepare and needs every check to pass. The instruction says where to look; expected says what.
 *
 * The bar and map drivers here (pressBar, mapClick, keyPress, fillWindow...) are shared with the self-test (selftest.mjs).
 * They work through the page, so in a dry run they drive the installed bar on screen, as a person would.
 */
import { MODULE_ID } from "./movement-log.mjs";
import { log } from "./diag.mjs";
import { savePlan } from "./plan.mjs";
import { stopPlanning } from "./planner.mjs";
import { running, resolvePause } from "./execute.mjs";
import { setCompelled } from "./compel.mjs";
import { clearEffects, cantOpportunityAttack, setAura } from "./blocks.mjs";
import { forgetAll, setAnswer } from "./walls.mjs";
import { sideOf } from "./walls-core.mjs";
import { endHiding, setHidden } from "./hide.mjs";
import { clearReaction, combatantOf, reactionUsed } from "./reaction.mjs";
import { clearOverride, getOverride } from "./override.mjs";
import { postCheckCard } from "./checks.mjs";
import { setCompanion } from "./companions.mjs";
import { companionInfo } from "./companion-core.mjs";
import { doMount, mountOf, setAccepts, unlink } from "./mounts.mjs";
import { usesFor, litSquares, plannerConstrain } from "./goals.mjs";
import { getRequest, isOpen, onRouteRequest } from "./approval.mjs";

const BENCH = "usedtp-testbench";
const SQ = 100; // one square is 5 ft
const BAR = "#flight-plan-panel";

/** Wait for n drawn frames: lets the planner, the bar (drawn 16 ms after a change) and the canvas catch up. */
export const frames = (n = 2) => new Promise(resolve => { const step = k => (k ? requestAnimationFrame(() => step(k - 1)) : resolve()); step(n); });
const on = (...keys) => [{ key: "enabled", value: true }, { key: "barHidden", value: null }, ...keys.map(key => ({ key, value: true }))];
const at = (col, row, extra = {}) => ({ x: col * SQ, y: row * SQ, action: "walk", explicit: true, ...extra });
const result = (ok, detail) => ({ ok: !!ok, detail });

/* -------------------------------------------- */
/*  Bar and map drivers (shared with selftest)  */
/* -------------------------------------------- */

/** Every bar button by name, "(hidden)" when not shown: for failure messages. */
export const barShows = () => [...document.querySelectorAll(`${BAR} [data-fp]`)].map(b => `${b.dataset.fp}${b.offsetParent ? "" : " (hidden)"}`).join(", ") || "nothing";

/**
 * Click a bar button: visible and enabled only (M10). A button in a closed menu (Fix, Goals; 0.23.0) is reached
 * the way a person does: press the menu's own button first. Open menus stay open across redraws.
 */
export async function pressBar(t, name, sel = `[data-fp="${name}"]`) {
  const menuOf = () => document.querySelector(`${BAR} ${sel}`)?.closest("[data-fp-menu]");
  const menu = menuOf();
  if (menu?.hidden) {
    const id = menu.dataset.fpMenu;
    await t.press(`${BAR} [data-fp="${id}"]`, { label: `bar menu "${id}" for "${name}" (bar shows: ${barShows()})` });
    await t.until(() => !menuOf()?.hidden, `menu "${id}" open for "${name}" (bar shows: ${barShows()})`);
  }
  return t.press(`${BAR} ${sel}`, { label: `bar button "${name}" (bar shows: ${barShows()})` });
}

/** A left (0) or right (2) click on the middle of a square, as the planner hears it. */
export async function mapClick(col, row, button = 0) {
  const where = canvas.clientCoordinatesFromCanvas({ x: (col + 0.5) * SQ, y: (row + 0.5) * SQ });
  const data = { bubbles: true, cancelable: true, clientX: where.x, clientY: where.y, button, pointerId: 1, pointerType: "mouse", isPrimary: true };
  canvas.app.view.dispatchEvent(new PointerEvent("pointerdown", data));
  canvas.app.view.dispatchEvent(new PointerEvent("pointerup", data));
  await frames(3);
}

/** A key as the planner hears it ([, ], Backspace, Enter, Escape). */
export async function keyPress(key, init = {}) {
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
  await frames(3);
}

/** A waypoint (05b 18.10): the first click sets the end square, the second locks it. */
export async function mapWaypoint(col, row) {
  await mapClick(col, row);
  await mapClick(col, row);
}

/** Apply the path (18.10). A dry run has the installed bar on screen, which may predate Apply: Enter saves there too. */
export async function applyPlan(t) {
  if (globalThis.flightPlanDryRun && !document.querySelector(`${BAR} [data-fp="apply"]`)) return keyPress("Enter");
  await pressBar(t, "apply");
}

export const barStatus = () => document.querySelector(`${BAR} .fp-status`)?.textContent ?? "";

/** Every text the planner draws on the map (point labels, warnings). */
export function mapTexts() {
  const texts = [];
  const walk = node => { if (typeof node.text === "string") texts.push(node.text); (node.children ?? []).forEach(walk); };
  if (canvas.interface) walk(canvas.interface);
  return texts;
}

/** An open window whose title starts with this. */
export const openWindow = title => [...foundry.applications.instances.values()].find(a => a.rendered && a.element && String(a.title ?? "").startsWith(title)) ?? null;

/** Wait for a window, fill its named fields and press one of its buttons. */
/**
 * Fill a window's fields and press its button. A window that saves after it closes (What is beyond writes the wall
 * after a server round trip) passes done(): fillWindow then also waits for it, so a check reads the saved state (M13).
 */
export async function fillWindow(t, { title = null, button = "ok", fields = {}, done = null, saved = "what the window saves" } = {}) {
  const wanted = () => [...foundry.applications.instances.values()].find(a => a.rendered && a.element
    && (title ? String(a.title ?? "").startsWith(title) : a.element.querySelector(`button[data-action="${button}"]`)));
  const app = await t.until(wanted, () => `window ${title ?? `with a "${button}" button`}`);
  try {
    for (const [name, value] of Object.entries(fields)) {
      const field = app.element.querySelector(`[name="${name}"]`);
      t.ok(field, `${app.title}: no field "${name}"`);
      if (field.type === "checkbox") field.checked = !!value;
      else field.value = String(value);
      if (field.tagName === "SELECT") t.equal(field.value, String(value), `${app.title}: "${name}" has no option "${value}"`);
    }
    await t.press(`button[data-action="${button}"]`, { root: app.element, label: `${app.title}: button "${button}"` });
    await t.until(() => !app.rendered, () => `${app.title} closed`);
  } finally {
    if (app.rendered) await app.close();
  }
  if (done) await t.until(done, () => `${app.title}: ${saved}`);
}

/* -------------------------------------------- */
/*  Setup                                       */
/* -------------------------------------------- */

const person = (t, name, type, disposition, { system = {}, token = {} } = {}) => t.actor({
  name, type,
  system: foundry.utils.mergeObject({ attributes: { movement: { walk: 30 }, hp: { value: 20, max: 20 } } }, system),
  prototypeToken: { actorLink: true, disposition, ...token }
});

/** A lit scene with Test Fighter and Test Goblin in a started combat, on the fighter's turn. */
async function base(t, { fighterAt = [1, 5], goblinAt = [12, 8], system = {}, more = null } = {}) {
  await t.scene({ width: 1400, height: 1000, grid: { size: SQ }, environment: { globalLight: { enabled: true } } });
  const fighter = await person(t, "Test Fighter", "character", CONST.TOKEN_DISPOSITIONS.FRIENDLY, { system });
  const goblin = await person(t, "Test Goblin", "npc", CONST.TOKEN_DISPOSITIONS.HOSTILE);
  const ft = await t.token(fighter, { x: fighterAt[0] * SQ, y: fighterAt[1] * SQ });
  const gt = await t.token(goblin, { x: goblinAt[0] * SQ, y: goblinAt[1] * SQ });
  const extra = more ? await more(t) : {};
  const combat = await t.combat([ft, gt, ...(extra.token ? [extra.token] : [])]);
  const homes = new Map([[ft.id, fighterAt], [gt.id, goblinAt], ...(extra.token ? [[extra.token.id, extra.home]] : [])]);
  return { fighter, goblin, ft, gt, combat, homes, ...extra };
}

/** A second creature that shares the combat. */
const creature = (name, col, row, options = {}) => async t => {
  const actor = await person(t, name, "npc", CONST.TOKEN_DISPOSITIONS.FRIENDLY, options);
  const token = await t.token(actor, { x: col * SQ, y: row * SQ });
  return { other: actor, token, home: [col, row] };
};

async function put(token, [col, row]) {
  await token.update({ x: col * SQ, y: row * SQ, elevation: 0 }, { animate: false });
}

const tokensOf = d => [d.ft, d.gt, ...(d.token ? [d.token] : [])];
const pickRow = () => [...document.querySelectorAll(`${BAR} [data-fp="pick"]`)].map(b => b.textContent.trim()).join(", ");
const picked = token => document.querySelector(`${BAR} [data-fp="pick"][data-token="${token.id}"]`)?.getAttribute("aria-pressed") === "true";
const barName = () => document.querySelector(`${BAR} .fp-name`)?.textContent ?? "";
const planning = () => !!document.querySelector(`${BAR} [data-fp=leg]`);
const keep = d => { if (game.combat?.id !== d.combat.id) ui.combat?.initialize?.({ combat: d.combat, render: false }); };
const spot = token => `${token._source.x / SQ},${token._source.y / SQ}`;
const labels = () => mapTexts().filter(s => s.trim()).join(" / ") || "no map labels";
const tab = name => { try { ui.sidebar?.changeTab?.(name, "primary"); } catch { /* the tab is a convenience */ } };

/** Windows a scenario may leave open; closed before the next step. */
const WINDOWS = ["Override", "Effects", "What is beyond", "Companion", "Rider", "Mount", "Wall answers"];

/** The bar's own Shift+F action (registered by the installed module), for bringing back a hidden bar. */
const toggleAction = () => game.keybindings?.actions?.get?.(`${MODULE_ID}.toggleBar`);

/**
 * Select and centre on a creature the way the GM does: its button in the bar's creature picker (17h). Before the
 * picker is drawn (no bar yet) the token is selected on the map and the view centred by hand.
 */
async function focus(d, h, token) {
  keep(d);
  if (canvas.scene?.id !== token.parent.id) await token.parent.view();
  await h.t.until(() => canvas.ready && canvas.scene?.id === token.parent.id, "scenario scene on the canvas");
  canvas.tokens.activate();
  const sel = `[data-fp="pick"][data-token="${token.id}"]`;
  if (document.querySelector(`${BAR} ${sel}`)) await pressBar(h.t, "pick", sel);
  else if (document.querySelector(`${BAR} [data-fp="pick"]`)) throw new Error(`${token.name} is not in the creature picker: ${pickRow()}`);
  else {
    // No bar yet (nothing selected): select it on the map once; from then on the picker is used.
    canvas.tokens.releaseAll();
    h.control(token);
    if (token.object) canvas.animatePan({ x: token.object.center.x, y: token.object.center.y, duration: 0 });
  }
  // Another started combat in the world can be shown just after the select, and the bar goes with it (B111). Show ours
  // again and select once more, up to 3 more times, as barAbout does for the check (live self-test 0.46.1).
  const about = () => barName().startsWith(token.name) && token.object?.controlled;
  const why = () => `bar about ${token.name}: "${barName()}", selected ${!!token.object?.controlled} (bar shows: ${barShows()})`;
  for (let i = 0; ; i++) {
    try { await h.t.until(about, why, i < 3 ? { timeout: 1500 } : {}); break; } catch (err) {
      if (i >= 3) throw err;
      keep(d);
      token.object?.release();
      await h.t.until(() => !token.object?.controlled, `${token.name} released`, { timeout: 1500 });
      await frames();
      h.control(token);
    }
  }
  await h.t.idle();
}

/** Open the planner for a creature and click squares; leaves it open for the GM to look. */
async function planOn(d, h, token, ...clicks) {
  await focus(d, h, token);
  await pressBar(h.t, "plan");
  await h.t.until(planning, () => `planner open (bar shows: ${barShows()})`);
  for (const [i, [col, row]] of clicks.entries()) await (i < clicks.length - 1 ? mapWaypoint : mapClick)(col, row);
}

/** The How row (17g.1): press one way of moving and wait until it is marked. */
async function how(h, value) {
  const sel = `[data-fp="how"][data-how="${value}"]`;
  await pressBar(h.t, "how", sel);
  await h.t.until(() => document.querySelector(`${BAR} ${sel}`)?.getAttribute("aria-pressed") === "true", `How "${value}" marked on the bar`);
}

/** A chat card's button, clicked in the chat log (the installed listeners answer it, as for a person). */
async function cardPress(h, message, action) {
  tab("chat");
  await h.t.cardButton(message, action);
}

/**
 * Stop any run still waiting for an answer: this build's, and (in a dry run) the installed one's, by pressing Stop on
 * its Opportunity Attack card. Only the token's newest card, and only when its run has not ended (newer than the
 * token's lastMove and another plan), is pressed; the run is waited on until it has ended, so its late plan save cannot
 * land after reset.
 */
export async function stopRuns(d, t) {
  for (const planId of running.keys()) resolvePause(planId, "stop");
  if (!d) return;
  for (const token of tokensOf(d)) {
    const ended = () => token.getFlag(MODULE_ID, "lastMove")?.planId;
    // Only the newest card can still be waiting, and only when it is newer than the last run that ended (lastMove.t).
    // Older cards keep their Stop button after their run ends.
    const newest = game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") === "oa" && m.getFlag(MODULE_ID, "tokenUuid") === token.uuid);
    const waiting = newest && newest.content.includes('data-action="fp-stop"') && newest.getFlag(MODULE_ID, "planId") !== ended()
      && newest.timestamp > (token.getFlag(MODULE_ID, "lastMove")?.t ?? 0) ? [newest] : [];
    for (const m of waiting) {
      tab("chat");
      await t.cardButton(m, "fp-stop");
      await t.until(() => ended() === m.getFlag(MODULE_ID, "planId"), () => `${token.name}'s run ${m.getFlag(MODULE_ID, "planId")} ended after Stop: lastMove ${ended() ?? "none"}`, { timeout: 15000 });
    }
  }
}

/**
 * The end of a scenario (Test Bench or the self-test): windows closed, planner closed, runs stopped. `d` may be
 * missing when setup failed.
 */
export async function endScenario(d, t) {
  for (const app of [...foundry.applications.instances.values()]) {
    if (app.rendered && WINDOWS.some(w => String(app.title ?? "").startsWith(w))) await app.close();
  }
  if (planning()) {
    await keyPress("Escape");
    await t.until(() => !planning(), "planner closed after Escape");
  }
  await stopPlanning(false);
  await stopRuns(d, t);
}

/** Request cards about these tokens that nobody answered: removed, so Waiting for you starts empty. */
async function closeRequests(d) {
  const ours = new Set(tokensOf(d).map(x => x.uuid));
  const open = game.messages.contents.filter(m => ours.has(m.getFlag(MODULE_ID, "tokenUuid")) && isOpen(m)).map(m => m.id);
  if (open.length) await ChatMessage.deleteDocuments(open);
  for (const token of tokensOf(d)) if (getRequest(token)) await token.unsetFlag(MODULE_ID, "request");
}

/**
 * Back to a known state: windows and sheets closed, not planning, no run waiting, bar shown, tokens home with no plans
 * and full movement, the bar about `token` (the fighter by default).
 */
async function reset(d, h, token = d.ft) {
  for (const doc of tokensOf(d)) if (doc.actor?.sheet?.rendered) await doc.actor.sheet.close();
  await endScenario(d, h.t);
  await closeRequests(d);
  keep(d);
  if (game.settings.get(MODULE_ID, "barHidden")) {
    toggleAction()?.onDown?.({});
    await h.t.until(() => document.querySelector(BAR), "bar shown again");
  }
  if (d.wall) { await d.wall.delete(); d.wall = null; }
  if (d.gt.getFlag(MODULE_ID, "aura")) await setAura(d.gt, null);
  for (const doc of tokensOf(d)) {
    await put(doc, d.homes.get(doc.id));
    await savePlan(doc, []);
    await doc.clearMovementHistory?.();
  }
  await focus(d, h, token);
  // What reset promises, checked: home, no plan, full movement on the bar.
  // dnd5e 6.x keeps Speeds in movement.speeds (the source movement.walk given at setup is migrated there).
  const move = token.actor?.system?.attributes?.movement ?? {};
  const speed = Number(move.speeds?.walk ?? move.walk);
  for (const doc of tokensOf(d)) {
    const home = d.homes.get(doc.id).join(",");
    if (spot(doc) !== home || doc.getFlag(MODULE_ID, "plan")?.legs?.length) throw new Error(`reset: ${doc.name} at ${spot(doc)} (home ${home}), plan ${JSON.stringify(doc.getFlag(MODULE_ID, "plan") ?? null)}`);
  }
  if (!(speed > 0)) throw new Error(`reset: no walk Speed for ${token.name}: ${JSON.stringify(move)}`);
  await h.t.until(() => document.querySelector(`${BAR} .fp-left b`)?.textContent.trim() === String(speed),
    () => `reset: bar shows ${document.querySelector(`${BAR} .fp-left b`)?.textContent ?? "nothing"} ft left for ${token.name}, Speed ${speed}`);
}

/** A prepare that runs another step's prepare first: Reset step on a later step rebuilds the earlier ones. */
const thenDo = (first, then) => async (d, h) => { await first(d, h); await then(d, h); };

/* -------------------------------------------- */
/*  Scenarios                                   */
/* -------------------------------------------- */

const picker = {
  id: "picker", title: "Creature picker", summary: "The rows of creatures at the top of the GM's bar.",
  settings: on(),
  setup: t => base(t, { fighterAt: [2, 5], goblinAt: [8, 5] }),
  steps: [
    {
      id: "rows",
      instruction: "Look at the top of the Flight Plan bar.",
      expected: "One row called NPCs, with Test Fighter (turn) and Test Goblin. Neither has a player, so there is no PCs row. Test Fighter is marked, and the bar below is about Test Fighter.",
      prepare: (d, h) => reset(d, h),
      check: d => {
        const row = pickRow();
        return result(row.includes("Test Goblin") && row.includes("Test Fighter (turn)") && picked(d.ft) && barName().startsWith("Test Fighter"), `picker: ${row || "none"}; fighter pressed ${picked(d.ft)}; bar about ${barName()}`);
      }
    },
    {
      id: "goblin",
      instruction: "Look at the bar and the map after Test Goblin was picked in the picker.",
      expected: "The bar is about Test Goblin and its button is marked. The goblin is selected on the map and the view is centred on it. Test Fighter still shows (turn).",
      prepare: async (d, h) => { await reset(d, h); await focus(d, h, d.gt); },
      check: d => result(barName().startsWith("Test Goblin") && picked(d.gt) && d.gt.object?.controlled, `bar about ${barName()}, goblin pressed ${picked(d.gt)}, selected ${!!d.gt.object?.controlled}`)
    }
  ]
};

const paths = {
  id: "paths", title: "Path colours and areas", summary: "Green, red and amber paths, and a Spirit Guardians area.",
  settings: on("movementEffects"),
  setup: t => base(t),
  steps: [
    {
      id: "green-red",
      instruction: "Look at the path planned 8 squares east of Test Fighter.",
      expected: "The line is green for 30 ft (6 squares) and red for the last 2 squares. Each clicked point shows its running cost: 20 ft, then 40 ft.",
      prepare: async (d, h) => { await setCompelled(d.ft, null); await reset(d, h); await planOn(d, h, d.ft, [5, 5], [9, 5]); },
      check: () => result(planning() && mapTexts().some(s => s.startsWith("40 ft")), labels())
    },
    {
      id: "amber",
      instruction: "Look at the path planned 1 square west. The GM suggested that Test Fighter go east.",
      expected: "The line to the west is amber, with a warning at its end. Amber means the move is allowed, but it goes against the suggestion.",
      prepare: async (d, h) => {
        await setCompelled(d.ft, null);
        await reset(d, h);
        await put(d.ft, [3, 5]);
        await d.ft.clearMovementHistory?.();
        await setCompelled(d.ft, { kind: "toward", amber: true, point: { x: 12 * SQ, y: 5 * SQ } });
        await planOn(d, h, d.ft, [2, 5]);
      },
      check: () => result(planning() && mapTexts().some(s => s.includes("Goes against the suggestion")), labels())
    },
    {
      id: "spirit-guardians",
      instruction: "Look at the path planned 4 squares east, toward Test Goblin. The goblin has Spirit Guardians (15 ft).",
      expected: "Green for 3 squares, red for the 4th. Inside the area Test Fighter's Speed is halved, so the bar says the first part of the path is longer than the 30 ft left, although the path is only 20 ft long.",
      prepare: async (d, h) => {
        await setCompelled(d.ft, null);
        await reset(d, h);
        await put(d.gt, [6, 5]);
        await setAura(d.gt, "spirit-guardians", []);
        await planOn(d, h, d.ft, [5, 5]);
      },
      check: () => result(planning() && mapTexts().some(s => s.startsWith("20 ft")) && barStatus().includes("Leg 1 is longer than the 30 ft left"), `bar: "${barStatus()}"; ${labels()}`)
    },
    {
      id: "spirit-run",
      instruction: "Look at Test Fighter after that path was walked (Apply, then Next).",
      expected: "The token stopped after 3 squares, with 0 ft left on the bar. The card in chat is titled Movement ran out. That title is a known wording problem (it should name the area).",
      prepare: async (d, h) => {
        await paths.steps[2].prepare(d, h);
        await applyPlan(h.t);
        await h.t.until(() => !planning(), "planner closed");
        await pressBar(h.t, "go");
        await h.t.until(() => spot(d.ft) === "4,5", () => `fighter stopped at 4,5: at ${spot(d.ft)}`, { timeout: 15000 });
      },
      check: d => result(spot(d.ft) === "4,5", `fighter at ${spot(d.ft)}; bar: ${document.querySelector(`${BAR} .fp-left`)?.textContent ?? "none"}`)
    }
  ]
};

const wallSide = wall => sideOf(Array.from(wall.c), { x: wall.c[0] - SQ / 2, y: (wall.c[1] + wall.c[3]) / 2 });

const walls = {
  id: "walls", title: "Walls: marker and What is beyond", summary: "The Wall marker, the GM's window and the highlighted wall.",
  settings: on("wallCrossing"),
  async setup(t) {
    const d = await base(t);
    // Two separate walls on the same line: they don't touch, so each has its own answer.
    const made = await d.ft.parent.createEmbeddedDocuments("Wall", [
      { c: [4 * SQ, 4 * SQ, 4 * SQ, 7 * SQ] }, { c: [4 * SQ, 0, 4 * SQ, 3 * SQ] }
    ]);
    // Found by where they are: the order Foundry returns them in is not stable.
    const real = made.find(w => w.c[1] === 4 * SQ), open = made.find(w => w.c[1] === 0);
    return { ...d, real, open };
  },
  steps: [
    {
      id: "marker",
      instruction: "Look at the path planned 5 squares east, past the wall next to Test Fighter. That wall is answered: a real wall.",
      expected: "The path stops at the wall, with a red Wall marker. No window opens.",
      prepare: async (d, h) => {
        await reset(d, h);
        await forgetAll(d.ft.parent);
        await setAnswer(d.ft.parent, d.real.id, wallSide(d.real), { type: "real" });
        await planOn(d, h, d.ft, [6, 5]);
      },
      check: () => result(mapTexts().some(s => s.split("\n").includes("Wall")) && !openWindow("What is beyond"), labels())
    },
    {
      id: "beyond",
      instruction: "Look at the window and the top wall after a path was planned 5 squares east through it. Nobody has answered that wall.",
      expected: "The window What is beyond the wall? is open and the wall is highlighted orange.",
      prepare: async (d, h) => {
        await reset(d, h);
        await forgetAll(d.ft.parent);
        await put(d.ft, [1, 1]);
        await d.ft.clearMovementHistory?.();
        await planOn(d, h, d.ft, [6, 1]);
        await h.t.until(() => openWindow("What is beyond"), "What is beyond window open");
      },
      check: () => result(openWindow("What is beyond"), openWindow("What is beyond") ? "window open" : "no window")
    },
    {
      id: "answered",
      instruction: "Look at the path after the window was answered Water: swim.",
      expected: "The window and the highlight are gone. The path past the wall costs as swimming: every foot after the wall costs double.",
      prepare: thenDo(async (d, h) => walls.steps[1].prepare(d, h), async (d, h) => {
        await fillWindow(h.t, { title: "What is beyond", fields: { type: "swim" }, saved: "the answer on the top wall",
          done: () => d.open.parent.walls.get(d.open.id)?.getFlag(MODULE_ID, "ground")?.[wallSide(d.open)]?.type === "swim" });
      }),
      check: d => {
        const answer = d.open.parent.walls.get(d.open.id)?.getFlag(MODULE_ID, "ground")?.[wallSide(d.open)];
        return result(answer?.type === "swim" && !openWindow("What is beyond"), `answer on the top wall: ${answer?.type ?? "none"}`);
      }
    }
  ]
};

const teleport = {
  id: "teleport", title: "Teleport: range circle and line", summary: "What the planner draws for a teleport.",
  settings: on("teleport"),
  async setup(t) {
    const d = await base(t);
    await d.fighter.createEmbeddedDocuments("Item", [{ name: "Cloud's Jaunt", type: "feat" }]);
    return d;
  },
  steps: [
    {
      id: "circle",
      instruction: "Look at the map after Teleport: Cloud's Jaunt was chosen in the How row.",
      expected: "An amber circle of 30 ft around Test Fighter. Cloud's Jaunt is highlighted in the How row.",
      prepare: async (d, h) => { await reset(d, h); await planOn(d, h, d.ft); await how(h, "tp:clouds-jaunt"); },
      check: () => {
        const b = document.querySelector(`${BAR} [data-fp="how"][data-how="tp:clouds-jaunt"]`);
        return result(planning() && b?.getAttribute("aria-pressed") === "true", `Cloud's Jaunt pressed: ${b?.getAttribute("aria-pressed") ?? "no button"}`);
      }
    },
    {
      id: "line",
      instruction: "Look at the map after a square 5 squares east was clicked.",
      expected: "A dashed line to that space, labelled as a teleport, and no circle.",
      prepare: thenDo(async (d, h) => teleport.steps[0].prepare(d, h), async () => { await mapClick(6, 5); }),
      check: () => result(planning() && mapTexts().some(s => s.includes("ft teleport")), labels())
    }
  ]
};

/** Press ] until the bar says the next point is this high. */
async function raiseTo(h, feet) {
  for (let i = 0; i < 12 && !barStatus().includes(`Next point: ${feet} ft up`); i++) await keyPress("]");
  await h.t.until(() => barStatus().includes(`Next point: ${feet} ft up`), () => `${feet} ft up: "${barStatus()}"`);
}

const jumps = {
  id: "jumps", title: "Jumps: limits, height keys, ledge", summary: "Jump limits on the bar, the height of a point, catching a ledge.",
  settings: on("jumping"),
  setup: t => base(t, { system: { abilities: { str: { value: 16 } } } }),
  steps: [
    {
      id: "long",
      instruction: "Look at the bar and the path: Walk 2 squares east, then a Long Jump 3 squares further.",
      expected: "The bar reads Long Jump: 16 ft after 10 ft of movement, 8 ft standing. The 3-square jump (15 ft) is green.",
      prepare: async (d, h) => { await reset(d, h); await planOn(d, h, d.ft); await how(h, ""); await mapWaypoint(3, 5); await how(h, "longjump"); await mapClick(6, 5); },
      check: () => result(/Long Jump/.test(barStatus()) && mapTexts().some(s => s.includes("15 ft long jump")) && !mapTexts().some(s => s.includes("ft: limit")), `bar: "${barStatus()}"; ${labels()}`)
    },
    {
      id: "too-far",
      instruction: "Look at the path: the same, but the Long Jump goes 4 squares (20 ft).",
      expected: "The jump is red, with limit 16 ft at its end.",
      prepare: async (d, h) => { await reset(d, h); await planOn(d, h, d.ft); await how(h, ""); await mapWaypoint(3, 5); await how(h, "longjump"); await mapClick(7, 5); },
      check: () => result(mapTexts().some(s => s.includes("limit 16 ft")), labels())
    },
    {
      id: "height",
      instruction: "Look at the bar text after the ] key was pressed twice and the [ key once.",
      expected: "Next point: 5 ft up.",
      prepare: async (d, h) => { await reset(d, h); await planOn(d, h, d.ft); await keyPress("]"); await keyPress("]"); await keyPress("["); },
      check: () => result(barStatus().includes("Next point: 5 ft up"), `bar: "${barStatus()}"`)
    },
    {
      id: "high",
      instruction: "Look at the bar and the path: Walk 2 squares east, then a High Jump 1 square further, 10 ft up.",
      expected: "The bar reads High Jump: 6 ft after 10 ft of movement, 3 ft standing. The jump point reads 10 ft up.",
      prepare: async (d, h) => { await reset(d, h); await planOn(d, h, d.ft); await how(h, ""); await mapWaypoint(3, 5); await how(h, "highjump"); await raiseTo(h, 10); await mapClick(4, 5); },
      check: () => result(/High Jump: 6 ft/.test(barStatus()) && mapTexts().some(s => s.includes("10 ft up")), `bar: "${barStatus()}"; ${labels()}`)
    },
    {
      id: "ledge",
      instruction: "Look at the path after a Climb point 1 more square east was added.",
      expected: "The ledge is caught: the path stays green, with no limit warning on the jump.",
      prepare: thenDo(async (d, h) => jumps.steps[3].prepare(d, h), async (d, h) => { await how(h, "climb"); await mapClick(4, 5); await mapClick(5, 5); }),
      check: () => result(planning() && mapTexts().some(s => s.includes("ft high jump")) && mapTexts().some(s => s.includes("ft climb")) && !mapTexts().some(s => s.includes("ft: limit")), labels())
    }
  ]
};

const hidden = {
  id: "hidden", title: "Hidden: in sight of", summary: "The planner says where an enemy would see a hidden creature.",
  settings: on("hide"),
  async setup(t) {
    const d = await base(t, { fighterAt: [2, 2], goblinAt: [8, 2] });
    // Blocks sight only, so planning is not about the wall.
    await d.ft.parent.createEmbeddedDocuments("Wall", [{ c: [5 * SQ, 0, 5 * SQ, 5 * SQ], move: 0 }]);
    return d;
  },
  steps: [{
    id: "seen",
    instruction: "Look at the bar and the path planned 3 squares south, then 3 more. Test Fighter is Hidden behind a wall that blocks sight.",
    expected: "The bar shows Hidden (DC 16). The first point has no warning. The second is amber and reads in sight of Test Goblin.",
    prepare: async (d, h) => { await endHiding(d.ft, "scenario"); await reset(d, h); await setHidden(d.ft, 16); await planOn(d, h, d.ft, [2, 5], [2, 8]); },
    check: () => result(mapTexts().some(s => s.includes("in sight of Test Goblin")) && document.querySelector(`${BAR} .fp-left`)?.textContent.includes("Hidden (DC 16)"), labels())
  }]
};

const oaCard = d => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") === "oa" && m.getFlag(MODULE_ID, "tokenUuid") === d.ft.uuid);

const reaction = {
  id: "reaction", title: "Opportunity Attack: tracker Reaction marker", summary: "The pause, the card, and the marker on the combat tracker after an attack roll.",
  settings: [...on("trackReactions"), { key: "gmProposals", value: false }],
  async setup(t) {
    const d = await base(t, { fighterAt: [2, 5], goblinAt: [3, 6] });
    const [spear] = await t.items(d.goblin, "dnd5e.equipment24", ["Spear"]);
    await spear.update({ "system.equipped": true });
    // Opportunity Attacks pause only for player-owned movers. Pretend, for this token only, without giving anyone access.
    Object.defineProperty(d.ft, "hasPlayerOwner", { get: () => true, configurable: true });
    return { ...d, spear };
  },
  steps: [
    {
      id: "pause",
      instruction: "Look at the map, the chat and the goblin sheet after Test Fighter's planned step west was run (Next).",
      expected: "The token paused leaving the goblin's reach. An Opportunity Attack card is in chat and the goblin's sheet opened.",
      prepare: async (d, h) => {
        await reset(d, h);
        await clearReaction(combatantOf(d.gt));
        await savePlan(d.ft, [{ waypoints: [at(1, 5)] }]);
        await focus(d, h, d.ft);
        tab("chat");
        const before = oaCard(d)?.id;
        await pressBar(h.t, "go");
        await h.t.until(() => oaCard(d) && oaCard(d).id !== before, "Opportunity Attack card", { timeout: 15000 });
      },
      check: d => result(oaCard(d) && spot(d.ft) !== "1,5", `card ${oaCard(d)?.id ?? "none"}, fighter at ${spot(d.ft)}`)
    },
    {
      id: "marker",
      instruction: "Look at Test Goblin on the Combat tracker after the goblin rolled its Spear attack.",
      expected: "A small reply arrow shows beside Test Goblin on the tracker: its Reaction is used.",
      prepare: thenDo(async (d, h) => reaction.steps[0].prepare(d, h), async (d, h) => {
        h.t.target(d.ft);
        await d.spear.system.activities.find(a => a.type === "attack").rollAttack({}, { configure: false });
        await h.t.until(() => reactionUsed(d.gt), "goblin's Reaction used");
        tab("combat");
      }),
      check: d => result(reactionUsed(d.gt), `goblin's Reaction: ${reactionUsed(d.gt)?.what ?? "free"}`)
    },
    {
      id: "continue",
      instruction: "Look at Test Fighter after Continue movement was pressed on the card.",
      expected: "The path finished: Test Fighter is one square west of where it started.",
      prepare: thenDo(async (d, h) => reaction.steps[1].prepare(d, h), async (d, h) => {
        await cardPress(h, oaCard(d), "fp-continue");
        await h.t.until(() => spot(d.ft) === "1,5", () => `fighter at 1,5: at ${spot(d.ft)}`, { timeout: 15000 });
      }),
      check: d => result(spot(d.ft) === "1,5", `fighter at ${spot(d.ft)}`)
    }
  ]
};

const checkCardOf = d => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "check") && m.getFlag(MODULE_ID, "tokenUuid") === d.ft.uuid);

const checkCard = {
  id: "check-card", title: "Check card with roll options", summary: "Card layout and the reroll buttons.",
  settings: on("rollOptions"),
  async setup(t) {
    const d = await base(t);
    await d.fighter.createEmbeddedDocuments("Item", [{ name: "Indomitable", type: "feat", system: { uses: { max: "1", spent: 0 } } }]);
    return d;
  },
  steps: [
    {
      id: "before",
      instruction: "Look at the new Test check card in chat.",
      expected: "Buttons: Roll, Advantage, Disadvantage, Success, Failure. Nothing is cut off.",
      prepare: async (d, h) => {
        await reset(d, h);
        await d.fighter.update({ "system.attributes.inspiration": true });
        tab("chat");
        await postCheckCard(d.ft, { roll: { type: "save", key: "str" }, dc: 30, title: "Test check" });
      },
      check: d => result(checkCardOf(d) && !checkCardOf(d).getFlag(MODULE_ID, "check")?.result, checkCardOf(d) ? "card posted, not rolled" : "no card")
    },
    {
      id: "after",
      instruction: "Look at the card after Roll was pressed and rolled Normal.",
      expected: "The total and Failure (DC 30), plus Use Heroic Inspiration: reroll, Indomitable: reroll, Accept and Resolve. Nothing is cut off.",
      prepare: thenDo(async (d, h) => checkCard.steps[0].prepare(d, h), async (d, h) => {
        await cardPress(h, checkCardOf(d), "fp-check-roll");
        await fillWindow(h.t, { button: "normal" });
        await h.t.until(() => checkCardOf(d)?.getFlag(MODULE_ID, "check")?.result, "check rolled");
      }),
      check: d => {
        const rolled = checkCardOf(d)?.getFlag(MODULE_ID, "check")?.result;
        return result(rolled, rolled ? `rolled ${rolled.total}` : "not rolled yet");
      }
    }
  ]
};

const bar = {
  id: "bar", title: "Bar: X and Shift+F", summary: "Hide the bar and bring it back.",
  settings: on(),
  setup: t => base(t),
  steps: [
    {
      id: "hidden",
      instruction: "Look at the screen after the X at the right end of the Flight Plan bar was pressed.",
      expected: "The bar is gone and a notice says how to get it back (Shift+F).",
      prepare: async (d, h) => {
        await reset(d, h);
        await pressBar(h.t, "dismiss");
        await h.t.until(() => !document.querySelector(BAR), "bar hidden");
      },
      check: () => result(!document.querySelector(BAR), document.querySelector(BAR) ? "bar still on screen" : "bar hidden")
    },
    {
      id: "back",
      instruction: "Look at the screen after Shift+F.",
      expected: "The bar is back, about Test Fighter. (If the page did not hear the key press, the bar's own Shift+F action was run instead; Check says which.)",
      prepare: thenDo(async (d, h) => bar.steps[0].prepare(d, h), async (d, h) => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "F", code: "KeyF", shiftKey: true, bubbles: true, cancelable: true }));
        window.dispatchEvent(new KeyboardEvent("keyup", { key: "F", code: "KeyF", shiftKey: true, bubbles: true, cancelable: true }));
        d.key = "Shift+F";
        try { await h.t.until(() => document.querySelector(BAR), "bar back after Shift+F", { timeout: 2000 }); }
        catch {
          // The page may not hear a made-up key press: run the key's own action instead, and say so in the check.
          d.key = "the Shift+F action (the made-up key press was not heard)";
          toggleAction()?.onDown?.({});
          await h.t.until(() => document.querySelector(BAR), "bar back after the Shift+F action");
        }
      }),
      check: d => result(document.querySelector(BAR) && barName().startsWith("Test Fighter"), `bar ${document.querySelector(BAR) ? "back" : "hidden"} after ${d.key ?? "nothing"}`)
    }
  ]
};

const overrides = {
  id: "override-effects", title: "Override and Effects windows", summary: "The two GM windows in the Fix menu.",
  settings: on("movementEffects"),
  setup: t => base(t),
  steps: [
    {
      id: "override",
      instruction: "Look at the Override window, opened from the bar's Fix menu.",
      expected: "The window lists Allow this plan, Free move, No pauses, Ignore terrain, Until end of turn, Set movement left and a Wall answers button. Nothing is cut off.",
      prepare: async (d, h) => { await clearOverride(d.ft); await reset(d, h); await pressBar(h.t, "override"); await h.t.until(() => openWindow("Override"), "Override window"); },
      check: () => result(openWindow("Override"), openWindow("Override") ? "window open" : "no window")
    },
    {
      id: "free",
      instruction: "Look at the bar after Free move was ticked and applied.",
      expected: "The bar reads GM override.",
      prepare: thenDo(async (d, h) => overrides.steps[0].prepare(d, h), async (d, h) => {
        await fillWindow(h.t, { title: "Override", fields: { free: true } });
        await h.t.until(() => document.querySelector(`${BAR} .fp-left`)?.textContent.includes("GM override"), "bar reads GM override");
      }),
      check: d => result(getOverride(d.ft)?.free, getOverride(d.ft)?.free ? "Free move is set" : "no Free move")
    },
    {
      id: "effects",
      instruction: "Look at the Effects window for Test Goblin, opened from the bar's Fix menu.",
      expected: "The window is readable with nothing cut off.",
      prepare: async (d, h) => {
        await clearOverride(d.ft);
        await clearEffects(d.gt);
        await reset(d, h, d.gt);
        await pressBar(h.t, "effects");
        await h.t.until(() => openWindow("Effects"), "Effects window");
      },
      check: () => result(openWindow("Effects"), openWindow("Effects") ? "window open" : "no window")
    },
    {
      id: "no-oa",
      instruction: "Look at the goblin's bar after No Opportunity Attacks was applied.",
      expected: "The bar reads Can't make Opportunity Attacks (GM).",
      prepare: thenDo(async (d, h) => overrides.steps[2].prepare(d, h), async (d, h) => {
        await fillWindow(h.t, { title: "Effects", fields: { what: "oa", until: "removed" } });
        await h.t.until(() => cantOpportunityAttack(d.gt), "goblin can't make Opportunity Attacks");
      }),
      check: d => result(cantOpportunityAttack(d.gt), cantOpportunityAttack(d.gt) ?? "not blocked")
    }
  ]
};

const companion = {
  id: "companion", title: "Companion of... window", summary: "Mark a companion and see the tracker.",
  settings: on("companions"),
  setup: t => base(t, { more: creature("Test Wolf", 3, 3) }),
  steps: [
    {
      id: "window",
      instruction: "Look at the Companion window for Test Wolf, opened from the bar's Fix menu, and at the Combat tracker.",
      expected: "The window has Type and Owner. On the tracker Test Wolf is last.",
      prepare: async (d, h) => {
        await setCompanion(d.token, null, "");
        await reset(d, h, d.token);
        tab("combat");
        await pressBar(h.t, "companion");
        await h.t.until(() => openWindow("Companion"), "Companion window");
      },
      check: () => result(openWindow("Companion"), openWindow("Companion") ? "window open" : "no window")
    },
    {
      id: "mark",
      instruction: "Look at the Combat tracker and the bar after Beast companion of Test Fighter was applied.",
      expected: "The wolf moved to right after Test Fighter on the tracker. Its bar shows the Primal Companion note.",
      prepare: thenDo(async (d, h) => companion.steps[0].prepare(d, h), async (d, h) => {
        await fillWindow(h.t, { title: "Companion", fields: { type: "beast", owner: d.fighter.uuid } });
        await h.t.until(() => companionInfo(d.token)?.type === "beast", "wolf marked a beast companion");
      }),
      check: d => result(companionInfo(d.token)?.type === "beast", `companion type: ${companionInfo(d.token)?.type ?? "none"}`)
    }
  ]
};

const horseHome = [3, 4];
const stable = async (d, h, token) => {
  if (mountOf(d.ft)) await unlink(d.ft, "scenario");
  await reset(d, h, token);
};

const mounts = {
  id: "mounts", title: "Rider... window, mounting, rider follows", summary: "Mark a horse, mount it and watch the rider follow.",
  settings: on("mounts"),
  setup: t => base(t, {
    fighterAt: [2, 4],
    more: creature("Test Horse", ...horseHome, { system: { traits: { size: "lg" }, attributes: { movement: { walk: 60 } } }, token: { width: 2, height: 2 } })
  }),
  steps: [
    {
      id: "rider-window",
      instruction: "Look at the Rider window for Test Horse, opened from the bar's Fix menu.",
      expected: "A window titled Rider: Test Horse with three choices.",
      prepare: async (d, h) => {
        await setAccepts(d.token, "no");
        await stable(d, h, d.token);
        await pressBar(h.t, "accepts");
        await h.t.until(() => openWindow("Rider"), "Rider window");
      },
      check: () => result(openWindow("Rider"), openWindow("Rider") ? "window open" : "no window")
    },
    {
      id: "accepts",
      instruction: "Look at the bar after Accepts a rider: Trained was saved.",
      expected: "The Rider... button in the Fix menu is highlighted.",
      prepare: thenDo(async (d, h) => mounts.steps[0].prepare(d, h), async (d, h) => {
        await fillWindow(h.t, { title: "Rider", fields: { v: "trained" } });
        await h.t.until(() => d.other.getFlag(MODULE_ID, "mount")?.trained, "horse marked Trained");
      }),
      check: d => result(d.other.getFlag(MODULE_ID, "mount")?.trained, d.other.getFlag(MODULE_ID, "mount")?.trained ? "trained" : "not marked trained")
    },
    {
      id: "mount",
      instruction: "Look at the map and the bar after Mount now, Controlled, for Test Fighter.",
      expected: "The fighter token jumped to the middle of the horse, drawn on top. The bar changed to the horse and names the rider.",
      prepare: async (d, h) => {
        await stable(d, h, d.ft);
        await setAccepts(d.token, "trained");
        await focus(d, h, d.ft);
        await pressBar(h.t, "mount");
        await fillWindow(h.t, { title: "Mount", fields: { v: "controlled" } });
        await h.t.until(() => mountOf(d.ft)?.id === d.token.id, "fighter mounted");
      },
      check: d => result(mountOf(d.ft)?.id === d.token.id, mountOf(d.ft) ? "mounted" : "not mounted")
    },
    {
      id: "follows",
      instruction: "Look at the horse and rider after the horse's path 4 squares east was run (Apply, then Next).",
      expected: "The horse walked and the rider went with it, staying centred and on top. No Falling.",
      prepare: async (d, h) => {
        await stable(d, h, d.token);
        await setAccepts(d.token, "trained");
        await doMount(d.ft, d.token, { control: "controlled", free: true });
        await planOn(d, h, d.token, [8, 5]);
        await applyPlan(h.t);
        await h.t.until(() => !planning(), "planner closed");
        await pressBar(h.t, "go");
        await h.t.until(() => d.token._source.x >= 6 * SQ && d.ft._source.x > 5 * SQ, () => `horse ${spot(d.token)}, rider ${spot(d.ft)}`, { timeout: 15000 });
      },
      check: d => result(mountOf(d.ft)?.id === d.token.id && d.ft._source.x > 5 * SQ,
        `rider at ${spot(d.ft)}, horse at ${spot(d.token)}, ${mountOf(d.ft) ? "mounted" : "not mounted"}`)
    }
  ]
};

/**
 * Press a With or Target button so that it ends up chosen. The bar chooses the only weapon or creature by itself,
 * and a second press takes it back, so a chosen one is left alone.
 */
async function choose(h, name, sel) {
  const on = () => document.querySelector(`${BAR} ${sel}`)?.getAttribute("aria-pressed") === "true";
  await h.t.until(() => document.querySelector(`${BAR} ${sel}`), () => `${name} button ${sel} (bar shows: ${barShows()})`);
  if (!on()) await pressBar(h.t, name, sel);
  await h.t.until(on, () => `${name} chosen: ${sel} (bar shows: ${barShows()}; status "${barStatus()}")`);
}

/**
 * A goal on the bar (05b 18): open Goals, press the goal, then the weapon or spell (With) and the creature (Target)
 * when the goal asks for them, and wait for the lit squares.
 */
async function goal(d, h, id, { use = null, target = null, dash = false } = {}) {
  await pressBar(h.t, `goal-${id}`);
  if (use) {
    const u = usesFor(d.ft, "attack").find(x => x.name === use);
    if (!u) throw new Error(`${use} is not offered for Attack: ${usesFor(d.ft, "attack").map(x => x.name)}`);
    await choose(h, "use", `[data-fp="use"][data-use="${u.id}"]`);
  }
  if (target) await choose(h, "aim", `[data-fp="aim"][data-token="${target.id}"]`);
  if (dash) {
    await pressBar(h.t, "goaldash");
    await h.t.until(() => document.querySelector(`${BAR} [data-fp="goaldash"]`)?.getAttribute("aria-pressed") === "true" && litCount() > 0, () => `Dash marked and squares lit: "${barStatus()}"`);
  } else await h.t.until(() => /squares? lit|No square serves/.test(barStatus()), () => `lit squares counted on the bar: "${barStatus()}"`);
}

const litCount = () => Number(barStatus().match(/(\d+) squares? lit/)?.[1] ?? 0);
/** The squares Retreat lights for a token with its full 30 ft, and those of them within 5 ft of (col, row). */
function retreatLit(from, col, row) {
  const all = litSquares(from, { goal: "retreat", budget: 30, constrain: plannerConstrain(from) });
  const near = all.filter(s => Math.abs(s.x / SQ - col) <= 1 && Math.abs(s.y / SQ - row) <= 1);
  return { all: all.length, near: near.map(s => `${s.x / SQ},${s.y / SQ}`) };
}
/** The one line the bar folds the finished choices into, such as "Hurt enemies > Attack". */
const foldLine = () => (document.querySelector(`${BAR} .fp-goal .fp-fold`)?.textContent ?? "").replaceAll("\u203a", ">").replace(/\s+/g, " ").trim();

const goals = {
  id: "goals", title: "Goals: lit squares", summary: "Attack, Retreat, Hide and Protect an ally light the squares that fit the goal.",
  settings: on("hide"),
  async setup(t) {
    const d = await base(t, { goblinAt: [6, 5], more: creature("Test Ally", 3, 8) });
    const made = await t.items(d.fighter, "dnd5e.equipment24", ["Longsword", "Sling"]);
    for (const i of made) await i.update({ "system.equipped": true });
    return d;
  },
  steps: [
    {
      id: "attack",
      instruction: "Look at the bar and the map: Goals, Attack, With Longsword, Target Test Goblin.",
      expected: "The bar says Hurt enemies > Attack, with Longsword and Test Goblin marked. The 8 squares around Test Goblin are lit, and the bar says 8 squares lit.",
      prepare: async (d, h) => { await reset(d, h); await goal(d, h, "attack", { use: "Longsword", target: d.gt }); },
      check: () => result(litCount() === 8 && foldLine().includes("Hurt enemies > Attack"), `bar: "${barStatus()}", goal line: "${foldLine()}"`)
    },
    {
      id: "dash",
      instruction: "Look at the bar and the map: Test Goblin is 8 squares away, Attack with the Longsword, then Dash.",
      expected: "Dash is marked and the 8 squares around Test Goblin are lit.",
      prepare: async (d, h) => { await reset(d, h); await put(d.gt, [9, 5]); await goal(d, h, "attack", { use: "Longsword", target: d.gt, dash: true }); },
      check: () => result(litCount() === 8 && document.querySelector(`${BAR} [data-fp="goaldash"]`)?.getAttribute("aria-pressed") === "true", `bar: "${barStatus()}"`)
    },
    {
      id: "ranged",
      instruction: "Look at the map: Attack with the Sling (30/120 ft) at Test Goblin, 7 squares east.",
      expected: "Squares within 30 ft of the goblin are green. Squares farther away, up to 120 ft, are amber: long range gives Disadvantage. The squares next to the goblin are amber too: an enemy within 5 ft gives Disadvantage. Nothing past Test Fighter's 30 ft of movement is lit.",
      prepare: async (d, h) => { await reset(d, h); await put(d.gt, [8, 5]); await goal(d, h, "attack", { use: "Sling", target: d.gt }); },
      check: () => result(litCount() > 8 && /amber/.test(barStatus()) && barStatus().includes("long range: Disadvantage") && barStatus().includes("an enemy within 5 ft: Disadvantage"),
        `bar: "${barStatus()}"`)
    },
    {
      id: "retreat",
      instruction: "Look at the map: Test Goblin stands 2 squares from Test Fighter. Goals, Retreat.",
      expected: "The bar says Get away > Retreat. Squares out of the goblin's reach are lit. Squares within 5 ft of the goblin are not.",
      prepare: async (d, h) => {
        // First with the goblin far away (no reach in the way): the squares where it will stand must light then.
        await reset(d, h);
        await put(d.gt, [12, 8]);
        await goal(d, h, "retreat");
        d.farNear = retreatLit(d.ft, 3, 5).near;
        await reset(d, h);
        await put(d.gt, [3, 5]);
        await goal(d, h, "retreat");
      },
      check: d => {
        const l = retreatLit(d.ft, 3, 5);
        return result(l.all > 0 && l.all === litCount() && d.farNear.length > 0 && l.near.length === 0 && foldLine().includes("Get away > Retreat"),
          `bar: "${barStatus()}", ${l.all} squares by the rule; lit within the goblin's reach: [${l.near.join(" ")}]; same squares with the goblin far away: [${d.farNear.join(" ")}]; goal line: "${foldLine()}"`);
      }
    },
    {
      id: "hide",
      instruction: "Look at the map: Goals, Hide, with a wall between Test Fighter and Test Goblin.",
      expected: "The bar says Stay safe > Hide. Only squares behind the wall, where the goblin cannot see, are lit. Squares in the open are not.",
      prepare: async (d, h) => {
        // First without the wall: the goblin sees every square, so none may be lit. Then the wall must be what lights squares.
        await reset(d, h);
        await put(d.gt, [8, 5]);
        await goal(d, h, "hide");
        if (!/No square serves/.test(barStatus())) throw new Error(`Hide without a wall should light nothing: "${barStatus()}"`);
        await reset(d, h);
        await put(d.gt, [8, 5]);
        [d.wall] = await d.ft.parent.createEmbeddedDocuments("Wall", [{ c: [7 * SQ, 4 * SQ, 7 * SQ, 7 * SQ] }]);
        await goal(d, h, "hide");
      },
      check: () => result(litCount() > 0 && foldLine().includes("Stay safe > Hide"), `bar: "${barStatus()}", goal line: "${foldLine()}"`)
    },
    {
      id: "protect",
      instruction: "Look at the bar and the map: Goals, Protect an ally, Test Ally, the first guard spot.",
      expected: "The bar says Help allies > Protect an ally > Test Ally. The first guard spot is marked: a square beside Test Goblin, between Test Ally and Test Goblin, from which you can attack it, and it is lit.",
      prepare: async (d, h) => {
        await reset(d, h);
        await pressBar(h.t, "goal-protect");
        // The choice folds away once picked (05 22.7): press it once, then wait for the fold line.
        await pressBar(h.t, "choice", `[data-fp="choice"][data-choice="${d.token.id}"]`);
        await h.t.until(() => foldLine().includes("Test Ally"), () => `ally picked: "${foldLine()}"`);
        await choose(h, "sspot", `[data-fp="sspot"][data-spot="0"]`);
        await h.t.until(() => /lit square/.test(barStatus()), () => `the bar asks for the lit square: "${barStatus()}"`);
      },
      check: d => {
        const s = document.querySelector(`${BAR} [data-fp="sspot"][data-spot="0"]`);
        const [x, y] = (s?.dataset.stand ?? "").split(",").map(Number);
        // guardSpots with the ally 3 squares from the goblin: no square touches both, the one you can attack from ranks first.
        return result(s?.getAttribute("aria-pressed") === "true" && x === 5 && y === 6 && /between 1 enemy · you can attack/.test(s.textContent) && /lit square/.test(barStatus())
          && foldLine().includes("Help allies > Protect an ally > Test Ally"),
          `bar: "${barStatus()}", spot: "${s?.textContent}" at ${x},${y} (expected 5,6), goal line: "${foldLine()}"`);
      }
    }
  ]
};

/** Start the planner the way a person does now: Goals, Retreat. The How and Avoid rows are on that bar. */
async function retreatOn(d, h, token) {
  await focus(d, h, token);
  await pressBar(h.t, "goal-retreat");
  await h.t.until(planning, () => `planner open (bar shows: ${barShows()})`);
}

const avoid = {
  id: "avoid", title: "Retreat: How row, Avoid row and Opportunity Attack warning", summary: "The How row and the Retreat card on the planning bar, and the warning when a path leaves an enemy's reach.",
  settings: [...on(), { key: "gmProposals", value: false }],
  setup: t => base(t, { goblinAt: [2, 6] }),
  steps: [
    {
      id: "how",
      instruction: "Look at the planning bar for Test Fighter after Goals, Retreat.",
      expected: "A How row with Walk (marked), Climb, Swim, the jumps and Something else.... The Retreat card has Disengage.",
      prepare: async (d, h) => { await reset(d, h); await retreatOn(d, h, d.ft); },
      check: () => {
        const ways = [...document.querySelectorAll(`${BAR} [data-fp="how"]`)].map(b => b.dataset.how);
        const walk = document.querySelector(`${BAR} [data-fp="how"][data-how=""]`);
        const dis = document.querySelector(`${BAR} [data-fp="choice"][data-choice="disengageMove"]`);
        return result(["", "climb", "swim"].every(w => ways.includes(w)) && walk?.getAttribute("aria-pressed") === "true" && !!dis?.offsetParent,
          `How row: ${ways.map(w => w || "walk").join(", ") || "none"}; Walk marked ${walk?.getAttribute("aria-pressed")}; Disengage ${dis?.offsetParent ? "shown" : "missing"}`);
      }
    },
    {
      id: "warn",
      instruction: "Look at the bar and the map after a path 3 squares east was planned: it leaves Test Goblin's reach.",
      expected: "The bar warns: This path provokes an Opportunity Attack: Test Goblin. A red ring on the map where the path leaves the reach, with the label Opportunity Attack: Test Goblin.",
      prepare: thenDo(async (d, h) => avoid.steps[0].prepare(d, h), async () => { await mapClick(4, 5); }),
      check: () => result(mapTexts().includes("Opportunity Attack: Test Goblin"), labels())
    },
    {
      id: "disengage",
      instruction: "Look at the bar and the map after Disengage was chosen on the Retreat card for that path.",
      expected: "The bar reads No Opportunity Attacks: Disengage. The red ring and its label are gone.",
      prepare: thenDo(async (d, h) => avoid.steps[1].prepare(d, h), async (d, h) => {
        await pressBar(h.t, "choice", `[data-fp="choice"][data-choice="disengageMove"]`);
        await h.t.until(() => barStatus().includes("No Opportunity Attacks"), () => `bar: "${barStatus()}"`);
      }),
      check: () => result(barStatus().includes("No Opportunity Attacks: Disengage.") && !mapTexts().includes("Opportunity Attack: Test Goblin"), `bar: "${barStatus()}"; ${labels()}`)
    }
  ]
};

const waitRow = () => [...document.querySelectorAll(`${BAR} .fp-wait`)].map(r => r.querySelector(".fp-wait-text")?.textContent ?? "").join(" / ");

const waiting = {
  id: "waiting", title: "Waiting for you: route approval", summary: "A player's route request on the GM's bar: Show and Approve.",
  settings: [...on("routeApproval"), { key: "gmProposals", value: false }, { key: "gmReadiedLayout", value: "rows" }, { key: "barFolds", value: { wait: true, readied: false } }],
  setup: t => base(t, { goblinAt: [8, 8] }),
  steps: [
    {
      id: "line",
      instruction: "Look at the top of the bar and at chat after Test Fighter's player asked to move 3 squares east.",
      expected: "A line Waiting for you: Route: Test Fighter, with Show, Approve, Change and Refuse. The Route request card in chat has the same buttons.",
      prepare: async (d, h) => {
        await reset(d, h);
        tab("chat");
        await onRouteRequest({ type: "routeRequest", tokenUuid: d.ft.uuid, waypoints: [at(4, 5)], fromPlan: false, requestId: `fpbench${foundry.utils.randomID(6)}`, from: game.user.id });
        // The bar redraws on the new card; pick the fighter again if it has not yet.
        try { await h.t.until(() => waitRow().includes("Route: Test Fighter"), "Waiting for you line", { timeout: 3000 }); }
        catch { await focus(d, h, d.ft); }
        await h.t.until(() => waitRow().includes("Route: Test Fighter"), () => `Waiting for you line: "${waitRow()}" (bar shows: ${barShows()})`);
      },
      check: () => result(waitRow().includes("Route: Test Fighter"), `waiting: "${waitRow() || "none"}"`)
    },
    {
      id: "show",
      instruction: "Look at the map after Show on that line (the goblin was picked first).",
      expected: "The view centred on Test Fighter and it is selected. The line stays.",
      prepare: thenDo(async (d, h) => waiting.steps[0].prepare(d, h), async (d, h) => {
        await focus(d, h, d.gt);
        await pressBar(h.t, "wait", `[data-fp="wait"][data-action="fp-route-show"]`);
        await h.t.until(() => d.ft.object?.controlled, "fighter selected by Show");
      }),
      check: d => result(d.ft.object?.controlled && waitRow().includes("Route: Test Fighter"), `fighter selected ${!!d.ft.object?.controlled}; waiting: "${waitRow() || "none"}"`)
    },
    {
      id: "approve",
      instruction: "Look at the map, the bar and the card after Approve on that line.",
      expected: "Test Fighter moved 3 squares east. The line is gone and the card reads Approved.",
      prepare: thenDo(async (d, h) => waiting.steps[0].prepare(d, h), async (d, h) => {
        await pressBar(h.t, "wait", `[data-fp="wait"][data-action="fp-route-yes"]`);
        await h.t.until(() => spot(d.ft) === "4,5", () => `fighter at 4,5: at ${spot(d.ft)}`, { timeout: 15000 });
        await h.t.until(() => !waitRow().includes("Route: Test Fighter"), () => `Waiting for you line gone: "${waitRow()}"`);
      }),
      check: d => result(spot(d.ft) === "4,5" && !waitRow().includes("Route: Test Fighter"), `fighter at ${spot(d.ft)}; waiting: "${waitRow() || "none"}"`)
    }
  ]
};

/**
 * B111 walk (05d 21.4): what a player sees on the Targets card for a familiar's eyes. Built by Gamemaster Alt, then Mick
 * signs in as Test Player and Claude presses. The setup stays when the GM signs out (Test Bench keep), a dark scene
 * Test Player owns: wizard A with an owl whose token has vision on, wizard B with an owl whose vision is off.
 */
/**
 * Put the scenario's combat on the wanted turn. An update, even to the same turn, makes Foundry show the world's other
 * started combat again, and the bar goes with it (B111, found live): update only when it differs, then show ours.
 */
const turnTo = async (d, h, turn) => {
  if (d.combat.turn !== turn) { await d.combat.update({ turn }, { turnEvents: false }); await h.t.until(() => d.combat.turn === turn, `combat on turn ${turn}`); await frames(); }
  keep(d);
};

/**
 * Something in the world (another started combat) makes Foundry show a different combat just after the token is selected,
 * and the bar is gone. The check shows ours again and selects the token once more, up to 4 times, then judges (B111, found live).
 */
const barAbout = async (d, h, token, turn) => {
  for (let i = 0; i < 4 && !barName().startsWith(token.name); i++) {
    if (game.combat?.id !== d.combat.id) keep(d);
    token.object?.release();
    await h.t.until(() => !token.object?.controlled, `${token.name} released`, { timeout: 1500 });
    await frames();
    h.control(token);
    try { await h.t.until(() => barName().startsWith(token.name), `the bar is about ${token.name}`, { timeout: 1500 }); } catch { /* tried again, judged below */ }
  }
  return result(barName().startsWith(token.name) && d.combat.turn === turn, `bar about "${barName()}", turn ${d.combat.turn} (bar shows: ${barShows()})`);
};

const playerSight = {
  id: "familiar-player", title: "Familiar sight: what a player sees", summary: "Dark scene, two wizards with owls (vision on and off), a goblin 30 ft from each.",
  settings: [{ key: "enabled", value: true }, { key: "barHidden", value: null }, { key: "homebrew", value: true }, { key: "familiarSight", value: "both" }],
  setup: async t => {
    const player = game.users.getName("Test Player");
    if (!player) throw new Error('The user "Test Player" is missing from this world');
    await t.scene({ width: 1400, height: 1000, grid: { size: SQ }, tokenVision: true, navigation: true, ownership: { default: 2 },
      environment: { globalLight: { enabled: false }, darknessLevel: 1 } });
    const mine = { default: 0, [player.id]: 3 };
    const wizard = (name, row) => t.actor({ name, type: "character", ownership: mine,
      system: { attributes: { movement: { walk: 30 }, hp: { value: 20, max: 20 } } },
      prototypeToken: { actorLink: true, disposition: 1, sight: { enabled: true, visionMode: "basic" } } });
    const owl = (name, wiz, vision) => t.actor({ name, type: "npc", ownership: mine,
      system: { attributes: { movement: { walk: 30 }, hp: { value: 2, max: 2 }, senses: { ranges: { darkvision: 120 } } } },
      flags: { [MODULE_ID]: { companion: { owner: wiz.uuid, type: "familiar" } } },
      prototypeToken: { actorLink: true, disposition: 1, sight: { enabled: vision, range: 120, visionMode: "darkvision" } } });
    const goblin = name => t.actor({ name, type: "npc", system: { attributes: { movement: { walk: 30 }, hp: { value: 7, max: 7 } } },
      prototypeToken: { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.HOSTILE, sight: { enabled: false } } });
    const wizA = await wizard("Walk Wizard A"), wizB = await wizard("Walk Wizard B");
    for (const w of [wizA, wizB]) for (const i of await t.items(w, "dnd5e.spells24", ["Mind Spike", "Ray of Sickness"])) await i.update({ "system.prepared": 1 });
    const owlA = await owl("Walk Owl A", wizA, true), owlB = await owl("Walk Owl B", wizB, false);
    const gobA = await goblin("Walk Goblin A"), gobB = await goblin("Walk Goblin B");
    const wa = await t.token(wizA, { x: 1 * SQ, y: 3 * SQ }), wb = await t.token(wizB, { x: 1 * SQ, y: 8 * SQ });
    const ga = await t.token(gobA, { x: 7 * SQ, y: 3 * SQ }), gb = await t.token(gobB, { x: 7 * SQ, y: 8 * SQ });
    await t.token(owlA, { x: 6 * SQ, y: 3 * SQ });
    await t.token(owlB, { x: 6 * SQ, y: 8 * SQ });
    const combat = await t.combat([wa, wb, ga, gb]);
    const homes = new Map([[wa.id, [1, 3]], [wb.id, [1, 8]], [ga.id, [7, 3]], [gb.id, [7, 8]]]);
    return { ft: wa, token: wb, gt: ga, gb, combat, homes, player };
  },
  steps: [
    {
      id: "owl-on",
      instruction: "Look at the Targets card on Test Player's wizard A bar, for Debuff, Single target, Mind Spike.",
      expected: "A row for Walk Goblin A, 30 ft, with the line Through your familiar's eyes (house rule): your Bonus Action.",
      prepare: async (d, h) => { await turnTo(d, h, 0); await focus(d, h, d.ft); },
      check: (d, h) => barAbout(d, h, d.ft, 0)
    },
    {
      id: "not-on-screen",
      instruction: "Look at the Targets card on wizard A's bar, for Debuff, Single target, Ray of Sickness.",
      expected: "No row for Walk Goblin A: it is in the dark and not on the player's screen.",
      prepare: async (d, h) => { await turnTo(d, h, 0); await focus(d, h, d.ft); },
      check: (d, h) => barAbout(d, h, d.ft, 0)
    },
    {
      id: "owl-off",
      instruction: "Look at the Targets card on wizard B's bar (its owl's vision is off), for Debuff, Single target, Mind Spike.",
      expected: "No row for Walk Goblin B, even though the owl sees it.",
      prepare: async (d, h) => { await turnTo(d, h, 1); await focus(d, h, d.token); },
      check: (d, h) => barAbout(d, h, d.token, 1)
    }
  ]
};

export const scenarios = [picker, paths, goals, avoid, waiting, walls, teleport, jumps, hidden, reaction, checkCard, bar, overrides, companion, mounts, playerSight];

/* -------------------------------------------- */
/*  Registration                                */
/* -------------------------------------------- */

/** Is this a Test Bench scene made for Flight Plan? */
const benchScene = id => game.scenes?.get(id)?.flags?.[BENCH]?.module === MODULE_ID;

/**
 * Flight Plan cards name no scene, so Test Bench could not tell they are its own. Name it for cards about a
 * creature on a test scene: they are then listed in Fail reports and removed with the scenario.
 */
export function stampCard(message) {
  const f = message.flags?.[MODULE_ID] ?? message._source?.flags?.[MODULE_ID];
  const uuid = f?.tokenUuid ?? f?.npc;
  const scene = String(uuid ?? "").match(/^Scene\.([^.]+)\./)?.[1];
  if (!scene || message.speaker?.scene || !benchScene(scene)) return false;
  message.updateSource({ "speaker.scene": scene });
  return true;
}

let hooked = false;

/** Called at ready. Does nothing without usedtp Test Bench or for players. */
export function registerScenarios() {
  const module = game.modules.get(BENCH);
  if (!game.user.isGM || !module?.active) return false;
  const api = module.api ?? globalThis.TestBench;
  if (!api?.register) {
    log().warn("Test Bench is active but has no register()", { version: module.version });
    return false;
  }
  api.register(MODULE_ID, scenarios);
  if (!hooked) {
    hooked = true;
    Hooks.on("preCreateChatMessage", message => {
      try { stampCard(message); } catch (err) { log().error("could not mark a test card", err); }
    });
  }
  return true;
}
