// FP-5: scripts/ has no static import cycle. A new cycle fails here (and so in CI) with the files in it.
// A call into a higher layer at event time (execute, planner, panel, checks) uses `await import()` instead.
import assert from "node:assert/strict";
import fs from "node:fs";

const dir = new URL("../scripts/", import.meta.url);
const files = fs.readdirSync(dir).filter(f => f.endsWith(".mjs"));
const edges = new Map(files.map(f => {
  const src = fs.readFileSync(new URL(f, dir), "utf8");
  const from = [...src.matchAll(/^(?:import|export)\s[^;]*?\sfrom\s+"\.\/([^"]+)"/gms), ...src.matchAll(/^import\s+"\.\/([^"]+)"/gm)];
  return [f, [...new Set(from.map(m => m[1]))].filter(d => files.includes(d))];
}));

// Tarjan's strongly connected components; any group of 2+ files (or a file importing itself) is a cycle.
let next = 0;
const index = new Map(), low = new Map(), stack = [], onStack = new Set(), cycles = [];
const visit = v => {
  index.set(v, next); low.set(v, next++); stack.push(v); onStack.add(v);
  for (const w of edges.get(v)) {
    if (!index.has(w)) { visit(w); low.set(v, Math.min(low.get(v), low.get(w))); }
    else if (onStack.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
  }
  if (low.get(v) !== index.get(v)) return;
  const group = [];
  let w;
  do { w = stack.pop(); onStack.delete(w); group.push(w); } while (w !== v);
  if (group.length > 1 || edges.get(v).includes(v)) cycles.push(group.sort());
};
for (const f of files) if (!index.has(f)) visit(f);

const lines = cycles.map(g => g.map(f => `${f} -> ${edges.get(f).filter(d => g.includes(d)).join(", ")}`).join("\n    "));
try {
  assert.equal(cycles.length, 0, `import cycle in scripts/:\n    ${lines.join("\n\n    ")}`);
  console.log(`ok   no import cycles (${files.length} files)\n1 passed, 0 failed`);
} catch (err) {
  console.log(`FAIL no import cycles\n    ${err.message}\n0 passed, 1 failed`);
  process.exitCode = 1;
}
