export const KEY = "nr.panels";
const OLD_KEY = "my.panels";

export function readStore(shared) {
  return shared(KEY) ?? shared(OLD_KEY) ?? null;
}

const object = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});

function parts(store) {
  const s = object(store);
  return { defaults: object(s.default), spaces: object(s.spaces), seen: Array.isArray(s.seen) ? s.seen : null };
}

const build = (defaults, spaces, seen) => (seen ? { default: defaults, spaces, seen } : { default: defaults, spaces });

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

export function overridden(store, spaceId, id) {
  const { spaces } = parts(store);
  return Boolean(spaceId) && typeof object(spaces[spaceId])[id] === "boolean";
}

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

export function resetSpace(store, spaceId) {
  const { defaults, spaces, seen } = parts(store);
  const { [spaceId]: _, ...others } = spaces;
  return build(defaults, others, seen);
}
