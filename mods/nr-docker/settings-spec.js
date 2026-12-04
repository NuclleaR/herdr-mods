// The settings this mod reads; mod-info.json declares the same for the Mod
// settings dialog (just test checks that both agree).
export const MOD = "nr-docker";
export const LOG_LINES = { key: "log_lines", kind: "number", default: 200, min: 10, max: 10000 };
export const ACTION_TIMEOUT = { key: "action_timeout", kind: "number", default: 120, min: 10, max: 600 };
export const SETTINGS = [LOG_LINES, ACTION_TIMEOUT];
