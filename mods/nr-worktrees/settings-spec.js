// The settings this mod reads; mod-info.json declares the same for the Mod
// settings dialog (just test checks that both agree).
export const MOD = "nr-worktrees";
export const REFRESH = { key: "refresh", kind: "number", default: 120, min: 0, max: 3600 };
export const FETCH_TIMEOUT = { key: "fetch_timeout", kind: "number", default: 30, min: 5, max: 300 };
export const SETTINGS = [REFRESH, FETCH_TIMEOUT];
