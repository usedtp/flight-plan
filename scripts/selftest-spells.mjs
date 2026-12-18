/*
 * Flight Plan self-test: Spells and features that move or slow creatures, compelled movement, familiars and companions.
 * Called by selftest.mjs in the run order; shared helpers come in `h` (built once in selftest.mjs).
 */
import { addSpeedEffect, clearEffects, setAura } from "./blocks.mjs";
import { companionsOn } from "./companion-core.mjs";
import { setCompanion } from "./companions.mjs";
import { forcedMove } from "./forced.mjs";
import { PRESETS } from "./hold-core.mjs";
import { answerWhispers, onCommandMessage, onCompelSpell, setCompelled } from "./compel.mjs";
import { checkPath, compelledOf } from "./constraints.mjs";
import { setDisengaged } from "./disengage.mjs";
import { executePlan, resolvePause, running } from "./execute.mjs";
import { offerExtra, onReadiedMessage, onReadyMessage, readyEntries, readyOf } from "./extra.mjs";
import { cantReact } from "./blocks.mjs";
import { getOverride } from "./override.mjs";
import { descend } from "./falls.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { canSee } from "./sight.mjs";
import { getPlan, savePlan } from "./plan.mjs";
import { pricePlan } from "./pricing.mjs";
import { markReaction, reactionUsed } from "./reaction.mjs";
import { featherCasters, featureMovesOn, onDashMessage, onFeatherMessage } from "./spells.mjs";
import { guardiansOf } from "./strikes.mjs";
import { canReact, extraMoveOf, isTurnOf, ledger, origin, remainingFor, speedFor, speeds, tokenDistance, usedThisTurn } from "./tokens.mjs";
import { fallSettled } from "./compat.mjs";

/** Speed effects, Freedom of Movement, Spirit Guardians. */
export async function speedEffectSteps(t, h) {
  const { SQ, arrives, atXY: at, east, fighter, fresh, ft, goblin, gt, place, run, turnOf } = h;
  await t.step("a -15 ft Speed effect lasts until the start of the fighter's next turn", async () => {
    await fresh();
    await turnOf(gt);
    await turnOf(ft);
    await addSpeedEffect(gt, { kind: "minus", feet: 15, until: "sourceStart", source: ft });
    await t.until(() => speedFor(goblin, ["walk"]) === 15, "goblin Speed 15");
    await turnOf(gt);
    await turnOf(ft);
    await t.until(() => speedFor(goblin, ["walk"]) === 30, "goblin Speed back to 30", { timeout: 10000 });
  });

  await t.step("Freedom of Movement: magical slowing does not count", async () => {
    const made = await fighter.createEmbeddedDocuments("ActiveEffect", [
      { name: "Unrestricted Movement" },
      { name: "Test slow", system: { magical: true, changes: [{ key: "system.attributes.movement.bonus", type: "add", value: -10 }] } }
    ]);
    try { t.equal(speedFor(fighter, ["walk"]), 30, "Speed stays 30"); }
    finally { await fighter.deleteEmbeddedDocuments("ActiveEffect", made.map(e => e.id)); }
  });

  await t.step("Spirit Guardians: a path into the area stops at 15 ft of a Speed of 30", async () => {
    // The goblin stands 25 ft east, so the second square of the path is inside its 15 ft area.
    await fresh();
    await place(gt, 6, 5);
    try {
      await setAura(gt, "spirit-guardians", []);
      await run([{ x: 5 * SQ, y: 5 * SQ }]);
      await arrives(4, 5);
      await t.until(() => remainingFor(ft, ["walk"]) === 0, "no movement left", { timeout: 10000 });
    } finally {
      await clearEffects(gt);
      await savePlan(ft, []);
    }
  });
}

