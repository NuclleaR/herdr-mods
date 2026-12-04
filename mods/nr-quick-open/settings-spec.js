// The settings this mod reads; mod-info.json declares the same for the Mod
// settings dialog (just test checks that both agree).
export const MOD = "nr-quick-open";
export const ROWS = { key: "rows", kind: "number", default: 200, min: 50, max: 2000 };
export const SETTINGS = [ROWS];
