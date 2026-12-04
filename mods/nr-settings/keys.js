// Hotkeys in Mod settings: a `key` setting is a binding in Herdr's keys.json
// (live), not a value in shared state. These helpers are pure; main.js reads
// and writes the files. hm keeps the keys it bound per mod in nr-mods.json
// (`keys`), so the dialog updates that too and `hm rm` unbinds the new key.

const ORDER = ["ctrl", "alt", "shift", "cmd"];
const MODIFIER_KEYS = new Set(["shift", "control", "ctrl", "alt", "option", "platform", "cmd", "meta", "super", "function", "fn", "capslock"]);

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

// A key binding with its modifiers in one order, lower case: "shift-ctrl-P" →
// "ctrl-shift-p". The key is the last part ("ctrl--" is ctrl and minus).
export function normKey(k) {
  const s = String(k).toLowerCase();
  const minus = s.endsWith("--") || s === "-";
  const parts = (minus ? s.slice(0, -1) : s).split("-").filter(Boolean);
  const key = minus ? "-" : parts.pop();
  const mods = ORDER.filter((m) => parts.includes(m) || (m === "ctrl" && parts.includes("control")));
  return [...mods, key].join("-");
}

// The binding a key press makes, from the event's modifiers (not its
// keystroke, which spells the platform key "cmd" on Linux too). A lone
// modifier waits for the key; a key without Ctrl, Alt or Cmd would take a
// letter from typing, so only F1–F24 go alone.
export function chord(e) {
  const key = String(e.key ?? "").toLowerCase();
  if (!key || MODIFIER_KEYS.has(key)) return { ok: false, wait: true };
  const m = e.modifiers ?? {};
  if (!m.control && !m.alt && !m.platform && !/^f([1-9]|1\d|2[0-4])$/.test(key)) return { ok: false, error: "Hold Ctrl, Alt or Cmd with the key" };
  const mods = [m.control && "ctrl", m.alt && "alt", m.shift && "shift", m.platform && "cmd"].filter(Boolean);
  return { ok: true, key: [...mods, key].join("-") };
}

const actionName = (a) => (typeof a === "string" ? a : a && typeof a === "object" ? String(a.command ?? "?") : "?");

// The keys bound to `action` in `section`.
export function boundTo(keys, section, action) {
  return Object.entries(obj(obj(keys)[section])).filter(([, a]) => a === action).map(([k]) => k);
}

// keys.json with `action` bound to `key` alone in `section` (null = no key).
// A key some other action uses, in any section, is an error and nothing
// changes.
export function rebind(keys, section, action, key) {
  const all = obj(keys);
  if (key !== null) {
    const want = normKey(key);
    for (const [sec, binds] of Object.entries(all)) {
      for (const [k, a] of Object.entries(obj(binds))) {
        if (normKey(k) !== want || a === action) continue;
        return { ok: false, error: `${want} is used by ${actionName(a)}${sec === section ? "" : ` (${sec})`}` };
      }
    }
  }
  const binds = Object.fromEntries(Object.entries(obj(all[section])).filter(([, a]) => a !== action));
  if (key !== null) binds[normKey(key)] = action;
  return { ok: true, keys: { ...all, [section]: binds } };
}

// nr-mods.json with the mod's bound key in `section` replaced; an empty
// section stays, so hm knows the person removed the key.
export function stateKeys(state, mod, section, action, key) {
  const s = obj(state);
  const mine = { ...obj(obj(s.keys)[mod]), [section]: key === null ? {} : { [normKey(key)]: action } };
  return { ...s, keys: { ...obj(s.keys), [mod]: mine } };
}
