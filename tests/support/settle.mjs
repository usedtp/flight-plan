// Lets queued async work finish without a real wait: a few event-loop turns, no clock time.
// A test that needs time to pass uses t.mock.timers instead (testing guide: no real waits).
export const settle = async (turns = 10) => { for (let i = 0; i < turns; i++) await new Promise(r => setImmediate(r)); };
