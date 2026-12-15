// Book data check, pure rules (no Foundry objects). Finds effects on an actor
// whose data is known to differ from the book, and says what the corrected
// changes would be. data-check.mjs wires it to documents and the GM card.
import { baseName } from "./teleport-core.mjs";

const MULTIPLY = 1, ADD = 2, OVERRIDE = 5;
const MOVE = "system.attributes.movement.";
const SAVE_MODE = /\.save\.roll\.mode$/;

const named = (e, names) => names.includes(baseName(e.name).toLowerCase());
const ch = e => Array.isArray(e?.changes) ? e.changes : [];
const num = v => Number(v);
// Foundry v14 effect changes use type "add" | "multiply" | "override"; older data uses a numeric mode.
const isAdd = c => c.mode === ADD || c.type === "add";
const asMultiply = c => c.type !== undefined ? { ...c, type: "multiply" } : { ...c, mode: MULTIPLY };
const overrideZero = (changes, key) => changes.some(c => c.type !== undefined)
  ? { key, type: "override", value: 0 } : { key, mode: OVERRIDE, value: 0 };

/** Rows that have a Fix. wrong(effect) says if it needs it; fix(changes) returns the corrected changes. */
export const ROWS = [
  { id: "flustered", label: "Flustered: saves should get a -1, the data gives +1", names: ["flustered"],
    wrong: e => ch(e).some(c => SAVE_MODE.test(c.key) && num(c.value) > 0),
    fix: changes => changes.map(c => SAVE_MODE.test(c.key) && num(c.value) > 0 ? { ...c, value: -num(c.value) } : c) },
  { id: "withering-wordplay", label: "Withering Wordplay: saves should get a -1, the data gives +1", names: ["withering wordplay"],
    wrong: e => ch(e).some(c => SAVE_MODE.test(c.key) && num(c.value) > 0),
    fix: changes => changes.map(c => SAVE_MODE.test(c.key) && num(c.value) > 0 ? { ...c, value: -num(c.value) } : c) },
  { id: "hampered", label: "Hampered: Speed should be multiplied by 0.5, the data adds 0.5", names: ["hampered"],
    wrong: e => ch(e).some(c => c.key === `${MOVE}multiplier` && isAdd(c) && num(c.value) === 0.5),
    fix: changes => changes.map(c => c.key === `${MOVE}multiplier` && isAdd(c) && num(c.value) === 0.5 ? asMultiply(c) : c) },
  { id: "couriers-speed", label: "Courier's Speed: walking Speed should get +5 ft, the data gives +10", names: ["courier's speed", "mark of passage"],
    wrong: e => ch(e).some(c => c.key === `${MOVE}walk` && num(c.value) === 10),
    fix: changes => changes.map(c => c.key === `${MOVE}walk` && num(c.value) === 10 ? { ...c, value: 5 } : c) },
  { id: "gaseous-form", label: "Gaseous Form: Fly 10 should be the only Speed (walk, climb and swim 0)", names: ["gaseous form"],
    wrong: e => ["walk", "climb", "swim"].some(k => !ch(e).some(c => c.key === `${MOVE}${k}` && num(c.value) === 0)),
    fix: changes => {
      const keep = changes.filter(c => !["walk", "climb", "swim"].some(k => c.key === `${MOVE}${k}`));
      return [...keep, ...["walk", "climb", "swim"].map(k => overrideZero(changes, `${MOVE}${k}`))];
    } },
];

/** Note-only names: too wide to fix, the GM decides. */
export const NOTE_NAMES = ["zone of amicability", "arcane eloquence", "arcane undertaker"];

/**
 * Findings for one actor-like { flags, effects }. Answers already given
 * (flags.dataCheck {id: "fixed"|"left"}) are skipped.
 * Returns [{ id, label, effect (name), fix: true|undefined }].
 */
export function scan(actor) {
  const done = actor?.flags?.dataCheck ?? {};
  const out = [];
  for (const row of ROWS) {
    if (done[row.id]) continue;
    const e = (actor?.effects ?? []).find(x => named(x, row.names) && row.wrong(x));
    if (e) out.push({ id: row.id, label: row.label, effect: e.name, fix: true });
  }
  if (!done["zone-note"]) {
    const hit = (actor?.effects ?? []).filter(e => NOTE_NAMES.includes(baseName(e.name).toLowerCase()));
    if (hit.length) out.push({ id: "zone-note", label: `${hit.map(e => e.name).join(", ")}: applies to every check; the book says only the named ones`, effect: hit[0].name });
  }
  return out;
}

/** The corrected changes for a row id, from the effect's current changes. */
export function fixChanges(id, changes) {
  const row = ROWS.find(r => r.id === id);
  return row ? row.fix((changes ?? []).map(c => ({ ...c }))) : changes;
}
