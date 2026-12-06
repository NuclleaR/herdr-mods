export const KEY = "nr.settings";

const WHOLE = /^-?\d+$/;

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

export function readSetting(store, mod, spec) {
  const entry = store && typeof store === "object" ? store[mod] : undefined;
  if (!entry || typeof entry !== "object") return spec.default;
  const value = entry[spec.key];
  if (spec.kind === "number" && typeof value !== "number") return spec.default;
  return validate(spec, value).ok ? value : spec.default;
}
