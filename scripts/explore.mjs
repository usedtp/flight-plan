/**
 * The Exploration and Social interaction steps of a goal on the open planner (05b 18.6, B76): Search, Study, Utilize and
 * Influence. This reads the scene; explore-core.mjs works out the spots; the planner lights the square and the player
 * clicks it. Influence is asked of the GM, who answers willing, unwilling or hesitant (a check, DC 15 or the creature's
 * Intelligence, the higher; PHB Influence). All changes are made by the active GM's browser.
 */
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { handlers, markAllowed, notifyOwners, postCard } from "./cards.mjs";
import { checkHandlers, postCheckCard } from "./checks.mjs";
import { gridFeet, label, remainingFor } from "./tokens.mjs";
import { useOf } from "./goal-core.mjs";
import { bodyOf, sceneFor } from "./away.mjs";
import { doorSquare } from "./goal-scene.mjs";
import { nearSpots, searchSpots, slowSpots } from "./explore-core.mjs";
import { attitudeMode, INFLUENCE_SKILLS, INFLUENCE_WAIT, influenceDc, waitLeft, waitText } from "./mounts-core.mjs";
import { bindTargets, GEAR_CHECKS, LORE_SKILLS, SEARCH_SKILLS, studySkill, URGE_SKILLS } from "./goal-tree.mjs";

export const isExplore = goal => ["search", "study", "utilize", "influence", "object"].includes(goal);
export const freshExplore = () => ({ who: null, spot: null });

const ATTITUDES = { friendly: "Friendly", indifferent: "Indifferent", hostile: "Hostile" };
const WITHIN = 5;

const roll = (name, line2, skill) => ({ id: "roll", label: `Roll ${name}`, line2, skill });
const critters = (list, line2) => list.map(c => ({ id: c.id, name: c.name, line2: line2(c) }));

/** The creature rows for "Who", and the one picked. */
function whoStep(info, list, line2, who) {
  const chosen = list.find(c => c.id === who) ?? null;
  if (!chosen) { info.step = "who"; info.rows = critters(list, line2); return null; }
  info.done.push(`Who: ${chosen.name}`);
  return chosen;
}

/** Spots, read from the map. `find` gets what every spot search needs. */
function spotsFor(tokenDoc, info, find) {
  if (!tokenDoc?.parent) return;
  const s = sceneFor(tokenDoc);
  const base = { you: bodyOf(tokenDoc), speed: remainingFor(tokenDoc, ["walk"]), occupied: s.occupied, blocked: s.blocked, bounds: s.bounds, enemies: s.enemies, feet: gridFeet };
  info.step = "spots";
  info.spots = find(base, s);
}

/** The creature as a spot target, and whether a square has a clear line to it. */
function targetBody(tokenDoc, id) {
  const t = tokenDoc?.parent?.tokens.get(id);
  return t ? { ...bodyOf(t), t } : null;
}

function search(tokenDoc, info, summary, picks) {
  const skill = SEARCH_SKILLS[info.choice];
  if (!skill) return;
  let target = null;
  if (info.choice === "mind" || info.choice === "ailment") {
    const chosen = whoStep(info, summary.creatures ?? [], c => c.type || "creature", picks.who);
    if (!chosen) return;
    target = targetBody(tokenDoc, chosen.id);
  }
  // Quick Search (Observant): Search as a Bonus Action.
  const quick = (summary.features ?? []).includes("Observant");
  info.actions = [roll(skill.name, quick ? "Search as Action or Bonus Action (Quick Search), Wisdom" : "Search action, Wisdom", skill.key)];
  spotsFor(tokenDoc, info, (base, s) => searchSpots({ ...base, target, sees: (square, to) => s.sees(to, square) }));
}

