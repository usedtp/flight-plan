/*
 * Self-test steps that use what a person uses: the bar buttons, card buttons and dialog windows,
 * dnd5e's own roll window and compendium effects, and a dark scene. Called by selftest.mjs.
 * In a pre-release dry run the bar and the card listeners on screen belong to the installed module,
 * so card buttons run this build's handler on the real button.
 */
import { MODULE_ID } from "./movement-log.mjs";
import { handlers } from "./cards.mjs";
import { remainingFor, speeds } from "./tokens.mjs";
import { executePlan, resolvePause, running } from "./execute.mjs";
import { savePlan } from "./plan.mjs";
import { isDisengaged, setDisengaged } from "./disengage.mjs";
import { reactionUsed } from "./reaction.mjs";
import { getOverride, onAllowRequest } from "./override.mjs";
import { postCheckCard } from "./checks.mjs";
import { cantOpportunityAttack, clearEffects, effectsOn, onHitMessage } from "./blocks.mjs";
import { ON_HIT } from "./block-traits.mjs";
import { compelledOf } from "./constraints.mjs";
import { setCompelled } from "./compel.mjs";
import { endHiding, hideOn, isHidden, setHidden } from "./hide.mjs";
import { canSee } from "./sight.mjs";
import { grappleOn } from "./grapple.mjs";
import { effectsEnabled } from "./fear.mjs";

const BAR = "#flight-plan-panel";
const dry = () => !!globalThis.flightPlanDryRun;
const pause = (ms = 150) => new Promise(r => setTimeout(r, ms));

/** Click a bar button. */
export async function press(t, name) {
  const button = await t.waitFor(() => document.querySelector(`${BAR} [data-fp="${name}"]:not([disabled])`),
    { message: `bar button "${name}" (bar shows: ${[...document.querySelectorAll(`${BAR} [data-fp]`)].map(b => b.dataset.fp).join(", ") || "nothing"})` });
  button.click();
}

/** Click a button on a chat card. Does not wait for what the button does. */
export async function cardButton(t, message, action) {
  ui.chat?.activate?.();
  const find = () => document.querySelector(`[data-message-id="${message.id}"] button[data-action="${action}"]`);
  const button = await t.waitFor(find, { message: `card button "${action}"` });
  const fn = dry() ? handlers[action] : null;
  if (fn) Promise.resolve(fn(message, button, button.closest(".flight-plan-card"), new MouseEvent("click")));
  else button.click();
}

/** Wait for a window, fill its named fields and press one of its buttons. */
export async function dialog(t, { title = null, button = "ok", fields = {} } = {}) {
  const wanted = () => [...foundry.applications.instances.values()].find(a => a.rendered && a.element
    && (title ? String(a.title ?? "").startsWith(title) : a.element.querySelector(`button[data-action="${button}"]`)));
  const app = await t.waitFor(wanted, { message: `window ${title ?? `with a "${button}" button`}` });
  try {
    for (const [name, value] of Object.entries(fields)) {
      const field = app.element.querySelector(`[name="${name}"]`);
      t.ok(field, `${app.title}: no field "${name}"`);
      if (field.type === "checkbox") field.checked = !!value;
      else field.value = String(value);
      if (field.tagName === "SELECT") t.equal(field.value, String(value), `${app.title}: "${name}" has no option "${value}"`);
    }
    const press = app.element.querySelector(`button[data-action="${button}"]`);
    t.ok(press, `${app.title}: no button "${button}"`);
    press.click();
    await t.waitFor(() => !app.rendered, { message: `${app.title} closed` });
  } finally {
    if (app.rendered) await app.close();
  }
}

