/**
 * Monster leaps after a move (2024 Monster Manual): Leap uses the Bonus Action, Deadly Leap the Action.
 * Deadly Leap: each creature in the landing space makes the stat block's Dexterity save (dnd5e rolls it from the
 * creature's own activity). Flight Plan posts the GM a card with a 5 ft push for each creature that succeeds.
 * Creatures that fail are Prone and stay in the space: the Monster Manual doesn't move them.
 */
import { MODULE_ID, record } from "./movement-log.mjs";
import { handlers, postCard } from "./cards.mjs";
import { occupantsAt } from "./spaces.mjs";
import { label, origin, updateLedger } from "./tokens.mjs";
import { sizeRank } from "./leap-core.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const gmIds = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const sizeOf = t => t.actor?.system?.traits?.size ?? "med";

/** After a leg runs: mark the leaps it used, and post the Deadly Leap card. reached: the last step walked. */
export async function afterLeaps(tokenDoc, jumps, reached, steps) {
  if (jumps.some(j => j.leap && j.to <= reached)) {
    await updateLedger(tokenDoc, { set: { leapUsed: true }, note: "Leap used (Bonus Action)" });
  }
  const d = jumps.find(j => j.deadly && j.to <= reached);
  if (!d) return null;
  await updateLedger(tokenDoc, { set: { deadlyUsed: true }, note: "Deadly Leap used (Action)" });
  const victims = occupantsAt(tokenDoc, origin(tokenDoc)).filter(t => sizeRank(sizeOf(t)) <= sizeRank(d.deadly.maxSize));
  record("leap.deadly", { token: tokenDoc.uuid, victims: victims.map(v => v.uuid) });
  if (!victims.length) return null;
  const from = steps[d.from];
  const half = canvas.grid.size / 2;
  return postCard({
    kind: "deadlyLeap", whisper: gmIds(), title: "Deadly Leap",
    lines: [
      `${label(tokenDoc)} landed on ${victims.map(label).join(", ")}.`,
      "Use Deadly Leap from its sheet: each of them makes the Dexterity save.",
      "Push each one that succeeds 5 ft straight away. One that fails is Prone and stays in the space."
    ],
    flags: { tokenUuid: tokenDoc.uuid, takeoff: { x: from.x + (tokenDoc._source?.width ?? 1) * half, y: from.y + (tokenDoc._source?.height ?? 1) * half } },
    buttons: victims.map(v => ({ action: "fp-deadly-push", label: `Push ${label(v)} 5 ft`, icon: "fa-solid fa-arrow-right-from-bracket", data: v.uuid, gm: true }))
  });
}

/** GM button: push one creature 5 ft straight away from the leaper (from the take-off square when they share a centre). */
export async function pushVictim(message, button) {
  const flags = message.flags?.[MODULE_ID] ?? {};
  const leaper = await fromUuid(flags.tokenUuid);
  const victim = await fromUuid(button.dataset.value);
  if (!leaper || !victim) return null;
  const { forcedMove, footprint } = await import("./forced.mjs");
  const a = footprint(leaper), b = footprint(victim);
  const same = Math.abs((a.x + a.w / 2) - (b.x + b.w / 2)) < 1e-6 && Math.abs((a.y + a.h / 2) - (b.y + b.h / 2)) < 1e-6;
  const result = await forcedMove(victim, { from: same && flags.takeoff ? flags.takeoff : leaper, feet: 5, direction: "away" });
  const value = String(button.dataset.value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let html = message.content.replace(new RegExp(`<button type="button" data-action="fp-deadly-push" data-value="${value}"[\\s\\S]*?</button>`), "");
  const moved = result?.pending ? "is being pushed" : `pushed ${result?.moved ?? 0} ft`;
  html = html.replace('<div class="fp-buttons">', `<p class="fp-line"><b>${esc(label(victim))} ${moved}.</b></p><div class="fp-buttons">`);
  await message.update({ content: html });
  record("leap.push", { token: leaper.uuid, victim: victim.uuid, moved: result?.moved ?? 0 });
  return result;
}

export function registerLeapButtons(gmOnly) {
  handlers["fp-deadly-push"] = gmOnly((m, button) => pushVictim(m, button));
}
