// Shared pieces of the Foundry mock for flight-plan's Node tests. Built on usedtp-logger's test kit
// (devDependency "usedtp-logger", import "usedtp-logger/test-kit"): its escapeHTML is the real one, so a test
// sees what a name with < or & turns into on a card. Use these instead of writing new stubs in a test file.
import { escapeHTML, OWNERSHIP } from "usedtp-logger/test-kit";

export { escapeHTML, OWNERSHIP };

/** foundry.utils with the real escape. Pass what a file needs beyond randomID, escapeHTML and deepClone. */
export function utils(extra = {}) {
  let n = 0;
  return { randomID: () => `id${(n++).toString(36).padStart(6, "0")}`, escapeHTML, deepClone: o => structuredClone(o), ...extra };
}

/**
 * Permission check for a mocked document: a GM always passes, a player only when listed as an owner.
 * Replaces `testUserPermission: () => true`, which let any sender act on any token.
 */
export const ownedBy = (...owners) => user => !!user && (user.isGM === true || owners.includes(user.id));

/** game.users with only the given users: an unknown id is null, as in Foundry. */
export function usersOf(list, { activeGM } = {}) {
  const map = new Map(list.map(u => [u.id, { active: true, isGM: false, name: u.id, ...u }]));
  const all = [...map.values()];
  return {
    get: id => map.get(id) ?? null,
    filter: fn => all.filter(fn),
    find: fn => all.find(fn),
    get contents() { return all; },
    activeGM: activeGM === undefined ? (all.find(u => u.isGM && u.active) ?? null) : activeGM
  };
}