/** Frightened, Command, Halt, Fear, Dissonant Whispers. */
export async function compelSteps(t, h) {
  const { SQ, arrives, card, clear, east, effectOn, fighter, ft, goblin, gt, place, run, turnOf } = h;
  await t.step("Frightened: a step closer is not allowed; immunity lifts it", async () => {
    await clear();
    await place(gt, 6, 7);
    const effect = await effectOn(fighter, { name: "FP test fear", statuses: ["frightened"], origin: goblin.uuid });
    try {
      t.equal(pricePlan(ft, [east(5)]).end, 0, "closer is red");
      t.equal(pricePlan(ft, [east(0)]).end, 1, "away is fine");
      await fighter.update({ "system.traits.ci.value": ["frightened"] });
      t.equal(pricePlan(ft, [east(5)]).end, 4, "immune");
    } finally {
      await fighter.update({ "system.traits.ci.value": [] });
      await effect.delete();
    }
  });

  await t.step("Frightened: a teleport toward the source is blocked, allowed by the house rule; walking stays blocked", async () => {
    await clear();
    await place(gt, 6, 7);
    const was = [game.settings.get(MODULE_ID, "homebrew"), game.settings.get(MODULE_ID, "frightenedTeleport")];
    const effect = await effectOn(fighter, { name: "FP test fear", statuses: ["frightened"], origin: goblin.uuid });
    try {
      await game.settings.set(MODULE_ID, "homebrew", true);
      await game.settings.set(MODULE_ID, "frightenedTeleport", "block");
      const hop = [{ ...origin(ft), action: "blink" }, { ...east(5), action: "blink" }];
      t.equal(checkPath(ft, hop, { teleport: true }).stopBefore, 1, "block: refused"); // asserts: scripts/constraints.mjs:69
      await game.settings.set(MODULE_ID, "frightenedTeleport", "allow");
      t.equal(checkPath(ft, hop, { teleport: true }).stopBefore, null, "allow: a teleport passes");
      t.equal(pricePlan(ft, [east(5)]).end, 0, "allow: walking closer is still red");
    } finally {
      await game.settings.set(MODULE_ID, "homebrew", was[0]);
      await game.settings.set(MODULE_ID, "frightenedTeleport", was[1]);
      await effect.delete();
    }
  });

  await t.step("Command: Approach stops within 5 ft and ends the turn; gone the turn after", async () => {
    await clear();
    await place(gt, 6, 5);
    await turnOf(gt);
    await onCompelSpell({ what: "command", targets: [ft.uuid], source: goblin.uuid, spell: "Command", dc: 10 });
    const msg = await t.until(() => card("command"), "Command card");
    await onCommandMessage({ messageId: msg.id, word: "approach" });
    await turnOf(ft);
    await run([east(9)]);
    await arrives(5, 5);
    await t.until(() => remainingFor(ft, ["walk"]) === 0, "turn ended");
    await turnOf(gt);
    await t.until(() => !compelledOf(ft), "constraint gone", { timeout: 10000 });
    await savePlan(ft, []);
  });

  await t.step("Halt forbids moving; a Suggestion is only a warning", async () => {
    await clear();
    await setCompelled(ft, { kind: "stay" });
    t.equal(pricePlan(ft, [east(3)]).end, 0, "Halt");
    await setCompelled(ft, { kind: "toward", amber: true, point: { x: 12 * SQ, y: 5 * SQ } });
    const p = pricePlan(ft, [east(0)]);
    t.ok(p.end === 1 && p.amber.length, "amber and allowed");
    await setCompelled(ft, null);
  });

  await t.step("Fear adds the Dash, suggests a path away and forbids a step closer", async () => {
    await clear();
    await place(ft, 5, 5);
    await place(gt, 8, 5);
    await turnOf(gt);
    const effect = await effectOn(fighter, { name: "Fear", statuses: ["frightened"], origin: goblin.uuid });
    try {
      await turnOf(ft);
      await t.until(() => ledger(ft).bonus === 30, "Dash added", { timeout: 10000 });
      await t.until(() => getPlan(ft)?.legs[0].waypoints[0].x < 5 * SQ, "path suggested away", { timeout: 10000 });
      t.equal(pricePlan(ft, [east(6)]).end, 0, "closer is red");
    } finally {
      await effect.delete();
      await savePlan(ft, []);
    }
  });

  await t.step("Dissonant Whispers moves the goblin on the fighter's turn and uses its Reaction", async () => {
    await clear();
    await place(gt, 4, 5);
    await onCompelSpell({ what: "whispers", targets: [gt.uuid], source: fighter.uuid, spell: "Dissonant Whispers" });
    const msg = await t.until(() => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") === "whispers"), "card");
    await answerWhispers(msg, { dataset: { value: "failed" } });
    await t.until(() => gt._source.x > 4 * SQ, "goblin moved away", { timeout: 10000 });
    t.ok(reactionUsed(gt), "Reaction used");
  });

  // B43 28.1 L1: the "No Reactions" effect (Arms of Hadar in the PHB module) stops Reactions.
  // asserts: scripts/blocks.mjs cantReact (NO_REACTIONS row "No Reactions")
  await h.freshStep("B43 L1 a creature with the No Reactions effect can't react", async make => {
    const tok = await make({ name: "B43 No Reactions", at: [9, 9] });
    t.ok(!cantReact(tok), "free to react at first");
    await tok.actor.createEmbeddedDocuments("ActiveEffect", [{ name: "No Reactions" }]);
    await t.until(() => cantReact(tok) === "No Reactions", "the reason is No Reactions");
  });

  // B43 28.1 L8: Compelled Duel keeps the creature within 30 ft of the caster.
  // asserts: scripts/movement-core.mjs compelViolation (tether), scripts/constraints.mjs checkPath
  await h.freshStep("B43 L8 Compelled Duel: a plan 40 ft from the caster stops, 25 ft is fine", async make => {
    const { SQ } = h;
    const caster = await make({ name: "B43 Duel Caster", at: [1, 9] });
    const duelist = await make({ name: "B43 Duelist", at: [3, 9] });
    const [spell] = await caster.actor.createEmbeddedDocuments("Item", [{ name: "Compelled Duel", type: "spell" }]);
    await duelist.actor.createEmbeddedDocuments("ActiveEffect", [{ name: "Compelled", system: { origin: { actor: caster.actor.uuid, item: spell.uuid } } }]);
    await t.until(() => compelledOf(duelist)?.kind === "tether", "the duel is read as a tether");
    const at = col => ({ x: col * SQ, y: 9 * SQ, action: "walk" });
    const far = checkPath(duelist, [at(3), at(9)]);
    t.equal(far.stopBefore, 1, "40 ft from the caster is stopped");
    t.ok(/30 ft/.test(far.why ?? ""), `the reason names 30 ft: ${far.why}`);
    t.equal(checkPath(duelist, [at(3), at(6)]).stopBefore, null, "25 ft from the caster is allowed");
  });
}

/** Spells and features (0.16.0). */
export async function spellSteps(t, h) {
  const { SQ, arrives, card, clear, east, effectOn, fighter, fresh, ft, goblin, gt, held, noPause, run, turnOf, upright } = h;
  // Spells and features (0.16.0).
  if (featureMovesOn()) {
    await t.step("a Haste effect doubles Speed", async () => {
      await clear();
      const haste = await effectOn(fighter, { name: "Hasted", system: { changes: [{ key: "system.attributes.movement.multiplier", type: "multiply", value: 2 }] } });
      try { await t.until(() => remainingFor(ft, ["walk"]) === 60, () => `60 ft, got ${remainingFor(ft, ["walk"])}`); }
      finally { await haste.delete(); }
    });

    await t.step("Haste ending applies Lethargy under the house rule hasteLethargy auto; a Potion of Speed origin does not", async () => {
      await clear();
      const was = [game.settings.get(MODULE_ID, "homebrew"), game.settings.get(MODULE_ID, "hasteLethargy")];
      const lethargy = () => fighter.effects.filter(e => e.name === "Lethargy");
      try {
        await game.settings.set(MODULE_ID, "homebrew", true);
        await game.settings.set(MODULE_ID, "hasteLethargy", "auto");
        const potion = await effectOn(fighter, { name: "Hasted", origin: "Compendium.dnd5e.equipment24.Item.dmgPotionOfSpeed" });
        await potion.delete();
        // M44 ok: the hook has 600 ms to fire.
        await t.never(() => lethargy().length !== 0, "a Potion of Speed leaves no Lethargy", { ms: 600 });
        const haste = await effectOn(fighter, { name: "Hasted", origin: "Compendium.dnd5e.spells24.Item.phbsplHaste00000" });
        await haste.delete(); // asserts: scripts/spells.mjs:111
        await t.until(() => lethargy().length === 1, () => `Lethargy after Haste ended: ${fighter.effects.map(e => e.name)}`);
        t.ok(fighter.statuses.has("incapacitated"), "Incapacitated");
      } finally {
        await game.settings.set(MODULE_ID, "homebrew", was[0]);
        await game.settings.set(MODULE_ID, "hasteLethargy", was[1]);
        await h.dropEffects(fighter, e => e.name === "Lethargy" || e.name === "Hasted");
      }
    });

    await t.step("Withdraw: 15 ft away from an enemy, no Opportunity Attack, no movement used", async () => {
      await fresh();
      await offerExtra(ft, "withdraw");
      t.equal(remainingFor(ft, ["walk"]), 15, "half Speed");
      await noPause([east(4)], 4, 5);
      await t.until(() => !extraMoveOf(ft) && remainingFor(ft, ["walk"]) === 30, () => `30 ft still left, got ${remainingFor(ft, ["walk"])}`, { timeout: 10000 });
    });

    await t.step("Ready: the held path runs on the goblin's turn and uses the Reaction", async () => {
      await clear();
      try {
        await savePlan(ft, [{ waypoints: [east(3)] }]);
        await onReadyMessage({ tokenUuid: ft.uuid, from: game.user.id, trigger: "self-test", waypoints: [east(3)] });
        t.ok(readyOf(ft), "held");
        await turnOf(gt);
        await onReadiedMessage({ tokenUuid: ft.uuid, from: game.user.id });
        await arrives(3, 5);
        await t.until(() => reactionUsed(ft), "Reaction used", { timeout: 10000 });
        t.ok(!readyOf(ft), "readied move spent");
      } finally { await savePlan(ft, []); }
    });

    await t.step("Feather Fall via familiar: a faller only the caster's owl sees is offered with the rule on and a fresh look, not with no look or an old one", async () => {
      // asserts: scripts/spells.mjs:128 (featherSees), scripts/familiar-sight.mjs:73 (seesFor), scripts/familiar-sight.mjs:60 (fresh)
      await clear();
      const scene = ft.parent;
      const was = { tokenVision: scene.tokenVision, light: scene.environment.globalLight.enabled, dark: scene.environment.darknessLevel, homebrew: game.settings.get(MODULE_ID, "homebrew"), rule: game.settings.get(MODULE_ID, "familiarSight"), x: ft._source.x, y: ft._source.y, gx: gt._source.x, gy: gt._source.y };
      const [spell] = await goblin.createEmbeddedDocuments("Item", [{ name: "Feather Fall", type: "spell" }]);
      const owlActor = await t.actor({ name: "Test Fall Owl", type: "npc", system: { attributes: { hp: { value: 2, max: 2 }, senses: { ranges: { darkvision: 120 } } } },
        flags: { [MODULE_ID]: { companion: { owner: goblin.uuid, type: "familiar" } } }, prototypeToken: { actorLink: true, disposition: -1 } });
      const owl = await t.token(owlActor, { x: 4 * SQ, y: 5 * SQ });
      const offered = () => featherCasters(ft).some(c => c.id === gt.id);
      const look = async o => { await goblin.unsetFlag(MODULE_ID, "seeingThrough"); if (o) await goblin.setFlag(MODULE_ID, "seeingThrough", { familiar: owl.id, round: game.combat.round, turn: game.combat.turn, combat: o.combat }); };
      try {
        await scene.update({ tokenVision: true, "environment.globalLight.enabled": false, "environment.darknessLevel": 1 });
        await game.settings.set(MODULE_ID, "homebrew", true);
        await game.settings.set(MODULE_ID, "familiarSight", "both");
        await ft.update({ x: 5 * SQ, y: 5 * SQ }, { animate: false }); await gt.update({ x: 1 * SQ, y: 5 * SQ }, { animate: false });
        await turnOf(ft); // off the caster's turn: the Bonus Action rule reads the flag
        await look(null);
        t.equal(canSee(gt, ft), false, "the caster alone can't see the faller in the dark");
        t.equal(canSee(owl, ft), true, "the owl does");
        t.ok(!offered(), "no look yet: not offered");
        await look({ combat: game.combat.id });
        t.ok(offered(), "a look from the caster's last turn: offered");
        await look({ combat: "an-old-combat" });
        t.ok(!offered(), "a look from another combat: not offered");
        await look({ combat: game.combat.id });
        await game.settings.set(MODULE_ID, "familiarSight", "off");
        t.ok(!offered(), "rule off: not offered");
      } finally {
        await scene.update({ tokenVision: was.tokenVision, "environment.globalLight.enabled": was.light, "environment.darknessLevel": was.dark });
        await game.settings.set(MODULE_ID, "homebrew", was.homebrew);
        await game.settings.set(MODULE_ID, "familiarSight", was.rule);
        await goblin.unsetFlag(MODULE_ID, "seeingThrough");
        await owl.delete(); await owlActor.delete(); await spell.delete();
        await ft.update({ x: was.x, y: was.y }, { animate: false }); await gt.update({ x: was.gx, y: was.gy }, { animate: false });
      }
    });

    await t.step("Feather Fall: the fall card offers it; the faller lands with no damage and not Prone", async () => {
      await clear();
      if (game.settings.get("dnd5e", "disableFalling")) return;
      const [spell] = await goblin.createEmbeddedDocuments("Item", [{ name: "Feather Fall", type: "spell" }]);
      const hp = fighter.system.attributes.hp.value;
      try {
        await run([east(2, 5, { elevation: 20 })]);
        const msg = await t.until(() => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") === "fall"
          && m.getFlag(MODULE_ID, "tokenUuid") === ft.uuid && m.content.includes("fp-feather")), "fall card with Feather Fall", { timeout: 10000 });
        await onFeatherMessage({ tokenUuid: ft.uuid, caster: gt.uuid, messageId: msg.id, from: game.user.id });
        t.equal(ft.getFlag(MODULE_ID, "slowFall"), 60, "slow fall");
        t.ok(reactionUsed(gt), "caster's Reaction used");
        await descend(ft);
        await t.until(() => ft._source.elevation === 0, "landed", { timeout: 10000 });
        await fallSettled(fighter);
        await t.until(() => !fighter.statuses.has("falling"), "Falling removed", { timeout: 5000 });
        t.equal(fighter.system.attributes.hp.value, hp, "no damage");
        t.ok(!fighter.statuses.has("prone"), "not Prone");
      } finally {
        if (ft._source.elevation) await ft.update({ elevation: 0 }, { animate: false });
        await fallSettled(fighter);
        await upright();
        await spell.delete();
        await ft.unsetFlag(MODULE_ID, "slowFall");
        await savePlan(ft, []);
      }
    });
  }
}

