import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SET_OVERRIDE, pluginArgs, reloadSteps } from "./actions.js";

function project(settings) {
  const dir = mkdtempSync(join(tmpdir(), "nr-context-act-"));
  if (settings !== undefined) {
    mkdirSync(join(dir, ".claude"));
    writeFileSync(join(dir, ".claude", "settings.local.json"), settings);
  }
  return dir;
}

function set(dir, name, value) {
  const r = spawnSync("sh", ["-c", SET_OVERRIDE, "sh", dir, name, value], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(readFileSync(join(dir, ".claude", "settings.local.json"), "utf8"));
}

test("off: adds the key, keeps permissions and other overrides", () => {
  const dir = project(JSON.stringify({ permissions: { allow: ["x"] }, skillOverrides: { a: "off" } }));
  assert.deepEqual(set(dir, "b", "off"), { permissions: { allow: ["x"] }, skillOverrides: { a: "off", b: "off" } });
});

test("off: creates .claude/settings.local.json when missing", () => {
  const dir = project();
  assert.deepEqual(set(dir, "plugin:skill", "off"), { skillOverrides: { "plugin:skill": "off" } });
});

test("on: removes the key; the last one removes skillOverrides", () => {
  const dir = project(JSON.stringify({ permissions: {}, skillOverrides: { a: "off", b: "off" } }));
  assert.deepEqual(set(dir, "a", "on"), { permissions: {}, skillOverrides: { b: "off" } });
  assert.deepEqual(set(dir, "b", "on"), { permissions: {} });
});

test("an empty file is treated as {}", () => assert.deepEqual(set(project(""), "a", "off"), { skillOverrides: { a: "off" } }));

test("broken JSON is left alone and the script fails", () => {
  const dir = project("{nope");
  const r = spawnSync("sh", ["-c", SET_OVERRIDE, "sh", dir, "a", "off"], { encoding: "utf8" });
  assert.notEqual(r.status, 0);
  assert.equal(readFileSync(join(dir, ".claude", "settings.local.json"), "utf8"), "{nope");
  assert.equal(existsSync(join(dir, ".claude", "settings.local.json.nr-context")), false);
});

test("pluginArgs: the entry's own scope, user when unknown", () => {
  assert.deepEqual(pluginArgs("disable", "superpowers@claude-plugins-official"), ["plugin", "disable", "superpowers@claude-plugins-official", "--scope", "user"]);
  assert.deepEqual(pluginArgs("update", "a@m", "local"), ["plugin", "update", "a@m", "--scope", "local"]);
});

test("reloadSteps: ctrl+u first, only the needed commands", () => {
  assert.deepEqual(reloadSteps({ plugins: true, skills: false }, "t5"), [["keys", "t5", "ctrl+u"], ["send", "t5", "/reload-plugins"]]);
  assert.deepEqual(reloadSteps({ plugins: true, skills: true }, "t5"), [["keys", "t5", "ctrl+u"], ["send", "t5", "/reload-plugins"], ["send", "t5", "/reload-skills"]]);
  assert.deepEqual(reloadSteps({ plugins: false, skills: false }, "t5"), []);
});
