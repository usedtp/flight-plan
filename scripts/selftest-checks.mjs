/*
 * Flight Plan self-test: Check cards and the numbers dnd5e rolls: Heroic Inspiration, Indomitable, roll bonuses, Speed effects.
 * Called by selftest.mjs in the run order; shared helpers come in `h` (built once in selftest.mjs).
 */
import { accept, checkHandlers, hasInspiration, openOptions, postCheckCard, resolveNow, rollCheck, useInspiration, useOption } from "./checks.mjs";
import { checkActor } from "./data-check.mjs";
import { reactionUsed } from "./reaction.mjs";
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
    await t.until(() => msg.getFlag(MODULE_ID, "check").result?.by === "roll", "roll recorded", { timeout: 10000 });
    t.ok(msg.content.includes(`inspiration|${ft.uuid}`), "reroll offered"); // M13 ok: save() writes the card content and the result flag in one update
    t.ok(hasInspiration(fighter), "fighter has Heroic Inspiration");
    await useInspiration(msg);
    await t.until(() => msg.getFlag(MODULE_ID, "check").result?.by === "inspiration", "reroll recorded", { timeout: 10000 });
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
      await t.until(() => state(msg).result.by === "indomitable", "reroll recorded", { timeout: 10000 });
      t.equal(state(msg).result.total, before, "same die, and no Fighter levels to add");
      await t.until(() => item.system.uses.spent === 1, "one use spent");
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

  // B43 28.1 L2: the book data check offers a fix for a wrong effect and writes it on that actor only.
  // asserts: scripts/data-check.mjs checkActor, dataFixButton; scripts/data-check-core.mjs flustered row
  await h.freshStep("B43 L2 data check: Flustered at +1 gets a card, Fix on this actor makes it -1", async make => {
    const tok = await make({ name: "B43 Flustered", at: [9, 9], combat: false });
    const [effect] = await tok.actor.createEmbeddedDocuments("ActiveEffect", [{
      name: "Flustered", system: { changes: [{ key: "system.abilities.str.save.roll.mode", type: "add", value: 1 }] }
    }]);
    await checkActor(tok.actor);
    const msg = await t.until(() => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") === "datacheck"
      && m.getFlag(MODULE_ID, "dataCheck")?.actorUuid === tok.actor.uuid), "the data check card");
    t.ok(msg.content.includes("fp-data-fix"), "Fix on this actor is offered");
    await h.cardButton(t, msg, "fp-data-fix");
    await t.until(() => Number(effect.system.changes[0].value) === -1, "the effect change is -1");
    await t.until(() => tok.actor.getFlag(MODULE_ID, "dataCheck")?.flustered === "fixed", "the flag says fixed");
  });

  // B43 28.1 L3: Brave gives Advantage on the Frightened save and on nothing else.
  // asserts: scripts/roll-traits.mjs brave row, scripts/checks.mjs rollCheck
  await h.freshStep("B43 L3 Brave: the Fear save is rolled with Advantage", async make => {
    const tok = await make({ name: "B43 Halfling", at: [9, 9], combat: false });
    await tok.actor.createEmbeddedDocuments("Item", [{ name: "Brave", type: "feat" }]);
    const roll = async purpose => {
      const msg = await postCheckCard(tok, { roll: { type: "save", key: "wis" }, dc: 10, title: "B43 save", purpose });
      const before = new Set(game.messages.contents.map(m => m.id));
      await rollCheck(msg, { dialog: { configure: false } });
      await t.until(() => msg.getFlag(MODULE_ID, "check").result, "roll recorded", { timeout: 10000 });
      // The roll message made by this press: new since before, and it carries a roll.
      const made = await t.until(() => game.messages.contents.find(m => !before.has(m.id) && m.rolls?.length), "the roll message");
      return made.rolls[0].options.advantageMode;
    };
    t.equal(await roll("fearSave"), 1, "Advantage on the Fear save");
    t.equal(await roll("selftest"), 0, "no Advantage on another save");
  });

  // B43 28.1 L4: Flash of Genius adds the Intelligence modifier to an ally's failed save and uses the Reaction.
  // asserts: scripts/checks.mjs useOption (flat amount), scripts/roll-options.mjs addAmount
  await h.freshStep("B43 L4 Flash of Genius: +Int modifier on an ally's failed save, Reaction used", async make => {
    const ally = await make({ name: "B43 Ally", at: [9, 9] });
    const maker = await make({ name: "B43 Artificer", at: [10, 9], system: { abilities: { int: { value: 18 } } } });
    await maker.actor.createEmbeddedDocuments("Item", [{ name: "Flash of Genius", type: "feat", system: { uses: { max: "3", spent: 0 } } }]);
    const msg = await postCheckCard(ally, { roll: { type: "save", key: "str" }, dc: 99, title: "B43 save", purpose: "selftest" });
    await rollCheck(msg, { dialog: { configure: false } });
    const rolled = await t.until(() => msg.getFlag(MODULE_ID, "check").result, "roll recorded", { timeout: 10000 });
    t.ok(openOptions(msg.getFlag(MODULE_ID, "check"), ally).some(o => o.trait.id === "flash-of-genius"), "Flash of Genius is offered");
    await useOption(msg, "flash-of-genius", maker.uuid);
    await t.until(() => msg.getFlag(MODULE_ID, "check").result.total === rolled.total + maker.actor.system.abilities.int.mod, "the total rose by the Intelligence modifier");
    t.ok(reactionUsed(maker), "the artificer's Reaction is used");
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
