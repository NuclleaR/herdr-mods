// The settings this mod reads; mod-info.json declares the same for the Mod
// settings dialog (just test checks that both agree). JUSTFILE_CHECK is read
// by nr-tabs (patches/tabs/just-space.js), which keeps its own copy of it.
export const MOD = "nr-just";
// Herdr's terminal.open place: "down" splits the focused pane, "tab" opens a tab
export const RUN_IN = { key: "run_in", kind: "choice", default: "down", choices: ["down", "tab"] };
export const JUSTFILE_CHECK = { key: "justfile_check", kind: "number", default: 60, min: 0, max: 600 };
export const SETTINGS = [RUN_IN, JUSTFILE_CHECK];
