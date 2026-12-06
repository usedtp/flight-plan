/*
 * B62: the "Diagonal movement" row in Table Rules. Foundry's own world setting core.gridDiagonals stays the rule in
 * play (Flight Plan measures with Foundry); the row writes it, and follows it when the GM changes it in Foundry.
 */
import { MODULE_ID } from "./movement-log.mjs";

export const DIAGONAL_CHOICES = { foundry: "As set in Foundry (default)", phb: "5 ft each", dmg: "Alternate 5 and 10" };

const CORE_KEY = "gridDiagonals";
// CONST.GRID_DIAGONALS: EQUIDISTANT (PHB) and ALTERNATING_1, 5 then 10 (DMG p47).
const CORE = { phb: 0, dmg: 4 };

const own = key => game.settings.get(MODULE_ID, key);
const core = () => game.settings.get("core", CORE_KEY);

/** What the row wants Foundry's rule to be, or null: leave it. With house rules off, only the row's 5, 10, 5 goes back. */
export function coreFor(row, homebrew) {
  if (!(row in CORE)) return null;
  if (homebrew) return CORE[row];
  return row === "dmg" ? CORE.phb : null;
}

/** The row after Foundry's rule became `value`. "As set in Foundry" never moves. */
export function rowAfterCore(row, homebrew, value) {
  if (!(row in CORE)) return row;
  if (homebrew) return Object.keys(CORE).find(key => CORE[key] === value) ?? "foundry";
  // The value the switch going off wrote itself; anything else is the GM's own choice.
  return row === "dmg" && value === CORE.phb ? row : "foundry";
}

async function writeCore(value) {
  if (value !== null && core() !== value) await game.settings.set("core", CORE_KEY, value);
}

/** The row was chosen. With house rules off the value is only kept. */
export async function onDiagonalRow() {
  if (!game.user.isActiveGM || !own("homebrew")) return;
  await writeCore(coreFor(own("diagonals"), true));
}

/** "Allow house rules" changed. Off undoes only what the row set; on puts the row back. */
export async function onDiagonalSwitch() {
  if (!game.user.isActiveGM) return;
  const on = own("homebrew");
  if (!on && core() !== CORE.dmg) return;
  await writeCore(coreFor(own("diagonals"), on));
}

/** Foundry's rule changed, in every browser: Foundry builds a grid once, so scenes are rebuilt here. */
export async function onCoreDiagonals(setting) {
  if (setting?.key !== `core.${CORE_KEY}`) return false;
  for (const scene of game.scenes) scene.reset();
  if (game.user.isActiveGM) {
    const row = own("diagonals");
    const next = rowAfterCore(row, own("homebrew"), core());
    if (next !== row) await game.settings.set(MODULE_ID, "diagonals", next);
  }
  return true;
}
