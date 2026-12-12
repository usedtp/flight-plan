/**
 * Monster leaps (2024 Monster Manual). No Foundry globals, so it can be tested in Node.
 *   Leap (Bonus Action): "jumps up to X feet by spending Y feet of movement" (Bulette 30/10, Thri-kreen 15/5).
 *   Standing Leap: "Long Jump is up to X feet and its High Jump is up to Y feet with or without a running start".
 *   Running Leap: "With a 10-foot running start, ... can Long Jump up to 25 feet".
 *   Deadly Leap (Bulette, Action): "spends 5 feet of movement to jump to a space within 15 feet that contains
 *     one or more Large or smaller creatures".
 * The numbers are read from the item's own text; when it has none, the Monster Manual's are used.
 */

const norm = s => String(s ?? "").replace(/’/g, "'").replace(/\s*\(.*\)\s*$/, "").trim().toLowerCase();
const plain = html => String(html ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
const num = (text, re) => { const m = text.match(re); return m ? m.slice(1).map(Number) : null; };

/**
 * dnd5e's own monster text puts numbers in enrichers: "[[lookup @range.value activity=ID]]" (2024 Leap) and
 * "&reference[long jump]" (2014 Standing Leap). Resolve them to plain words before the patterns read the text.
 * lookup(path, activityId) gives the value from the item or the named activity; a label in {braces} wins.
 */
export function resolveText(html, lookup = () => null) {
  return String(html ?? "")
    .replace(/\[\[lookup\s+@([\w.]+)([^\]]*)\]\](?:\{([^}]*)\})?/gi, (m, path, opts, label) => {
      if (label !== undefined) return label;
      const id = opts.match(/activity=(\S+)/)?.[1] ?? null;
      const v = lookup(path, id);
      return v === null || v === undefined ? "" : String(v);
    })
    .replace(/&(?:amp;)?reference\[([^\]]+)\]/gi, (m, ref) => ref.replace(/\s+\w+=\S+/g, ""));
}

/** Monster Manual numbers by creature, for an item with no text. */
const LEAP_BY_CREATURE = { barlgura: [40, 10], "thri-kreen marauder": [15, 5] };
const STANDING_BY_CREATURE = { frog: [10, 5] };
const SIZES = ["tiny", "sm", "med", "lg", "huge", "grg"];
const SIZE_WORDS = { tiny: "tiny", small: "sm", medium: "med", large: "lg", huge: "huge", gargantuan: "grg" };
const SIZE_LABEL = { tiny: "Tiny", sm: "Small", med: "Medium", lg: "Large", huge: "Huge", grg: "Gargantuan" };

/** dnd5e size key ("med") to a number for comparing. Unknown counts as Medium. */
export const sizeRank = size => { const i = SIZES.indexOf(size); return i < 0 ? 2 : i; };

/**
 * The leap traits of a creature.
 * @param {{name:string, text?:string}[]} items  item names and their description text (HTML is fine)
 * @param {string} [creature]  the creature's name, for the Monster Manual fallback
 * @returns {{leap:{feet:number,cost:number}|null, standing:{long:number,high:number}|null,
 *   running:{runUp:number,long:number}|null, deadly:{cost:number,range:number,maxSize:string}|null}}
 */
export function leapTraits(items, creature = "") {
  const out = { leap: null, standing: null, running: null, deadly: null };
  const who = norm(creature);
  for (const item of items ?? []) {
    const name = norm(item?.name);
    const text = plain(item?.text);
    if (name === "leap") {
      const [feet, cost] = num(text, /jumps? up to (\d+) (?:feet|ft)[^.]*?spending (\d+) (?:feet|ft)/i) ?? LEAP_BY_CREATURE[who] ?? [30, 10];
      out.leap = { feet, cost };
    } else if (name === "standing leap") {
      const [long, high] = num(text, /Long Jump is up to (\d+) (?:feet|ft)[^.]*?High Jump is up to (\d+) (?:feet|ft)/i) ?? STANDING_BY_CREATURE[who] ?? [20, 10];
      out.standing = { long, high };
    } else if (name === "running leap") {
      const [runUp, long] = num(text, /(\d+)-(?:foot|ft\.?) running start[^.]*?Long Jump up to (\d+) (?:feet|ft)/i) ?? [10, 25];
      out.running = { runUp, long };
    } else if (name === "deadly leap") {
      const [cost, range] = num(text, /spends? (\d+) (?:feet|ft)[^.]*?within (\d+) (?:feet|ft)/i) ?? [5, 15];
      const size = text.match(/\b(Tiny|Small|Medium|Large|Huge|Gargantuan) or smaller\b/i)?.[1];
      out.deadly = { cost, range, maxSize: SIZE_WORDS[size?.toLowerCase()] ?? "lg" };
    }
  }
  return out;
}

/**
 * A jump limit with Standing Leap and Running Leap applied. The trait raises the limit, never lowers it.
 * Standing Leap: the trait's Long and High Jump, running or not.
 * Running Leap: the trait's Long Jump after its running start; a standing jump stays as it was.
 */
export function leapLimit(feet, { kind, ran = 0, traits = {} } = {}) {
  let out = feet;
  if (traits.standing) out = Math.max(out, kind === "high" ? traits.standing.high : traits.standing.long);
  if (traits.running && kind === "long" && ran >= traits.running.runUp - 1e-6) out = Math.max(out, traits.running.long);
  return out;
}

/** Leap (Bonus Action) is used only when a normal jump can't reach and the leap can. */
export const useLeap = (leap, { length, limit }) => !!leap && length > limit + 1e-6 && length <= leap.feet + 1e-6;

/**
 * Why a Deadly Leap can't land there, or null.
 * occupants: the sizes ("med") of the creatures in the landing space; null skips that check (not known yet).
 */
export function deadlyWhy(deadly, { length, occupants = null, used = false }) {
  if (!deadly) return "No Deadly Leap";
  if (used) return "Deadly Leap: already used this turn";
  if (length > deadly.range + 1e-6) return `Deadly Leap ${Math.round(length * 10) / 10} ft: limit ${deadly.range} ft`;
  if (occupants === null) return null;
  const fits = occupants.filter(s => sizeRank(s) <= sizeRank(deadly.maxSize));
  if (!fits.length) return `Deadly Leap lands on a creature (${SIZE_LABEL[deadly.maxSize] ?? "Large"} or smaller)`;
  return null;
}
