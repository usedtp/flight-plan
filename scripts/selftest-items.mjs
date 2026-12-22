/**
 * Live self-test steps for 0.76.0 that only real Foundry and dnd5e can show: a 2024 magic item's cast activity and its
 * spell from dnd5e's compendium, and a real dnd5e attack and damage roll at an object tile.
 */
import { MODULE_ID } from "./movement-log.mjs";
import { summarise } from "./goal-tree.mjs";
import { markObject, rollObjectDamage } from "./objects.mjs";
import { setObjectAim } from "./object-aim.mjs";
import { releaseTargets, setAim } from "./fp-targets.mjs";

const WEB = "Web (Wand of Web)";

/** Magic items (0.76.0): the 2024 Wand of Web's Web reaches the bar as an area spell, read from dnd5e's spells24. */
export async function wandStep(t, h) {
  const got = {};
  try {
    await t.check("Magic items: a 2024 Wand of Web offers Web as an area spell with its 20-ft Cube", {
      do: [async () => {
        const wand = await t.find2024("Item", "Wand of Web");
        if (!wand) return;
        const data = wand.toObject();
        data.system.attuned = true;
        [got.wand] = await h.fighter.createEmbeddedDocuments("Item", [data]);
      }],
      expect: [
        [() => !!got.wand, "a 2024 Wand of Web in dnd5e's compendiums (equipment24)"],
        // The spell may first come as an index entry and load a moment later (cast-spells.mjs): this waits for it.
        [() => summarise(h.fighter).spells.some(s => s.name === WEB && s.area?.type === "cube" && s.area.size === 20 && s.area.range === 60),
          () => `Web from the wand: ${JSON.stringify(summarise(h.fighter).spells.filter(s => /\(/.test(s.name)).map(s => [s.name, s.area]))}`]
      ]
    });
  } finally {
    await got.wand?.delete();
  }
}

/**
 * Attacking an object (0.76.0): a real dnd5e attack roll with a 2024 Longsword at a wooden door tile, a natural 20, is
 * judged by the GM against AC 15; its real damage roll comes off the door's 18 Hit Points.
 */
export async function objectStep(t, h) {
  const o = {};
  const dice = CONFIG.Dice.randomUniform;
  const cardFor = () => game.messages.contents.findLast(m => !o.before?.has(m.id) && m.getFlag(MODULE_ID, "kind") === "object-result");
  const hp = () => o.tile?.flags?.[MODULE_ID]?.object?.hp;
  try {
    await t.check("Attack an object: a natural 20 with a 2024 Longsword hits a wooden door tile; its damage comes off the door's 18 HP", {
      do: [async () => {
        const sword = await t.find2024("Item", "Longsword");
        if (!sword) return;
        const data = sword.toObject();
        data.system.equipped = true;
        [o.sword] = await h.fighter.createEmbeddedDocuments("Item", [data]);
        [o.tile] = await h.ft.parent.createEmbeddedDocuments("Tile", [{ x: 12 * h.SQ, y: 1 * h.SQ, width: h.SQ, height: h.SQ, texture: { src: CONFIG.controlIcons?.doorClosed ?? "icons/svg/door-closed-outline.svg" } }]);
        await markObject(o.tile, { kind: "wooden" });
        setObjectAim(h.ft.uuid, o.tile.id);
        o.before = new Set(game.messages.contents.map(m => m.id));
        releaseTargets(); // no creature targeted: the roll is at the object
        for (const tk of Array.from(game.user.targets)) tk.setTarget(false, { releaseOthers: false });
        setAim(h.fighter.uuid, null);
        CONFIG.Dice.randomUniform = () => 0.01; // every d20 a 20
        await o.sword.system.activities.find(a => a.type === "attack").rollAttack({}, { configure: false });
      }, async () => {
        await t.until(() => cardFor(), "the Hit or Miss card");
        CONFIG.Dice.randomUniform = dice;
        await rollObjectDamage(cardFor());
      }],
      expect: [
        [() => !!o.sword, "a 2024 Longsword in dnd5e's compendiums (equipment24)"],
        [() => /Longsword at Wooden door: Hit \(AC 15\)/.test(cardFor()?.content ?? ""), () => `the card: ${cardFor()?.content ?? "none"}`],
        [() => Number.isFinite(hp()) && hp() < 18, () => `the door's HP after the damage roll: ${hp()} (was 18)`]
      ]
    });
  } finally {
    CONFIG.Dice.randomUniform = dice;
    setObjectAim(h.ft?.uuid, null);
    await o.tile?.delete();
    await o.sword?.delete();
  }
}

export async function itemsSteps(t, h) {
  await wandStep(t, h);
  await objectStep(t, h);
}
