// Flight Plan movement-log review. Paste into the browser console (F12) while signed in as GM.
// Reads the movement log for a date range and summarises it. Errors and reports are in usedtp Logger's viewer.
// Usage: await FlightPlanReview("2026-11-01", "2026-11-30")
globalThis.FlightPlanReview = async function (from = "0000-00-00", to = "9999-99-99") {
  const FP = foundry.applications.apps.FilePicker.implementation;
  const root = "modules/flight-plan/storage/logs";
  const days = (await FP.browse("data", root).catch(() => ({ dirs: [] }))).dirs
    .filter(d => { const day = d.split("/").pop(); return day >= from && day <= to; });
  const entries = [];
  for (const dir of days) {
    for (const f of (await FP.browse("data", dir)).files) {
      const text = await (await fetch(f)).text();
      for (const line of text.split("\n")) if (line.trim()) { try { entries.push(JSON.parse(line)); } catch {} }
    }
  }
  const count = e => entries.filter(x => x.event === e).length;
  const summary = {
    range: [from, to], days: days.length, entries: entries.length,
    plans: count("plan.done"), opportunityAttacks: count("card.oa"), overSpeed: count("plan.overSpeed"),
    rollbacks: count("plan.rollback"), undos: count("back.undone"), proposals: count("proposal.sent"),
    errorsAndReports: "Open usedtp Logger's log viewer (Game Settings > usedtp Logger) and filter by Flight Plan."
  };
  return summary;
};