/** Familiars and beast companions (0.17.0). */
export async function companionSteps(t, h) {
  const { SQ, atXY: at, card, clear, combat, east, fighter, fresh, ft, gt, noPause, view, turnOrder } = h;
  if (companionsOn()) {
    await t.step("a familiar can't attack: leaving its reach does not pause", async () => {
      await clear();
      await fresh();
      await setCompanion(gt, fighter.uuid, "familiar");
      try {
        await noPause([east(4)], 4, 5);
        const note = await t.until(() => card("oaskip"), "No Opportunity Attack card", { timeout: 10000 });
        t.ok(note.content.includes("familiar"), `card says familiar: ${note.content}`); // M13 ok: note is the waited card itself, its content is set when it is created
      } finally {
        await setCompanion(gt, null, "");
        await savePlan(ft, []);
      }
    });

    await t.step("a beast companion: right after its owner, moves on the owner's turn, its entry is passed over", async () => {
      await clear();
      const wolf = await t.actor({
        name: "Test Wolf", type: "npc",
        system: { attributes: { movement: { walk: 40 }, hp: { value: 11, max: 11 } } },
        prototypeToken: { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY }
      });
      const wt = await t.token(wolf, { x: 8 * SQ, y: 2 * SQ });
      const [cb] = await combat.createEmbeddedDocuments("Combatant", [{ tokenId: wt.id, sceneId: wt.parent.id, actorId: wt.actorId, initiative: 1 }]);
      const now = () => combat.combatant?.token?.name;
      const turn = async (step, token) => {
        view();
        await combat[step]();
        view();
        await t.until(() => combat.combatant?.tokenId === token.id, () => `${token.name}'s turn, got ${now()}`, { timeout: 10000 });
      };
      try {
        await setCompanion(wt, fighter.uuid, "beast");
        const order = turnOrder;
        await t.until(() => combat.turns.findIndex(c => c.id === cb.id) === combat.turns.findIndex(c => c.tokenId === ft.id) + 1, () => `wolf right after the fighter, got ${order()}`, { timeout: 10000 });
        t.equal(now(), ft.name, "still the fighter's turn");
        t.ok(isTurnOf(wt), "the wolf can move on the fighter's turn");
        view();
        await executePlan({ type: "submit", tokenUuid: wt.uuid, waypoints: [east(10, 2)], planId: foundry.utils.randomID(), from: game.user.id });
        await t.until(() => wt._source.x === 10 * SQ, "wolf 2 squares east", { timeout: 15000 });
        await t.until(() => remainingFor(wt, ["walk"]) === 30, () => `30 ft left, got ${remainingFor(wt, ["walk"])}`, { timeout: 10000 });
        t.equal(remainingFor(ft, ["walk"]), 30, "the fighter's movement is its own");
        await markReaction(wt, "self-test");
        await turn("nextTurn", gt);
        await turn("previousTurn", ft);
        await turn("nextTurn", gt);
        await turn("nextTurn", ft);
        await t.until(() => !reactionUsed(wt) && remainingFor(wt, ["walk"]) === 40, () => `wolf reset at the fighter's turn: Reaction ${reactionUsed(wt)?.what ?? "free"}, ${remainingFor(wt, ["walk"])} ft`, { timeout: 10000 });
        await fighter.toggleStatusEffect("incapacitated", { active: true });
        t.ok(!isTurnOf(wt), "owner Incapacitated: not on the fighter's turn");
        await turn("nextTurn", wt);
      } finally {
        if (fighter.statuses.has("incapacitated")) await fighter.toggleStatusEffect("incapacitated", { active: false });
        await setCompanion(wt, null, "");
        await combat.deleteEmbeddedDocuments("Combatant", [cb.id]);
        view();
      }
    });
  }
}

