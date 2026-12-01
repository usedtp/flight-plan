/**
 * Chat cards: building them, and wiring their buttons.
 */
import { log } from "./diag.mjs";
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { reportBar } from "./report.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/**
 * The HTML of a module chat card.
 * @param {object} c  {kind, title, lines[], muted[], buttons[], reactions[]}
 *   A button with gm: true is shown to the GM only; owner: tokenUuid only to the owners of that token.
 */
export function cardContent(c) {
  const reactions = c.reactions?.length
    ? `<div class="fp-reaction">
         <label>Use a reaction for the mover:</label>
         <select data-fp="reaction">${c.reactions.map(r => `<option value="${esc(r.uuid)}">${esc(r.label)}</option>`).join("")}</select>
         <button type="button" data-action="fp-reaction"><i class="fa-solid fa-shield"></i> Use</button>
       </div>`
    : "";
  const buttons = (c.buttons ?? []).map(b =>
    `<button type="button" data-action="${b.action}" ${b.data ? `data-value="${esc(b.data)}"` : ""}${b.gm ? ' data-fp-gm="1"' : ""}${b.owner ? ` data-fp-owner="${esc(b.owner)}"` : ""}><i class="${b.icon}"></i> ${esc(b.label)}</button>`
  ).join("");
  return `
    <div class="flight-plan-card fp-${c.kind}">
      <h3><i class="fa-solid fa-route"></i> ${esc(c.title)}</h3>
      ${(c.lines ?? []).map(l => `<p class="fp-line">${esc(l)}</p>`).join("")}
      ${(c.muted ?? []).map(l => `<p class="fp-line fp-muted">${esc(l)}</p>`).join("")}
      ${reactions}
      <div class="fp-buttons">${buttons}</div>
    </div>`;
}

/** Post a module chat card. Also takes {flags, whisper[]}. */
export async function postCard(c) {
  const content = cardContent(c);
  const msg = await ChatMessage.create({
    content,
    whisper: c.whisper ?? [],
    speaker: { alias: "Flight Plan" },
    flags: { [MODULE_ID]: { kind: c.kind, ...(c.flags ?? {}) } }
  });
  record(`card.${c.kind}`, { message: msg?.id, lines: c.lines, flags: c.flags });
  return msg;
}

/** Remove some of a card's buttons and say what the GM decided. */
export async function markAllowed(message, actions, text) {
  let html = message.content;
  for (const action of new Set(actions)) html = html.replace(new RegExp(`<button type="button" data-action="${action}"[\\s\\S]*?</button>`, "g"), "");
  html = html.replace('<div class="fp-buttons">', `<p class="fp-line"><b>${esc(text)}</b></p><div class="fp-buttons">`);
  await message.update({ content: html });
}

/** Wrap a card button handler: only the GM may press it. */
export const gmOnly = fn => async (...args) => {
  if (!game.user.isGM) return ui.notifications.warn("Flight Plan: only the GM can use this button.");
  return fn(...args);
};

/** Button handlers, registered by main.mjs and features.mjs. Each gets (message, button, cardRoot, event). */
export const handlers = {};

export function registerCardHooks() {
  Hooks.on("renderChatMessageHTML", (message, html) => log().guard("renderCard", () => {
    const data = message.getFlag(MODULE_ID, "kind") ? message.flags[MODULE_ID] : null;
    if (!data) return;
    const root = html.querySelector(".flight-plan-card");
    if (!root) return;
    decorate(message, root, data);
    for (const button of root.querySelectorAll("button[data-action]")) {
      const fn = handlers[button.dataset.action];
      if (!fn) continue;
      button.addEventListener("click", ev => log().guard(`card.${button.dataset.action}`, async () => {
        ev.preventDefault();
        button.disabled = true;
        try { await fn(message, button, root, ev); } finally { button.disabled = false; }
      }));
    }
    // Error / Unclear report buttons under every card.
    root.append(reportBar({
      source: "card",
      messageId: message.id,
      kind: data.kind,
      text: [...root.querySelectorAll(".fp-line")].map(p => p.textContent.trim()),
      flags: data
    }));
  }));
}

/** Hide buttons this user may not use, and offer the GM "Give Heroic Inspiration" on a character's card. */
function decorate(message, root, data) {
  const token = data.tokenUuid ? fromUuidSync(data.tokenUuid) : null;
  const actor = token?.actor;
  for (const b of root.querySelectorAll("button[data-fp-gm]")) if (!game.user.isGM) b.remove();
  for (const b of root.querySelectorAll("button[data-fp-owner]")) {
    if (!fromUuidSync(b.dataset.fpOwner)?.actor?.isOwner) b.remove();
  }
  if (!game.user.isGM || actor?.type !== "character") return;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "fp-give";
  b.innerHTML = '<i class="fa-solid fa-star"></i> Give Heroic Inspiration';
  b.addEventListener("click", ev => log().guard("card.give", async () => {
    ev.preventDefault();
    const { giveInspiration } = await import("./checks.mjs");
    await giveInspiration(message, data.tokenUuid);
  }));
  root.append(b);
}

/** Tell a token's owners (players) something, optionally opening their sheet. */
export function notifyOwners(tokenDoc, text, openSheet = false) {
  game.socket.emit(`module.${MODULE_ID}`, { type: "notify", tokenUuid: tokenDoc.uuid, text, openSheet });
}