export async function uiSteps(t, h) {
  const { ft, gt, fighter, goblin, fresh, view, feat, noPause, east, SQ } = h;
  const state = msg => msg.getFlag(MODULE_ID, "check");
  const newest = test => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") && test(m));
  const cardWith = (action, before) => t.waitFor(() => {
    const m = newest(x => x.content.includes(`data-action="${action}"`));
    return m && m.id !== before ? m : null;
  }, { timeout: 10000, message: `a new card with ${action}` });
  const lastWith = action => newest(x => x.content.includes(`data-action="${action}"`))?.id;
  const left = token => remainingFor(token, ["walk"]);
  const until = (fn, message) => t.waitFor(fn, { timeout: 10000, message });
  const where = token => `${token._source.x / SQ},${token._source.y / SQ}`;

  /** Select a token so the GM's bar is about it. */
  const select = async token => {
    view();
    canvas.tokens.activate();
    canvas.tokens.releaseAll();
    token.object.control({ releaseOthers: true });
    await pause();
  };
  const barStep = (name, fn) => t.step(`Bar: ${name}`, async () => {
    if (!game.settings.get(MODULE_ID, "enabled")) return;
    await fresh();
    await clearEffects(ft);
    await clearEffects(gt);
    await select(ft);
    await fn();
  });

  await barStep("5 ft and -5 ft change movement left", async () => {
    await press(t, "plus");
    await until(() => left(ft) === 35, `35 ft, got ${left(ft)}`);
    await press(t, "minus");
    await until(() => left(ft) === 30, `30 ft, got ${left(ft)}`);
  });

  await barStep("Drop prone, then Stand up for half Speed", async () => {
    await press(t, "drop");
    await until(() => fighter.statuses.has("prone"), "Prone");
    await select(ft);
    await press(t, "stand");
    await until(() => !fighter.statuses.has("prone"), "no longer Prone");
    await until(() => left(ft) === 15, `15 ft left, got ${left(ft)}`);
  });

  await barStep("Disengage on and off", async () => {
    await press(t, "disengage");
    await until(() => isDisengaged(ft), "Disengaged");
    await select(ft);
    await press(t, "disengage");
    await until(() => !isDisengaged(ft), "Disengaged removed");
  });

  await barStep("Reaction marks and gives back", async () => {
    if (!game.settings.get(MODULE_ID, "trackReactions")) return;
    await press(t, "reaction");
    await until(() => reactionUsed(ft), "Reaction used");
    await select(ft);
    await press(t, "reaction");
    await until(() => !reactionUsed(ft), "Reaction back");
  });

  await barStep("Override: Free move and Set movement left", async () => {
    await press(t, "override");
    await dialog(t, { title: "Override", fields: { free: true, left: 10 } });
    await until(() => getOverride(ft)?.free, "Free move set");
    await until(() => left(ft) === 10, `10 ft left, got ${left(ft)}`);
    await select(ft);
    await press(t, "override");
    await dialog(t, { title: "Override", fields: { free: false } });
    await until(() => !getOverride(ft), "override removed");
  });

  await barStep("Effects: Speed minus 10 ft, no Opportunity Attacks, remove all", async () => {
    if (!effectsOn()) return;
    await press(t, "effects");
    await dialog(t, { title: "Effects", fields: { what: "speed", preset: "", kind: "minus", feet: 10, until: "removed" } });
    await until(() => left(ft) === 20, `20 ft left, got ${left(ft)}`);
    await select(ft);
    await press(t, "effects");
    await dialog(t, { title: "Effects", fields: { what: "oa", until: "removed" } });
    await until(() => cantOpportunityAttack(ft), "no Opportunity Attacks");
    await select(ft);
    await press(t, "effects");
    await dialog(t, { title: "Effects", fields: { what: "clear" } });
    await until(() => !cantOpportunityAttack(ft) && left(ft) === 30, `all removed, ${left(ft)} ft left`);
  });

  await barStep("Compel: can't move, then back to automatic", async () => {
    if (!effectsEnabled()) return;
    try {
      await press(t, "compel");
      await dialog(t, { title: "Compel", fields: { kind: "stay", until: "removed" } });
      await until(() => compelledOf(ft)?.kind === "stay", "compelled to stay");
      await select(ft);
      await press(t, "compel");
      await dialog(t, { title: "Compel", fields: { kind: "auto" } });
      await until(() => compelledOf(ft)?.kind !== "stay", "automatic again");
    } finally { await setCompelled(ft, null); }
  });

  await barStep("Forced move: 10 ft east uses no movement", async () => {
    await press(t, "forced");
    await dialog(t, { title: "Forced move", fields: { preset: "", direction: "e", feet: 10 } });
    await until(() => ft._source.x === 3 * SQ, `2 squares east, at ${where(ft)}`);
    t.equal(left(ft), 30, "no movement used");
  });

  await barStep("Swap places costs 5 ft", async () => {
    const a = where(ft), b = where(gt);
    await press(t, "swap");
    await dialog(t, { title: "Swap places", fields: { other: gt.id, cost: true } });
    await until(() => where(ft) === b && where(gt) === a, `swapped: fighter ${where(ft)}, goblin ${where(gt)}`);
    await until(() => left(ft) === 25, `25 ft left, got ${left(ft)}`);
  });

  await barStep("Hide, the card's Stealth, Roll, Accept, then Made noise", async () => {
    if (!hideOn()) return;
    try {
      t.fixDice(0.22);
      const before = lastWith("fp-hide-ok");
      await press(t, "hide");
      const ask = await cardWith("fp-hide-ok", before);
      const checks = lastWith("fp-check-roll");
      await cardButton(t, ask, "fp-hide-ok");
      const check = await cardWith("fp-check-roll", checks);
      await cardButton(t, check, "fp-check-roll");
      await dialog(t, { button: "normal" });
      await until(() => state(check).result, "Stealth rolled");
      t.ok(state(check).result.success, `Stealth succeeds, total ${state(check).result.total}`);
      await cardButton(t, check, "fp-check-accept");
      await until(() => isHidden(ft), "Hiding");
      await select(ft);
      await press(t, "noise");
      await until(() => !isHidden(ft), "hiding ended");
    } finally {
      t.fixDice(0.53);
      await endHiding(ft, "self-test");
    }
  });

  // Card buttons.
  await t.step("Card: Ask to allow, Refuse and Allow", async () => {
    await fresh();
    const no = await onAllowRequest({ tokenUuid: ft.uuid, from: game.user.id });
    await cardButton(t, no, "fp-allow-no");
    await until(() => no.content.includes("GM: refused"), "card says refused");
    t.ok(!getOverride(ft), "no override after Refuse");
    const yes = await onAllowRequest({ tokenUuid: ft.uuid, from: game.user.id });
    await cardButton(t, yes, "fp-allow-yes");
    await until(() => getOverride(ft)?.allow, "Allow this plan set");
    t.ok(yes.content.includes("GM: allowed"), "card says allowed");
  });

  await t.step("Card: Advantage, then Success closes a check", async () => {
    await fresh();
    const msg = await postCheckCard(ft, { roll: { type: "ability", key: "str" }, dc: 10, title: "Test check", purpose: "selftest" });
    await cardButton(t, msg, "fp-check-adv");
    await until(() => state(msg).mode === "advantage", "Advantage set");
    await cardButton(t, msg, "fp-check-success");
    await until(() => state(msg).resolved, "closed");
    t.equal(state(msg).result.success, true, "a success");
  });

  await t.step("Card: It hit applies Shocking Grasp", async () => {
    if (!effectsOn()) return;
    await fresh();
    await clearEffects(gt);
    try {
      const before = lastWith("fp-hit");
      const name = ON_HIT.find(e => e.names.includes("Shocking Grasp")).names[0];
      await onHitMessage({ targets: [gt.uuid], source: fighter.uuid, name, known: false });
      const msg = await cardWith("fp-hit", before);
      await cardButton(t, msg, "fp-hit");
      await until(() => cantOpportunityAttack(gt), "goblin can't make Opportunity Attacks");
      await until(() => msg.content.includes("It hit."), "card says It hit");
    } finally { await clearEffects(gt); }
  });

  await t.step("Card: Sentinel Skip uses no Reaction, Grant uses it", async () => {
    await fresh();
    const sentinel = await feat(fighter, "Sentinel");
    try {
      let before = lastWith("fp-guard-skip");
      await setDisengaged(gt, true, "self-test");
      const first = await cardWith("fp-guard-skip", before);
      await cardButton(t, first, "fp-guard-skip");
      await until(() => first.content.includes("Skipped."), "card says Skipped");
      t.ok(!reactionUsed(ft), "no Reaction used");
      await setDisengaged(gt, false, "self-test");
      before = lastWith("fp-guard-skip");
      await setDisengaged(gt, true, "self-test");
      const second = await cardWith("fp-guard-skip", before);
      await cardButton(t, second, "fp-guard");
      await until(() => reactionUsed(ft), "Reaction used");
    } finally {
      await setDisengaged(gt, false, "self-test");
      await sentinel.delete();
    }
  });

  await t.step("Card: Search, Not found keeps hiding, Found ends it", async () => {
    if (!hideOn()) return;
    await fresh();
    await setHidden(ft, 16);
    try {
      let before = lastWith("fp-notfound");
      await goblin.rollSkill({ skill: "prc" }, { configure: false });
      const first = await cardWith("fp-notfound", before);
      await cardButton(t, first, "fp-notfound");
      await until(() => !first.content.includes('data-action="fp-found"'), "first card closed");
      t.ok(isHidden(ft), "still hidden");
      before = first.id;
      await goblin.rollSkill({ skill: "prc" }, { configure: false });
      const second = await t.waitFor(() => {
        const m = newest(x => x.content.includes('data-action="fp-found"'));
        return m && m.id !== before ? m : null;
      }, { timeout: 10000, message: "second Search card" });
      await cardButton(t, second, "fp-found");
      await until(() => !isHidden(ft), "found");
    } finally { await endHiding(ft, "self-test"); }
  });

  await rollSteps(t, h, { dialog, cardButton, state, until });
  await darkSteps(t, h, { until });

  await t.step("Disengage: a Cunning Action Disengage activity is detected", async () => {
    await fresh();
    const use = async (itemName, activityName) => {
      const [item] = await fighter.createEmbeddedDocuments("Item", [{
        name: itemName, type: "feat",
        system: { activities: { fptestdisengage1: { _id: "fptestdisengage1", type: "utility", name: activityName, activation: { type: "bonus" } } } }
      }]);
      try {
        await item.system.activities.get("fptestdisengage1").use({ subsequentActions: false, consume: false }, { configure: false });
        await until(() => isDisengaged(ft), `${itemName} sets Disengaged`);
      } finally {
        await setDisengaged(ft, false, "self-test");
        await item.delete();
      }
    };
    await use("Cunning Action", "Disengage");
    // Escape Artist: handled by grappling when it is on, by Disengage detection when it is off.
    // A dry run has the installed module's hooks, which do the first only.
    if (grappleOn() || !dry()) await use("Boon of Speed", "Escape Artist");
  });
}

