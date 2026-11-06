/**
 * Chat cards: building them, and wiring their buttons.
 */
import { log } from "./diag.mjs";
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { reportBar } from "./report.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/**
 * Post a module chat card.
 * @param {object} c  {kind, title, lines[], buttons[], reactions[], flags, whisper[]}
 */
export async function postCard(c) {
  const reactions = c.reactions?.length
    ? `<div class="fp-reaction">
         <label>Use a reaction for the mover:</label>
         <select data-fp="reaction">${c.reactions.map(r => `<option value="${esc(r.uuid)}">${esc(r.label)}</option>`).join("")}</select>
         <button type="button" data-action="fp-reaction"><i class="fa-solid fa-shield"></i> Use</button>
       </div>`
    : "";
  const buttons = (c.buttons ?? []).map(b =>
    `<button type="button" data-action="${b.action}" ${b.data ? `data-value="${esc(b.data)}"` : ""}><i class="${b.icon}"></i> ${esc(b.label)}</button>`
  ).join("");
  const content = `
    <div class="flight-plan-card fp-${c.kind}">
      <h3><i class="fa-solid fa-route"></i> ${esc(c.title)}</h3>
      ${(c.lines ?? []).map(l => `<p class="fp-line">${esc(l)}</p>`).join("")}
      ${reactions}
      <div class="fp-buttons">${buttons}</div>
    </div>`;
  const msg = await ChatMessage.create({
    content,
    whisper: c.whisper ?? [],
    speaker: { alias: "Flight Plan" },
    flags: { [MODULE_ID]: { kind: c.kind, ...(c.flags ?? {}) } }
  });
  record(`card.${c.kind}`, { message: msg?.id, lines: c.lines, flags: c.flags });
  return msg;
}

/** Button handlers, registered by main.mjs. Each gets (message, button, cardRoot). */
export const handlers = {};

export function registerCardHooks() {
  Hooks.on("renderChatMessageHTML", (message, html) => log().guard("renderCard", () => {
    const data = message.getFlag(MODULE_ID, "kind") ? message.flags[MODULE_ID] : null;
    if (!data) return;
    const root = html.querySelector(".flight-plan-card");
    if (!root) return;
    for (const button of root.querySelectorAll("button[data-action]")) {
      const fn = handlers[button.dataset.action];
      if (!fn) continue;
      button.addEventListener("click", ev => log().guard(`card.${button.dataset.action}`, async () => {
        ev.preventDefault();
        button.disabled = true;
        try { await fn(message, button, root); } finally { button.disabled = false; }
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

/** Tell a token's owners (players) something, optionally opening their sheet. */
export function notifyOwners(tokenDoc, text, openSheet = false) {
  game.socket.emit(`module.${MODULE_ID}`, { type: "notify", tokenUuid: tokenDoc.uuid, text, openSheet });
}

