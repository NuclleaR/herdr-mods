// Which nr- tab-bar buttons are on, per Herdr space, over a default. Imports
// nothing from Herdr, so plain `node --test` can run it; `herdr-mods` copies it
// into nr-panels and nr-tabs, so the popup and the tab bar read one logic.
//
// Herdr's own Files and Changes are not here: they stay with its
// "workspace.panels". The store is shared "nr.panels":
//   { default: { <id>: false, … }, spaces: { <space id>: { <id>: boolean, … } },
//     seen: [<id>, …] }
// A space holds only the switches that differ from the default, so a changed
// default reaches every space that never chose otherwise. Missing means on, but a
// switch that appears later than `seen` (a newly installed mod) starts off in the
// default: see withNew.

export const KEY = "nr.panels";
// Where the store lived before the mods were renamed to nr-: read until the first change
const OLD_KEY = "my.panels";

/** The store, given Herdr's `shared`. */
export function readStore(shared) {
  return shared(KEY) ?? shared(OLD_KEY) ?? null;
}

const object = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});

function parts(store) {
  const s = object(store);
  return { defaults: object(s.default), spaces: object(s.spaces), seen: Array.isArray(s.seen) ? s.seen : null };
}

// The store as written back: `seen` only once it exists.
const build = (defaults, spaces, seen) => (seen ? { default: defaults, spaces, seen } : { default: defaults, spaces });

/**
 * The store with the switches of newly installed mods off by default, or null
 * when nothing changes. The first call only records what exists: switches that
 * were there before `seen` keep what they had.
 */
export function withNew(store, ids) {
  const { defaults, spaces, seen } = parts(store);
  if (!seen) return build(defaults, spaces, [...ids]);
  const fresh = ids.filter((id) => !seen.includes(id));
  if (!fresh.length) return null;
  const off = Object.fromEntries(fresh.map((id) => [id, false]));
  return build({ ...defaults, ...off }, spaces, [...seen, ...fresh]);
}

const defaultOn = (defaults, id) => defaults[id] !== false;

export function isOn(store, spaceId, id) {
  const { defaults, spaces } = parts(store);
  const own = spaceId ? object(spaces[spaceId])[id] : undefined;
  return typeof own === "boolean" ? own : defaultOn(defaults, id);
}

/** Whether the space chose this switch itself rather than following the default. */
export function overridden(store, spaceId, id) {
  const { spaces } = parts(store);
  return Boolean(spaceId) && typeof object(spaces[spaceId])[id] === "boolean";
}

/** A new store with one switch set, in `scope`: "default" or a space id. */
export function setSwitch(store, scope, id, on) {
  const { defaults, spaces, seen } = parts(store);
  if (scope === "default") {
    const { [id]: _, ...rest } = defaults;
    return build(on ? rest : { ...rest, [id]: false }, spaces, seen);
  }
  const { [id]: _, ...rest } = object(spaces[scope]);
  const own = on === defaultOn(defaults, id) ? rest : { ...rest, [id]: on };
  const { [scope]: __, ...others } = spaces;
  return build(defaults, Object.keys(own).length ? { ...others, [scope]: own } : others, seen);
}

/** A new store where the space follows the default for every switch again. */
export function resetSpace(store, spaceId) {
  const { defaults, spaces, seen } = parts(store);
  const { [spaceId]: _, ...others } = spaces;
  return build(defaults, others, seen);
}
