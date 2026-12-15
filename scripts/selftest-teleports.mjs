/*
 * Flight Plan self-test: Planned teleports, passengers, dnd5e's Teleport card and the B43 book moves.
 * Called by selftest.mjs in the run order; shared helpers come in `h` (built once in selftest.mjs).
 */
import { MODULE_ID } from "./movement-log.mjs";
import { getOverride } from "./override.mjs";
import { savePlan } from "./plan.mjs";
import { pricePlan } from "./pricing.mjs";
import { onTeleported, teleportOn } from "./teleport.mjs";
import { ledger, origin, remainingFor } from "./tokens.mjs";
import { fallSettled } from "./compat.mjs";
import { isDisengaged } from "./disengage.mjs";
import { reactionUsed } from "./reaction.mjs";
import { featureMovesOn } from "./spells.mjs";

/** Teleporting (0.15.0). */
export async function teleportSteps(t, h) {
  const { SQ, atXY: at, clear, feat, fighter, ft, goblin, gt, noPause, place, wallAt } = h;
  // Teleporting (0.15.0). The goblin starts diagonal to the fighter, so a teleport away leaves its reach.
  const port = (col, id, extra = {}) => ({ x: col * SQ, y: 5 * SQ, elevation: 0, action: "blink", explicit: true, fpTeleport: { id, ...extra } });
  if (teleportOn()) {
    await t.step("Cloud's Jaunt: 30 ft with no movement used and no pause; 35 ft and an unseen space are red", async () => {
      await clear();
      await place(gt, 2, 6);
      const jaunt = await feat(fighter, "Cloud's Jaunt");
      try {
        t.ok(/range 30 ft/.test(pricePlan(ft, [port(8, "clouds-jaunt")]).why ?? ""), "35 ft is red");
        const wall = await wallAt(4, 0, 4, 10);
        try {
          await t.until(() => /must see/.test(pricePlan(ft, [port(7, "clouds-jaunt")]).why ?? ""), () => `unseen space is red, got ${pricePlan(ft, [port(7, "clouds-jaunt")]).why}`);
        } finally { await wall.delete(); }
        await t.until(() => pricePlan(ft, [port(7, "clouds-jaunt")]).why === null, () => `seen space allowed, got ${pricePlan(ft, [port(7, "clouds-jaunt")]).why}`);
        await noPause([port(7, "clouds-jaunt")], 7, 5);
        t.equal(remainingFor(ft, ["walk"]), 30, "no movement used");
      } finally {
        await jaunt.delete();
        await savePlan(ft, []);
      }
    });

    await t.step("Dimension Door: an unseen space works and brings the creature within 5 ft", async () => {
      await clear();
      await place(gt, 2, 6);
      const door = await feat(fighter, "Dimension Door");
      const wall = await wallAt(4, 0, 4, 10);
      try {
        await noPause([port(9, "dimension-door", { passengers: [{ id: gt.id }] })], 9, 5);
        await t.until(() => gt._source.x > 4 * SQ, () => `passenger arrived, at ${gt._source.x / SQ},${gt._source.y / SQ}`, { timeout: 10000 });
        t.ok(Math.abs(gt._source.x - ft._source.x) <= SQ && Math.abs(gt._source.y - ft._source.y) <= SQ, "within 5 ft");
        t.equal(remainingFor(ft, ["walk"]), 30, "no movement used");
      } finally {
        await wall.delete();
        await door.delete();
        await savePlan(ft, []);
        await place(gt, 12, 8);
      }
    });
  }
}

