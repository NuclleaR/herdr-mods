const ORDER = ["ctrl", "alt", "shift", "cmd"];
const MODIFIER_KEYS = new Set(["shift", "control", "ctrl", "alt", "option", "platform", "cmd", "meta", "super", "function", "fn", "capslock"]);

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

export function normKey(k) {
  const s = String(k).toLowerCase();
  const minus = s.endsWith("--") || s === "-";
  const parts = (minus ? s.slice(0, -1) : s).split("-").filter(Boolean);
  const key = minus ? "-" : parts.pop();
  const mods = ORDER.filter((m) => parts.includes(m) || (m === "ctrl" && parts.includes("control")));
  return [...mods, key].join("-");
}

export function chord(e) {
  const key = String(e.key ?? "").toLowerCase();
  if (!key || MODIFIER_KEYS.has(key)) return { ok: false, wait: true };
  const m = e.modifiers ?? {};
  if (!m.control && !m.alt && !m.platform && !/^f([1-9]|1\d|2[0-4])$/.test(key)) return { ok: false, error: "Hold Ctrl, Alt or Cmd with the key" };
  const mods = [m.control && "ctrl", m.alt && "alt", m.shift && "shift", m.platform && "cmd"].filter(Boolean);
  return { ok: true, key: [...mods, key].join("-") };
}

const actionName = (a) => (typeof a === "string" ? a : a && typeof a === "object" ? String(a.command ?? "?") : "?");

export function boundTo(keys, section, action) {
  return Object.entries(obj(obj(keys)[section])).filter(([, a]) => a === action).map(([k]) => k);
}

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

export function stateKeys(state, mod, section, action, key) {
  const s = obj(state);
  const mine = { ...obj(obj(s.keys)[mod]), [section]: key === null ? {} : { [normKey(key)]: action } };
  return { ...s, keys: { ...obj(s.keys), [mod]: mine } };
}
