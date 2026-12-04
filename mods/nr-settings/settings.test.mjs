import { test } from "node:test";
import assert from "node:assert/strict";
import { KEY, validate, readSetting } from "../../lib/settings.js";

test("KEY", () => {
  assert.equal(KEY, "nr.settings");
});

test("validate number", () => {
  const s = { key: "refresh_open", kind: "number", default: 3, min: 1, max: 60 };
  assert.deepEqual(validate(s, "5"), { ok: true, value: 5 });
  assert.deepEqual(validate(s, " 5 "), { ok: true, value: 5 });
  assert.deepEqual(validate(s, 7), { ok: true, value: 7 });
  for (const bad of ["", "abc", "2.5", 2.5, null, "1e1", "0x10"]) assert.equal(validate(s, bad).ok, false);
  assert.deepEqual(validate(s, "0"), { ok: false, error: "From 1 to 60" });
  assert.deepEqual(validate(s, "61"), { ok: false, error: "From 1 to 60" });
  assert.deepEqual(validate(s, "x"), { ok: false, error: "A whole number" });
});

test("validate choice", () => {
  const s = { key: "run_in", kind: "choice", default: "down", choices: ["down", "tab"] };
  assert.deepEqual(validate(s, "tab"), { ok: true, value: "tab" });
  assert.deepEqual(validate(s, "left"), { ok: false, error: "One of: down, tab" });
});

test("readSetting falls back to the default", () => {
  const s = { key: "refresh_open", kind: "number", default: 3, min: 1, max: 60 };
  assert.equal(readSetting(undefined, "nr-tasks", s), 3);
  assert.equal(readSetting({ "nr-tasks": { refresh_open: 10 } }, "nr-tasks", s), 10);
  for (const v of ["3", -5, 2.5, null, 61]) assert.equal(readSetting({ "nr-tasks": { refresh_open: v } }, "nr-tasks", s), 3);
  assert.equal(readSetting({ "nr-tasks": "x" }, "nr-tasks", s), 3);
  assert.equal(readSetting({ "nr-tasks": null }, "nr-tasks", s), 3);
  assert.equal(readSetting("x", "nr-tasks", s), 3);
  const c = { key: "run_in", kind: "choice", default: "down", choices: ["down", "tab"] };
  assert.equal(readSetting({ "nr-just": { run_in: "tab" } }, "nr-just", c), "tab");
  assert.equal(readSetting({ "nr-just": { run_in: "left" } }, "nr-just", c), "down");
});