/** Spell areas on the map (B97, 05c section 19): dnd5e's own cast Region, removed when the spell ends, counted in combat. */
export async function areaSteps(t, h) {
  const { SQ, combat, fighter, ft, goblin, gt, scene, turnOf, view } = h;
  const Placement = () => dnd5e.canvas.TemplatePlacement;
  const areaActivity = item => Array.from(item.system.activities).find(a => a.target?.template?.type);
  // Only the player's map clicks are replaced: dnd5e builds the Region from the activity as a cast does (M12).
  const placedAt = async (token, fn) => {
    const place0 = Placement().place;
    Placement().place = async () => [{ type: "circle", x: token._source.x + SQ / 2, y: token._source.y + SQ / 2, radius: 2 * SQ, rotation: 0 }];
    try { return await fn(); } finally { Placement().place = place0; }
  };
  const spell = async (actor, name) => (await t.items(actor, "dnd5e.spells24", [name]))[0];
  const place = async (item, token) => {
    const [region] = await placedAt(token, () => Placement().fromActivity(areaActivity(item))) ?? [];
    t.equal(region?.documentName, "Region", `${item.name} makes a Region`);
    return region;
  };
  // A whole use, so dnd5e starts the Concentration before it makes the Region.
  const use = async (item, token) => {
    const results = await placedAt(token, () => areaActivity(item).use({ subsequentActions: false, consume: false }, { configure: false }));
    const region = results?.templates?.[0]; // M40 ok: the usage results' templates are the Regions dnd5e returned
    t.equal(region?.documentName, "Region", `${item.name} makes a Region: ${JSON.stringify(results?.templates)}`); // M40 ok: the same returned Regions, in the failure message
    return region;
  };
  const state = id => {
    const r = scene.regions.get(id);
    return r ? `name "${r.name}", flight-plan ${JSON.stringify(r.flags?.["flight-plan"])}` : "no Region";
  };
  const stored = region => t.until(() => scene.regions.get(region.id)?.flags?.["flight-plan"]?.area, "the area is stored", { timeout: 5000 })
    .catch(err => { throw new Error(`${err.message}; ${state(region.id)}`); });
  const named = (region, name) => t.until(() => scene.regions.get(region.id)?.name === name, () => `name "${name}"`, { timeout: 5000 })
    .catch(err => { throw new Error(`${err.message}; round ${combat.round} turn ${combat.combatant?.token?.name}; ${state(region.id)}`); });
  const gone = region => t.until(() => !scene.regions.get(region.id), "the area is removed", { timeout: 5000 })
    .catch(err => { throw new Error(`${err.message}; round ${combat.round} turn ${combat.combatant?.token?.name}; ${state(region.id)}`); });
  const concentrating = actor => Array.from(actor.effects).filter(e => e.statuses.has("concentrating"));
  const regionIds = () => Array.from(scene.regions, r => r.id);
  // Each step deletes its Regions, Concentration and spells, and says nothing of them is left (Gate 10).
  const areaStep = (name, fn) => t.step(name, async () => {
    const before = regionIds();
    const items = [];
    let failed = false;
    try {
      view();
      await turnOf(ft);
      await fn(async (actor, spellName) => { const item = await spell(actor, spellName); items.push(item); return item; });
    } catch (err) {
      failed = true;
      throw err;
    } finally {
      const made = regionIds().filter(id => !before.includes(id));
      for (const id of made) await scene.regions.get(id)?.delete();
      for (const actor of [fighter, goblin]) await t.dropEffects(actor, e => e.statuses.has("concentrating"));
      for (const item of items) await item.actor?.items.get(item.id)?.delete();
      if (!failed) {
        t.equal(regionIds().filter(id => !before.includes(id)).length, 0, "no Region left");
        t.equal(concentrating(fighter).length + concentrating(goblin).length, 0, "no Concentration left");
        t.equal(items.filter(i => i.actor?.items.has(i.id)).length, 0, "no spell left");
        t.equal(game.combat?.id, combat.id, "the test combat is still shown");
      }
    }
  });

  await areaStep("Area: instantaneous goes at turn end", async add => {
    const item = await add(fighter, "Burning Hands");
    const [hand] = await scene.createEmbeddedDocuments("Region", [{ name: "Hand-made area", shapes: [{ type: "circle", x: 12 * SQ, y: 2 * SQ, radius: SQ }] }]);
    const region = await place(item, ft);
    const area = await stored(region);
    t.equal(area.end?.at, "turnEnd", `end: ${JSON.stringify(area)}`);
    t.equal(area.baseName, `${item.name} [${game.user.name}]`, `base name: ${JSON.stringify(area)}`);
    await named(region, `${area.baseName}: ends this turn`);
    t.equal(scene.regions.get(hand.id).flags?.["flight-plan"], undefined, `hand-made area untouched: ${state(hand.id)}`);
    view();
    await combat.nextTurn();
    await gone(region);
    t.ok(scene.regions.get(hand.id), "the hand-made area stays");
  });

  await areaStep("Area: Grease counts rounds", async add => {
    const item = await add(fighter, "Grease");
    const round = combat.round;
    const region = await place(item, ft);
    const area = await stored(region);
    const base = area.baseName;
    await named(region, `${base}: 10 rounds (1 min) left`);
    await turnOf(gt);
    await turnOf(ft);
    t.equal(combat.round, round + 1, "the next round");
    await named(region, `${base}: 9 rounds (54 s) left`);
    const turn = combat.turns.findIndex(c => c.tokenId === ft.id);
    await combat.update({ round: round + 9, turn });
    view();
    await named(region, `${base}: 1 round (6 s) left`);
    await combat.update({ round: round + 10, turn });
    view();
    await gone(region);
  });

  await areaStep("Area: Concentration ends it", async add => {
    const web = await add(fighter, "Web");
    const fog = await add(goblin, "Fog Cloud");
    const webArea = await use(web, ft);
    const fogArea = await use(fog, gt);
    await stored(webArea);
    await stored(fogArea);
    t.equal(concentrating(fighter).length, 1, `the fighter concentrates: ${Array.from(fighter.effects, e => e.name)}`);
    await fighter.endConcentration();
    await gone(webArea);
    t.ok(scene.regions.get(fogArea.id), `the other caster's area stays: ${state(fogArea.id)}`);
    t.equal(concentrating(goblin).length, 1, "the goblin still concentrates");
  });

  await areaStep("Area: GM deletes the Concentration effect", async add => {
    const web = await add(fighter, "Web");
    const region = await use(web, ft);
    await stored(region);
    const [effect] = concentrating(fighter);
    t.equal(effect?.flags?.dnd5e?.item?.uuid, web.uuid, `Concentration on Web: ${JSON.stringify(effect?.flags?.dnd5e)}`);
    t.ok(scene.regions.get(region.id), "the area is there before the effect is deleted");
    await effect.delete();
    await gone(region);
  });

  await t.step("Area: out of combat no count", async () => {
    const before = regionIds();
    const hermit = await t.actor({
      name: "Test Hermit", type: "character",
      system: { attributes: { movement: { walk: 30 }, hp: { value: 8, max: 8 } } },
      prototypeToken: { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY }
    });
    let token = null;
    try {
      token = await t.token(hermit, { x: 12 * SQ, y: 1 * SQ });
      const item = await spell(hermit, "Grease");
      view();
      t.ok(combat.started && !combat.combatants.find(c => c.tokenId === token.id), "a combat runs and the caster is not in it");
      const region = await place(item, token);
      const area = await stored(region);
      t.equal(area.end, null, `no count: ${JSON.stringify(area)}`);
      t.equal(scene.regions.get(region.id).name, `${item.name} [${game.user.name}]`, "dnd5e's own name");
      await h.safeAdvance(t, 120, async () => {
        await t.never(() => !scene.regions.get(region.id), "the area was removed (it must stay)", { ms: 1500 });
      });
    } finally {
      for (const id of regionIds().filter(id => !before.includes(id))) await scene.regions.get(id)?.delete();
      await token?.delete();
    }
    t.equal(regionIds().filter(id => !before.includes(id)).length, 0, "no Region left");
    t.ok(!token || !scene.tokens.get(token.id), "no extra token left");
  });
  /* ---- What areas and spell walls do to a move, and token size (05e 28.3). ---- */

  const { cardButton, clear, east, effectOn, ids, newCard, run, setSpeeds, sits } = h;
  // Each step deletes its areas, walls, effects and cards, and puts Speed and turn order back.
  const mapStep = (name, fn) => t.step(name, async () => {
    const before = regionIds();
    const walls = new Set(Array.from(scene.walls, w => w.id));
    const messages = ids();
    await clear();
    try { await fn(); }
    finally {
      for (const planId of running.keys()) resolvePause(planId, "stop");
      await t.dropEffects(fighter, e => e.name === "Large Form");
      for (const id of regionIds().filter(id => !before.includes(id))) await scene.regions.get(id)?.delete();
      const made = Array.from(scene.walls, w => w.id).filter(id => !walls.has(id));
      if (made.length) await scene.deleteEmbeddedDocuments("Wall", made);
      const posted = game.messages.contents.filter(m => !messages.has(m.id) && m.flags?.["flight-plan"]).map(m => m.id);
      if (posted.length) await ChatMessage.deleteDocuments(posted);
      await savePlan(ft, []);
      await savePlan(gt, []);
      view();
    }
  });
  // A hand-made area named after the spell, over whole columns of one row.
  const region = async (name, col, row = 5, cols = 1, rows = 1) => {
    const [r] = await scene.createEmbeddedDocuments("Region", [{
      name, shapes: [{ type: "rectangle", x: col * SQ, y: row * SQ, width: cols * SQ, height: rows * SQ }]
    }]);
    await t.until(() => r.polygonTree?.testPoint({ x: (col + 0.5) * SQ, y: (row + 0.5) * SQ }), () => `${name} covers column ${col}`, { timeout: 5000 });
    return r;
  };
  const where = doc => `${doc.name} at ${doc._source.x / SQ},${doc._source.y / SQ}, ${doc._source.width} wide`;

  // asserts: scripts/pricing.mjs:240
  await mapStep("Area: a cast Plant Growth costs 4 ft a foot (10 ft inside is 40)", async () => {
    const item = await spell(fighter, "Plant Growth");
    const placing = Placement().place;
    // Covers the centres of columns 2 and 3 only.
    Placement().place = async () => [{ type: "circle", x: 3 * SQ, y: 5.5 * SQ, radius: 1.2 * SQ, rotation: 0 }];
    try {
      const [cast] = await Placement().fromActivity(areaActivity(item)) ?? [];
      t.equal(cast?.documentName, "Region", "Plant Growth makes a Region");
      await stored(cast);
      await setSpeeds(fighter, { walk: 60 });
      await t.until(() => remainingFor(ft, ["walk"]) === 60, () => `${remainingFor(ft, ["walk"])} ft left`);
      t.equal(pricePlan(ft, [east(3)]).cost, 40, `cost: ${JSON.stringify(pricePlan(ft, [east(3)]).costs)}; ${state(cast.id)}`);
      await run([east(3)]);
      await sits(ft, 3, 5);
      await t.until(() => usedThisTurn(ft) === 40, () => `${usedThisTurn(ft)} ft used`, { timeout: 10000 });
    } finally {
      Placement().place = placing;
      await setSpeeds(fighter, { walk: 30 });
      await fighter.items.get(item.id)?.delete();
    }
  });

  // asserts: scripts/spell-areas.mjs:294
  await mapStep("Area: a cast Grease is Difficult Terrain", async () => {
    const item = await spell(fighter, "Grease");
    try {
      const cast = await place(item, ft);
      await stored(cast);
      await t.until(() => Array.from(scene.regions.get(cast.id)?.behaviors ?? []).some(b => b.type === "dnd5e.difficultTerrain"),
        () => `behaviours: ${Array.from(scene.regions.get(cast.id)?.behaviors ?? [], b => b.type)}`, { timeout: 5000 });
    } finally { await fighter.items.get(item.id)?.delete(); }
  });

  // asserts: scripts/spell-areas.mjs:385
  await mapStep("Area: Cloudkill moves 10 ft away at its caster's turn start", async () => {
    const [cloud] = await scene.createEmbeddedDocuments("Region", [{
      name: "Cloudkill", flags: { dnd5e: { origin: gt.uuid } },
      shapes: [{ type: "rectangle", x: 12 * SQ, y: 2 * SQ, width: SQ, height: SQ }]
    }]);
    await t.until(() => scene.regions.get(cloud.id)?.flags?.["flight-plan"]?.casterAt, () => state(cloud.id), { timeout: 5000 });
    await turnOf(gt);
    // The goblin is straight south of it, so it goes 2 squares north.
    await t.until(() => scene.regions.get(cloud.id)?.shapes[0].y === 0,
      () => `shape ${JSON.stringify(scene.regions.get(cloud.id)?.shapes[0])}; goblin ${where(gt)}`, { timeout: 10000 });
    t.equal(scene.regions.get(cloud.id).shapes[0].x, 12 * SQ, "no sideways move");
  });

  // asserts: scripts/execute.mjs:182 scripts/execute.mjs:246 scripts/spell-areas.mjs:214
  await mapStep("Area: a move into Moonbeam stops on its first square for the save, then goes on", async () => {
    const moon = await region("Moonbeam", 10, 8);
    await turnOf(gt);
    t.equal(pricePlan(gt, [east(8, 8)]).amber.includes("Enters Moonbeam: Con save"), true, `notes: ${pricePlan(gt, [east(8, 8)]).amber}`);
    const before = ids();
    const done = run([east(8, 8)], { tokenUuid: gt.uuid });
    const pause = await newCard(before, "areapause");
    await sits(gt, 10, 8);
    const save = await t.until(() => game.messages.contents.find(m => !before.has(m.id) && m.getFlag(MODULE_ID, "check")?.data?.regionId === moon.id),
      () => `no save card; ${where(gt)}`, { timeout: 10000 });
    t.equal(save.getFlag(MODULE_ID, "check").roll.key, "con", "a Constitution save");
    await cardButton(t, pause, "fp-continue");
    await done;
    await sits(gt, 8, 8);
  });

  // asserts: scripts/pricing.mjs:198 scripts/spell-areas.mjs:75
  await mapStep("Wall of Force cuts the plan and the move at its edge", async () => {
    await region("Wall of Force", 3);
    const plan = pricePlan(ft, [east(5)]);
    t.equal(plan.barrier?.name, "Wall of Force", `barrier: ${JSON.stringify(plan.barrier)}, end ${plan.end}, cost ${plan.cost}`);
    await run([east(5)]);
    await sits(ft, 2, 5);
  });

  // asserts: scripts/pricing.mjs:198 scripts/spell-areas.mjs:75
  await mapStep("Antilife Shell stops the goblin, not an Undead one", async () => {
    await region("Antilife Shell", 3, 5, 2);
    await gt.update({ x: 8 * SQ, y: 5 * SQ }, { animate: false });
    await sits(gt, 8, 5);
    await turnOf(gt);
    t.equal(pricePlan(gt, [east(3)]).barrier?.name, "Antilife Shell", `type ${goblin.system.details.type.value}`);
    const was = goblin.system.details.type.value;
    try {
      await goblin.update({ "system.details.type.value": "undead" });
      t.equal(pricePlan(gt, [east(3)]).barrier, null, "an Undead passes");
    } finally { await goblin.update({ "system.details.type.value": was }); }
  });

  // asserts: scripts/execute.mjs:164
  await mapStep("Prismatic Wall: a move from right beside it still posts the pass card", async () => {
    await region("Prismatic Wall", 2);
    const before = ids();
    await run([east(3)]);
    const card = await newCard(before, "barrier");
    t.ok(card.content.includes("Prismatic Wall"), card.content); // M13 ok: card is the new card the wait returned
    await sits(ft, 1, 5);
  });

  const large = () => effectOn(fighter, { name: "Large Form", system: { changes: [{ key: "system.traits.size", type: "override", value: "lg" }] } });
  const widthIs = width => t.until(() => ft._source.width === width && ft._source.height === width, () => `width ${width}; ${where(ft)}, size ${fighter.system.traits.size}`, { timeout: 10000 });

  // asserts: scripts/size.mjs:66
  await mapStep("Large Form makes the token 2 by 2, and it shrinks back in place", async () => {
    // A wall on the fighter's right: the only fit is one square to the left.
    await scene.createEmbeddedDocuments("Wall", [{ c: [2 * SQ, 3 * SQ, 2 * SQ, 8 * SQ] }]);
    const y = ft._source.y;
    const effect = await large();
    t.equal(fighter.system.traits.size, "lg", "the sheet says Large");
    await widthIs(2);
    await t.until(() => ft._source.x === 0 && ft._source.y === y, () => `moved off the wall: ${where(ft)}`, { timeout: 10000 });
    await effect.delete();
    await widthIs(1);
    t.equal(`${ft._source.x},${ft._source.y}`, `0,${y}`, "the same top-left corner");
  });

  // asserts: scripts/size.mjs:59
  await mapStep("Large Form with no room leaves the token and says so", async () => {
    await scene.createEmbeddedDocuments("Wall", [1, 2].map(line => ({ c: [line * SQ, 3 * SQ, line * SQ, 8 * SQ] })));
    const before = ids();
    await large();
    const msg = await newCard(before, "noroom");
    t.ok(msg.content.includes("No room for Large Form here"), msg.content); // M13 ok: msg is the new card the wait returned
    t.ok(msg.content.includes("grew anyway"), msg.content); // M13 ok: the same new card
    await widthIs(2);
  });

}