function study(info, summary, picks) {
  if (info.choice === "recall") {
    const chosen = whoStep(info, summary.creatures ?? [], c => studySkill(c.type).label, picks.who);
    if (!chosen) return;
    const skill = studySkill(chosen.type);
    info.actions = [roll(skill.label, "Study, Intelligence; the DM says what you know", skill.key)];
    return;
  }
  if (info.choice === "maze") info.actions = [roll("Investigation", "Study, DC 20 to escape the Maze", "inv")];
  if (info.choice === "illusion" && picks.card) info.actions = [roll("Investigation", "Study, against the spell save DC", "inv")];
  if (info.choice === "lore" && LORE_SKILLS[picks.card]) {
    const skill = LORE_SKILLS[picks.card];
    info.actions = [roll(skill.name, "Study, Intelligence; the DM says what you know", skill.key)];
  }
}

function utilize(tokenDoc, info, summary, picks) {
  const item = String(picks.card ?? "").toLowerCase();
  if (!item) return;
  const check = GEAR_CHECKS[item];
  const action = check ? [roll(check.name, `Utilize action, DC ${check.dc}`, check.key)] : [];
  if (info.choice === "bind") {
    const chosen = whoStep(info, bindTargets(summary), c => (c.conditions ?? []).join(", "), picks.who);
    if (!chosen) return;
    info.actions = action;
    const target = targetBody(tokenDoc, chosen.id);
    if (target) spotsFor(tokenDoc, info, base => nearSpots({ ...base, target, within: WITHIN }));
    return;
  }
  info.actions = action;
  if (info.choice === "slow") {
    info.note = "Take the Utilize action once you are there.";
    spotsFor(tokenDoc, info, base => slowSpots(base));
  }
  if (info.choice === "way") {
    const door = tokenDoc?.parent ? doorSquare(tokenDoc) : null;
    info.note = "Take the Utilize action once you are there.";
    if (door) spotsFor(tokenDoc, info, base => nearSpots({ ...base, target: door, within: WITHIN }));
  }
  if (info.choice === "signal") info.note = "Take the Utilize action where you are.";
}

/**
 * Attack an object (PHB 2024 Breaking Objects): which object, then squares within the weapon's reach, or its normal
 * range with a clear line. The attack roll is checked against the object's AC (objects.mjs).
 */
function attackObject(tokenDoc, info, summary, picks) {
  const chosen = whoStep(info, summary.objects ?? [], o => o.line2, picks.who);
  if (!chosen) return;
  const item = Array.from(tokenDoc?.actor?.items ?? []).find(i => i.name === info.choice);
  const use = item ? useOf(item) : null;
  const melee = !use || use.melee;
  const within = melee ? use?.reach ?? 5 : use.normal ?? 5;
  info.title = melee ? "Spots in reach, best first" : "Spots in range with a clear line, best first";
  info.note = `Attack it with ${info.choice}: a hit needs ${chosen.ac} or more, and Flight Plan checks the roll. No creature targeted.`;
  const target = { x: chosen.x, y: chosen.y, width: chosen.width, height: chosen.height, name: chosen.name };
  // A clear line to any side of the object's space, just inside it: a door's own wall runs through its middle.
  const size = canvas.grid.size;
  const walls = (canvas.walls?.placeables?.length ?? 0) > 0;
  const box = { x0: target.x * size + 1, y0: target.y * size + 1, x1: (target.x + target.width) * size - 1, y1: (target.y + target.height) * size - 1 };
  const sides = [{ x: box.x0, y: (box.y0 + box.y1) / 2 }, { x: box.x1, y: (box.y0 + box.y1) / 2 }, { x: (box.x0 + box.x1) / 2, y: box.y0 }, { x: (box.x0 + box.x1) / 2, y: box.y1 }];
  const clear = sp => !walls || sides.some(p => !CONFIG.Canvas.polygonBackends.sight.testCollision({ x: (sp.stand.x + 0.5) * size, y: (sp.stand.y + 0.5) * size }, p, { type: "sight", mode: "any" }));
  spotsFor(tokenDoc, info, base => nearSpots({ ...base, target, within, limit: 50 }).filter(sp => melee || clear(sp)).slice(0, 5));
}

