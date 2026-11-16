/**
 * The movement log: data Flight Plan records on purpose (every plan, cost, pause, decision, rollback).
 * Batched and written by the active GM's browser to the module's persistent storage folder:
 *   Data/modules/flight-plan/storage/logs/YYYY-MM-DD/HHMMSS-n.json
 * Each batch is its own file, so nothing is overwritten. A file is one JSON object:
 * the batch header (time, versions) plus an `entries` array.
 * Foundry only accepts listed file types for upload, so the file must be .json, not .jsonl.
 * Players' entries are relayed to the GM.
 * Diagnostics (errors, warnings, reports) do not go here: they go to usedtp Logger via diag.mjs.
 */
import { log } from "./diag.mjs";

export const MODULE_ID = "flight-plan";
export const CHANNEL = `module.${MODULE_ID}`;
const FLUSH_MS = 60_000;
const FLUSH_SIZE = 200;

let buffer = [];
let batch = 0;
let timer = null;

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
  if (value instanceof Error) return { error: value.message };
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
 * Record a movement event.
 * @param {string} event   short name, e.g. "plan.submit"
 * @param {object} data
 * @param {"info"|"warn"} level
 */
export function record(event, data = {}, level = "info") {
  const entry = {
    t: new Date().toISOString(),
    level,
    event,
    user: game.user?.name,
    userId: game.user?.id,
    scene: canvas?.scene?.id,
    data: plain(data)
  };
  if (game.user?.isActiveGM) push(entry);
  else if (game.users?.activeGM && game.socket) game.socket.emit(CHANNEL, { type: "log", entry, from: game.user.id });
}

function push(entry) {
  buffer.push(entry);
  if (buffer.length >= FLUSH_SIZE) flush();
  else if (!timer) timer = setTimeout(flush, FLUSH_MS);
}

const STORAGE = `modules/${MODULE_ID}/storage`;
const madeDirs = new Set();

/**
 * Make sure a folder exists, creating each missing level. Foundry's upload does not create folders,
 * so a new day's log folder must be made before the first file goes in.
 */
export async function ensureDir(path) {
  if (madeDirs.has(path)) return;
  const FP = foundry.applications.apps.FilePicker.implementation;
  const parts = path.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const p = parts.slice(0, i).join("/");
    if (madeDirs.has(p)) continue;
    let exists = false;
    try { await FP.browse("data", p); exists = true; } catch { exists = false; }
    if (!exists) { try { await FP.createDirectory("data", p, {}); } catch { /* made by another client */ } }
    madeDirs.add(p);
  }
}

/** File name for a batch: UTC time HHMMSS, batch number, .json (an extension Foundry accepts for upload). */
export function batchFileName(now, n) {
  return `${now.toISOString().slice(11, 19).replaceAll(":", "")}-${n}.json`;
}

/** File content for a batch: one JSON object with the header fields and the entries. */
export function batchText(now, versionInfo, entries) {
  return JSON.stringify({ t: now.toISOString(), event: "batch", data: versionInfo, entries }) + "\n";
}

/** Write the buffered entries to a new file. GM only. */
export async function flush() {
  clearTimeout(timer); timer = null;
  if (!buffer.length || !game.user?.isActiveGM) return;
  const entries = buffer; buffer = [];
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const name = batchFileName(now, ++batch);
  const text = batchText(now, versions(), entries);
  try {
    const FP = foundry.applications.apps.FilePicker.implementation;
    await ensureDir(`${STORAGE}/logs/${day}`);
    const file = new File([text], name, { type: "application/json" });
    const res = await FP.uploadPersistent(MODULE_ID, `logs/${day}`, file, {}, { notify: false });
    // Foundry returns false (and shows its own error) instead of throwing when the server refuses an upload.
    if (res === false || !res?.path) throw new Error("upload refused by the server");
  } catch (err) {
    log().error("movement log write failed", err, { day, entries: entries.length });
    buffer = entries.concat(buffer); // keep them for the next try
  }
}

/** GM side: store a movement-log entry relayed from a player's browser. */
export function receiveLog(entry) {
  if (game.user?.isActiveGM && entry) push({ ...entry, relayed: true });
}

/** Handler for module messages when this browser is the active GM (sockets don't echo to the sender). */
let localHandler = null;
export function setLocalHandler(fn) { localHandler = fn; }

/**
 * Send a module message (move, stand up, extra movement, undo, proposal answer) to the active GM.
 * @returns {"sent"|"no-gm"}
 */
export function sendToGM(message) {
  if (game.user?.isActiveGM && localHandler) {
    Promise.resolve(localHandler({ ...message, from: game.user.id })).catch(err => log().error("local message failed", err, { type: message?.type }));
    return "sent";
  }
  if (game.users?.activeGM && game.socket) {
    game.socket.emit(CHANNEL, { ...message, from: game.user.id });
    return "sent";
  }
  return "no-gm";
}
