/**
 * The spell a dnd5e "cast" activity casts (a Wand of Web casts Web), read without waiting. dnd5e 6.1.2 makes its own
 * copy on the actor only at the first use (CastActivity#use, cachedFor flag); before that the spell is only in its
 * compendium, where fromUuidSync may give an index entry with no system data. Then the spell is loaded once and the
 * bar is told to draw again. Leaf: imports nothing from the module.
 */
const loaded = new Map();
const pending = new Set();
let onLoaded = () => {};

/** What to run when a spell has loaded (the bar's redraw). */
export function setOnCastLoaded(fn) { onLoaded = typeof fn === "function" ? fn : () => {}; }

/** A spell with the data the bar reads: its target and activities, not an index entry. */
const full = doc => (doc?.system?.target && doc.system.activities ? doc : null);

/** The spell, or null until it has loaded. */
export function castSpell(activity) {
  let cached = null;
  try { cached = full(activity?.cachedSpell); } catch { /* no actor yet */ }
  if (cached) return cached;
  const uuid = activity?.spell?.uuid;
  if (!uuid) return null;
  if (loaded.has(uuid)) return loaded.get(uuid);
  let doc = null;
  try { doc = typeof fromUuidSync === "function" ? full(fromUuidSync(uuid, { strict: false })) : null; } catch { doc = null; }
  if (doc) { loaded.set(uuid, doc); return doc; }
  if (!pending.has(uuid) && typeof fromUuid === "function") {
    pending.add(uuid);
    Promise.resolve().then(() => fromUuid(uuid)).then(d => { if (full(d)) { loaded.set(uuid, d); onLoaded(); } })
      .catch(() => null).finally(() => pending.delete(uuid));
  }
  return null;
}

/** For tests: forget what was loaded. */
export function clearCastSpells() { loaded.clear(); pending.clear(); }