/* -------------------------------------------- */
/*  dnd5e does the numbers                       */
/* -------------------------------------------- */

async function rollSteps(t, h, { dialog, cardButton, state, until }) {
  const { ft, fighter, fresh } = h;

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

  const speedStep = (name, add, expected, detail = () => "") => t.step(`Speed: ${name}`, async () => {
    await fresh();
    let undo = null;
    try {
      undo = await add();
      await until(() => Number(speeds(fighter).walk) === expected, `dnd5e walk ${expected}`)
        .catch(() => { throw new Error(`dnd5e walk ${expected}, got ${speeds(fighter).walk}. ${detail()}`); });
      await until(() => remainingFor(ft, ["walk"]) === expected, `Flight Plan ${expected} ft left, got ${remainingFor(ft, ["walk"])}`);
    } finally { await undo?.(); }
  });
  await speedStep("Slow halves 30 to 15", fromSpell("Slow", "Slowed"), 15);
  await speedStep("Longstrider makes it 40", fromSpell("Longstrider", "Longstrider"), 40);
  await speedStep("Ray of Frost makes it 20", fromSpell("Ray of Frost", "Reduced Movement"), 20);
  await speedStep("Hypnotic Pattern makes it 0", fromSpell("Hypnotic Pattern", "Hypnotized"), 0);
  let boots = null;
  const bootsState = () => JSON.stringify({
    equipped: boots?.system.equipped, attuned: boots?.system.attuned, identified: boots?.system.identified,
    effects: Array.from(boots?.effects ?? [], e => ({
      name: e.name, disabled: e.disabled, suppressed: e.isSuppressed, active: e.active, transfer: e.transfer,
      expired: e.duration?.expired, changes: e.system?.changes?.map(c => `${c.key} ${c.type} ${c.value}`).slice(0, 1)
    })),
    onActor: Array.from(fighter.appliedEffects ?? [], e => e.name)
  });
  await speedStep("Boots of Speed make it 60", async () => {
    [boots] = await t.items(fighter, "dnd5e.equipment24", ["Boots of Speed"]);
    await boots.update({ "system.equipped": true, "system.attuned": true });
    const effect = boots.effects.contents[0];
    t.ok(effect, "Boots of Speed have an effect");
    await effect.update({ disabled: false });
    return () => boots.delete();
  }, 60, bootsState);
}

