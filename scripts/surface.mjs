/** Floor and light at a point. No imports: spells, teleport and pricing all read these (FP-5). */
/** The floor under a position, in feet. */
export function floorAt(tokenDoc, position) {
  return tokenDoc._findSupportingSurface?.({ position })?.elevation ?? 0;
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
