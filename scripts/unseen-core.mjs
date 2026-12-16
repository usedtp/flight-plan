/**
 * B67 30D (05f 30.12): what still reaches a creature you can't see now. Pure: no Foundry, Node-tested (tests/unseen.test.mjs).
 * The names and shapes below are the design's (Opus, 2026-12-16). The bodies are built in 30D (Sonnet): until then each throws.
 */

const notBuilt = name => { throw new Error(`Flight Plan 30D: ${name} is not built yet (05f 30.12)`); };

/** Spells that need the caster to see OR hear the target (PHB 2024 "one creature you can see or hear"). Checked names. */
export const HEAR_SPELLS = ["Vicious Mockery"];

/**
 * What a use's description needs of its target: "see" (a creature you can see), "hear" (you can see or hear),
 * or "none" (Fire Bolt, a weapon: aim at a square). text: the description as plain text.
 */
export function sightNeed(text) { return notBuilt("sightNeed"); }

/**
 * The uses left for a creature you can't see now.
 * uses: [{ id, name, scope: "single"|"multiple"|"area", need: "see"|"hear"|"none" }]; heard: hearOk's answer.
 * Returns { single: [ids], aoe: [ids] } in the order given. Multiple target is never offered.
 */
export function unseenChoices(uses, { heard }) { return notBuilt("unseenChoices"); }

/**
 * Can the caster hear the target? rule "notHidden" (default house rule): yes unless the target has the dnd5e
 * "hiding" status or either is inside a Silence area. rule "gm": always offered (the GM is asked on Apply).
 */
export function hearOk({ statuses = [], inSilence = false, rule = "notHidden" } = {}) { return notBuilt("hearOk"); }

/**
 * An attack at a square. guess: "col,row"; occupants: hostile tokens [{ tokenId, name, ac, spaces: ["col,row", ...] }];
 * total and natural: the attack roll. Returns { hit, tokenId, player: "Hit"|"Miss", gm: text for the GM-only card }.
 * Natural 20 hits, natural 1 misses. The player never learns whether the square was empty.
 */
export function resolveUnseen({ guess, occupants = [], total, natural }) { return notBuilt("resolveUnseen"); }

/** The roll config for an attack at a creature you can't see: one Disadvantage added, any Advantage kept (dnd5e cancels them). */
export function unseenRollConfig(config = {}) { return notBuilt("unseenRollConfig"); }

/** The bar line under "You can still:". round: now; lastRound: the round it was last seen. */
export function unseenLine({ name, round, lastRound }) { return notBuilt("unseenLine"); }
