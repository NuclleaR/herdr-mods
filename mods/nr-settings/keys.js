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

export function giveBack(keys, state, mod, key) {
  const s = obj(state);
  const taken = obj(obj(s.taken)[mod]);
  const entries = Object.entries(taken).flatMap(([sec, binds]) => Object.entries(obj(binds)).map(([k, a]) => [sec, k, a]));
  if (!entries.length) return { keys, state };
  if (key !== null && entries.some(([, k]) => normKey(k) === normKey(key))) return { keys, state };
  const all = { ...obj(keys) };
  for (const [sec, k, a] of entries) {
    const binds = obj(all[sec]);
    if (Object.keys(binds).some((b) => normKey(b) === normKey(k))) continue;
    all[sec] = { ...binds, [k]: a };
  }
  const { [mod]: _gone, ...rest } = obj(s.taken);
  return { keys: all, state: { ...s, taken: rest } };
}

export function stateKeys(state, mod, section, action, key) {
  const s = obj(state);
  const mine = { ...obj(obj(s.keys)[mod]), [section]: key === null ? {} : { [normKey(key)]: action } };
  return { ...s, keys: { ...obj(s.keys), [mod]: mine } };
}
