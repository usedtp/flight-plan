/*
 * Flight Plan self-test: Check cards and the numbers dnd5e rolls: Heroic Inspiration, Indomitable, roll bonuses, Speed effects.
 * Called by selftest.mjs in the run order; shared helpers come in `h` (built once in selftest.mjs).
 */
import { accept, checkHandlers, hasInspiration, postCheckCard, resolveNow, rollCheck, useInspiration, useOption } from "./checks.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { remainingFor, speeds } from "./tokens.mjs";

/** Check cards: Heroic Inspiration, Indomitable, waiting for the GM. */
export async function checkCardSteps(t, h) {
  const { card, checkFor, feat, fighter, fresh, ft, goblin, offered, state } = h;
  await t.step("a check card rolls, and Heroic Inspiration rerolls it and is spent", async () => {
    t.fixDice(0.53);
    await fighter.update({ "system.attributes.inspiration": true });
    const msg = await postCheckCard(ft, { roll: { type: "ability", key: "str" }, dc: 10, title: "Test check" });
    await rollCheck(msg, { dialog: { configure: false } });
    await t.waitFor(() => msg.getFlag(MODULE_ID, "check").result?.by === "roll", { timeout: 10000, message: "roll recorded" });
    t.ok(msg.content.includes(`inspiration|${ft.uuid}`), "reroll offered");
    t.ok(hasInspiration(fighter), "fighter has Heroic Inspiration");
    await useInspiration(msg);
    await t.waitFor(() => msg.getFlag(MODULE_ID, "check").result?.by === "inspiration", { timeout: 10000, message: "reroll recorded" });
    t.ok(!hasInspiration(fighter), "Heroic Inspiration spent");
    await accept(msg);
    t.ok(msg.getFlag(MODULE_ID, "check").resolved, "Accept closes the card when no one else has an option");
  });

  await t.step("Indomitable is offered only on a failed save, rerolls once and spends a use", async () => {
    t.fixDice(0.53);
    const item = await feat(fighter, "Indomitable", 1);
    try {
      t.ok(!offered(await checkFor("save", 1), "indomitable"), "not offered on a success");
      const msg = await checkFor("save", 99);
      t.ok(offered(msg, "indomitable"), "offered on a failed save");
      const before = state(msg).result.total;
      await useOption(msg, "indomitable");
      await t.waitFor(() => state(msg).result.by === "indomitable", { timeout: 10000, message: "reroll recorded" });
      t.equal(state(msg).result.total, before, "same die, and no Fighter levels to add");
      await t.waitFor(() => item.system.uses.spent === 1, { message: "one use spent" });
      t.ok(!offered(msg, "indomitable"), "only once per roll");
    } finally { await item.delete(); }
  });

  await t.step("a card another creature can still change waits for the GM", async () => {
    await fresh();
    t.fixDice(0.53);
    const items = [await feat(goblin, "Cutting Words"), await feat(goblin, "Bardic Inspiration", 2)];
    let heard = 0;
    checkHandlers.selftest = () => heard++;
    try {
      const msg = await checkFor("ability", 1);
      t.ok(offered(msg, "cutting-words"), "goblin may use Cutting Words");
      await accept(msg);
      t.ok(!state(msg).resolved && heard === 0, "still open after Accept");
      await resolveNow(msg);
      t.ok(state(msg).resolved && heard === 1, "GM Resolve closes it");
    } finally {
      delete checkHandlers.selftest;
      for (const i of items) await i.delete();
    }
  });
}