/** Spells, features and companions through the bar, cards and windows. */
export async function spellUiSteps(t, h) {
  const { BAR, SQ, ally: at, barStep, cardButton, clickMap, combat, dialog, dropEffects, east, effectOn, feat, fighter, ft, goblin, gt, ids, messages, newCard, parkAlly, picker, pickCreature, pickUse, place, plan, press, run, scene, selectToken: select, cleanStep: step, turnOf, until, untarget, useActivity, view, whereLeft: where } = h;
  /* ---- Spells and features (0.16.0) ---- */

  await barStep("Bar: Extra move menu, then the card's Skip", async () => {
    const before = ids();
    await press(t, "extramove");
    await dialog(t, { title: "Extra move", fields: { move: "withdraw" } });
    await until(() => extraMoveOf(ft)?.id === "withdraw", "Withdraw offered");
    const card = await newCard(before, "extramove");
    await cardButton(t, card, "fp-x-skip");
    await until(() => !extraMoveOf(ft), "skipped");
  }, { on: featureMovesOn() });

  await step("Using Inspiring Movement offers the move; the ally picker gives one to the ally", async () => {
    await place(at, 3, 3);
    const [item] = await fighter.createEmbeddedDocuments("Item", [{
      name: "Inspiring Movement", type: "feat",
      system: { activities: { fptestinspire001: { _id: "fptestinspire001", type: "utility", activation: { type: "reaction" } } } }
    }]);
    try {
      // Using it marks the Reaction, so the GM's Allow anyway may be needed first.
      const before = ids();
      await item.system.activities.get("fptestinspire001").use({ subsequentActions: false, consume: false }, { configure: false });
      await newCard(before, "extramove", m => m.getFlag(MODULE_ID, "tokenUuid") === ft.uuid);
      // The newest card is the one to press: Allow anyway, or the Ally button once allowed.
      const newestOffer = () => messages().findLast(m => !before.has(m.id) && m.getFlag(MODULE_ID, "kind") === "extramove");
      let card = await until(() => /fp-x-(allow|ally)/.test(newestOffer()?.content ?? "") && newestOffer(), () => `an Allow anyway or Ally button: ${newestOffer()?.content}`);
      if (card.content.includes("fp-x-allow")) {
        const middle = ids();
        await cardButton(t, card, "fp-x-allow");
        card = await newCard(middle, "extramove", m => m.content.includes("fp-x-ally"));
      }
      t.ok(card.content.includes("fp-x-ally"), `Ally button: ${card.content}`);
      await cardButton(t, card, "fp-x-ally");
      await dialog(t, { title: "Inspiring Movement", fields: { who: at.uuid } });
      await until(() => extraMoveOf(at)?.id === "inspiring-ally", "ally has the move");
    } finally {
      if (at.getFlag(MODULE_ID, "extraMove")) await at.unsetFlag(MODULE_ID, "extraMove");
      if (ft.getFlag(MODULE_ID, "extraMove")) await ft.unsetFlag(MODULE_ID, "extraMove");
      await item.delete();
      await parkAlly();
    }
  }, { on: featureMovesOn() });

  await step("Forceful Blow: the move goes only toward the target", async () => {
    await place(gt, 6, 5);
    const [item] = await fighter.createEmbeddedDocuments("Item", [{
      name: "Forceful Blow", type: "feat",
      system: { activities: { fptestforceful01: { _id: "fptestforceful01", type: "utility", activation: { type: "special" } } } }
    }]);
    try {
      t.target(gt);
      await item.system.activities.get("fptestforceful01").use({ subsequentActions: false, consume: false }, { configure: false });
      await until(() => extraMoveOf(ft)?.toward === gt.id, () => JSON.stringify(extraMoveOf(ft)));
      await until(() => pricePlan(ft, [east(3)]).why === null, () => `toward is allowed: ${pricePlan(ft, [east(3)]).why}`);
      await until(() => /straight toward/.test(pricePlan(ft, [east(0)]).why ?? ""), () => `away is red: ${pricePlan(ft, [east(0)]).why}`);
    } finally {
      if (ft.getFlag(MODULE_ID, "extraMove")) await ft.unsetFlag(MODULE_ID, "extraMove");
      await item.delete();
    }
  }, { on: featureMovesOn() });

  await barStep("Bar: Dash picks a Speed; Charger adds 10 ft; Speedy ignores Difficult Terrain", async () => {
    const fly = fighter.system.attributes.movement.fly ?? 0;
    await fighter.update({ "system.attributes.movement.fly": 30 });
    const charger = await feat(fighter, "Charger");
    const speedy = await feat(fighter, "Speedy");
    try {
      await select(ft);
      await press(t, "dash");
      await dialog(t, { title: "Dash:", fields: { speed: "fly" } });
      await until(() => ledger(ft).bonus === 40, () => `bonus ${ledger(ft).bonus}`);
      await until(() => fighter.effects.some(e => e.getFlag(MODULE_ID, "speed")?.id === "speedy"), "Speedy effect");
    } finally {
      await dropEffects(fighter, e => e.getFlag(MODULE_ID, "speed")?.id === "speedy");
      await charger.delete();
      await speedy.delete();
      await fighter.update({ "system.attributes.movement.fly": fly });
    }
  }, { on: featureMovesOn() });

  await step("Charger: a straight run then a melee attack posts Charge Attack", async () => {
    await place(gt, 5, 5);
    const charger = await feat(fighter, "Charger");
    const [spear] = await t.items(fighter, "dnd5e.equipment24", ["Spear"]);
    try {
      await run([east(4)]);
      await until(() => ft.getFlag(MODULE_ID, "straight"), "straight run noted");
      const before = ids();
      t.fixDice(0.22);
      t.target(gt);
      await spear.system.activities.find(a => a.type === "attack").rollAttack({}, { configure: false });
      await newCard(before, "charge");
    } finally {
      await spear.delete();
      await charger.delete();
    }
  }, { on: featureMovesOn() });

  await step("Expeditious Retreat's Bonus Action Dash adds Speed", async () => {
    const spell = await effectOn(fighter, { name: "Concentrating: Expeditious Retreat", statuses: ["concentrating"] });
    try {
      await onDashMessage({ tokenUuid: ft.uuid, speed: "walk", retreat: true, from: game.user.id });
      await until(() => remainingFor(ft, ["walk"]) === 60, () => where(ft));
    } finally { await spell.delete(); }
  }, { on: featureMovesOn() });

  await step("Step of the Wind (Heightened) takes a creature; Destructive Stride +20; Psi-Powered Leap flies", async () => {
    await place(gt, 2, 6);
    const made = await fighter.createEmbeddedDocuments("Item", [{
      name: "Test Focus", type: "feat",
      system: { activities: { fptestheighten01: { _id: "fptestheighten01", type: "utility", name: "Step of the Wind (Heightened)", activation: { type: "bonus" },
        consumption: { targets: [{ type: "itemUses", target: "", value: "1" }] } } } }
    }, { name: "Destructive Stride", type: "feat" }, {
      name: "Psi-Powered Leap", type: "feat",
      system: { activities: { fptestpsileap001: { _id: "fptestpsileap001", type: "utility", activation: { type: "bonus" } } } }
    }]);
    const use = (name, id) => useActivity(made, name, id);
    try {
      const before = ids();
      await use("Test Focus", "fptestheighten01");
      const card = await newCard(before, "carrystep");
      const strides = () => fighter.effects.filter(e => e.getFlag(MODULE_ID, "speed")?.id === "stride").length;
      const copies = globalThis.flightPlanDryRun ? 2 : 1;
      await until(() => strides() === copies && Number(speeds(fighter).walk) === 30 + 20 * copies,
        () => `${strides()} stride effects (want ${copies}), walk ${speeds(fighter).walk}`);
      await cardButton(t, card, "fp-carry");
      await dialog(t, { title: "Step of the Wind", fields: { who: gt.uuid } });
      await until(() => ft.getFlag(MODULE_ID, "drag")?.carry?.includes(gt.id), () => JSON.stringify(ft.getFlag(MODULE_ID, "drag")));
      await use("Psi-Powered Leap", "fptestpsileap001");
      await until(() => Number(speeds(fighter).fly) >= 60, () => `fly ${speeds(fighter).fly}`);
    } finally {
      await setDisengaged(ft, false, "self-test");
      await dropEffects(fighter, e => ["stride", "psi-leap"].includes(e.getFlag(MODULE_ID, "speed")?.id));
      for (const f of ["drag", "stepCarry"]) if (ft.getFlag(MODULE_ID, f)) await ft.unsetFlag(MODULE_ID, f);
      for (const item of made) await item.delete();
    }
  }, { on: featureMovesOn() });

  await step("Water Walking ignores liquid; Levitating holds and then lowers", async () => {
    const ignored = () => fighter.system.attributes.movement.ignoredDifficultTerrain;
    const water = await effectOn(fighter, { name: "Water Walking" });
    try { await until(() => ignored()?.has("liquid"), () => `ignored: ${[...(ignored() ?? [])].join(", ")}`); }
    finally { await water.delete(); }
    await until(() => !ignored()?.has("liquid"), "companion effect removed");
    const float = await effectOn(fighter, { name: "Levitating" });
    try {
      const before = ids();
      await ft.move([{ ...origin(ft), elevation: 10, action: "walk" }], { constrainOptions: { ignoreWalls: true, ignoreCost: true } });
      // dnd5e sets Falling (so a card would follow); levitating holds it back.
      if (!game.settings.get("dnd5e", "disableFalling")) await until(() => fighter.statuses.has("falling"), () => `Falling set: ${where(ft)}`);
      await t.never(() => messages().some(m => !before.has(m.id) && m.getFlag(MODULE_ID, "kind") === "fall"), "a fall card while levitating", { ms: 800 });
      await float.delete();
      await until(() => ft._source.elevation === 0, () => where(ft));
    } finally {
      if (fighter.effects.get(float.id)) await float.delete();
      if (ft._source.elevation) await ft.update({ elevation: 0 }, { animate: false });
      await fallSettled(fighter);
      if (fighter.statuses.has("falling")) await fighter.toggleStatusEffect("falling", { active: false });
    }
  }, { on: featureMovesOn() });

  await step("Gust of Wind doubles the cost toward the caster", async () => {
    const [region] = await scene.createEmbeddedDocuments("Region", [{ name: "Gust of Wind (test)", shapes: [{ type: "rectangle", x: 0, y: 5 * SQ, width: 14 * SQ, height: SQ }] }]);
    await place(gt, 12, 5);
    const spell = await effectOn(goblin, { name: "Concentrating: Gust of Wind", statuses: ["concentrating"] });
    try { await until(() => pricePlan(ft, [east(3)]).cost === 20, () => `cost ${pricePlan(ft, [east(3)]).cost}`); }
    finally {
      await spell.delete();
      await region.delete();
    }
  }, { on: featureMovesOn() });

  await barStep("Bar: Spider Climb hides the climb check button", async () => {
    await savePlan(ft, [{ waypoints: [east(2, 5, { action: "climb" })] }]);
    await select(ft);
    await until(() => document.querySelector(`${BAR} [data-fp=climb]`), "climb check button");
    const spider = await feat(fighter, "Spider Climb");
    try {
      await select(ft);
      await until(() => !document.querySelector(`${BAR} [data-fp=climb]`), "button gone");
    } finally { await spider.delete(); }
  });

  /* ---- Ready any action (0.43.0, B69, 05 section 23) ---- */

  const q = sel => document.querySelector(`${BAR} ${sel}`);
  const readyFlag = () => ft.getFlag(MODULE_ID, "ready");
  const fighterAttacks = before => messages().filter(m => !before.has(m.id) && (m.speaker?.token === ft.id || m.speaker?.actor === fighter.id) && m.rolls?.length);
  const usageOf = (before, name) => messages().find(m => !before.has(m.id) && m.getAssociatedItem?.()?.name === name);
  /** The usage card of what was readied, which must aim at `target` (a token, or null for nothing targeted). */
  const used = async (before, name, target) => {
    await until(() => usageOf(before, name), `a usage card for ${name}`);
    const aimed = Array.from(usageOf(before, name).system.targets ?? [], x => x.token);
    t.equal(JSON.stringify(aimed), JSON.stringify(target ? [target.uuid] : []), `${name} aims at ${target?.name ?? "nothing"}`);
  };
  const closeRolls = async () => {
    for (const app of [...foundry.applications.instances.values()]) if (app.constructor.name.includes("Roll")) await app.close();
  };
  /** Apply saves a plan only when the GM may not suggest paths. Starts with no readied action and a free Reaction. */
  // A dry run presses the released bar, which has no When card.
  const readyStep = (name, fn) => (globalThis.flightPlanDryRun && name.startsWith("Bar:")
    ? t.step(name, async () => t.notRun("dry run: the new bar buttons are in the installed bar only"))
    : barStep(name, async () => {
    const proposals = game.settings.get(MODULE_ID, "gmProposals");
    const cb = Array.from(combat.combatants).find(c => c.tokenId === ft.id);
    const free = async () => {
      if (readyFlag()) await ft.unsetFlag(MODULE_ID, "ready");
      if (cb.getFlag(MODULE_ID, "reaction")) await cb.unsetFlag(MODULE_ID, "reaction");
    };
    try {
      await game.settings.set(MODULE_ID, "gmProposals", false);
      await free();
      await turnOf(ft);
      await fn(cb);
    } finally {
      await closeRolls();
      await free();
      await savePlan(ft, []);
      await game.settings.set(MODULE_ID, "gmProposals", proposals);
    }
  }, { on: featureMovesOn() }));
  const pick = async (fp, sel, what) => {
    await until(() => q(sel), () => `${what} on the bar`);
    await press(t, fp, sel);
  };
  const readyWith = async trigger => {
    await pick("when", `[data-fp="when"][data-when="ready"]`, "the When card");
    await pick("trigger", `[data-fp="trigger"][data-trigger="${trigger ? "text" : "reach"}"]`, "the Trigger card");
    if (!trigger) return;
    await until(() => q(`[data-fp="triggertext"]`), "the trigger box");
    const box = q(`[data-fp="triggertext"]`);
    box.value = trigger;
    box.dispatchEvent(new Event("input", { bubbles: true }));
  };

  await readyStep("Bar: Ready an attack; a goblin entering reach is stopped there, and the readied attack is the Reaction", async cb => {
    // asserts: scripts/features.mjs:437, scripts/extra.mjs:366, scripts/strikes.mjs:275, scripts/extra.mjs:331
    const made = await t.items(fighter, "dnd5e.equipment24", ["Longsword"]);
    try {
      const sword = made.find(i => i.name === "Longsword");
      await sword.update({ "system.equipped": true });
      await place(gt, 5, 5);
      let before = ids();
      await select(ft);
      await press(t, "goal-attack");
      await pickUse(sword);
      await until(() => q(`[data-fp="aim"]`), "a Target step before Ready is picked");
      await readyWith(null);
      await until(() => !q(`[data-fp="aim"]`), "no Target step on a readied attack");
      await press(t, "apply");
      await until(() => readyFlag()?.kind === "action" && readyFlag()?.trigger?.type === "reach", () => `flag: ${JSON.stringify(readyFlag())}`);
      const card = await newCard(before, "ready");
      const button = new DOMParser().parseFromString(card.content, "text/html").querySelector(`button[data-action="fp-readied"]`);
      t.equal(button?.textContent.trim(), "Readied Longsword attack now", card.content);
      t.equal(fighterAttacks(before).length, 0, "no attack roll yet");
      t.ok(!usageOf(before, "Longsword"), "the sword is not used at Apply");

      await turnOf(gt);
      view();
      before = ids();
      const why = () => JSON.stringify({ flag: readyFlag(), reaction: reactionUsed(ft)?.what ?? null, cant: cantReact(ft), react: canReact(ft),
        sees: canSee(ft, gt, { to: { x: 2 * SQ, y: 5 * SQ, elevation: 0, width: 1, height: 1 } }), turn: isTurnOf(gt), override: getOverride(gt),
        found: [...readyEntries(gt, gt.getCompleteMovementPath([origin(gt), east(2), east(2, 3)]), 5).keys()], goblin: where(gt),
        cards: messages().filter(m => !before.has(m.id)).map(m => `${m.getFlag(MODULE_ID, "kind")}: ${m.content.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160)}`) });
      const found = why();
      const done = executePlan({ type: "submit", tokenUuid: gt.uuid, waypoints: [east(2), east(2, 3)], planId: foundry.utils.randomID(), from: game.user.id });
      const stop = await newCard(before, "pam").catch(err => { throw new Error(`${err.message}; before the move ${found}; after ${why()}`); });
      await until(() => gt._source.x === 2 * SQ && gt._source.y === 5 * SQ, () => `stopped on the first square within 5 ft: ${where(gt)}`);
      const labels = [...new DOMParser().parseFromString(stop.content, "text/html").querySelectorAll("button")].map(b => b.textContent.trim()).join(" | ");
      t.equal(labels, "Readied Longsword attack now | Continue", stop.content);
      untarget();
      await cardButton(t, stop, "fp-readied");
      await until(() => cb.getFlag(MODULE_ID, "reaction")?.what === "Readied Longsword attack", () => JSON.stringify(cb.getFlag(MODULE_ID, "reaction")));
      t.ok(!readyFlag(), `flag gone: ${JSON.stringify(readyFlag())}`);
      await used(before, "Longsword", gt);
      // The creature that came in is the only target, and the attack roll names it.
      const targets = () => JSON.stringify(Array.from(game.user.targets, o => o.document.uuid));
      await until(() => targets() === JSON.stringify([gt.uuid]), () => `the goblin is the only target: ${targets()}`);
      await sword.system.activities.find(a => a.type === "attack").rollAttack({}, { configure: false });
      await until(() => fighterAttacks(before).length === 1, () => `one attack roll: ${fighterAttacks(before).length}`);
      const aimed = fighterAttacks(before)[0].system.targets ?? [];
      t.equal(JSON.stringify(Array.from(aimed, x => [x.token, x.name])), JSON.stringify([[gt.uuid, gt.name]]), "the attack message names the goblin");
      await done;
      await until(() => gt._source.y === 3 * SQ, () => `the move went on: ${where(gt)}`);
    } finally {
      untarget();
      await place(gt, 12, 8);
      for (const item of made) await item.delete();
    }
  });

  await readyStep("Bar: Ready Help with a typed trigger; it uses the Reaction and no item", async cb => {
    // asserts: scripts/extra.mjs:277, scripts/extra.mjs:332
    let before = ids();
    await select(ft);
    await press(t, "goal-help");
    await pick("choice", `[data-fp="choice"][data-choice="check"]`, "Assist an ability check");
    await readyWith("the door opens");
    await press(t, "apply");
    const card = await newCard(before, "ready");
    t.ok(card.content.includes("Trigger: the door opens."), card.content);
    await turnOf(gt);
    before = ids();
    await onReadiedMessage({ tokenUuid: ft.uuid, from: game.user.id });
    await until(() => cb.getFlag(MODULE_ID, "reaction")?.what === "Readied Help", () => JSON.stringify(cb.getFlag(MODULE_ID, "reaction")));
    const said = await newCard(before, "ready");
    t.ok(said.content.includes("Take the Help action now."), said.content);
    t.ok(!messages().some(m => !before.has(m.id) && m.getAssociatedItem?.()), "no usage card");
  });

  await readyStep("Bar: no When card once the Reaction is used", async cb => {
    // asserts: scripts/panel.mjs:178
    const made = await t.items(fighter, "dnd5e.equipment24", ["Longsword"]);
    try {
      const sword = made.find(i => i.name === "Longsword");
      await sword.update({ "system.equipped": true });
      const open = async () => {
        await select(ft);
        await press(t, "goal-attack");
        await pickUse(sword);
      };
      await open();
      await until(() => q(`[data-fp="when"]`), "the When card with a free Reaction");
      await press(t, "apply");
      await markReaction(ft, "Shield");
      await until(() => ft.getFlag(MODULE_ID, "turn")?.steps?.some(s => s.goal === "attack"), () => `the attack on the turn row: ${JSON.stringify(ft.getFlag(MODULE_ID, "turn"))}`);
      await ft.unsetFlag(MODULE_ID, "turn"); // the attack spent the Action: Attack is offered only with it free (30.1)
      await open();
      await until(() => q(`[data-fp="use"][data-use="${sword.id}"]`)?.getAttribute("aria-pressed") === "true", "Longsword marked");
      t.ok(!q(`[data-fp="when"]`), "no When card");
      await press(t, "apply");
    } finally { for (const item of made) await item.delete(); }
  });

  await readyStep("Ready: what was readied is gone at the start of the next turn", async () => {
    // asserts: scripts/extra.mjs:389
    await onReadyMessage({ tokenUuid: ft.uuid, from: game.user.id, ready: { kind: "action", goal: "help", label: "Help", use: null, trigger: { type: "reach" } } });
    t.equal(readyFlag()?.label, "Help", "readied");
    await turnOf(gt);
    await turnOf(ft);
    await until(() => !readyFlag(), () => `gone: ${JSON.stringify(readyFlag())}`);
  });

  /** Ready Hold Person from the bar with two level 2 slots; ends with the slot spent and the spell held. */
  const withHeldSpell = async fn => {
    const was = { value: fighter.system.spells.spell2.value, override: fighter.system.spells.spell2.override };
    const made = await t.items(fighter, "dnd5e.spells24", ["Hold Person"]);
    const held = () => Array.from(fighter.concentration.effects);
    try {
      await made.find(i => i.name === "Hold Person").update({ "system.prepared": 1 });
      await fighter.update({ "system.spells.spell2.value": 2, "system.spells.spell2.override": 2 });
      await select(ft);
      await press(t, "goal-control");
      await pick("choice", `[data-fp="choice"][data-choice="single"]`, "Single target");
      await pick("card", `[data-fp="card"][data-card="Hold Person"]`, "Hold Person");
      await readyWith("it moves");
      await press(t, "apply");
      await until(() => readyFlag()?.label === "Hold Person", () => `flag: ${JSON.stringify(readyFlag())}`);
      t.equal(fighter.system.spells.spell2.value, 1, "the slot is spent at Apply");
      t.ok(held().some(e => e.name.includes("Hold Person")), `held with Concentration: ${held().map(e => e.name).join(", ")}`);
      await fn(held);
    } finally {
      await fighter.endConcentration();
      await fighter.update({ "system.spells.spell2.value": was.value, "system.spells.spell2.override": was.override });
      for (const item of made) await item.delete();
    }
  };

  await readyStep("Bar: a readied spell spends its slot at Apply, not again when it goes off", async () => {
    // asserts: scripts/extra.mjs:258, scripts/extra.mjs:355
    await withHeldSpell(async () => {
      await turnOf(gt);
      const before = ids();
      // As the reach card sends it: with the creature that came in.
      untarget();
      try {
        await onReadiedMessage({ tokenUuid: ft.uuid, from: game.user.id, targetUuid: gt.uuid });
        await used(before, "Hold Person", gt);
      } finally { untarget(); }
      t.equal(fighter.system.spells.spell2.value, 1, "still one slot spent");
    });
  });

  await readyStep("Bar: a readied spell is lost when Concentration ends", async () => {
    // asserts: scripts/extra.mjs:383
    await withHeldSpell(async held => {
      const before = ids();
      await held()[0].delete();
      await until(() => !readyFlag(), () => `flag gone: ${JSON.stringify(readyFlag())}`);
      // The "readies" card can arrive late, so the kind alone is not enough.
      const card = await newCard(before, "ready", m => m.content.includes("is lost"));
      t.ok(card.content.includes("Readied Hold Person is lost (Concentration ended)"), card.content);
    });
  });

  await readyStep("Bar: a readied move holds still at Apply and runs when it goes off", async cb => {
    // asserts: scripts/extra.mjs:273, scripts/extra.mjs:325, scripts/extra.mjs:329, scripts/ready-panel.mjs:77
    const before = ids();
    // asserts: scripts/extra.mjs:273, scripts/extra.mjs:325
    await savePlan(ft, [{ waypoints: [east(2)] }]);
    await select(ft);
    await until(() => q(`[data-fp="plan"]`), "the bar with a saved plan on the fighter's turn");
    t.ok(!q(`[data-fp="ready"]`), "no Ready move button");
    await savePlan(ft, []);
    await select(ft);
    await press(t, "goal-movement");
    await pick("choice", `[data-fp="choice"][data-choice="walk"]`, "Walk");
    await clickMap(3, 5);
    await readyWith("self-test");
    await press(t, "apply");
    await until(() => readyFlag()?.kind === "move", () => `held: ${JSON.stringify(readyFlag())}`);
    await t.never(() => ft._source.x !== SQ, () => `moved at Apply: ${where(ft)}`, { ms: 500 });
    const usedCards = () => messages().filter(m => !before.has(m.id) && m.content.includes(`${ft.name} uses the readied move.`));
    t.equal(usedCards().length, 0, "no used card at Apply");
    const view = game.settings.get(MODULE_ID, "playerReadiedView");
    try {
      await game.settings.set(MODULE_ID, "playerReadiedView", "line");
      await turnOf(gt);
      await select(ft);
      // The own line's Now button.
      await press(t, "readied", `[data-row="readied"] [data-fp="readied"]`);
      await until(() => ft._source.x === 3 * SQ, () => where(ft));
      await until(() => cb.getFlag(MODULE_ID, "reaction")?.what === "Readied move", () => JSON.stringify(cb.getFlag(MODULE_ID, "reaction")));
      await until(() => usedCards().length === 1, () => `one used card: ${usedCards().length}`);
      t.equal(usedCards()[0].whisper.length, 0, `for everyone: whisper ${JSON.stringify(usedCards()[0].whisper)}`);
    } finally { await game.settings.set(MODULE_ID, "playerReadiedView", view); }
  });

  /* ---- Readied actions list (B124, 05 section 25) ---- */

  /** The GM's Readied row open, as this browser keeps it; put back afterwards. */
  const listOpen = async fn => {
    const keys = ["gmReadiedLayout", "barFolds"];
    const was = keys.map(k => game.settings.get(MODULE_ID, k));
    try {
      await game.settings.set(MODULE_ID, "gmReadiedLayout", "rows");
      await game.settings.set(MODULE_ID, "barFolds", { wait: true, readied: true });
      await fn();
    } finally {
      for (const [i, k] of keys.entries()) await game.settings.set(MODULE_ID, k, was[i]);
    }
  };
  const readiedLine = token => q(`[data-row="readied-gm"][data-token="${token.id}"]`);

  await readyStep("Bar: Now on the GM's Readied list uses the goblin's readied attack, with a public card", async () => {
    // asserts: scripts/panel-wire.mjs:158, scripts/extra.mjs:315, scripts/extra.mjs:332, scripts/extra.mjs:311, scripts/ready-panel.mjs:45
    const made = await t.items(goblin, "dnd5e.equipment24", ["Shortbow"]);
    const gc = Array.from(combat.combatants).find(c => c.tokenId === gt.id);
    const clear = async () => {
      if (gt.getFlag(MODULE_ID, "ready")) await gt.unsetFlag(MODULE_ID, "ready");
      if (gc.getFlag(MODULE_ID, "reaction")) await gc.unsetFlag(MODULE_ID, "reaction");
    };
    try {
      await clear();
      const bow = made.find(i => i.name === "Shortbow");
      await gt.setFlag(MODULE_ID, "ready", { kind: "action", goal: "attack", label: "Shortbow attack", use: bow.uuid, trigger: { type: "text", text: "the door opens" } });
      await listOpen(async () => {
        await select(ft);
        await until(() => readiedLine(gt), () => `the goblin's line on the bar: ${q(".fp-rows")?.textContent}`);
        const before = ids();
        await press(t, "readied-now", `[data-row="readied-gm"][data-token="${gt.id}"] [data-fp="readied-now"]`);
        await until(() => gc.getFlag(MODULE_ID, "reaction")?.what === "Readied Shortbow attack", () => JSON.stringify(gc.getFlag(MODULE_ID, "reaction")));
        t.ok(!gt.getFlag(MODULE_ID, "ready"), `ready flag gone: ${JSON.stringify(gt.getFlag(MODULE_ID, "ready"))}`);
        const card = await newCard(before, "ready");
        t.ok(card.content.includes(`${gt.name} uses the readied Shortbow attack.`), card.content);
        t.equal(card.whisper.length, 0, `for everyone: whisper ${JSON.stringify(card.whisper)}`);
        await until(() => usageOf(before, "Shortbow"), "a usage card from the Shortbow");
        await until(() => !readiedLine(gt), "the goblin's line gone");
      });
    } finally {
      await clear();
      for (const item of made) await item.delete();
    }
  });

  await readyStep("Bar: Let go on the GM's Readied list drops a readied spell; the slot stays spent", async cb => {
    // asserts: scripts/panel-wire.mjs:159, scripts/extra.mjs:292, scripts/extra.mjs:297, scripts/extra.mjs:298, scripts/extra.mjs:299, scripts/extra.mjs:304
    await withHeldSpell(async held => {
      await listOpen(async () => {
        await select(ft);
        await until(() => readiedLine(ft), () => `the fighter's line on the bar: ${q(".fp-rows")?.textContent}`);
        const before = ids();
        await press(t, "readied-letgo", `[data-row="readied-gm"][data-token="${ft.id}"] [data-fp="readied-letgo"]`);
        await until(() => !readyFlag(), () => `flag gone: ${JSON.stringify(readyFlag())}`);
        const card = await newCard(before, "ready");
        t.ok(card.content.includes(`${ft.name} lets the readied Hold Person go.`), card.content);
        t.ok(card.content.includes("The spell slot stays spent."), card.content);
        t.ok(card.whisper.length > 0, `whispered: ${JSON.stringify(card.whisper)}`);
        await until(() => !held().some(e => e.name.includes("Hold Person")), () => `Concentration ended: ${held().map(e => e.name).join(", ")}`);
        t.equal(cb.getFlag(MODULE_ID, "reaction"), undefined, "no Reaction used");
        t.equal(fighter.system.spells.spell2.value, 1, "slot value unchanged");
        t.ok(!messages().some(m => !before.has(m.id) && m.content.includes("is lost")), "no lost-Concentration card on top");
      });
    });
  });

  /* ---- Companions (0.17.0) ---- */

  await barStep("Bar: Companion of... marks and clears a familiar; a familiar is no Guardian", async () => {
    await select(gt);
    await press(t, "companion");
    await dialog(t, { title: "Companion", fields: { type: "familiar", owner: fighter.uuid } });
    await until(() => goblin.getFlag(MODULE_ID, "companion")?.type === "familiar", "marked");
    await select(gt);
    await press(t, "companion");
    await dialog(t, { title: "Companion", fields: { type: "" } });
    await until(() => !goblin.getFlag(MODULE_ID, "companion"), "cleared");
    await place(gt, 2, 6);
    const sentinel = await feat(fighter, "Sentinel");
    try {
      t.equal(guardiansOf(gt).length, 1, "a Guardian before");
      await setCompanion(ft, goblin.uuid, "familiar");
      t.equal(guardiansOf(gt).length, 0, "a familiar is not offered");
    } finally {
      await setCompanion(ft, null, "");
      await sentinel.delete();
    }
  }, { on: companionsOn() });

  await barStep("Companion types: steed is in the picker and gets Run on my turn; summon is placed; own is not moved", async () => {
    await place(at, 5, 3);
    const [cb] = await combat.createEmbeddedDocuments("Combatant", [{ tokenId: at.id, sceneId: scene.id, actorId: at.actorId, initiative: 1 }]);
    const after = () => combat.turns.findIndex(c => c.id === cb.id) === combat.turns.findIndex(c => c.tokenId === ft.id) + 1;
    const order = () => combat.turns.map(c => `${c.token?.name} ${c.initiative}`).join(", ");
    try {
      await setCompanion(at, fighter.uuid, "own");
      await t.never(after, () => `own turn moved in the order (it must not): ${order()}`, { ms: 500 });
      await setCompanion(at, fighter.uuid, "summon");
      await until(after, () => `summon right after, ${order()}`);
      await setCompanion(at, fighter.uuid, "steed");
      await select(ft);
      await pickCreature(t, at);
      await until(() => at.object.controlled, "ally selected");
      await savePlan(at, [{ waypoints: [east(6, 3)] }]);
      await at.setFlag(MODULE_ID, "plan", { ...getPlan(at), armed: true });
      await turnOf(gt);
      await turnOf(ft);
      await until(() => at._source.x === 6 * SQ, () => where(at));
    } finally {
      await savePlan(at, []);
      await setCompanion(at, null, "");
      await combat.deleteEmbeddedDocuments("Combatant", [cb.id]);
      view();
      await parkAlly();
    }
  }, { on: companionsOn() });
}