/** Teleporting through cards and the bar. */
export async function teleportUiSteps(t, h) {
  const { SQ, barStep, cardButton, clickMap, dialog, dropEffects, feat, fighter, ft, gt, ids, messages, newCard, pause, place, press, run, scene, selectToken: select, cleanStep: step, until, whereLeft: where } = h;
  /* ---- Teleporting (0.15.0) ---- */

  await step("dnd5e's Teleport card button: refused past range, Allow anyway, then it moves with no movement used", async () => {
    const [spell] = await t.items(fighter, "dnd5e.spells24", ["Misty Step"]);
    const activity = spell.system.activities.find(a => a.type === "teleport");
    t.ok(activity, "Misty Step has a Teleport activity");
    // The map click inside core's movement planning can't be faked: a stand-in returns the chosen space.
    let to = null;
    ft.object.planMovement = async () => ({ id: "fp-selftest", origin: origin(ft), destination: { ...origin(ft), ...to, action: "blink" } });
    ft.startMovement = async () => ft.move([{ ...origin(ft), ...to, action: "blink" }], { constrainOptions: { ignoreWalls: true, ignoreCost: true } });
    try {
      const before = ids();
      await activity.use({ consume: false, concentration: { begin: false } }, { configure: false });
      const usage = await until(() => messages().findLast(m => !before.has(m.id) && m.system?.buttons?.some?.(b => b.action === "planTeleport")), "Misty Step card");
      await select(ft);
      to = { x: 9 * SQ, y: 5 * SQ };
      const middle = ids();
      await cardButton(t, usage, "planTeleport");
      const refused = await newCard(middle, "tprefused");
      t.equal(ft._source.x, SQ, "did not move");
      await cardButton(t, refused, "fp-tp-allow");
      await until(() => getOverride(ft)?.allow, "override set");
      await select(ft);
      await cardButton(t, usage, "planTeleport");
      await until(() => ft._source.x === 9 * SQ, () => where(ft));
      await until(() => remainingFor(ft, ["walk"]) === 30, () => where(ft));
    } finally {
      delete ft.object.planMovement;
      delete ft.startMovement;
      await dropEffects(fighter, e => e.statuses.has("concentrating"));
      await spell.delete();
    }
  }, { on: teleportOn() });

  await step("Passenger card: Bring with a map click", async () => {
    await place(gt, 2, 6);
    const door = await feat(fighter, "Dimension Door");
    const start = { x: SQ, y: 5 * SQ, elevation: 0 };
    try {
      await place(ft, 8, 5);
      const before = ids();
      await onTeleported({ tokenUuid: ft.uuid, traitId: "dimension-door", start, to: { x: 8 * SQ, y: 5 * SQ, elevation: 0 }, from: game.user.id });
      const card = await newCard(before, "passengers");
      await cardButton(t, card, "fp-bring");
      await pause(300);
      await clickMap(9, 5);
      await until(() => gt._source.x === 9 * SQ && gt._source.y === 5 * SQ, () => where(gt));
      await until(() => card.content.includes("Brought 1."), () => card.content);
    } finally { await door.delete(); }
  }, { on: teleportOn() });

  await barStep("Bar: GM Teleport with a map click; Effects 'No teleport' makes a planned teleport red", async () => {
    const jaunt = await feat(fighter, "Cloud's Jaunt");
    const to = { x: 5 * SQ, y: 5 * SQ, elevation: 0, action: "blink", explicit: true, fpTeleport: { id: "clouds-jaunt" } };
    try {
      await press(t, "teleport");
      await pause(300);
      await clickMap(4, 5);
      await until(() => ft._source.x === 4 * SQ, () => where(ft));
      await until(() => remainingFor(ft, ["walk"]) === 30, () => `no movement used: ${where(ft)}; counted ${JSON.stringify(ledger(ft).counted ?? null)}; moves ${JSON.stringify((ft.movementHistory ?? []).map(w => [w.movementId, w.action, w.cost]))}`);
      await select(ft);
      await press(t, "effects");
      await dialog(t, { title: "Effects", fields: { what: "noteleport" } });
      await until(() => /Shackles/.test(pricePlan(ft, [to]).why ?? ""), () => `why: ${pricePlan(ft, [to]).why}`);
      await select(ft);
      await press(t, "effects");
      await dialog(t, { title: "Effects", fields: { what: "clear" } });
      await until(() => pricePlan(ft, [to]).why === null, () => `why: ${pricePlan(ft, [to]).why}`);
      const [region] = await scene.createEmbeddedDocuments("Region", [{ name: "no teleport (test)", shapes: [{ type: "rectangle", x: 5 * SQ, y: 5 * SQ, width: SQ, height: SQ }] }]);
      try { await until(() => /blocked by/.test(pricePlan(ft, [to]).why ?? ""), () => `why: ${pricePlan(ft, [to]).why}`); }
      finally { await region.delete(); }
    } finally {
      await dropEffects(fighter, e => e.name === "Dimensional Shackles");
      await jaunt.delete();
    }
  }, { on: teleportOn() });

  await step("A teleport into the air ends in a fall card", async () => {
    const jaunt = await feat(fighter, "Cloud's Jaunt");
    try {
      if (game.settings.get("dnd5e", "disableFalling")) return;
      const before = ids();
      await run([{ x: 3 * SQ, y: 5 * SQ, elevation: 20, action: "blink", explicit: true, fpTeleport: { id: "clouds-jaunt" } }]);
      await newCard(before, "fall", m => m.getFlag(MODULE_ID, "tokenUuid") === ft.uuid);
    } finally {
      await ft.update({ elevation: 0 }, { animate: false });
      await fallSettled(fighter);
      if (fighter.statuses.has("falling")) await fighter.toggleStatusEffect("falling", { active: false });
      await jaunt.delete();
    }
  }, { on: teleportOn() });
}

