import { test } from "node:test";
import assert from "node:assert/strict";
import { chord, normKey, boundTo, rebind, stateKeys, giveBack } from "./keys.js";

const ev = (key, m = {}) => ({ key, modifiers: { shift: false, control: false, alt: false, platform: false, function: false, ...m } });

test("chord: modifiers in keys.json order", () => {
  assert.deepEqual(chord(ev("o", { alt: true })), { ok: true, key: "alt-o" });
  assert.deepEqual(chord(ev("P", { control: true, shift: true })), { ok: true, key: "ctrl-shift-p" });
  assert.deepEqual(chord(ev("k", { platform: true, alt: true })), { ok: true, key: "alt-cmd-k" });
  assert.deepEqual(chord(ev("f5")), { ok: true, key: "f5" });
});

test("chord: a lone modifier waits, a plain key is refused", () => {
  assert.deepEqual(chord(ev("shift", { shift: true })), { ok: false, wait: true });
  assert.deepEqual(chord(ev("control", { control: true })), { ok: false, wait: true });
  assert.equal(chord(ev("a")).ok, false);
  assert.equal(chord(ev("a", { shift: true })).ok, false);
  assert.equal(chord(ev("a")).error, "Hold Ctrl, Alt or Cmd with the key");
});

test("normKey: modifier order and minus", () => {
  assert.equal(normKey("shift-ctrl-p"), "ctrl-shift-p");
  assert.equal(normKey("ctrl--"), "ctrl--");
  assert.equal(normKey("Alt-F"), "alt-f");
});

const keys = { global: { "alt-f": "mod.open:nr-quick-open", "ctrl-shift-p": "app.palette", "alt-1": { command: "space.select", args: {} } }, terminal: { "ctrl-shift-c": "terminal.copy" } };

test("boundTo", () => {
  assert.deepEqual(boundTo(keys, "global", "mod.open:nr-quick-open"), ["alt-f"]);
  assert.deepEqual(boundTo(keys, "global", "mod.open:nr-branches"), []);
  assert.deepEqual(boundTo(null, "global", "x"), []);
});

test("rebind: moves the key, leaves the rest", () => {
  const r = rebind(keys, "global", "mod.open:nr-quick-open", "alt-o");
  assert.equal(r.ok, true);
  assert.equal(r.keys.global["alt-o"], "mod.open:nr-quick-open");
  assert.equal(r.keys.global["alt-f"], undefined);
  assert.equal(r.keys.global["ctrl-shift-p"], "app.palette");
  assert.equal(keys.global["alt-f"], "mod.open:nr-quick-open");
});

test("rebind: null removes it", () => {
  const r = rebind(keys, "global", "mod.open:nr-quick-open", null);
  assert.equal(r.ok, true);
  assert.deepEqual(boundTo(r.keys, "global", "mod.open:nr-quick-open"), []);
});

test("rebind: a key used by something else is an error, in any section or spelling", () => {
  assert.deepEqual(rebind(keys, "global", "mod.open:nr-quick-open", "shift-ctrl-p"), { ok: false, error: "ctrl-shift-p is used by app.palette" });
  assert.deepEqual(rebind(keys, "global", "mod.open:nr-quick-open", "ctrl-shift-c"), { ok: false, error: "ctrl-shift-c is used by terminal.copy (terminal)" });
  assert.deepEqual(rebind(keys, "global", "mod.open:nr-quick-open", "alt-1"), { ok: false, error: "alt-1 is used by space.select" });
  assert.equal(rebind(keys, "global", "mod.open:nr-quick-open", "alt-f").ok, true);
});

const takenState = { taken: { "nr-search": { terminal: { "ctrl-shift-f": "terminal.search" } } } };
const searchKeys = { global: { "ctrl-shift-f": "mod.open:nr-search" }, terminal: {} };

test("giveBack: moving the hotkey restores the taken key", () => {
  const r = giveBack(searchKeys, takenState, "nr-search", "alt-g");
  assert.equal(r.keys.terminal["ctrl-shift-f"], "terminal.search");
  assert.equal("nr-search" in r.state.taken, false);
});

test("giveBack: a key rebound by hand is left alone", () => {
  const r = giveBack({ ...searchKeys, terminal: { "ctrl-shift-f": "send:x" } }, takenState, "nr-search", "alt-g");
  assert.equal(r.keys.terminal["ctrl-shift-f"], "send:x");
  assert.equal("nr-search" in r.state.taken, false);
});

test("giveBack: same key again changes nothing", () => {
  const r = giveBack(searchKeys, takenState, "nr-search", "shift-ctrl-f");
  assert.equal(r.keys, searchKeys);
  assert.equal(r.state, takenState);
});

test("giveBack: null (Remove) restores", () => {
  assert.equal(giveBack(searchKeys, takenState, "nr-search", null).keys.terminal["ctrl-shift-f"], "terminal.search");
  assert.deepEqual(giveBack(searchKeys, {}, "nr-search", null), { keys: searchKeys, state: {} });
});

test("stateKeys: what hm unbinds on rm", () => {
  const state = { installed: ["nr-quick-open"], keys: { "nr-quick-open": { global: { "alt-f": "mod.open:nr-quick-open" } } } };
  assert.deepEqual(stateKeys(state, "nr-quick-open", "global", "mod.open:nr-quick-open", "alt-o").keys["nr-quick-open"], { global: { "alt-o": "mod.open:nr-quick-open" } });
  assert.deepEqual(stateKeys(state, "nr-quick-open", "global", "mod.open:nr-quick-open", null).keys["nr-quick-open"], { global: {} });
  assert.deepEqual(stateKeys({}, "nr-b", "global", "mod.open:nr-b", "alt-s").keys, { "nr-b": { global: { "alt-s": "mod.open:nr-b" } } });
});
