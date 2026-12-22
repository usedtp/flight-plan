/** Floor and light at a point. Imports only compat.mjs (a leaf): spells, teleport and pricing all read these (FP-5). */
import { supportingSurface } from "./compat.mjs";

/** The floor under a position, in feet. */
export function floorAt(tokenDoc, position) {
  return supportingSurface(tokenDoc, position);
}

/** Is a position in Bright Light? Global light, or inside a light source's bright radius (walls ignored). */
export function brightAt(point) {
  if (canvas.environment?.globalLightSource?.active) return true;
  for (const s of canvas.effects?.lightSources ?? []) {
    const bright = s.data?.bright ?? 0;
    if (s.active !== false && bright > 0 && Math.hypot(point.x - s.data.x, point.y - s.data.y) <= bright) return true;
  }
  return false;
}

/** 0.80.0: sunlight on the map. Foundry has no sunlight as such; the scene's global light (daylight) stands for it. */
export function sunAt() {
  return !!canvas.environment?.globalLightSource?.active;
}
