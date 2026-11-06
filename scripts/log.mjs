/**
 * Logging and error capture.
 * - Debug console output (client setting).
 * - Movement log: entries are batched and written by the active GM's browser to the module's
 *   persistent storage folder: Data/modules/flight-plan/storage/logs/YYYY-MM-DD/HHMMSS-n.jsonl
 *   Each batch is its own file, so nothing is overwritten.
 * - Players' entries are sent to the GM over the module socket; if no GM is online they wait
 *   in the player's browser and are sent when a GM connects.
 */
export const MODULE_ID = "flight-plan";
export const CHANNEL = `module.${MODULE_ID}`;
const QUEUE_KEY = `${MODULE_ID}.queue`;
const FLUSH_MS = 60_000;
const FLUSH_SIZE = 200;

let buffer = [];
let batch = 0;
let timer = null;

function debugOn() {
  try { return game.settings.get(MODULE_ID, "debug"); } catch { return false; }
}

function versions() {
  return {
    module: game.modules?.get(MODULE_ID)?.version,
    core: game.version,
    system: `${game.system?.id} ${game.system?.version}`
  };
}

/** Make anything safe to JSON-encode (drops documents, cycles, functions). */
export function plain(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (depth > 6) return "[deep]";
  if (["string", "number", "boolean"].includes(typeof value)) return value;
  if (value instanceof Error) return { error: value.message, stack: value.stack };
  if (Array.isArray(value)) return value.slice(0, 500).map(v => plain(v, depth + 1));
  if (typeof value === "object") {
    if (value.documentName && value.uuid) return { uuid: value.uuid, name: value.name };
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (typeof v === "function") continue;
      out[k] = plain(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

/**
 * Record an event.
 * @param {string} event   short name, e.g. "plan.submit"
 * @param {object} data
 * @param {"info"|"warn"|"error"} level
 */
export function log(event, data = {}, level = "info") {
  const entry = {
    t: new Date().toISOString(),
    level,
    event,
    user: game.user?.name,
    userId: game.user?.id,
    scene: canvas?.scene?.id,
    data: plain(data)
  };
  if (debugOn() || level !== "info") {
    const fn = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
    fn(`${MODULE_ID} | ${event}`, data);
  }
  if (game.user?.isActiveGM) push(entry);
  else if (level !== "info" || debugOn()) sendToGM({ type: "log", entry });
}

function push(entry) {
  buffer.push(entry);
  if (buffer.length >= FLUSH_SIZE) flush();
  else if (!timer) timer = setTimeout(flush, FLUSH_MS);
}

/** Write the buffered entries to a new file. GM only. */
export async function flush() {
  clearTimeout(timer); timer = null;
  if (!buffer.length || !game.user?.isActiveGM) return;
  const entries = buffer; buffer = [];
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const name = `${now.toISOString().slice(11, 19).replaceAll(":", "")}-${++batch}.jsonl`;
  const header = JSON.stringify({ t: now.toISOString(), event: "batch", data: versions() });
  const text = [header, ...entries.map(e => JSON.stringify(e))].join("\n") + "\n";
  try {
    const FP = foundry.applications.apps.FilePicker.implementation;
    const file = new File([text], name, { type: "application/x-ndjson" });
    await FP.uploadPersistent(MODULE_ID, `logs/${day}`, file, {}, { notify: false });
  } catch (err) {
    console.error(`${MODULE_ID} | could not write log batch`, err);
    buffer = entries.concat(buffer); // keep them for the next try
  }
}

/** Send a message to the active GM, or queue it in this browser if none is online. */
export function sendToGM(message) {
  if (game.users?.activeGM && game.socket) {
    game.socket.emit(CHANNEL, { ...message, from: game.user.id });
    return "sent";
  }
  try {
    const q = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]");
    q.push({ ...message, from: game.user?.id });
    localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-500)));
  } catch { /* storage unavailable: drop */ }
  return "queued";
}

/** Send anything queued while no GM was online. */
export function resendQueued() {
  if (!game.users?.activeGM) return 0;
  let q = [];
  try { q = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]"); localStorage.removeItem(QUEUE_KEY); } catch { return 0; }
  for (const m of q) game.socket.emit(CHANNEL, m);
  return q.length;
}

/** GM side: store a log entry that came from a player's browser. */
export function receiveLog(entry) {
  if (game.user?.isActiveGM && entry) push({ ...entry, relayed: true });
}

/**
 * Wrap a handler so any error is logged with context and never breaks Foundry.
 * @param {string} where   name of the step, e.g. "hook.preMoveToken"
 * @param {Function} fn
 * @param {*} [fallback]  value to return if it fails
 */
export function safe(where, fn, fallback) {
  return function (...args) {
    try {
      const result = fn.apply(this, args);
      if (result instanceof Promise) return result.catch(err => fail(where, err, args));
      return result;
    } catch (err) {
      fail(where, err, args);
      return fallback;
    }
  };
}

export function fail(where, err, context) {
  log(`error.${where}`, { message: err?.message, stack: err?.stack, context: plain(context, 4) }, "error");
  if (game.user?.isGM) ui.notifications?.error(`Flight Plan: ${where} failed. Details are in the movement log.`);
}

/** Catch errors thrown from this module's files that escaped every handler. */
export function captureGlobalErrors() {
  const mine = e => String(e?.stack ?? e?.filename ?? "").includes(`modules/${MODULE_ID}/`);
  window.addEventListener("error", ev => { if (mine(ev.error ?? ev)) fail("uncaught", ev.error ?? ev.message); });
  window.addEventListener("unhandledrejection", ev => { if (mine(ev.reason)) fail("unhandled", ev.reason); });
  window.addEventListener("beforeunload", () => { if (game.user?.isActiveGM) flush(); });
}
