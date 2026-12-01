/*
 * Test Bench scenarios (backlog B41): the things that need eyes. Registered only when usedtp Test Bench is active.
 * Each scenario builds its own hidden scene with Test Bench's sandbox helpers. A step's prepare() puts the scene
 * back to a known state, so Reset step works. check() reads state; looks are judged by the GM.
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

const BENCH = "usedtp-testbench";
const SQ = 100; // one square is 5 ft

const on = (...keys) => [{ key: "enabled", value: true }, { key: "barHidden", value: null }, ...keys.map(key => ({ key, value: true }))];
const at = (col, row, extra = {}) => ({ x: col * SQ, y: row * SQ, action: "walk", explicit: true, ...extra });
const result = (ok, detail) => ({ ok: !!ok, detail });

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
  return { fighter, goblin, ft, gt, combat, homes: new Map([[ft.id, fighterAt], [gt.id, goblinAt]]), ...extra };
}

/** A second creature that shares the combat. */
const creature = (name, col, row, options = {}) => async t => {
  const actor = await person(t, name, "npc", CONST.TOKEN_DISPOSITIONS.FRIENDLY, options);
  const token = await t.token(actor, { x: col * SQ, y: row * SQ });
  return { other: actor, token };
};

/** Select a token, so the GM's bar is about it. */
function select(h, token) {
  canvas.tokens?.activate?.();
  h.control(token);
}

async function put(token, [col, row]) {
  await token.update({ x: col * SQ, y: row * SQ, elevation: 0 }, { animate: false });
}

/** Back to a known state: not planning, no pause waiting, tokens home, no plans, full movement, bar on the fighter. */
async function reset(d, h) {
  await stopPlanning(false);
  for (const planId of running.keys()) resolvePause(planId, "stop");
  if (game.combat?.id !== d.combat.id) ui.combat?.initialize?.({ combat: d.combat, render: false });
  for (const token of [d.ft, d.gt]) {
    await put(token, d.homes.get(token.id));
    await savePlan(token, []);
    await token.clearMovementHistory?.();
  }
  select(h, d.ft);
}

/* -------------------------------------------- */
/*  Scenarios                                   */
/* -------------------------------------------- */

