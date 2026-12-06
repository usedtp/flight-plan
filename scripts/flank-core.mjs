/**
 * Flanking, a house rule (05b 18.8; the 2014 DMG optional rule, not in the 2024 books). Pure: squares in, yes or no out.
 * A square or creature is {x, y} in squares, with width and height for larger creatures.
 */

const box = c => ({ x0: c.x, y0: c.y, x1: c.x + (c.width ?? 1), y1: c.y + (c.height ?? 1) });
const beside = (a, b) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1 && !(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1);
const EPS = 1e-9;

/** Does the line a to b cross both edges lo and hi on one axis, each within the other axis' span? */
function through(a, b, axis, lo, hi, from, to) {
  const other = axis === "x" ? "y" : "x";
  return [lo, hi].every(edge => {
    const d = b[axis] - a[axis];
    if (Math.abs(d) < EPS) return false;
    const k = (edge - a[axis]) / d;
    const at = a[other] + k * (b[other] - a[other]);
    return k >= 0 && k <= 1 && at >= from - EPS && at <= to + EPS;
  });
}

/** You (on this square) and the ally are both beside the foe, on opposite sides or opposite corners of its space. */
export function flanks(you, ally, foe) {
  const a = box(you), b = box(ally), f = box(foe);
  if (!beside(a, f) || !beside(b, f)) return false;
  const mid = r => ({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 });
  return through(mid(a), mid(b), "x", f.x0, f.x1, f.y0, f.y1) || through(mid(a), mid(b), "y", f.y0, f.y1, f.x0, f.x1);
}

/** Do any of these allies (each able to act) flank any of these foes with you? */
export const flanksAny = (you, allies = [], foes = []) => foes.some(f => allies.some(a => flanks(you, a, f)));
