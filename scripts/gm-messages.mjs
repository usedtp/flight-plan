/**
 * Messages between browsers (FP-1, 0.44.0). A leaf: imports only the logger adapter.
 *
 * Foundry v14: a module socket listener cannot tell who sent a message, so the GM never acts on a socket message.
 *  - Player to active GM: usedtp Logger's GM requests (UsedtpLogger.gm, built on CONFIG.queries), whose handler gets
 *    the real sender from Foundry. `from` on the message is always overwritten with that sender's id.
 *  - GM to player: a "flight-plan.notify" query sent to each owner, accepted only from a GM.
 *
 * mayAct(msg, sender) is the one check, run before any handler. It fails closed: an unknown type, a missing sender
 * or a subject the sender does not own is refused. A GM may act on anything.
 */
import { log } from "./diag.mjs";

const MODULE_ID = "flight-plan";
const MESSAGE = "message";
const LOG = "log";
const NOTIFY = `${MODULE_ID}.notify`;
const MAX_LOG_BYTES = 4096;

const gmApi = () => globalThis.UsedtpLogger?.gm ?? game.modules?.get("usedtp-logger")?.api?.gm ?? null;

/** Handler for module messages when this browser is the active GM. Set by main.mjs (and the self-test dry run). */
let localHandler = null;
export function setLocalHandler(fn) { localHandler = fn; }

/**
 * Who the sender must own for each message type. The default is the token in msg.tokenUuid.
 *  - "card": the handler checks the token on the chat card the message names (checks.mjs mayAct).
 *  - "caster": the caster's token on a Compel card (the card names its target and the caster's token id).
 *  - a field name ending in "source" or "actorUuid": the actor with that uuid.
 *  - "log": any user of the world; the entry is size-checked by the GM request.
 */
const SUBJECT = {
  checkResult: "card", checkAccept: "card", checkOption: "by",
  command: "caster", direction: "caster",
  compelSpell: "actor:source", hit: "actor:source", strike: "actor:actorUuid", traits: "actor:actorUuid"
};

/** Every type the active GM handles. Set by main.mjs from its dispatch table; anything else is refused. */
const known = new Set();
export function knownTypes(types) { for (const t of types) known.add(t); }

const owns = (doc, user) => !!doc?.testUserPermission?.(user, "OWNER");

/** May this sender act on what the message names? Fails closed. */
export async function mayAct(msg, sender) {
  if (!sender || !msg || typeof msg.type !== "string" || !known.has(msg.type)) return false;
  if (sender.isGM) return true;
  const rule = SUBJECT[msg.type] ?? "tokenUuid";
  if (rule === "card") return typeof msg.messageId === "string" && !!game.messages?.get(msg.messageId);
  if (rule === "caster") {
    const card = game.messages?.get(msg.messageId);
    const f = card?.flags?.[MODULE_ID];
    const target = f?.tokenUuid ? await fromUuid(f.tokenUuid) : null;
    const caster = f?.caster ? target?.parent?.tokens?.get?.(f.caster) : null;
    return owns(caster, sender);
  }
  if (rule.startsWith("actor:")) {
    const uuid = msg[rule.slice(6)];
    return typeof uuid === "string" && owns(await fromUuid(uuid), sender);
  }
  const uuid = msg[rule];
  return typeof uuid === "string" && owns(await fromUuid(uuid), sender);
}

/** A movement-log entry from a player: a plain object with an event name. Size is capped by the GM request. */
export const validLogEntry = e => !!e && typeof e === "object" && !Array.isArray(e) && typeof e.event === "string" && e.event.length <= 80;

/**
 * Registers the GM side and the player notice. Call once, in "ready".
 * @param {(msg) => any} dispatch  runs a module message on the active GM; msg.from is the real sender
 * @param {(entry) => void} receiveLog
 */
export function registerMessages(dispatch, receiveLog) {
  const gm = gmApi();
  if (gm) {
    gm.register(MODULE_ID, MESSAGE, {
      limit: 60,
      validate: (msg, sender) => mayAct(msg, sender),
      handler: (msg, sender) => dispatch({ ...msg, from: sender.id })
    });
    gm.register(MODULE_ID, LOG, {
      maxBytes: MAX_LOG_BYTES, limit: 120,
      validate: entry => validLogEntry(entry),
      handler: (entry, sender) => receiveLog({ ...entry, user: sender.name, userId: sender.id })
    });
  } else log().warn("usedtp Logger has no GM requests: players' moves can't reach the GM");
  CONFIG.queries[NOTIFY] = (data, context) => showNotice(data, context?.user);
}

/** Player side of a GM notice: only a GM may send one, and only about a token this player owns. */
export async function showNotice(data, sender) {
  if (!sender?.isGM || game.user?.isGM || typeof data?.tokenUuid !== "string") return false;
  const t = await fromUuid(data.tokenUuid);
  if (!t?.isOwner) return false;
  ui.notifications.info(String(data.text ?? ""));
  if (data.openSheet === true) t.actor?.sheet?.render(true);
  return true;
}

/** GM: tell the players who own this token (a toast, and optionally open its sheet). */
export function notifyOwners(tokenDoc, text, openSheet = false) {
  if (!tokenDoc?.uuid) return 0;
  const to = game.users?.filter?.(u => u.active && !u.isGM && u.id !== game.user?.id && owns(tokenDoc, u)) ?? [];
  for (const u of to) {
    Promise.resolve(u.query?.(NOTIFY, { tokenUuid: tokenDoc.uuid, text, openSheet: openSheet === true }, { timeout: 5000 }))
      .catch(err => log().debug("notice not delivered", { user: u.id, err: String(err?.message ?? err) }));
  }
  return to.length;
}

/** Why a request was refused, for the player. */
const REFUSED = {
  invalid: "the GM's browser refused it (not your token, or not a known message)",
  rate: "too many requests at once; wait a moment",
  "too-big": "the request was too large",
  "no-gm": "no GM is online", timeout: "the GM's browser did not answer", unreachable: "the GM's browser did not answer"
};

/**
 * Send a module message (move, stand up, extra movement, undo, proposal answer) to the active GM.
 * @returns {"sent"|"no-gm"}
 */
export function sendToGM(message) {
  if (game.user?.isActiveGM && localHandler) {
    Promise.resolve(localHandler({ ...message, from: game.user.id })).catch(err => log().error("local message failed", err, { type: message?.type }));
    return "sent";
  }
  const gm = gmApi();
  if (!game.users?.activeGM || !gm) return "no-gm";
  Promise.resolve(gm.request(MODULE_ID, MESSAGE, message)).then(r => {
    if (r?.ok !== false) return;
    log().warn("GM request refused", { type: message?.type, reason: r.reason });
    ui.notifications.warn(`Flight Plan: ${REFUSED[r.reason] ?? `the GM could not do it (${r.reason})`}.`);
  }).catch(err => log().error("GM request failed", err, { type: message?.type }));
  return "sent";
}

/** A player's movement-log entry, relayed to the active GM. Dropped quietly when no GM is online. */
export function sendLog(entry) {
  const gm = gmApi();
  if (!game.users?.activeGM || !gm) return;
  Promise.resolve(gm.request(MODULE_ID, LOG, entry)).catch(() => {});
}
