// The settings this mod reads; mod-info.json declares the same for the Mod
// settings dialog (just test checks that both agree).
export const MOD = "nr-prs";
export const REFRESH = { key: "refresh", kind: "number", default: 120, min: 0, max: 3600 };
export const SETTINGS = [REFRESH];
