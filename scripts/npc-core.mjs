/**
 * 05f 30.15 and 30.16 (30F): NPC style and the GM's suggestion. Pure rules, no Foundry documents.
 * Bodies throw until the build (acceptance tests: tests/npc.test.mjs). Rules: knowledge/monster-tactics.md, DMG 2024 Fight or Flight.
 */

export const STYLES = ["mindless", "instinct", "pack", "cunning", "leader"];

/** The NPC's style: npcStyles[kind] when the GM set one, else the first match Mindless, Leader, Pack, Cunning, Instinct. */
export function styleOf(npc, overrides = {}) { throw new Error("30F styleOf: not built yet"); }

/** DMG 2024 Fight or Flight, at turn start: is this NPC likely to flee? */
export function fleeCheck(state) { throw new Error("30F fleeCheck: not built yet"); }

/** The suggested goal id: "retreat", "special", an ally feature row id, or "attack". */
export function suggestGoal(state) { throw new Error("30F suggestGoal: not built yet"); }

/** The suggested target among enemies the NPC sees and can reach this turn: { tokenId, reason } or null. */
export function suggestTarget(npc, enemies = []) { throw new Error("30F suggestTarget: not built yet"); }

/** Line 2 of the suggested goal row: "<Style> style: Int <n>, Wis <n>". */
export function styleLine(style, { int, wis } = {}) { throw new Error("30F styleLine: not built yet"); }
