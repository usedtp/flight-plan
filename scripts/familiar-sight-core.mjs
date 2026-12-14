/**
 * See through a familiar's eyes (house rule, 05d section 20, B72). Pure: facts in, a verdict out, so Node tests it.
 * The canvas reads that gather the facts are in familiar-sight.mjs.
 */

/** The one setting's choices (Flight Plan registers it; Table Rules shows the same labels). */
export const FAMILIAR_SIGHT_CHOICES = {
  off: "Off: rules as written",
  both: "Your eyes and its eyes (2024 text)",
  itsEyes: "Its eyes only while you look (2014 text)"
};

/** Find Familiar: the familiar's eyes work while it is within this far of you (PHB 2024 p352; Mick 2026-12-06). */
export const SIGHT_REACH = 100;

/**
 * Spells whose target sentence says "a creature ... you can see": levels 0 to 2 from the PHB 2024 text (05d 20.3), levels 3
 * to 9 from dnd5e 6.1.2's spells24 pack text (0.48.2).
 * Lower case. Vicious Mockery says "see or hear": the rule only adds sight.
 */
export const SIGHT_SPELLS = new Set([
  "animal friendship", "bane", "blindness/deafness", "charm person", "command", "compelled duel", "crown of madness",
  "dissonant whispers", "enlarge/reduce", "friends", "healing word", "hex", "hold person", "hunter's mark", "levitate",
  "magic missile", "mind sliver", "mind spike", "phantasmal force", "sacred flame", "suggestion", "tasha's hideous laughter", "hideous laughter",
  "toll the dead", "vicious mockery", "feather fall",
  "haste", "mass healing word", "banishment", "blight", "charm monster", "compulsion", "dominate beast", "phantasmal killer", "polymorph",
  "dominate person", "hold monster", "modify memory", "telekinesis", "chain lightning", "disintegrate", "eyebite", "flesh to stone", "harm",
  "heal", "irresistible dance", "otto's irresistible dance", "mass suggestion", "finger of death", "befuddlement", "dominate monster", "maze", "power word stun",
  "mass heal", "power word heal", "power word kill", "true polymorph"
]);

/** Bonus Action spells: they use the Bonus Action, so on your own turn they never get the familiar's sight (20.0). */
export const BONUS_SPELLS = new Set(["healing word", "hex", "hunter's mark", "misty step", "mass healing word"]);

const norm = s => String(s ?? "").toLowerCase().replace(/’/g, "'").trim();
export const needsSightFor = spell => SIGHT_SPELLS.has(norm(spell));
export const isBonusSpell = (spell, action = "") => BONUS_SPELLS.has(norm(spell)) || action === "Bonus Action";

/** The setting's value, or "off" for anything unknown. */
export const cleanMode = v => (Object.hasOwn(FAMILIAR_SIGHT_CHOICES, v) ? v : "off");

export const WHY = {
  path: "No clear path (Total Cover)",
  range: "Out of range",
  cant: "You can't see it",
  neither: "Neither you nor your familiar sees it",
  bonus: "Seeing through its eyes needs your Bonus Action"
};
const no = why => ({ ok: false, via: null, why });

/**
 * Is it "a creature you can see" for this spell? Order is 05d 20.2 steps 1 to 8.
 * @param {object} f
 * @param {boolean} f.clear         clear path from the caster (the familiar never gives one)
 * @param {boolean} f.inRange       spell range, counted from the caster
 * @param {boolean} [f.needsSight]  the spell needs "a creature you can see" (default: from f.spell)
 * @param {string} [f.spell]
 * @param {string} [f.spellAction]  "Bonus Action" for a Bonus Action spell
 * @param {boolean} f.youSee        the caster sees it
 * @param {string} f.mode           "off", "both" or "itsEyes"
 * @param {boolean} [f.looking]     the caster looks through the familiar this turn (planned, or the flag)
 * @param {{feet: number, awake: boolean}|null} [f.familiar]  the caster's familiar on this scene, null if none
 * @param {boolean} [f.familiarSees]
 * @param {boolean} [f.onTurn]      it is the caster's turn
 * @param {boolean} [f.bonusFree]   the caster's Bonus Action is unspent (on the caster's turn)
 * @param {boolean} [f.flagFresh]   off the caster's turn: the look flag is from the caster's last turn
 * @returns {{ok: boolean, via: "you"|"familiar"|null, why: string}}
 */
export function sightVerdict(f) {
  if (!f.clear) return no(WHY.path);
  if (!f.inRange) return no(WHY.range);
  const needs = f.needsSight ?? needsSightFor(f.spell);
  if (!needs) return { ok: true, via: null, why: "" };
  const mode = cleanMode(f.mode);
  const own = mode === "itsEyes" && f.looking ? false : !!f.youSee;
  if (own) return { ok: true, via: "you", why: "" };
  if (mode === "off") return no(WHY.cant);
  const fam = f.familiar;
  if (!fam || !fam.awake || !(fam.feet <= SIGHT_REACH)) return no(WHY.cant);
  if (!f.familiarSees) return no(WHY.neither);
  // On your turn the Bonus Action is the look itself (planned now, or still free) and the spell may not be a Bonus Action spell.
  const free = f.onTurn ? (!!f.looking || !!f.bonusFree) && !isBonusSpell(f.spell, f.spellAction) : !!f.flagFresh || !!f.looking;
  if (!free) return no(WHY.bonus);
  return { ok: true, via: "familiar", why: "" };
}

/** Line 2 of a row that depends on the rule. */
export const FAMILIAR_LINE = "Through your familiar's eyes (house rule)";
export const FAMILIAR_LINE_BONUS = `${FAMILIAR_LINE}: your Bonus Action`;
export const SEE_THROUGH_STEP = "See through its eyes";

/**
 * Whose sight this screen shows (05d 24.1): `familiar` adds the familiar's vision, `own: false` switches the caster's off.
 * @param {object} f
 * @param {boolean} f.selected     the caster's token is controlled on this client
 * @param {string} f.mode          "off", "both" or "itsEyes"
 * @param {boolean} f.targetsOpen  the bar's Targets step is open for this caster
 * @param {boolean} f.sightSpell   the open spell is in SIGHT_SPELLS
 * @param {boolean} f.famUsable    the familiar is on this scene, awake and within SIGHT_REACH
 * @param {boolean} f.famHasSight  the familiar's token has vision on
 * @param {boolean} f.bonusOk      the Bonus Action is free for the look (on your turn), or a fresh look (off it)
 * @param {boolean} f.lookFresh    the caster looked through it this turn
 */
export function viewWanted(f) {
  const preview = f.targetsOpen && f.sightSpell && f.bonusOk;
  const familiar = !!(f.selected && cleanMode(f.mode) !== "off" && f.famUsable && f.famHasSight && (preview || f.lookFresh));
  // 2014 text: your own senses are off while you look. Not while you are still choosing targets.
  return { familiar, own: !(familiar && f.mode === "itsEyes" && f.lookFresh && !f.targetsOpen) };
}