/**
 * B127: class features (05 section 27). The fighter stands in for the rogue, ranger, barbarian, warlock and monk.
 */
export async function classFeatureSteps(t, h) {
  const { SQ, atXY: at, card, cardButton, clear, clickMap, combat, dropEffects, east, effectOn, fighter, ft, goblin, gt, ids, newCard, place, run, sits, square, turnOf, untarget, useActivity } = h;
  const act = (id, type = "bonus") => ({ [id]: { _id: id, type: "utility", activation: { type } } });
  const made = [];
  const give = async (name, system = {}) => {
    const [item] = await fighter.createEmbeddedDocuments("Item", [{ name, type: "feat", system }]);
    made.push(item);
    return item;
  };
  const flag = () => Array.from(combat.combatants).find(c => c.tokenId === ft.id)?.getFlag(MODULE_ID, "ambushed");
  const clean = async () => {
    untarget();
    for (const i of made.splice(0)) if (fighter.items.has(i.id)) await i.delete();
    await clear();
  };

  // asserts: scripts/forced.mjs:93, scripts/forced.mjs:121
  await t.step("B127 Topple: a Prone-only preset knocks the goblin Prone and does not move it", async () => {
    await clear();
    await place(gt, 6, 5);
    const before = square(gt);
    try {
      const topple = PRESETS.find(p => p.id === "topple");
      await forcedMove(gt, { from: ft, feet: topple.feet, prone: topple.prone, maxSize: topple.maxSize });
      await t.until(() => goblin.statuses.has("prone"), "goblin Prone");
      t.equal(square(gt), before, "it did not move");
    } finally {
      await goblin.toggleStatusEffect("prone", { active: false });
      await clean();
    }
  });

  // asserts: scripts/class-features.mjs:107, scripts/class-features.mjs:111
  await t.step("B127 Steady Aim: Speed 0 until the end of the turn; after moving it warns", async () => {
    await clear();
    await give("Steady Aim", { activities: act("fptestaim0000001") });
    const zero = () => Array.from(fighter.effects).filter(e => e.getFlag(MODULE_ID, "speed") && (e.system.changes ?? []).some(c => c.key === "system.attributes.movement.multiplier" && Number(c.value) === 0));
    try {
      const b0 = ids();
      await useActivity(made, "Steady Aim", "fptestaim0000001");
      await t.until(() => zero().length && remainingFor(ft, ["walk"]) === 0, () => `Speed 0; ${remainingFor(ft, ["walk"])} ft left`);
      await t.never(() => game.messages.contents.some(m => !b0.has(m.id) && m.getFlag(MODULE_ID, "kind") === "steadyaim"), "a warning, but it had not moved", { ms: 1000 });
      await dropEffects(fighter, e => !!e.getFlag(MODULE_ID, "speed"));
      await run([east(2)]);
      await t.until(() => remainingFor(ft, ["walk"]) === 25, "5 ft used");
      const before = ids();
      await useActivity(made, "Steady Aim", "fptestaim0000001");
      const warn = await newCard(before, "steadyaim");
      t.ok(warn.content.includes("already moved"), warn.content);
    } finally {
      await dropEffects(fighter, e => !!e.getFlag(MODULE_ID, "speed"));
      await clean();
    }
  });

  // asserts: scripts/class-features.mjs:146
  await t.step("B127 Dread Ambusher: +10 ft on the first turn in the combat only", async () => {
    await clear();
    await turnOf(gt);
    const mine = Array.from(combat.combatants).find(c => c.tokenId === ft.id);
    await mine.unsetFlag(MODULE_ID, "ambushed");
    await give("Dread Ambusher");
    try {
      await turnOf(ft);
      await t.until(() => ledger(ft).bonus === 10 && flag() === true, () => `bonus ${ledger(ft).bonus}, ambushed ${flag()}`);
      await turnOf(gt);
      // The turn start gives the Reaction back: once it has, the handler has run; t.never covers its later writes.
      await markReaction(ft, "Test");
      await turnOf(ft);
      await t.until(() => !reactionUsed(ft), "second turn start handled");
      await t.until(() => ledger(ft).bonus === 0, () => `no bonus the second time: ${ledger(ft).bonus}`);
      await t.never(() => ledger(ft).bonus !== 0, () => `a bonus the second time: ${ledger(ft).bonus}`, { ms: 1500 });
    } finally {
      await mine.unsetFlag(MODULE_ID, "ambushed");
      await clean();
    }
  });

  // asserts: scripts/class-features.mjs:162, scripts/class-features.mjs:283
  await t.step("B127 Branches of the Tree: a failed save teleports the creature within 5 ft", async () => {
    await clear();
    await give("Branches of the Tree");
    const rage = await effectOn(fighter, { name: "Rage" });
    try {
      await place(gt, 7, 5);
      await turnOf(ft);
      const before = ids();
      await turnOf(gt);
      const offer = await newCard(before, "branches");
      t.ok(offer.content.includes(gt.name), offer.content);
      t.ok(offer.whisper.includes(game.user.id), "whispered to the GM as owner");
      const second = ids();
      await cardButton(t, offer, "fp-branches");
      const save = await newCard(second, "branchessave");
      await t.until(() => reactionUsed(ft), "the Reaction is used");
      const third = ids();
      await cardButton(t, save, "fp-branches-pick");
      await t.idle(); // the button starts the pick-a-space click at once
      await clickMap((ft._source.x / SQ) + 1, ft._source.y / SQ);
      await newCard(third, "branchesstop");
      await sits(gt, ft._source.x / SQ + 1, ft._source.y / SQ);
      await t.until(() => tokenDistance(ft, gt) <= 5, () => `goblin ${tokenDistance(ft, gt)} ft away, at ${square(gt)}`);
    } finally {
      await rage.delete();
      await clean();
    }
  });

  // asserts: scripts/class-features.mjs:204, scripts/class-features.mjs:205, scripts/class-features.mjs:189
  await t.step("B127 Hurl Through Hell: gone until the end of the warlock's next turn", async () => {
    await clear();
    await give("Hurl Through Hell", { activities: act("fptesthurl000001", "special") });
    await place(gt, 6, 5);
    const from = square(gt);
    try {
      untarget();
      gt.object.setTarget(true, { releaseOthers: true });
      const before = ids();
      await useActivity(made, "Hurl Through Hell", "fptesthurl000001");
      const ask = await newCard(before, "hurl");
      await cardButton(t, ask, "fp-hurl-failed");
      await t.until(() => gt.hidden && goblin.statuses.has("incapacitated") && gt.getFlag(MODULE_ID, "gone"), () => `hidden ${gt.hidden}, ${[...goblin.statuses]}`);
      await turnOf(gt);
      await t.never(() => !gt.hidden, "back too soon: this turn of the warlock's was not the next one", { ms: 1500 });
      await turnOf(ft);
      await turnOf(gt);
      await t.until(() => !gt.hidden && !gt.getFlag(MODULE_ID, "gone") && !goblin.statuses.has("incapacitated"), () => `hidden ${gt.hidden}, ${[...goblin.statuses]}`);
      t.equal(square(gt), from, "back on its space");
    } finally {
      untarget();
      await gt.update({ hidden: false });
      await gt.unsetFlag(MODULE_ID, "gone");
      if (goblin.statuses.has("incapacitated")) await goblin.toggleStatusEffect("incapacitated", { active: false });
      await clean();
    }
  });

  // asserts: scripts/class-features.mjs:254
  await t.step("B127 Lunging Attack: using it adds a Dash", async () => {
    await clear();
    await give("Lunging Attack", { activities: act("fptestlunge00001") });
    try {
      await useActivity(made, "Lunging Attack", "fptestlunge00001");
      await t.until(() => ledger(ft).notes.some(n => n.includes("Dash (Lunging Attack)")), () => JSON.stringify(ledger(ft).notes));
      t.equal(ledger(ft).bonus, speedFor(fighter, ["walk"]), "as much as its Speed");
    } finally {
      await clean();
    }
  });

  // asserts: scripts/class-features.mjs:41, scripts/class-features.mjs:49
  await t.step("B127 Cloak of Shadows: the path runs through the goblin's space, which costs double", async () => {
    await clear();
    const cloak = await effectOn(fighter, { name: "Cloak of Shadows" });
    try {
      await place(gt, 4, 5);
      await turnOf(ft);
      await place(ft, 3, 5);
      await ft.clearMovementHistory();
      await run([east(5)]);
      await sits(ft, 5, 5);
      t.equal(remainingFor(ft, ["walk"]), 15, "5 ft plus 10 ft through the goblin's space");
    } finally {
      await cloak.delete();
      await clean();
    }
  });
}
