// Runs every test file in tests/ in its own process, all at once, and prints only failures and one total.
// Every file runs even when an earlier one fails. Exit 1 if any failed. Full output: node tests/<file>.mjs
import { readdirSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL(".", import.meta.url));
const files = readdirSync(dir).filter(f => f.endsWith(".mjs") && f !== "all.mjs").sort();
const run = f => new Promise(resolve => {
  const p = spawn(process.execPath, [f], { cwd: dir });
  let out = "";
  p.stdout.on("data", d => { out += d; });
  p.stderr.on("data", d => { out += d; });
  p.on("close", code => resolve({ f, code, out }));
});
const results = await Promise.all(files.map(run));
let passed = 0, failed = 0;
for (const { f, code, out } of results) {
  const ok = (out.match(/^ok\s/gm) ?? []).length;
  const lines = out.split("\n");
  const fails = lines.flatMap((l, i) => (l.startsWith("FAIL") ? [l, lines[i + 1] ?? ""] : []));
  passed += ok;
  failed += Math.max(fails.length / 2, code ? 1 : 0);
  if (code || fails.length) console.log(`\n${f} (exit ${code})\n${fails.length ? fails.join("\n") : out.slice(-2000)}`);
}
console.log(`${files.length} files, ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