/** Book features that teleport, swap, take a creature away or give an extra move (B43 release 2). */
export async function bookMoveSteps(t, h) {
  const { SQ, barStep, cardButton, cleanStep: step, clickMap, combat, dropEffects, effectOn, feat, fighter, ft, goblin, gt, ids, newCard, noPause,
    parkAlly, pause, place, press, run, selectToken, spearFor, stab, turnOf, until, untarget, view, whereLeft: where } = h;
  const port = (col, id) => ({ x: col * SQ, y: 5 * SQ, elevation: 0, action: "blink", explicit: true, fpTeleport: { id } });
  const spot = d => `${d._source.x / SQ},${d._source.y / SQ}`;
  const named = name => ({ name, img: "icons/svg/aura.svg" });
  const gone = d => d.getFlag(MODULE_ID, "gone");
  const mine = token => m => m.getFlag(MODULE_ID, "tokenUuid") === token.uuid;

  // asserts: scripts/teleport.mjs:261 (ledger extra), :262 (teleportUsed), :95 (once a turn)
  await step("Portal Jumper: a 15 ft teleport costs 15 ft of movement, once a turn", async () => {
    const jumper = await feat(fighter, "Portal Jumper");
    try {
      await noPause([port(4, "portal-jumper")], 4, 5);
      await until(() => remainingFor(ft, ["walk"]) === 15, () => where(ft));
      const why = pricePlan(ft, [port(5, "portal-jumper")]).why;
      t.ok(/once per turn/i.test(why ?? ""), `second use: ${why}`);
    } finally { await jumper.delete(); }
  }, { on: teleportOn() });

  // asserts: scripts/book-moves.mjs:213 (card), :477-481 (blink, Reaction, uses)
  await step("Bloodthirst: a foe cut to half HP gives a card; Use lands next to it and takes the Reaction", async () => {
    await place(gt, 6, 5);
    const thirst = await feat(fighter, "Bloodthirst", 2);
    const max = goblin.system.attributes.hp.max;
    try {
      const before = ids();
      await goblin.update({ "system.attributes.hp.value": Math.floor(max / 2) });
      const card = await newCard(before, "boonteleport", mine(ft));
      await selectToken(ft);
      await cardButton(t, card, "fp-bm-tp");
      await pause(300);
      await clickMap(5, 5);
      await until(() => ft._source.x === 5 * SQ && ft._source.y === 5 * SQ, () => `fighter at ${spot(ft)}`);
      await until(() => reactionUsed(ft), "Reaction used");
      await until(() => thirst.system.uses.spent === 1, () => `uses spent ${thirst.system.uses.spent}`);
    } finally {
      await goblin.update({ "system.attributes.hp.value": max });
      await thirst.delete();
    }
  }, { on: teleportOn() });

  // asserts: scripts/book-moves.mjs:315 (gone until turnStart), scripts/class-features.mjs:204-209 (back)
  await step("Blink: a 5 on the d6 takes the creature away until its next turn starts", async () => {
    const at = spot(ft);
    await effectOn(fighter, named("Blink"));
    try {
      t.fixDice(0.2);
      await turnOf(gt);
      await until(() => ft.hidden && gone(ft)?.until?.at === "turnStart", () => `hidden ${ft.hidden}, gone ${JSON.stringify(gone(ft) ?? null)}`);
      await dropEffects(fighter, e => e.name === "Blink");
      await turnOf(ft);
      await until(() => !ft.hidden && !gone(ft), () => `hidden ${ft.hidden}, gone ${JSON.stringify(gone(ft) ?? null)}`);
      t.equal(spot(ft), at, "back on its old space");
    } finally {
      await dropEffects(fighter, e => e.name === "Blink");
      if (ft.hidden) await ft.update({ hidden: false });
      if (gone(ft)) await ft.unsetFlag(MODULE_ID, "gone");
      if (fighter.statuses.has("incapacitated")) await fighter.toggleStatusEffect("incapacitated", { active: false });
    }
  }, { on: featureMovesOn() });

  // asserts: scripts/book-moves.mjs:260 (effectEnds), scripts/class-features.mjs:196 (back)
  await step("Banishment: gone while the effect lasts, back on the old space when it ends", async () => {
    const at = spot(gt);
    try {
      await effectOn(goblin, named("Banished"));
      await until(() => gt.hidden && gone(gt)?.until?.at === "effectEnds", () => `hidden ${gt.hidden}, gone ${JSON.stringify(gone(gt) ?? null)}`);
      await dropEffects(goblin, e => e.name === "Banished");
      await until(() => !gt.hidden && !gone(gt), () => `hidden ${gt.hidden}, gone ${JSON.stringify(gone(gt) ?? null)}`);
      t.equal(spot(gt), at, "back on its old space");
    } finally {
      await dropEffects(goblin, e => e.name === "Banished");
      if (gt.hidden) await gt.update({ hidden: false });
      if (gone(gt)) await gt.unsetFlag(MODULE_ID, "gone");
      if (goblin.statuses.has("incapacitated")) await goblin.toggleStatusEffect("incapacitated", { active: false });
    }
  }, { on: featureMovesOn() });

  // asserts: scripts/book-moves.mjs:179 (card), :424-425 (swap, Reaction)
  await step("Vigilant Guardian: an ally hit beside the guardian gives a card; Use swaps the two", async () => {
    const guard = await feat(fighter, "Vigilant Guardian");
    const spear = await spearFor(goblin);
    try {
      await place(h.ally, 1, 4);
      await place(gt, 2, 3);
      const before = ids();
      await stab(spear, h.ally);
      const card = await newCard(before, "bookswap", mine(ft));
      await cardButton(t, card, "fp-bm-swap");
      await until(() => spot(ft) === "1,4" && spot(h.ally) === "1,5", () => `fighter ${spot(ft)}, ally ${spot(h.ally)}`);
      await until(() => reactionUsed(ft), "Reaction used");
    } finally {
      untarget();
      await spear.delete();
      await guard.delete();
      await parkAlly();
    }
  }, { on: featureMovesOn() });

  // asserts: scripts/disengage.mjs:97 (refusal)
  await barStep("Hunter's Rime: the bar's Disengage is refused", async () => {
    const warned = [];
    const warn = ui.notifications.warn;
    try {
      await place(gt, 2, 6);
      await turnOf(gt);
      await selectToken(gt);
      await press(t, "disengage");
      await until(() => isDisengaged(gt), "without the effect Disengage is taken");
      await press(t, "disengage");
      await until(() => !isDisengaged(gt), "Disengage removed");
      await effectOn(goblin, named("Rimed Hunter's Mark"));
      ui.notifications.warn = function (text, ...rest) { warned.push(String(text)); return warn.call(this, text, ...rest); };
      await press(t, "disengage");
      await until(() => warned.some(w => w.includes("Hunter's Rime: can't Disengage")), () => `warnings: ${warned.join(" | ")}`);
      t.equal(isDisengaged(gt), false, "not disengaged");
    } finally {
      ui.notifications.warn = warn;
      await dropEffects(goblin, e => e.name === "Rimed Hunter's Mark");
      await turnOf(ft);
    }
  });

  // asserts: scripts/disengage.mjs:109 (ignoredDifficultTerrain)
  await barStep("Faerie Trod Trotter: after Disengage a Difficult Terrain square costs 5 ft", async () => {
    const trod = await feat(fighter, "Faerie Trod Trotter");
    const [region] = await ft.parent.createEmbeddedDocuments("Region", [{
      name: "FP test mud", shapes: [{ type: "rectangle", x: 2 * SQ, y: 5 * SQ, width: SQ, height: SQ }],
      behaviors: [{ type: "dnd5e.difficultTerrain", system: {} }]
    }]);
    const cost = () => pricePlan(ft, [{ x: 2 * SQ, y: 5 * SQ, action: "walk", explicit: true }]).cost;
    try {
      await until(() => cost() === 10, () => `before Disengage: ${cost()}`);
      await press(t, "disengage");
      await until(() => cost() === 5, () => `after Disengage: ${cost()}`);
    } finally {
      await dropEffects(fighter, e => e.name === "Faerie Trod Trotter");
      await region.delete();
      await trod.delete();
    }
  });

  // asserts: scripts/spells.mjs:209 (Dash refused)
  await barStep("Hampered: the bar's Dash is refused", async () => {
    const warned = [];
    const warn = ui.notifications.warn;
    try {
      await effectOn(fighter, named("Hampered"));
      ui.notifications.warn = function (text, ...rest) { warned.push(String(text)); return warn.call(this, text, ...rest); };
      await press(t, "dash");
      await until(() => warned.some(w => w.includes("Uncertain Footing: can't take the Dash action")), () => `warnings: ${warned.join(" | ")}`);
      t.equal(remainingFor(ft, ["walk"]), 30, "no Dash added");
      await dropEffects(fighter, e => e.name === "Hampered");
      await press(t, "dash");
      await until(() => remainingFor(ft, ["walk"]) === 60, () => `without the effect Dash is added: ${where(ft)}`);
    } finally {
      ui.notifications.warn = warn;
      await dropEffects(fighter, e => e.name === "Hampered");
    }
  });

  // asserts: scripts/class-features.mjs:45-47 (Hustle)
  await step("Hustle: a Large creature's space no longer blocks", async () => {
    const size = goblin.system.traits.size;
    // dnd5e's blocking rule asked directly: the world's movement automation may not block at all.
    const space = { ...canvas.grid.getOffset({ x: 3.5 * SQ, y: 5.5 * SQ }), k: 0 };
    const blocks = () => canvas.tokens.isOccupiedGridSpaceBlocking(space, ft.object);
    let hustle = null;
    try {
      await goblin.update({ "system.traits.size": "lg" });
      await gt.update({ x: 3 * SQ, y: 4 * SQ, width: 2, height: 2 }, { animate: false });
      const why = () => JSON.stringify({ space, gt: [gt._source.x, gt._source.y, gt._source.width, gt._source.height, gt._source.elevation, gt.hidden, gt.disposition],
        ft: [ft.disposition, fighter.system.traits.size], goblin: [goblin.system.traits.size, gt.actor.system.traits.size, gt.actor.system.isCreature, [...gt.actor.statuses]],
        offsets: gt.getOccupiedGridSpaceOffsets(gt._source), controlled: canvas.tokens.controlled.map(o => o.name),
        near: [...canvas.tokens.quadtree.getObjects(new PIXI.Rectangle(3 * SQ, 5 * SQ, SQ, SQ))].map(o => o.name) });
      await until(() => blocks(), () => `without Hustle the Large creature blocks: ${why()}`);
      hustle = await feat(fighter, "Hustle");
      await until(() => !blocks(), "with Hustle the space is open");
    } finally {
      await hustle?.delete();
      await goblin.update({ "system.traits.size": size });
      await gt.update({ x: 12 * SQ, y: 8 * SQ, width: 1, height: 1 }, { animate: false });
    }
  }, { on: featureMovesOn() });

  // asserts: scripts/npc-oa.mjs:87 (button), scripts/book-moves.mjs:363 (card)
  await step("War Caster: the Opportunity Attack card offers a spell instead; pressing it takes the Reaction", async () => {
    await place(gt, 2, 6);
    const caster = await feat(fighter, "War Caster");
    try {
      const before = ids();
      view();
      await gt.move([{ x: 6 * SQ, y: 6 * SQ, action: "walk" }]);
      const card = await newCard(before, "npcoa", m => m.getFlag(MODULE_ID, "npc") === gt.uuid);
      t.ok(card.content.includes("Cast a spell instead (War Caster)"), `card: ${card.content}`);
      const middle = ids();
      await cardButton(t, card, "fp-bm-warcast");
      const cast = await newCard(middle, "warcast", mine(ft));
      t.ok(cast.content.includes("casts a spell at"), `card: ${cast.content}`);
      await until(() => reactionUsed(ft), "Reaction used");
    } finally { await caster.delete(); }
  }, { on: featureMovesOn() });

  // asserts: scripts/book-moves.mjs:319 (offer), scripts/execute.mjs:114 (provokes nothing)
  await step("Swiftstride: a foe ending its turn within 5 ft offers a 10 ft move that provokes nothing", async () => {
    const stride = await feat(fighter, "Swiftstride");
    try {
      await effectOn(fighter, named("Shifted: Swiftstride"));
      await turnOf(gt);
      await place(gt, 2, 5);
      const before = ids();
      await combat.nextTurn();
      view();
      const card = await newCard(before, "extramove", mine(ft));
      const extra = ft.getFlag(MODULE_ID, "extraMove");
      t.equal(JSON.stringify([extra?.id, extra?.feet, extra?.provokes, extra?.reaction]), JSON.stringify(["swiftstride", 10, "never", true]), "the extra move");
      // Out of the goblin's reach: no card, no movement used, the Reaction taken.
      await noPause([{ x: SQ, y: 3 * SQ, elevation: 0, action: "walk", explicit: true }], 1, 3);
      await until(() => !ft.getFlag(MODULE_ID, "extraMove"), "extra move over");
      await until(() => reactionUsed(ft), "Reaction used");
      t.equal(remainingFor(ft, ["walk"]), 30, "no movement used");
    } finally {
      await dropEffects(fighter, e => e.name === "Shifted: Swiftstride");
      await stride.delete();
      await turnOf(ft);
    }
  }, { on: featureMovesOn() });
}
