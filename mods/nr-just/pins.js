// Pinned recipes: per justfile folder (and machine), in shared("nr.just.pins")
// = { "<machine>:<root>" | "<root>": [recipe name, …] }, in the order pinned.
// Pure: no Herdr import, so node:test runs it.

export const PINS = "nr.just.pins";

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

export function pinKey(just) {
  if (!just?.root) return null;
  return just.on ? `${just.on}:${just.root}` : just.root;
}

export function pinsOf(store, key) {
  const list = obj(store)[key];
  return Array.isArray(list) ? list.filter((n) => typeof n === "string") : [];
}

export function togglePin(store, key, name) {
  const list = pinsOf(store, key);
  const next = list.includes(name) ? list.filter((n) => n !== name) : [...list, name];
  const out = { ...obj(store) };
  if (next.length) out[key] = next;
  else delete out[key];
  return out;
}

// The groups and recipes in the justfile's own order (the user's call: not
// sorted). `order` is `just --summary --unsorted`; a group stands where its
// first recipe does. Recipes not in `order` follow, in --dump's order.
export function groupRecipes(recipes, order) {
  const all = Object.values(recipes).filter((r) => !r.private);
  const at = new Map(order.map((name, i) => [name, i]));
  all.sort((a, b) => (at.get(a.name) ?? Infinity) - (at.get(b.name) ?? Infinity));
  const groups = new Map();
  for (const recipe of all) {
    const group = recipe.attributes?.find((a) => a?.group)?.group ?? "";
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(recipe);
  }
  return [...groups.entries()];
}

// The recipes whose name has `query` (any case); a group left empty goes.
// Not the doc: two letters are in almost every doc ("te" in "after").
export function filterGroups(groups, query) {
  const q = query.trim().toLowerCase();
  if (!q) return groups;
  return groups
    .map(([group, recipes]) => [group, recipes.filter((r) => r.name.toLowerCase().includes(q))])
    .filter(([, recipes]) => recipes.length);
}

// The pinned recipes, in pin order, and the groups without them (a group
// left empty goes). A pinned name the justfile no longer has is skipped.
export function splitPinned(groups, pins) {
  const byName = new Map(groups.flatMap(([, recipes]) => recipes.map((r) => [r.name, r])));
  const pinned = pins.map((n) => byName.get(n)).filter(Boolean);
  const rest = groups
    .map(([group, recipes]) => [group, recipes.filter((r) => !pins.includes(r.name))])
    .filter(([, recipes]) => recipes.length);
  return { pinned, rest };
}