const paths = {
  id: "paths", title: "Path colours and areas", summary: "Green, red and amber paths, and a Spirit Guardians area.",
  settings: on("movementEffects"),
  setup: t => base(t),
  steps: [
    {
      id: "green-red",
      instruction: "Bar: Plan path. Click 4 squares east of Test Fighter, then 4 more. Look at the line, then press Done.",
      expected: "The line is green for 30 ft (6 squares) and red for the last 2 squares. Each clicked point shows its running cost.",
      prepare: async (d, h) => { await setCompelled(d.ft, null); await reset(d, h); }
    },
    {
      id: "amber",
      instruction: "Test Fighter is now told to move toward the east (a Suggestion). Plan path, click 1 square WEST. Then press Done.",
      expected: "The line to the west is amber, with a warning at its end. Amber means allowed, but against the suggestion.",
      prepare: async (d, h) => {
        await reset(d, h);
        await put(d.ft, [3, 5]);
        await setCompelled(d.ft, { kind: "toward", amber: true, point: { x: 12 * SQ, y: 5 * SQ } });
      }
    },
    {
      id: "spirit-guardians",
      instruction: "Test Goblin, 25 ft east, has Spirit Guardians (15 ft). Plan path, click 4 squares east. Press Done, then Next.",
      expected: "Planning: green for 3 squares, red for the 4th. Next: the token stops after 3 squares with 0 ft left. The card title still reads Movement ran out (known, B33).",
      prepare: async (d, h) => {
        await setCompelled(d.ft, null);
        await reset(d, h);
        await put(d.gt, [6, 5]);
        await setAura(d.gt, "spirit-guardians", []);
      }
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
    const [real, open] = await d.ft.parent.createEmbeddedDocuments("Wall", [
      { c: [4 * SQ, 4 * SQ, 4 * SQ, 7 * SQ] }, { c: [4 * SQ, 0, 4 * SQ, 3 * SQ] }
    ]);
    return { ...d, real, open };
  },
  steps: [
    {
      id: "marker",
      instruction: "The wall next to Test Fighter is a real wall. Plan path, click 5 squares east, past it. Press Done.",
      expected: "The path is cut at the wall with a red Wall marker. No window opens.",
      prepare: async (d, h) => {
        await reset(d, h);
        await forgetAll(d.ft.parent);
        await setAnswer(d.ft.parent, d.real.id, wallSide(d.real), { type: "real" });
      }
    },
    {
      id: "beyond",
      instruction: "Test Fighter now faces the top wall. Plan path, click 5 squares east. In the window pick Water: swim, press Answer.",
      expected: "The window What is beyond the wall? opens at once and the wall is highlighted orange. After Answer the highlight goes and the path past the wall is priced as swimming.",
      prepare: async (d, h) => {
        await reset(d, h);
        await forgetAll(d.ft.parent);
        await put(d.ft, [1, 1]);
        select(h, d.ft);
      },
      check: d => {
        const answer = d.open.parent.walls.get(d.open.id)?.getFlag(MODULE_ID, "ground")?.[wallSide(d.open)];
        return result(answer?.type === "swim", `answer on the top wall: ${answer?.type ?? "none"}`);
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
  steps: [{
    id: "circle",
    instruction: "Plan path. In the bar's movement picker choose Teleport: Cloud's Jaunt (30 ft). Look, then click 5 squares east. Press Done.",
    expected: "An amber circle of 30 ft around Test Fighter while you choose. After the click: a dashed line to the space, labelled as a teleport, and no circle.",
    prepare: reset
  }]
};

const jumps = {
  id: "jumps", title: "Jumps: limits, [ and ], ledge", summary: "Jump limits on the bar, point height, catching a ledge.",
  settings: on("jumping"),
  setup: t => base(t, { system: { abilities: { str: { value: 16 } } } }),
  steps: [
    {
      id: "long",
      instruction: "Plan path. Pick Walk, click 2 squares east. Pick Long Jump, click 3 squares further. Then press Backspace and click 4 squares further instead. Press Done.",
      expected: "With Long Jump picked the bar reads: 16 ft after 10 ft of movement, 8 ft standing. 3 squares (15 ft) is green. 4 squares (20 ft) is red with limit 16 ft.",
      prepare: reset
    },
    {
      id: "height",
      instruction: "Plan path. Press ] twice, then [ once. Watch the bar text. Press Esc.",
      expected: "Next point: 5 ft up, then 10 ft up, then back to 5 ft up.",
      prepare: reset
    },
    {
      id: "ledge",
      instruction: "Plan path. Pick Walk, click 2 squares east. Pick High Jump, press ] four times, click 1 square east. Read it. Then pick Climb, click 1 more square east. Press Done.",
      expected: "High Jump reads 6 ft up, then 10 ft up after ]. The jump alone is red: High Jump 10 ft: limit 6 ft. With the Climb point after it the ledge is caught and that red limit goes away.",
      prepare: reset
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
    instruction: "Test Fighter is Hidden behind a wall that blocks sight. Plan path, click 3 squares south, then 3 more south. Press Done.",
    expected: "The bar shows Hidden (DC 16). The first point has no warning. The second is amber and reads in sight of Test Goblin.",
    prepare: async (d, h) => { await endHiding(d.ft, "scenario"); await reset(d, h); await setHidden(d.ft, 16); }
  }]
};

const reaction = {
  id: "reaction", title: "Opportunity Attack: tracker Reaction marker", summary: "The marker on the combat tracker after an attack roll.",
  settings: [...on("trackReactions"), { key: "gmProposals", value: false }],
  async setup(t) {
    const d = await base(t, { fighterAt: [2, 5], goblinAt: [3, 6] });
    const [spear] = await t.items(d.goblin, "dnd5e.equipment24", ["Spear"]);
    await spear.update({ "system.equipped": true });
    return d;
  },
  steps: [{
    id: "marker",
    instruction: "Open the Combat tracker tab. On the bar press Next. On the Opportunity Attack card wait, roll the Spear attack from the goblin sheet that opened (Normal; type any number if asked for a die), then press Continue movement.",
    expected: "The token pauses, the card and the goblin sheet open. After the attack roll a small reply arrow shows beside Test Goblin on the tracker. Continue movement finishes the path.",
    prepare: async (d, h) => {
      await reset(d, h);
      // Opportunity Attacks pause only for player-owned movers. Pretend, for this token only, without giving anyone access.
      Object.defineProperty(d.ft, "hasPlayerOwner", { get: () => true, configurable: true });
      await clearReaction(combatantOf(d.gt));
      await savePlan(d.ft, [{ waypoints: [at(1, 5)] }]);
    },
    check: d => result(reactionUsed(d.gt), `goblin's Reaction: ${reactionUsed(d.gt)?.what ?? "free"}`)
  }]
};

const checkCard = {
  id: "check-card", title: "Check card with roll options", summary: "Card layout and the reroll buttons.",
  settings: on("rollOptions"),
  async setup(t) {
    const d = await base(t);
    await d.fighter.createEmbeddedDocuments("Item", [{ name: "Indomitable", type: "feat", system: { uses: { max: "1", spent: 0 } } }]);
    return d;
  },
  steps: [{
    id: "options",
    instruction: "Find the new Test check card in chat. Press Roll, then Normal (type any number if asked for a die). Look at the card.",
    expected: "Before: Roll, Advantage, Disadvantage, Success, Failure. After: the total and Failure, plus Use Heroic Inspiration: reroll, Indomitable: reroll, Accept and Resolve. Nothing is cut off.",
    prepare: async (d, h) => {
      await reset(d, h);
      await d.fighter.update({ "system.attributes.inspiration": true });
      await postCheckCard(d.ft, { roll: { type: "save", key: "str" }, dc: 30, title: "Test check" });
    },
    check: d => {
      const made = game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "check") && m.getFlag(MODULE_ID, "tokenUuid") === d.ft.uuid);
      const rolled = made?.getFlag(MODULE_ID, "check")?.result;
      return result(rolled, rolled ? `rolled ${rolled.total}` : "not rolled yet");
    }
  }]
};

const bar = {
  id: "bar", title: "Bar: X and Shift+F", summary: "Hide the bar and bring it back.",
  settings: on(),
  setup: t => base(t),
  steps: [{
    id: "hide-show",
    instruction: "Press the X at the right end of the Flight Plan bar. Then press Shift+F.",
    expected: "X: the bar goes and a notice says how to get it back. Shift+F: the bar returns.",
    prepare: reset
  }]
};

const overrides = {
  id: "override-effects", title: "Override and Effects windows", summary: "The two GM windows.",
  settings: on("movementEffects"),
  setup: t => base(t),
  steps: [
    {
      id: "override",
      instruction: "On the bar press Override. Look at the window, tick Free move, press Apply.",
      expected: "The window lists Allow this plan, Free move, No pauses, Ignore terrain, Until end of turn, Set movement left and a Wall answers button. After Apply the bar reads GM override.",
      prepare: async (d, h) => { await reset(d, h); await clearOverride(d.ft); },
      check: d => result(getOverride(d.ft)?.free, getOverride(d.ft)?.free ? "Free move is set" : "no Free move")
    },
    {
      id: "effects",
      instruction: "Test Goblin is selected. Press Effects, leave Do on No Opportunity Attacks, press Apply.",
      expected: "The window is readable with nothing cut off. After Apply the goblin's bar reads Can't make Opportunity Attacks (GM).",
      prepare: async (d, h) => { await reset(d, h); await clearOverride(d.ft); await clearEffects(d.gt); select(h, d.gt); },
      check: d => result(cantOpportunityAttack(d.gt), cantOpportunityAttack(d.gt) ?? "not blocked")
    }
  ]
};

const companion = {
  id: "companion", title: "Companion of... window", summary: "Mark a companion and see the tracker.",
  settings: on("companions"),
  setup: t => base(t, { more: creature("Test Wolf", 3, 3) }),
  steps: [{
    id: "mark",
    instruction: "Open the Combat tracker tab: Test Wolf is last. It is selected on the map. Press Companion of..., Type: Beast companion, Owner: Test Fighter, press Apply.",
    expected: "The wolf moves to right after Test Fighter on the tracker. Its bar shows the Primal Companion note. On the fighter's turn the picker at the top of the bar lists both.",
    prepare: async (d, h) => { await reset(d, h); await setCompanion(d.token, null, ""); select(h, d.token); },
    check: d => result(companionInfo(d.token)?.type === "beast", `companion type: ${companionInfo(d.token)?.type ?? "none"}`)
  }]
};

const horseHome = [3, 4];
const stable = async (d, h) => {
  if (mountOf(d.ft)) await unlink(d.ft, "scenario");
  await reset(d, h);
  await put(d.token, horseHome);
  await savePlan(d.token, []);
  await d.token.clearMovementHistory?.();
};

const mounts = {
  id: "mounts", title: "Rider... window, mounting, rider follows", summary: "Mount a horse and watch the rider follow.",
  settings: on("mounts"),
  setup: t => base(t, {
    fighterAt: [2, 4],
    more: creature("Test Horse", ...horseHome, { system: { traits: { size: "lg" }, attributes: { movement: { walk: 60 } } }, token: { width: 2, height: 2 } })
  }),
  steps: [
    {
      id: "accepts",
      instruction: "Test Horse is selected. Press Rider..., pick Accepts a rider: Trained, press Save.",
      expected: "A window titled Rider: Test Horse with three choices. After Save the Rider... button on the bar is highlighted.",
      prepare: async (d, h) => { await stable(d, h); await setAccepts(d.token, "no"); select(h, d.token); },
      check: d => result(d.other.getFlag(MODULE_ID, "mount")?.trained, d.other.getFlag(MODULE_ID, "mount")?.trained ? "trained" : "not marked trained")
    },
    {
      id: "mount",
      instruction: "Test Fighter is selected. Press Mount now. Choose Test Horse and Controlled if asked.",
      expected: "The fighter token jumps to the middle of the horse, drawn on top. The bar changes to the horse and names the rider.",
      prepare: async (d, h) => { await stable(d, h); await setAccepts(d.token, "trained"); select(h, d.ft); },
      check: d => result(mountOf(d.ft)?.id === d.token.id, mountOf(d.ft) ? "mounted" : "not mounted")
    },
    {
      id: "follows",
      instruction: "Pick the horse in the bar's picker. Plan path, click 4 squares east, press Done, then Next.",
      expected: "The horse walks and the rider goes with it, staying centred and on top. No Falling.",
      prepare: async (d, h) => {
        await stable(d, h);
        await setAccepts(d.token, "trained");
        await doMount(d.ft, d.token, { control: "controlled", free: true });
        select(h, d.token);
      },
      check: d => result(mountOf(d.ft)?.id === d.token.id && d.ft._source.x > 5 * SQ,
        `rider at column ${d.ft._source.x / SQ}, ${mountOf(d.ft) ? "mounted" : "not mounted"}`)
    }
  ]
};

export const scenarios = [paths, walls, teleport, jumps, hidden, reaction, checkCard, bar, overrides, companion, mounts];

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
