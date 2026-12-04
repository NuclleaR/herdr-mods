// The settings this mod reads; mod-info.json declares the same for the Mod
// settings dialog (just test checks that both agree).
export const MOD = "nr-timeline";
export const REFRESH_OPEN = { key: "refresh_open", kind: "number", default: 3, min: 0, max: 60 };
export const REFRESH_HIDDEN = { key: "refresh_hidden", kind: "number", default: 0, min: 0, max: 600 };
export const SETTINGS = [REFRESH_OPEN, REFRESH_HIDDEN];
