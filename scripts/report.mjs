/**
 * Error and Unclear reports: buttons, the report form, storage on the GM side, and the reports window.
 */
import { MODULE_ID, log, plain, sendToGM } from "./log.mjs";

const COMMENT_MAX = 500;
const KEEP_REPORTS = 500;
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
      openReport(category, ctx).catch(err => console.error(`${MODULE_ID} | report failed`, err));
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
    <p class="hint">Saved in this world's movement log. Don't include real names or personal details.</p>`;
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
  const report = {
    id: foundry.utils.randomID(),
    t: new Date().toISOString(),
    category,
    user: game.user.name,
    userId: game.user.id,
    isGM: game.user.isGM,
    source: ctx.source,
    messageId: ctx.messageId ?? null,
    kind: ctx.kind ?? null,
    text: lines,
    rows: result.rows,
    comment: result.comment,
    data: plain(ctx.flags ?? ctx.data ?? {}),
    versions: { module: game.modules.get(MODULE_ID)?.version, core: game.version, system: `${game.system.id} ${game.system.version}` },
    status: "new"
  };
  if (game.user.isActiveGM) { await storeReport(report); ui.notifications.info("Report saved."); }
  else {
    const outcome = sendToGM({ type: "report", report });
    ui.notifications.info(outcome === "sent" ? "Report sent to the GM." : "No GM is online. Your report will be sent when a GM connects.");
  }
}

/** GM side: keep the report in a world setting and in the log. */
export async function storeReport(report) {
  if (!game.user.isActiveGM) return;
  const list = foundry.utils.deepClone(game.settings.get(MODULE_ID, "reports") ?? []);
  if (list.some(r => r.id === report.id)) return;
  list.push(report);
  await game.settings.set(MODULE_ID, "reports", list.slice(-KEEP_REPORTS));
  log("report", report, "warn");
  if (report.userId !== game.user.id) {
    ui.notifications.info(`Flight Plan: ${report.user} reported ${report.category === "error" ? "an error" : "something unclear"}. Open Settings > Flight Plan reports.`);
  }
}

/** GM window listing reports. */
export class ReportsApp extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "flight-plan-reports",
    window: { title: "Flight Plan reports", resizable: true },
    position: { width: 640, height: 560 }
  };

  filter = "all";
  showFixed = false;

  async _renderHTML() {
    const all = game.settings.get(MODULE_ID, "reports") ?? [];
    const list = all
      .filter(r => this.filter === "all" || r.category === this.filter)
      .filter(r => this.showFixed || r.status === "new")
      .reverse();
    const el = document.createElement("div");
    el.className = "fp-reports";
    el.innerHTML = `
      <div class="fp-reports-bar">
        <select data-fp="filter">
          ${["all", "error", "unclear"].map(f => `<option value="${f}" ${f === this.filter ? "selected" : ""}>${f === "all" ? "All" : f === "error" ? "Error" : "Unclear"}</option>`).join("")}
        </select>
        <label><input type="checkbox" data-fp="fixed" ${this.showFixed ? "checked" : ""}> Show fixed</label>
        <button type="button" data-fp="refresh"><i class="fa-solid fa-rotate"></i> Refresh</button>
      </div>
      ${list.length ? list.map(r => `
        <section class="fp-report-item">
          <header><b>${r.category === "error" ? "Error" : "Unclear"}</b> · ${esc(r.user)} · ${esc(new Date(r.t).toLocaleString())} · ${esc(r.status)}</header>
          ${r.rows?.length ? `<ul>${r.rows.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
          ${r.comment ? `<p>${esc(r.comment)}</p>` : ""}
          <footer>
            ${r.messageId && game.messages.get(r.messageId) ? `<button type="button" data-fp="goto" data-id="${r.messageId}">Show card</button>` : ""}
            ${r.status === "new" ? `<button type="button" data-fp="fix" data-id="${r.id}">Mark fixed</button>` : ""}
          </footer>
        </section>`).join("") : "<p>No reports.</p>"}`;
    return el;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
    result.querySelector("[data-fp=filter]")?.addEventListener("change", ev => { this.filter = ev.target.value; this.render(); });
    result.querySelector("[data-fp=fixed]")?.addEventListener("change", ev => { this.showFixed = ev.target.checked; this.render(); });
    result.querySelector("[data-fp=refresh]")?.addEventListener("click", () => this.render());
    for (const b of result.querySelectorAll("[data-fp=goto]")) {
      b.addEventListener("click", () => {
        ui.sidebar?.changeTab?.("chat", "primary");
        document.querySelector(`[data-message-id="${b.dataset.id}"]`)?.scrollIntoView({ block: "center" });
      });
    }
    for (const b of result.querySelectorAll("[data-fp=fix]")) {
      b.addEventListener("click", async () => {
        const version = game.modules.get(MODULE_ID)?.version;
        const list = foundry.utils.deepClone(game.settings.get(MODULE_ID, "reports") ?? []);
        const r = list.find(x => x.id === b.dataset.id);
        if (r) r.status = `fixed in ${version}`;
        await game.settings.set(MODULE_ID, "reports", list);
        this.render();
      });
    }
  }
}
