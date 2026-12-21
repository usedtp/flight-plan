/**
 * Live self-test steps for the 2024 Monster Manual traits of 0.68.0 that only real Foundry and dnd5e can show:
 * dnd5e's own monster data and its Difficult Terrain types.
 */
import { pricePlan } from "./pricing.mjs";
import { teleportsOf } from "./teleport.mjs";

/** Web Walker: dnd5e's 2024 Spider ignores web terrain, and Flight Plan types a Web area's Difficult Terrain as web. */
export async function webWalkerStep(t, { SQ }) {
  const web = {};
  const across = () => pricePlan(web.spider, [{ x: 4 * SQ, y: 10 * SQ, elevation: 0, action: "walk" }]).cost;
  try {
    await t.check("MM Web Walker: a dnd5e 2024 Spider crosses a Web area at no extra cost", {
      do: [async () => {
        const found = await t.find2024("Actor", "Spider");
        if (!found) return;
        web.spider = await t.token(await t.actor({ ...found.toObject(), name: "FP test Spider" }), { x: 2 * SQ, y: 10 * SQ });
        [web.region] = await web.spider.parent.createEmbeddedDocuments("Region", [{
          name: "Web", shapes: [{ type: "rectangle", x: 3 * SQ, y: 10 * SQ, width: SQ, height: SQ }],
          behaviors: [{ type: "dnd5e.difficultTerrain", system: {} }]
        }]);
      }],
      expect: [
        [() => !!web.spider, "a 2024 Spider in dnd5e's compendiums (actors24)"],
        [() => web.region?.behaviors.contents[0]?.system.types.has("web"),
          () => `Web area terrain typed web; types ${JSON.stringify([...(web.region?.behaviors.contents[0]?.system.types ?? [])])}`],
        [() => !!web.spider && across() === 10,
          () => `10 ft for 2 squares; got ${web.spider ? across() : "no Spider"}; ignored ${JSON.stringify([...(web.spider?.actor.system.attributes.movement.ignoredDifficultTerrain ?? [])])}`]
      ]
    });
  } finally {
    await web.region?.delete();
    await web.spider?.delete();
  }
}

/** A creature from the Monster Manual module's compendium (it holds the 2024 book), else dnd5e's 2024 compendiums. */
async function bookCreature(t, name) {
  const pack = game.packs.get("dnd-monster-manual.actors");
  const entry = pack ? (await pack.getIndex()).find(e => e.name === name) : null;
  return entry ? pack.getDocument(entry._id) : t.find2024("Actor", name);
}

/** Monster Manual-only teleports (0.69.0): the book's own wording, which the Node tests can't hold. */
export async function mmTeleportStep(t) {
  const got = {};
  const offered = actor => teleportsOf({ actor, name: actor?.name }).map(x => `${x.name} ${x.range ?? "?"} ft`);
  await t.check("MM teleports: the Dire Worg's Warp Step and the Yochlol's Toxic Escape are offered", {
    do: [async () => {
      got.worg = await bookCreature(t, "Dire Worg");
      got.yochlol = await bookCreature(t, "Yochlol");
    }],
    expect: [
      [() => !!got.worg && offered(got.worg).some(x => x.startsWith("Warp Step")),
        () => got.worg ? `Dire Worg teleports: ${offered(got.worg).join(", ") || "none"}` : "no Dire Worg in the Monster Manual module or dnd5e's 2024 compendiums"],
      [() => !!got.yochlol && offered(got.yochlol).includes("Toxic Escape 30 ft"),
        () => got.yochlol ? `Yochlol teleports: ${offered(got.yochlol).join(", ") || "none"}` : "no Yochlol in the Monster Manual module or dnd5e's 2024 compendiums"]
    ]
  });
}

/** The feature "mm": every Monster Manual trait step. */
export async function mmSteps(t, h) {
  await webWalkerStep(t, h);
  await mmTeleportStep(t);
}