function influence(info, summary, picks) {
  const calm = info.choice === "calm";
  const list = (summary.creatures ?? []).filter(c => !calm || ["beast", "monstrosity"].includes(c.type));
  const chosen = whoStep(info, list, c => ATTITUDES[c.attitude] ?? "Indifferent", picks.who);
  if (!chosen) return;
  info.actions = [{ id: "urge", label: "Say what you ask", line2: "The DM answers: willing, unwilling or hesitant (DC 15 or its Intelligence, the higher)", target: chosen.id, how: info.choice }];
  if (info.choice === "persuade" || info.choice === "deceive") info.note = "It must understand you.";
}

/**
 * Everything the bar and the map need for these goals, or null.
 * @param {{who: string|null, spot: number|null, card: string|null}} picks
 */
export function exploreInfo(tokenDoc, goal, choice, picks, summary) {
  if (!isExplore(goal) || !choice) return null;
  const info = { goal, choice, step: null, rows: [], spots: [], spot: picks.spot, actions: [], done: [], title: "Spots, best first", note: null, shown: null };
  if (goal === "search") search(tokenDoc, info, summary, picks);
  if (goal === "study") study(info, summary, picks);
  if (goal === "utilize") utilize(tokenDoc, info, summary, picks);
  if (goal === "influence") influence(info, summary, picks);
  if (goal === "object") attackObject(tokenDoc, info, summary, picks);
  info.shown = picks.spot === null ? null : info.spots[picks.spot] ?? null;
  return info;
}

/** The square to light for the picked spot. */
export function exploreLit(info) {
  const size = canvas.grid.size;
  if (!info?.shown) return null;
  return [{ x: info.shown.stand.x * size, y: info.shown.stand.y * size, shade: "lit", why: "go here" }];
}

/* -------------------------------------------- */
/*  Influence                                   */
/* -------------------------------------------- */

const gmIds = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const URGE = ["fp-urge-willing", "fp-urge-no", "fp-urge-check"];
const flagged = target => target?.actor?.getFlag?.(MODULE_ID, "urgedBy") ?? {};
const attitudeOf = target => ({ 1: "friendly", [-1]: "hostile" })[target.disposition] ?? "indifferent";

/** How long this roller must still wait before urging the target again, in words, or null. */
export function urgeWait(roller, target) {
  const seconds = waitLeft(flagged(target)[roller.id], game.time?.worldTime ?? 0);
  return seconds ? waitText(seconds) : null;
}

const clearButton = { action: "fp-urge-clear", label: "Allow anyway: clear the wait", icon: "fa-solid fa-unlock-keyhole", gm: true };

/** May this sender act for the token? Messages from this browser carry no sender. */
async function mine(msg) {
  const t = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  return !t?.actor || (user && !user.isGM && !t.testUserPermission(user, "OWNER")) ? null : t;
}

/** GM side: a player urges a creature (Influence, uses the Action). */
export async function onUrgeMessage(msg) {
  const roller = await mine(msg);
  const target = roller?.parent?.tokens.get(msg.targetId);
  const skill = URGE_SKILLS[msg.how];
  if (!target?.actor || !skill) return;
  const ask = String(msg.ask ?? "").trim();
  const wait = urgeWait(roller, target);
  const attitude = attitudeOf(target);
  const dc = influenceDc(target.actor.system?.abilities?.int?.value);
  return postCard({
    kind: "urge", whisper: gmIds(), title: "Influence",
    lines: [
      `${label(roller)} urges ${label(target)} (Action)${ask ? `: ${ask}` : ""}.`,
      wait ? `A failed try: wait ${wait} more.` : `Attitude: ${ATTITUDES[attitude]}. If hesitant: DC ${dc} ${INFLUENCE_SKILLS[skill]}.`
    ],
    flags: { tokenUuid: roller.uuid, targetId: target.id, how: msg.how, ask },
    buttons: wait ? [clearButton] : [
      { action: "fp-urge-willing", label: "Willing", icon: "fa-solid fa-check", gm: true },
      { action: "fp-urge-no", label: "Unwilling", icon: "fa-solid fa-xmark", gm: true },
      { action: "fp-urge-check", label: "Hesitant: check", icon: "fa-solid fa-dice-d20", gm: true }
    ]
  });
}