/** dnd5e does the numbers: roll bonuses and Speed effects. */
export async function rollSteps(t, h) {
  const { cardButton, dialog, fighter, fresh, ft, left, state, until } = h;

  /** Press Roll on a Flight Plan check card and dnd5e's Normal button. Returns the total and formula. */
  const rollByCard = async (type, key) => {
    const msg = await postCheckCard(ft, { roll: { type, key }, dc: 10, title: "Test roll", purpose: "selftest" });
    // dnd5e 6.1.2 has no V2 hook for saves and ability checks.
    const hook = { skill: "dnd5e.rollSkillV2", save: "dnd5e.rollSavingThrow", ability: "dnd5e.rollAbilityCheck" }[type];
    let roll = null;
    const id = Hooks.on(hook, rolls => { roll = rolls?.[0] ?? null; });
    try {
      await cardButton(t, msg, "fp-check-roll");
      await dialog(t, { button: "normal" });
      await until(() => roll && state(msg).result, "roll recorded on the card");
    } finally { Hooks.off(hook, id); }
    return { total: state(msg).result.total, formula: roll.formula };
  };

  /** The named effect of a dnd5e 2024 spell, put on the fighter. */
  const spellEffect = async (spell, effect) => {
    const pack = game.packs.get("dnd5e.spells24");
    t.ok(pack, "compendium dnd5e.spells24");
    const entry = (await pack.getIndex()).find(e => e.name === spell);
    t.ok(entry, `${spell} in dnd5e.spells24`);
    const item = await pack.getDocument(entry._id);
    const found = item.effects.find(e => e.name === effect);
    t.ok(found, `${spell} has effect ${effect}: ${item.effects.map(e => e.name).join(", ")}`);
    const [made] = await fighter.createEmbeddedDocuments("ActiveEffect", [{ ...found.toObject(), disabled: false, transfer: false }]);
    return made;
  };

  /** Roll without, then with, and compare. The d20 is 11 and a d4 is 2. */
  const bonusStep = (name, { type, key, add, delta, die = 0.53, formula = null }) => t.step(`Roll: ${name}`, async () => {
    await fresh();
    t.fixDice(die);
    let undo = null;
    try {
      const base = await rollByCard(type, key);
      undo = await add();
      const withIt = await rollByCard(type, key);
      t.equal(withIt.total - base.total, delta, `total with it ${withIt.total} (${withIt.formula}), without ${base.total} (${base.formula})`);
      if (formula) t.ok(formula.test(withIt.formula), `formula ${withIt.formula} should match ${formula}`);
    } finally {
      await undo?.();
      t.fixDice(0.53);
    }
  });

  const fromSpell = (spell, effect) => async () => {
    const made = await spellEffect(spell, effect);
    return () => made.delete();
  };
  const feature = (pack, name) => async () => {
    const [item] = await t.items(fighter, pack, [name]);
    return () => item.delete();
  };

  await bonusStep("Bless adds 1d4 to a save", { type: "save", key: "dex", add: fromSpell("Bless", "Blessed"), delta: 2, formula: /1d4/ });
  await bonusStep("Bane takes 1d4 from a save", { type: "save", key: "dex", add: fromSpell("Bane", "Bane"), delta: -2, formula: /1d4/ });
  await bonusStep("Guidance adds 1d4 to its skill", { type: "skill", key: "ath", add: fromSpell("Guidance", "Athletic Guidance"), delta: 2, formula: /1d4/ });
  await bonusStep("Exhaustion 2 takes 4", {
    type: "ability", key: "str", delta: -4,
    add: async () => {
      await fighter.update({ "system.attributes.exhaustion": 2 });
      return () => fighter.update({ "system.attributes.exhaustion": 0 });
    }
  });
  // A level 1 class first, for a Proficiency Bonus of +2: half of it is +1.
  let bard = null;
  await t.step("Roll: a level 1 Bard gives Proficiency +2", async () => {
    [bard] = await t.items(fighter, "dnd5e.classes24", ["Bard"]);
    await until(() => fighter.system.attributes.prof === 2, `Proficiency +2, got ${fighter.system.attributes.prof}`);
  });
  await bonusStep("Jack of All Trades adds half proficiency", { type: "skill", key: "arc", delta: 1, add: feature("dnd5e.classes24", "Jack of All Trades") });
  await bard?.delete();
  // 0.99 rolls a 1. The reroll is a 1 again.
  await bonusStep("Halfling Luck rerolls a 1", { type: "ability", key: "str", die: 0.99, delta: 0, formula: /r1=1/, add: feature("dnd5e.origins24", "Luck") });
  const proficient = fighter.system.skills.ath.value;
  await fighter.update({ "system.skills.ath.value": 1 });
  await bonusStep("Reliable Talent counts a 1 as 10", { type: "skill", key: "ath", die: 0.99, delta: 9, add: feature("dnd5e.classes24", "Reliable Talent") });
  await fighter.update({ "system.skills.ath.value": proficient });

  const speedStep = (name, add, expected) => t.step(`Speed: ${name}`, async () => {
    await fresh();
    let undo = null;
    try {
      undo = await add();
      await until(() => Number(speeds(fighter).walk) === expected, `dnd5e walk ${expected}`)
        .catch(() => { throw new Error(`dnd5e walk ${expected}, got ${speeds(fighter).walk}`); });
      await until(() => remainingFor(ft, ["walk"]) === expected, `Flight Plan ${expected} ft left, got ${remainingFor(ft, ["walk"])}`);
    } finally { await undo?.(); }
  });
  await speedStep("Slow halves 30 to 15", fromSpell("Slow", "Slowed"), 15);
  await speedStep("Longstrider makes it 40", fromSpell("Longstrider", "Longstrider"), 40);
  await speedStep("Ray of Frost makes it 20", fromSpell("Ray of Frost", "Reduced Movement"), 20);
  await speedStep("Hypnotic Pattern makes it 0", fromSpell("Hypnotic Pattern", "Hypnotized"), 0);
  // The boots' effect does not transfer: their Click Heels activity puts it on the wearer.
  await speedStep("Boots of Speed make it 60", async () => {
    const [boots] = await t.items(fighter, "dnd5e.equipment24", ["Boots of Speed"]);
    await boots.update({ "system.equipped": true, "system.attuned": true });
    const found = boots.effects.contents[0];
    t.ok(found, "Boots of Speed have an effect");
    const [made] = await fighter.createEmbeddedDocuments("ActiveEffect", [{ ...found.toObject(), disabled: false, transfer: false }]);
    return async () => { await made.delete(); await boots.delete(); };
  }, 60);
}
