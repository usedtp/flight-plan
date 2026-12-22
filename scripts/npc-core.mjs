/**
 * 05f 30.15 and 30.16 (30F): NPC style and the GM's suggestion. Pure rules, no Foundry documents.
 * Rules: Intelligence and Wisdom bands for how a creature fights and picks targets, and the DMG 2024 Fight or Flight
 * rule (dmg-2024.txt line 1616) for when it flees. The documents are npc.mjs.
 */

export const STYLES = ["mindless", "instinct", "pack", "cunning", "leader"];

/** Creature types that fight without thought when Int is 3 or less (Zombie, mm-2024.txt line 24973). */
const MINDLESS_TYPES = ["undead", "construct", "ooze", "plant"];

/**
 * Stat block features that lead or help allies (MM 2024 has no "Leadership"): Aura of Authority (Hobgoblin Captain and
 * Warlord, mm-2024.txt lines 14600, 14632), Frenzied Rush (Berserker Commander, 6904), Bolster (Empyrean, 11184),
 * Maneuver (Warrior Commander, 23607).
 */
export const LEADER_NAMES = ["aura of authority", "frenzied rush", "bolster", "maneuver"];

const norm = s => String(s ?? "").trim().toLowerCase().replace(/\u2019/g, "'");
const hasItem = (items, name) => (items ?? []).some(i => norm(i) === name);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

/** The NPC's style: npcStyles[kind] when the GM set one, else the first match Mindless, Leader, Pack, Cunning, Instinct. */
export function styleOf(npc, overrides = {}) {
  const set = overrides?.[npc.kind];
  if (STYLES.includes(set)) return set;
  if (MINDLESS_TYPES.includes(norm(npc.type)) && npc.int <= 3) return "mindless";
  if (npc.helpsAllies || (npc.items ?? []).some(i => LEADER_NAMES.includes(norm(i)))) return "leader";
  if (hasItem(npc.items, "pack tactics") || npc.sameName >= 3) return "pack";
  if (npc.int >= 12) return "cunning";
  return "instinct";
}

/** Bloodied by the DMG: at or below half its Hit Points, Near death included. */
const bloodied = hurt => hurt === "Bloodied" || hurt === "Near death";

/** DMG 2024 Fight or Flight, at turn start: is this NPC likely to flee? */
export function fleeCheck(state) {
  if (state.style === "mindless") return false;
  if (!bloodied(state.hurt)) return false;
  // 0.78.0: a trait that fights on (Regeneration, Undead Fortitude, a Restoration, Bloodied Fury) flees only at Near death.
  if (state.hurt !== "Near death" && traitFor(state.items, "fightsOn")) return false;
  // Wisdom 7 or less flees too late: only at Near death.
  if (state.wis <= 7 && state.hurt !== "Near death") return false;
  const routed = state.alliesDown * 2 > state.alliesTotal && state.enemiesDown === 0;
  return state.frightened || routed;
}

/** The suggested goal id: "retreat", an ally feature row id, "ability" (pickAbility's pick), or "attack". */
export function suggestGoal(state) {
  if (state.flee) return "retreat";
  if (state.style === "leader" && state.allyRow) return state.allyRow;
  if (state.ability) return "ability";
  return "attack";
}

/**
 * 0.77.0: which of its own stat block abilities a monster uses instead of a plain Attack (the owner's tactics notes, from "The
 * Monsters Know What They're Doing": a monster prefers its own feature, often one with a save, and holds a limited area
 * until it catches enough; numbers from the 2024 DMG). candidates: { name, goal, choice, kind, area, caught, save, inMultiattack }.
 * kind "uses" (per day or per rest) is never suggested: when to spend it is the GM's call. An area is worth it once it
 * catches as many as the DMG Targets in Area of Effect table gives for its size, or every enemy present when fewer.
 * Otherwise an ability with a save that is not already part of its Multiattack. Returns the pick or null.
 */
export function pickAbility(candidates = [], { enemies = 0, targetsFor = () => 2 } = {}) {
  // 0.79.0: nor a Legendary Action: when to spend one between turns is the GM's call too.
  const usable = candidates.filter(c => c.kind !== "uses" && c.kind !== "legendary");
  const areas = usable.filter(c => c.area && c.caught >= Math.max(1, Math.min(targetsFor(c.area), enemies)))
    .sort((a, b) => b.caught - a.caught);
  if (areas.length) return areas[0];
  return usable.find(c => !c.area && c.save !== undefined && !c.inMultiattack) ?? null;
}

/** The nearest of a list; the first on a tie. */
const nearestOf = list => list.reduce((best, e) => (e.distance < best.distance ? e : best));
const pick = (e, reason) => ({ tokenId: e.tokenId, reason });

