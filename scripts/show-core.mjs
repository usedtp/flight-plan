/** Show a creature and same-name numbers (05 26.2 to 26.5): the rules, with no Foundry calls. */

/**
 * What a click on a creature in a list does for this user.
 * @returns {{sheet: boolean, pan: boolean, ping: "all"|"local"|null}} "local": on this screen only (26.3: hidden token)
 */
export function showPlan({ observer, visible, hidden, sameScene, isGM }) {
  const onMap = !!(sameScene && visible);
  // 0.71.0: the GM's Show pings on the GM's screen only: players must not see where the GM is looking.
  return { sheet: !!observer, pan: onMap, ping: onMap ? (hidden || isGM ? "local" : "all") : null };
}

const NUMBER = / (\d+)$/;
const baseOf = name => String(name).replace(NUMBER, "");

/** Numbers for creatures of one name ("Goblin 1", "Goblin 2"), in list order. A name that ends in a number is kept. */
export function sameNameNumbers(names) {
  const used = new Map();
  for (const n of names) {
    const found = NUMBER.exec(n);
    if (found) used.set(baseOf(n), (used.get(baseOf(n)) ?? new Set()).add(Number(found[1])));
  }
  return names.map(name => {
    if (NUMBER.test(name) || names.filter(other => baseOf(other) === name).length < 2) return name;
    const taken = used.get(name) ?? new Set();
    let next = 1;
    while (taken.has(next)) next++;
    used.set(name, taken.add(next));
    return `${name} ${next}`;
  });
}
