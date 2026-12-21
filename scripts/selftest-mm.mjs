/**
 * Live self-test steps for the 2024 Monster Manual traits of 0.68.0 that only real Foundry and dnd5e can show:
 * dnd5e's own monster data and its Difficult Terrain types.
 */
import { pricePlan } from "./pricing.mjs";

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