/** Cunning and Leader: the parts of an enemy's score, biggest first, with the words for each. */
function scoreParts(e, lowestAc) {
  return [
    e.concentrating ? { n: 3, text: `Concentrating on ${e.concentrating}` } : null,
    e.bloodied ? { n: 2, text: "Bloodied" } : null,
    e.alone ? { n: 1, text: "alone" } : null,
    e.ac === lowestAc ? { n: 1, text: "lowest AC" } : null
  ].filter(Boolean);
}

/** The suggested target among enemies the NPC sees and can reach this turn: { tokenId, reason } or null. */
export function suggestTarget(npc, enemies = []) {
  const pool = enemies.filter(e => e.reach);
  if (!pool.length) return null;
  // 0.80.0: Sunlight or Light Sensitivity: an enemy out of that light first, so it does not attack with Disadvantage.
  const sun = traitFor(npc.items, "sun"), bright = traitFor(npc.items, "bright");
  const glare = e => (!!sun && !!e.sun) || (!!bright && !!e.lit);
  const shade = pool.filter(e => !glare(e));
  if (!shade.length || shade.length === pool.length) return aimAt(npc, pool);
  const got = aimAt(npc, shade);
  const trait = sun && pool.some(e => e.sun) ? sun : bright;
  const why = `${trait}: out of the ${trait === sun ? "sunlight" : "Bright Light"}`;
  return { ...got, reason: got.reason === "nearest" ? why : `${why}, ${got.reason}` };
}

/** suggestTarget's pick from the enemies it may go for. */
function aimAt(npc, pool) {
  const nearest = nearestOf(pool);
  if (npc.style === "instinct" && npc.wis >= 12) {
    const hurt = pool.filter(e => e.bloodied);
    if (hurt.length) return pick(nearestOf(hurt), "Bloodied");
    const lone = pool.filter(e => e.alone);
    if (lone.length) return pick(nearestOf(lone), "alone");
  }
  // 0.78.0: its own traits pick first, whatever style the GM set.
  const frenzy = traitFor(npc.items, "hurt");
  if (frenzy) {
    const cut = pool.filter(e => e.hurt || e.bloodied);
    if (cut.length) return pick(nearestOf(cut), `${frenzy}: already hurt (Advantage)`);
  }
  const resists = traitFor(npc.items, "caster");
  if (resists) {
    const casters = pool.filter(e => e.caster || e.concentrating);
    if (casters.length) return pick(nearestOf(casters), `${resists}: a spellcaster`);
  }
  // 0.80.0: a swimmer that breathes water drags the fight into it: an enemy in water with no Swim Speed.
  const water = npc.swims ? traitFor(npc.items, "water") : null;
  if (water) {
    const wet = pool.filter(e => e.wet && !e.swims);
    if (wet.length) { const e = nearestOf(wet); return pick(e, `${water}: ${e.name} is in the water`); }
  }
  const close = traitFor(npc.items, "close");
  if (close) return pick(nearest, `${close}: stays close`);
  // 0.78.0: Pack Tactics acts whatever style the GM set (an Advantage it always has).
  if (npc.style === "pack" || hasItem(npc.items, "pack tactics")) {
    const mateOf = e => (e.npcAlliesNear ?? []).find(a => !a.incapacitated);
    const near = pool.filter(mateOf);
    if (near.length) {
      const e = nearestOf(near);
      const said = `${mateOf(e).name} is next to it`;
      return pick(e, hasItem(npc.items, "pack tactics") ? `Pack Tactics: ${said} (Advantage)` : said);
    }
  }
  // 0.77.0: Int 12 or more aims a save at the enemy worst at that save (the owner's tactics notes: "plans", "sees weaknesses").
  if ((npc.style === "cunning" || npc.style === "leader") && npc.save) {
    const at = e => e.saves?.[npc.save] ?? Infinity;
    const low = pool.reduce((best, e) => (at(e) < at(best) || (at(e) === at(best) && e.distance < best.distance) ? e : best));
    if (at(low) !== Infinity) return pick(low, `lowest ${npc.save.toUpperCase()} save`);
  }
  if (npc.style === "cunning" || npc.style === "leader") {
    const lowestAc = Math.min(...pool.map(e => e.ac ?? Infinity));
    const scored = pool.map(e => ({ e, parts: scoreParts(e, lowestAc) })).map(s => ({ ...s, n: s.parts.reduce((a, p) => a + p.n, 0) }));
    const top = scored.reduce((best, s) => (s.n > best.n || (s.n === best.n && s.e.distance < best.e.distance) ? s : best));
    if (top.n > 0) return pick(top.e, top.parts[0].text);
  }
  return pick(nearest, "nearest");
}

