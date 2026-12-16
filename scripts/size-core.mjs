/** Token size (05e 28.3c). Pure: positions and widths in grid squares. */

/**
 * A footprint of the new size that holds the old squares: the top-left anchor first, then the other corners.
 * @param {{x:number,y:number,w:number,h:number}} old
 * @param {number} n  new width and height in squares
 * @param {function} blocked  (spot) => true when a wall runs inside it or another creature is in it
 */
export function findFootprint(old, n, blocked) {
  const right = old.x + old.w - n, bottom = old.y + old.h - n;
  for (const [x, y] of [[old.x, old.y], [right, old.y], [old.x, bottom], [right, bottom]]) {
    const spot = { x, y, w: n, h: n };
    if (!blocked(spot)) return spot;
  }
  return null;
}

export const noRoomText = name => `No room for ${name} here`;

/** Where a token that was oldWidth squares wide at pos can stand at the new width, or null. */
export const sizeSpot = (pos, oldWidth, width, blocked) =>
  findFootprint({ x: halfSquare(pos.x), y: halfSquare(pos.y), w: oldWidth, h: oldWidth }, width, blocked);

/** Foundry can leave a resized token a pixel off the grid; Tiny creatures stand on half squares. */
const halfSquare = v => Math.round(v * 2) / 2;

/** The card's lines. dnd5e has already grown the token: Flight Plan only says so. */
export const noRoomLines = (name, who) => [noRoomText(name), `${who}: its token grew anyway (dnd5e). Undo ${name} on the sheet.`];
