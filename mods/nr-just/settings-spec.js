export const MOD = "nr-just";
export const RUN_IN = { key: "run_in", kind: "choice", default: "down", choices: ["down", "tab"] };
export const JUSTFILE_CHECK = { key: "justfile_check", kind: "number", default: 60, min: 0, max: 600 };
export const SETTINGS = [RUN_IN, JUSTFILE_CHECK];