/** Line 2 of the suggested goal row: "<Style> style: Int <n>, Wis <n>". */
export function styleLine(style, { int, wis } = {}) {
  return `${cap(style)} style: Int ${int}, Wis ${wis}`;
}

/**
 * 0.78.0: what a creature of this type wants (the owner's tactics notes: "Type gives the motive", from "The Monsters Know What
 * They're Doing" pp15-19), in our own words. Keyed by dnd5e's creature type; a custom or missing type has none.
 */
const MOTIVES = {
  beast: "wants food and its territory", monstrosity: "wants food and its territory",
  dragon: "wants food, territory, treasure and to rule", humanoid: "wants what its people want",
  giant: "wants standing among giants", undead: "driven by what raised it, or its master's orders",
  celestial: "wants evil gone", fiend: "wants to spread corruption", aberration: "follows its own strange plan",
  fey: "follows its moods: mischief more than malice", construct: "follows its last orders", ooze: "wants only food",
  plant: "wants to live, spread and keep its place", elemental: "acts with the temper of its element"
};

/** The motive words for a creature type, or null. */
export function motiveOf(type) {
  return MOTIVES[norm(type)] ?? null;
}

/**
 * Can it speak? dnd5e's languages ({ value, custom, communication }): a language, telepathy, or words that are not
 * "understands X but can't speak" (Hell Hound).
 */
