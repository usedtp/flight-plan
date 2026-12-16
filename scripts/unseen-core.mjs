/**
 * B67 30D (05f 30.12): what still reaches a creature you can't see now. Pure: no Foundry, Node-tested (tests/unseen.test.mjs).
 * The documents and the bar are unseen.mjs.
 */

/** Spells that need the caster to see OR hear the target (PHB 2024 "one creature you can see or hear"). Checked names. */
export const HEAR_SPELLS = ["Vicious Mockery"];

/**
 * What a use's description needs of its target: "see" (a creature you can see), "hear" (you can see or hear),
 * or "none" (Fire Bolt, a weapon: aim at a square). text: the description as plain text.
 */
export function sightNeed(text) {
  const t = String(text ?? "");
  if (/you can see or hear/i.test(t)) return "hear";
  return /you can see\b/i.test(t) ? "see" : "none";
}

/**
 * The uses left for a creature you can't see now.
 * uses: [{ id, name, scope: "single"|"multiple"|"area", need: "see"|"hear"|"none" }]; heard: hearOk's answer.
 * Returns { single: [ids], aoe: [ids] } in the order given. Multiple target is never offered.
 */
export function unseenChoices(uses, { heard }) {
  return {
    single: uses.filter(u => u.scope === "single" && (u.need === "none" || (u.need === "hear" && heard))).map(u => u.id),
    aoe: uses.filter(u => u.scope === "area").map(u => u.id)
  };
}

/**
 * Can the caster hear the target? rule "notHidden" (default house rule): yes unless the target has the dnd5e
 * "hiding" status or either is inside a Silence area. rule "gm": always offered (the GM is asked on Apply).
 */
export function hearOk({ statuses = [], inSilence = false, rule = "notHidden" } = {}) {
  return rule === "gm" || (!statuses.includes("hiding") && !inSilence);
}

/**
 * An attack at a square. guess: "col,row"; occupants: hostile tokens [{ tokenId, name, ac, spaces: ["col,row", ...] }];
 * total and natural: the attack roll. Returns { hit, tokenId, player: "Hit"|"Miss", gm: text for the GM-only card }.
 * Natural 20 hits, natural 1 misses. The player never learns whether the square was empty.
 */
export function resolveUnseen({ guess, occupants = [], total, natural }) {
  const there = occupants.find(o => o.spaces.includes(guess));
  if (!there) return { hit: false, tokenId: null, player: "Miss", gm: "Nothing on that square: shown as Miss" };
  const hit = natural !== 1 && (natural === 20 || total >= there.ac);
  const word = hit ? "Hit" : "Miss";
  return { hit, tokenId: hit ? there.tokenId : null, player: word, gm: `${there.name} was on that square: ${word} (AC ${there.ac}, roll ${total})` };
}

/** The roll config for an attack at a creature you can't see: one Disadvantage added, any Advantage kept (dnd5e cancels them). */
export function unseenRollConfig(config = {}) { return { ...config, disadvantage: true }; }

/** The bar line under "You can still:". round: now; lastRound: the round it was last seen. */
export function unseenLine({ name, round, lastRound }) {
  const n = round - lastRound;
  return `${name}: can't see it now · last seen ${n <= 0 ? "this round" : `${n} round${n === 1 ? "" : "s"} ago`}`;
}
