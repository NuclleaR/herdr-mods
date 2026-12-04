// Edits of the settings store and checks of the mods' declarations.
// The store is shared("nr.settings"): { "<mod>": { "<key>": value } }, only
// values that differ from the default. Every edit returns a new object.
import { validate, readSetting } from "./settings.js";

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

function withMod(store, mod, entry) {
  const next = { ...obj(store) };
  if (Object.keys(entry).length) next[mod] = entry;
  else delete next[mod];
  return next;
}

export function setValue(store, mod, spec, value) {
  const entry = { ...obj(obj(store)[mod]) };
  if (value === spec.default) delete entry[spec.key];
  else entry[spec.key] = value;
  return withMod(store, mod, entry);
}

export function resetValue(store, mod, key) {
  const entry = { ...obj(obj(store)[mod]) };
  delete entry[key];
  return withMod(store, mod, entry);
}

export function resetMod(store, mod) {
  return withMod(store, mod, {});
}

// A broken stored value is read as the default, so it counts as unchanged.
export function isChanged(store, mod, spec) {
  return readSetting(store, mod, spec) !== spec.default;
}

// The installed mods that declare settings, in tab-bar order.
export function declaredMods(installed, infos) {
  return installed
    .filter((name) => Array.isArray(infos[name]?.settings) && infos[name].settings.length)
    .map((name) => ({
      name,
      title: infos[name].title ?? name.replace(/^nr-/, ""),
      order: infos[name].order ?? 50,
      settings: infos[name].settings,
    }))
    .sort((a, b) => a.order - b.order);
}

const KINDS = ["number", "choice", "action", "key"];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// What is wrong with a mod's declaration in mod-info.json, checked against
// the specs its code reads (settings-spec.js SETTINGS). [] = nothing.
export function checkDeclaration(name, info, spec) {
  const errors = [];
  const list = info.settings ?? [];
  const at = (s) => `${name}.${s.key}`;
  for (const s of list) {
    if (!s.key || !s.label || !s.description || !KINDS.includes(s.kind)) {
      errors.push(`${at(s)}: needs key, label, description and a kind (${KINDS.join(", ")})`);
      continue;
    }
    if (s.kind === "number") {
      const whole = [s.min, s.default, s.max].every(Number.isInteger);
      if (!whole || s.min > s.default || s.default > s.max) errors.push(`${at(s)}: needs whole min ≤ default ≤ max`);
    }
    if (s.kind === "choice") {
      const ok = Array.isArray(s.choices) && s.choices.length >= 2 && s.choices.length <= 6
        && s.choices.every((c) => c && c.value !== undefined && c.label);
      if (!ok) errors.push(`${at(s)}: needs 2 to 6 choices {value, label}`);
      else if (!validate({ kind: "choice", choices: s.choices.map((c) => c.value) }, s.default).ok) errors.push(`${at(s)}: the default is not a choice`);
    }
    if (s.kind === "action" && (!s.button || !s.action?.command)) errors.push(`${at(s)}: needs button and action {command, args}`);
    // A hotkey lives in keys.json, not in the mod's code: its default is the
    // key hm binds (mod-info.json `keys`).
    if (s.kind === "key") {
      if (!s.section || !s.default || !s.binds) errors.push(`${at(s)}: needs section, default and binds`);
      else if (info.keys?.[s.section]?.[s.default] !== s.binds) errors.push(`${at(s)}: differs from mod-info.json keys`);
      continue;
    }
    const code = spec.find((c) => c.key === s.key);
    const mine = { key: s.key, kind: s.kind, default: s.default, min: s.min, max: s.max, choices: s.choices?.map((c) => c.value) };
    const theirs = code && { key: code.key, kind: code.kind, default: code.default, min: code.min, max: code.max, choices: code.choices };
    if (!code || !same(mine, theirs)) errors.push(`${at(s)}: differs from settings-spec.js`);
  }
  for (const c of spec) if (!list.some((s) => s.key === c.key)) errors.push(`${name}.${c.key}: missing from mod-info.json`);
  return errors;
}
