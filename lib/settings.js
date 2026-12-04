// Mod settings: values set in the Mod settings dialog (nr-settings), kept in
// shared("nr.settings") as { "<mod>": { "<key>": value } }, only values that
// differ from the default. A mod reads a value with readSetting and always has
// its own default: a missing or hand-broken value never breaks the mod.
//
// A spec: { key, kind: "number", default, min, max }
//       | { key, kind: "choice", default, choices: [value, …] }
//       | { key, kind: "action" }

export const KEY = "nr.settings";

const WHOLE = /^-?\d+$/;

// Checks a value typed or picked in the dialog. Numbers may come as text.
export function validate(spec, raw) {
  if (spec.kind === "number") {
    let n;
    if (typeof raw === "number") n = raw;
    else if (typeof raw === "string" && WHOLE.test(raw.trim())) n = Number(raw.trim());
    else return { ok: false, error: "A whole number" };
    if (!Number.isInteger(n)) return { ok: false, error: "A whole number" };
    if (n < spec.min || n > spec.max) return { ok: false, error: `From ${spec.min} to ${spec.max}` };
    return { ok: true, value: n };
  }
  if (spec.kind === "choice") {
    if (spec.choices.includes(raw)) return { ok: true, value: raw };
    return { ok: false, error: `One of: ${spec.choices.join(", ")}` };
  }
  return { ok: false, error: "Not a value" };
}

// The stored value when it is valid, else the spec's default. A number must
// be stored as a number: a stored "3" is a broken file, not typed text.
export function readSetting(store, mod, spec) {
  const entry = store && typeof store === "object" ? store[mod] : undefined;
  if (!entry || typeof entry !== "object") return spec.default;
  const value = entry[spec.key];
  if (spec.kind === "number" && typeof value !== "number") return spec.default;
  return validate(spec, value).ok ? value : spec.default;
}