/* -------------------------------------------- */
/*  A dark scene                                 */
/* -------------------------------------------- */

async function darkSteps(t, h, { until }) {
  const { ft, gt, goblin, fresh, view, noPause, east, SQ } = h;
  const scene = ft.parent;
  const before = { tokenVision: scene.tokenVision, "environment.globalLight.enabled": true, "environment.darknessLevel": scene.environment.darknessLevel };
  const senses = (key, range) => goblin.update({ [`system.attributes.senses.ranges.${key}`]: range });
  await scene.update({ tokenVision: true, "environment.globalLight.enabled": false, "environment.darknessLevel": 1 });
  try {
    await t.step("Dark: a goblin without special senses sees nothing and gets no Opportunity Attack", async () => {
      await fresh();
      await until(() => canSee(gt, ft) === false, `goblin can't see, got ${canSee(gt, ft)}`);
      await noPause([east(4)], 4, 5);
    });
    for (const [key, name] of [["darkvision", "Darkvision"], ["blindsight", "Blindsight"], ["truesight", "Truesight"]]) {
      await t.step(`Dark: with ${name} the goblin sees and the move pauses`, async () => {
        await fresh();
        let done = null;
        try {
          await senses(key, 60);
          await until(() => canSee(gt, ft) === true, `goblin sees with ${name}, got ${canSee(gt, ft)}`);
          const last = () => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") === "oa" && m.getFlag(MODULE_ID, "tokenUuid") === ft.uuid);
          const old = last()?.id;
          view();
          done = executePlan({ type: "submit", tokenUuid: ft.uuid, waypoints: [east(4)], planId: foundry.utils.randomID(), from: game.user.id });
          const msg = await t.waitFor(() => (last()?.id !== old ? last() : null), { timeout: 10000, message: "Opportunity Attack card" });
          t.ok(resolvePause(msg.getFlag(MODULE_ID, "planId"), "stop"), "stopped");
          await done;
          t.ok(ft._source.x < 4 * SQ, "stopped before the end");
        } finally {
          for (const planId of running.keys()) resolvePause(planId, "stop");
          await senses(key, 0);
          await savePlan(ft, []);
        }
      });
    }
  } finally {
    await scene.update(before);
  }
}
