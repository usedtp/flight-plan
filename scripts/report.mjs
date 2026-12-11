/**
 * Error and Unclear buttons under Flight Plan cards and on the bar.
 * The form lets the reporter tick the lines in question; the report is sent through usedtp Logger.
 */
import { log } from "./diag.mjs";
import { plain } from "./movement-log.mjs";

const COMMENT_MAX = 500;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/** The two buttons. ctx: {source, messageId?, kind?, text[], flags?} */
export function reportBar(ctx) {
  const bar = document.createElement("div");
  bar.className = "fp-report";
  const label = document.createElement("span");
  label.textContent = "Wrong or unclear?";
  bar.append(label);
  for (const category of ["error", "unclear"]) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `fp-report-${category}`;
    b.textContent = category === "error" ? "Error" : "Unclear";
    b.title = category === "error"
      ? "Report something wrong: cost, path, pause, or numbers."
      : "Report something hard to understand.";
    b.addEventListener("click", ev => {
      ev.preventDefault(); ev.stopPropagation();
      log().guard(`report ${category}`, () => openReport(category, ctx));
    });
    bar.append(b);
  }
  return bar;
}

export async function openReport(category, ctx) {
  const lines = ctx.text ?? [];
  const rows = lines.map((l, i) => `<label class="fp-report-row"><input type="checkbox" name="row${i}"> ${esc(l)}</label>`).join("");
  const content = `
    <p>${category === "error" ? "Tell the GM what is wrong." : "Tell the GM what is hard to understand."}</p>
    ${lines.length ? `<fieldset><legend>Which lines? (optional)</legend>${rows}</fieldset>` : ""}
    <label>Comment (optional, up to ${COMMENT_MAX} characters)</label>
    <textarea name="comment" rows="4" maxlength="${COMMENT_MAX}"></textarea>
    <p class="hint">Saved in this world's log. Don't include real names or personal details.</p>`;
  const result = await foundry.applications.api.DialogV2.prompt({
    window: { title: category === "error" ? "Flight Plan: report an error" : "Flight Plan: report something unclear" },
    content,
    ok: {
      label: "Send report",
      callback: (event, button) => {
        const f = button.form;
        return { rows: lines.filter((l, i) => f.elements[`row${i}`]?.checked), comment: String(f.elements.comment?.value ?? "").slice(0, COMMENT_MAX) };
      }
    },
    rejectClose: false
  });
  if (!result) return;
  const context = {
    source: ctx.source,
    kind: ctx.kind ?? null,
    text: lines,
    rows: result.rows,
    data: plain(ctx.flags ?? ctx.data ?? {})
  };
  if (ctx.messageId) context.messageId = ctx.messageId;
  const outcome = await log().report(category, { comment: result.comment, context });
  if (outcome === "not-saved") return void ui.notifications.warn("Install usedtp Logger to send reports.");
  if (outcome === "rejected") return void ui.notifications.warn("The GM's usedtp Logger did not accept the report. It was not saved.");
  ui.notifications.info(outcome === "queued"
    ? "No GM is online. Your report will be sent when a GM connects."
    : outcome === "sent" ? "Report sent to the GM." : "Report saved.");
}