export function speaks(languages = {}) {
  if ((languages.value ?? []).length) return true;
  if (Number(languages.communication?.telepathy?.value) > 0) return true;
  const custom = String(languages.custom ?? "").trim();
  return !!custom && !/can['\u2019]?t speak|cannot speak/i.test(custom);
}

/**
 * 0.78.0: what Wisdom says about talking (the owner's tactics notes, p10): 12 or more may talk if outmatched; 14 or more fights
 * only when sure to win, and may bargain, bully or bluff. A creature with no voice backs off instead of talking.
 */
export function talkLine(wis, voice = true) {
  if (wis >= 14) return voice ? "fights only when sure to win, or forced; may bargain, bully or bluff" : "fights only when sure to win, or forced";
  if (wis >= 12) return voice ? "may talk if outmatched" : "backs off if outmatched";
  return null;
}

/**
 * 0.78.0: its own stat block traits that change how it fights (2024 MM; docs/monster-traits.md lists all of them), each named on
 * the line with what it does, in our own words. act: what the suggestion does about it. pack and hurt pick the target an ally is
 * next to or one already hurt; caster picks a spellcaster; close picks the nearest; fightsOn keeps it from fleeing while only
 * Bloodied; none names it only (the movement the bar prices is not read here). 0.80.0: sun and bright pick an enemy out of
 * that light (Bright Light on the map; sunlight is the scene's global light); water picks an enemy in water with no Swim Speed
 * when it can swim (water is where the GM answered a wall as "Water: swim").
 */
export const TRAITS = {
  "pack tactics": ["pack", "Pack Tactics: goes for an enemy an ally is next to (Advantage)"],
  "blood frenzy": ["hurt", "Blood Frenzy: goes for an enemy already hurt (Advantage)"],
  "magic resistance": ["caster", "Magic Resistance: goes for a spellcaster, unafraid of magic"],
  "greater magic resistance": ["caster", "Greater Magic Resistance: goes for a spellcaster, unafraid of magic"],
  "legendary resistance": ["caster", "Legendary Resistance: goes for a spellcaster, shrugs off a failed save"],
  "fire aura": ["close", "Fire Aura: stays close, it burns those next to it"],
  "stench": ["close", "Stench: stays close, its smell sickens those near it"],
  "fear aura": ["close", "Fear Aura: stays close, it frightens those near it"],
  "death burst": ["close", "Death Burst: stays close, it hurts those near it when it dies"],
  "death throes": ["close", "Death Throes: stays close, it hurts those near it when it dies"],
  "bloodied fury": ["fightsOn", "Bloodied Fury: fights harder once Bloodied (Advantage)"],
  "bloodied frenzy": ["fightsOn", "Bloodied Frenzy: fights harder once Bloodied (Advantage)"],
  "regeneration": ["fightsOn", "Regeneration: fights on when hurt, it heals each turn"],
  "undead fortitude": ["fightsOn", "Undead Fortitude: fights on when hurt, it may not drop at 0"],
  "misty escape": ["fightsOn", "Misty Escape: fights on when hurt, it escapes as mist at 0"],
  "sunlight sensitivity": ["sun", "Sunlight Sensitivity: keeps out of bright light"],
  "light sensitivity": ["bright", "Light Sensitivity: keeps out of bright light"],
  "sunlight weakness": ["sun", "Sunlight Weakness: keeps out of sunlight"],
  "vampire weakness": ["sun", "Vampire Weakness: keeps out of sunlight and running water"],
  "amphibious": ["water", "Amphibious: may fight from water"], "water breathing": ["water", "Water Breathing: may fight from water"],
  "hold breath": ["water", "Hold Breath: may fight from water"], "limited amphibiousness": ["water", "Limited Amphibiousness: may fight from water for a while"],
  "spider climb": ["none", "Spider Climb: fights from walls and ceilings"], "web walker": ["none", "Web Walker: uses webs freely"],
  "flyby": ["none", "Flyby: hits and flies off with no Opportunity Attack"], "incorporeal movement": ["none", "Incorporeal Movement: moves through creatures and walls"],
  "amorphous": ["none", "Amorphous: squeezes through narrow gaps"], "earth glide": ["none", "Earth Glide: moves through earth and stone"],
  "tunneler": ["none", "Tunneler: burrows through rock"], "ice walk": ["none", "Ice Walk: crosses ice and snow freely"],
  "standing leap": ["none", "Standing Leap: leaps far"], "running leap": ["none", "Running Leap: leaps far with a run"],
  "swarm": ["none", "Swarm: shares spaces with its foes"], "evasion": ["none", "Evasion: shrugs off area damage"],
  "transparent": ["none", "Transparent: hard to see while still, waits to ambush"], "invisibility": ["none", "Invisibility: unseen, picks its moment"],
  "blurred form": ["none", "Blurred Form: hard to hit"]
};
const traitName = n => norm(n).replace(/\s*\(.*\)$/, "");
// The Restoration traits (Diabolical, Exalted, ...), not the spells Lesser and Greater Restoration a stat block casts.
const restoration = n => /restoration$/.test(n) && !["restoration", "lesser restoration", "greater restoration"].includes(n);

/** The trait entries [key, [act, line]] for its item names, in stat block order. The Restoration traits come back after death. */
function traitsOf(items = []) {
  return items.map(traitName).flatMap(n => (TRAITS[n] ? [[n, TRAITS[n]]]
    : restoration(n) ? [[n, ["fightsOn", `${n.replace(/\b\w/g, c => c.toUpperCase())}: fights on, it comes back after death`]]] : []));
}

/** The trait lines for its item names, in stat block order. */
export function edgeLines(items = [], here = {}) {
  // 0.80.0: standing in the light it hates now: say so, it has Disadvantage there.
  return traitsOf(items).map(([, [act, line]]) => {
    const now = act === "sun" ? here.sun : act === "bright" ? here.lit : false;
    return now ? `${line.split(":")[0]}: in ${act === "sun" ? "sunlight" : "Bright Light"} now (Disadvantage), keeps out of it` : line;
  });
}

/** The first trait of its items that acts this way, as its name on the line, or null. */
function traitFor(items, act) {
  const hit = traitsOf(items).find(([, [a]]) => a === act);
  return hit ? hit[1][1].split(":")[0] : null;
}

/**
 * 0.78.0: fighting style from the pattern of Strength, Dexterity and Constitution (the owner's tactics notes, pp9-10), in our
 * own words. The book gives no number for "high"; the owner chose 14 or more (a +2 bonus). With all three high, only the two
 * highest count (a tie keeps Strength, then Dexterity).
 */
export const FIGHTING = {
  shock: "Shock attacker: strikes hard and fast, often from hiding",
  skirmisher: "Skirmisher: wears foes down with steady hits",
  sniper: "Sniper: keeps its distance, with ranged weapons or spells",
  brute: "Brute: closes in and trades blows",
  cautious: "Cautious: avoids a fight unless it has an edge"
};
const HIGH = 14;

/** The fighting style id for { str, dex, con }: shock, skirmisher, sniper, brute or cautious. */
export function fightingStyle({ str = 0, dex = 0, con = 0 } = {}) {
  const scores = [["str", str], ["dex", dex], ["con", con]];
  let high = scores.filter(([, v]) => v >= HIGH);
  if (high.length === 3) high = [...high].sort((a, b) => b[1] - a[1]).slice(0, 2);
  const has = new Set(high.map(([k]) => k));
  if (has.has("str") && has.has("dex")) return "shock";
  if (has.has("dex") && has.has("con")) return "skirmisher";
  if (has.has("dex")) return "sniper";
  if (has.has("str") || has.has("con")) return "brute";
  return "cautious";
}

/** Added to line 2 when the suggestion is Retreat (DMG 2024 Fight or Flight). */
export const FLEE_LINE = "likely to flee (DMG), or DC 10 Wisdom save";
