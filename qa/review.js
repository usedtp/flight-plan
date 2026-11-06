// Flight Plan review script. Paste into the browser console (F12) while signed in as GM.
// Reads the movement log for a date range, plus the reports, and groups problems by cause.
// Usage: await FlightPlanReview("2026-11-01", "2026-11-30")
globalThis.FlightPlanReview = async function (from = "0000-00-00", to = "9999-99-99") {
  const FP = foundry.applications.apps.FilePicker.implementation;
  const root = "modules/flight-plan/storage/logs";
  const days = (await FP.browse("data", root).catch(() => ({ dirs: [] }))).dirs
    .filter(d => { const day = d.split("/").pop(); return day >= from && day <= to; });
  const entries = [];
  for (const dir of days) {
    const files = (await FP.browse("data", dir)).files;
    for (const f of files) {
      const text = await (await fetch(f)).text();
      for (const line of text.split("\n")) if (line.trim()) { try { entries.push(JSON.parse(line)); } catch {} }
    }
  }
  const errors = entries.filter(e => e.level === "error");
  const warns = entries.filter(e => e.level === "warn" && e.event !== "report");
  const group = list => Object.entries(list.reduce((acc, e) => {
    const key = `${e.event}: ${e.data?.message ?? ""}`.slice(0, 160);
    (acc[key] ??= []).push(e); return acc;
  }, {})).sort((a, b) => b[1].length - a[1].length).map(([k, v]) => ({ cause: k, count: v.length, first: v[0].t, last: v.at(-1).t }));
  const reports = (game.settings.get("flight-plan", "reports") ?? []).filter(r => r.t.slice(0, 10) >= from && r.t.slice(0, 10) <= to);
  const summary = {
    range: [from, to], days: days.length, entries: entries.length,
    plans: entries.filter(e => e.event === "plan.done").length,
    opportunityAttacks: entries.filter(e => e.event === "card.oa").length,
    overSpeed: entries.filter(e => e.event === "plan.overSpeed").length,
    rollbacks: entries.filter(e => e.event === "plan.rollback").length,
    errors: group(errors), warnings: group(warns),
    reports: reports.map(r => ({ category: r.category, status: r.status, user: r.user, comment: r.comment, rows: r.rows, kind: r.kind, t: r.t }))
  };
  console.log("flight-plan | review", summary);
  return summary;
};
