export const MOD = "nr-context";
export const REFRESH_OPEN = { key: "refresh_open", kind: "number", default: 3, min: 0, max: 60 };
export const REFRESH_HIDDEN = { key: "refresh_hidden", kind: "number", default: 0, min: 0, max: 600 };
export const WINDOW = { key: "window", kind: "choice", default: "auto", choices: ["auto", "200k", "1m"] };
export const SETTINGS = [REFRESH_OPEN, REFRESH_HIDDEN, WINDOW];