const pair = async message => {
  const roller = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  return { roller, target: roller?.parent?.tokens.get(message.getFlag(MODULE_ID, "targetId")) ?? null };
};

checkHandlers.urge = async (message, check) => {
  const roller = await fromUuid(check.tokenUuid);
  const target = roller?.parent?.tokens.get(check.data?.targetId);
  if (!target?.actor) return;
  if (check.result?.success) return notifyOwners(roller, `${label(target)} does it.`);
  await target.actor.setFlag(MODULE_ID, "urgedBy", { ...flagged(target), [roller.id]: (game.time?.worldTime ?? 0) + INFLUENCE_WAIT });
  notifyOwners(roller, `${label(target)} won't. Try again in 24 hours.`);
  await postCard({
    kind: "urgewait", whisper: gmIds(), title: "Influence failed",
    lines: [`${label(roller)} must wait 24 hours before urging ${label(target)} again.`],
    flags: { tokenUuid: roller.uuid, targetId: target.id },
    buttons: [clearButton]
  });
};

export function registerExploreButtons(gmOnly) {
  handlers["fp-urge-willing"] = gmOnly(async m => {
    const { roller, target } = await pair(m);
    await markAllowed(m, URGE, "Willing");
    if (roller && target) notifyOwners(roller, `${label(target)} does it.`);
  });
  handlers["fp-urge-no"] = gmOnly(async m => {
    const { roller, target } = await pair(m);
    await markAllowed(m, URGE, "Unwilling");
    if (roller && target) notifyOwners(roller, `${label(target)} refuses.`);
  });
  handlers["fp-urge-check"] = gmOnly(async m => {
    const { roller, target } = await pair(m);
    if (!roller || !target?.actor) return;
    await markAllowed(m, URGE, "Hesitant");
    const ask = m.getFlag(MODULE_ID, "ask");
    // The mode goes on with the first write: a second one could overwrite a result pressed in between.
    await postCheckCard(roller, {
      roll: { type: "skill", key: URGE_SKILLS[m.getFlag(MODULE_ID, "how")] }, dc: influenceDc(target.actor.system?.abilities?.int?.value), title: "Influence",
      reason: `Urging ${label(target)}${ask ? `: ${ask}` : ""}. On a failure: 24 hours before trying again.`,
      purpose: "urge", data: { targetId: target.id }, mode: attitudeMode(attitudeOf(target))
    });
  });
  handlers["fp-urge-clear"] = gmOnly(async m => {
    const { roller, target } = await pair(m);
    if (!roller || !target?.actor) return;
    const rest = { ...flagged(target) };
    delete rest[roller.id];
    // setFlag merges: remove the whole flag first.
    await target.actor.unsetFlag(MODULE_ID, "urgedBy");
    if (Object.keys(rest).length) await target.actor.setFlag(MODULE_ID, "urgedBy", rest);
    record("override", { token: roller.uuid, who: game.user.name, what: "Influence wait cleared" });
    await markAllowed(m, ["fp-urge-clear"], "GM: allowed. They may try again.");
  });
}

/** Player side: type what you ask, then send it to the GM. */
export async function requestUrge(tokenDoc, targetId, how) {
  const ask = await foundry.applications.api.DialogV2.prompt({
    window: { title: "Influence" },
    content: '<div class="fp-form"><p>What do you ask of it?</p><input type="text" name="ask"></div>',
    ok: { label: "Ask the DM", callback: (event, button) => button.form.elements.ask.value },
    rejectClose: false
  });
  if (ask === null || ask === undefined) return;
  if (sendToGM({ type: "urge", tokenUuid: tokenDoc.uuid, targetId, how, ask }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online to ask.");
}
