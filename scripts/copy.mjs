/*
 * Which loaded copy of Flight Plan acts. Normally only the installed copy is loaded. A usedtp Logger dry run loads a
 * branch copy beside it (selftest.mjs dryRunSetup): while it runs only the branch copy acts, and afterwards only the
 * installed copy does again. Hooks that write (documents, cards, GM work) go through acting(), so two copies never both
 * act; hooks that only redraw the installed bar run in both. Copies before 0.69.3 do not check this: dry-run a branch
 * only in a world that runs 0.69.3 or newer.
 */

const me = Symbol("flight-plan copy");
let dryRunCopy = false;

/** Does this copy act right now? */
export function acting() {
  const active = globalThis.flightPlanActingCopy;
  return active ? active === me : !dryRunCopy;
}

/** Make this copy the acting one until the returned function is called. */
export function startDryRun() {
  dryRunCopy = true;
  globalThis.flightPlanActingCopy = me;
  return () => { if (globalThis.flightPlanActingCopy === me) delete globalThis.flightPlanActingCopy; };
}
