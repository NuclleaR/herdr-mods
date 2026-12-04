// node --test mods/nr-tasks/setup.test.mjs
// Runs SETUP and CHECK against a temporary HOME.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync, chmodSync, statSync, lstatSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SETUP, CHECK } from "./setup.js";

const COMMAND = 'sh "$HOME/.claude/hooks/nr-task.sh"';

function home({ hc = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "nr-setup-"));
  mkdirSync(join(dir, "bin"));
  if (hc) {
    writeFileSync(join(dir, "bin", "hc"), "#!/bin/sh\n");
    chmodSync(join(dir, "bin", "hc"), 0o755);
  }
  return dir;
}

const sh = (dir, script, ...args) => spawnSync("sh", ["-c", script, "sh", ...args], {
  env: { PATH: `${join(dir, "bin")}:/usr/bin:/bin`, HOME: dir }, encoding: "utf8",
});
const settings = (dir) => JSON.parse(readFileSync(join(dir, ".claude", "settings.json"), "utf8"));

test("fresh home gets the script and both hooks", () => {
  const dir = home();
  const r = sh(dir, SETUP, "#!/bin/sh\necho hook\n");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const script = join(dir, ".claude", "hooks", "nr-task.sh");
  assert.equal(readFileSync(script, "utf8"), "#!/bin/sh\necho hook\n");
  assert.ok(statSync(script).mode & 0o100);
  const s = settings(dir);
  assert.deepEqual(s.hooks.SessionStart, [{ hooks: [{ type: "command", command: COMMAND }] }]);
  assert.deepEqual(s.hooks.PostToolUse, [{ matcher: "Write|Edit|MultiEdit", hooks: [{ type: "command", command: COMMAND }] }]);
});

test("existing hooks and settings stay", () => {
  const dir = home();
  mkdirSync(join(dir, ".claude"));
  const mine = { model: "opus", hooks: {
    PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "guard.sh" }] }],
    PostToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "fmt.sh" }] }],
  } };
  writeFileSync(join(dir, ".claude", "settings.json"), JSON.stringify(mine));
  assert.equal(sh(dir, SETUP, "x").status, 0);
  const s = settings(dir);
  assert.equal(s.model, "opus");
  assert.deepEqual(s.hooks.PreToolUse, mine.hooks.PreToolUse);
  assert.deepEqual(s.hooks.PostToolUse[0], mine.hooks.PostToolUse[0]);
  assert.equal(s.hooks.PostToolUse.length, 2);
  assert.equal(s.hooks.SessionStart.length, 1);
});

test("twice adds nothing", () => {
  const dir = home();
  sh(dir, SETUP, "x");
  const once = readFileSync(join(dir, ".claude", "settings.json"), "utf8");
  sh(dir, SETUP, "x");
  assert.equal(readFileSync(join(dir, ".claude", "settings.json"), "utf8"), once);
});

test("missing hc stops before any change", () => {
  const dir = home({ hc: false });
  const r = sh(dir, SETUP, "x");
  assert.equal(r.status, 3);
  assert.equal(r.stdout.trim(), "missing hc");
  assert.ok(!existsSync(join(dir, ".claude")));
});

test("a broken settings.json is left alone", () => {
  const dir = home();
  mkdirSync(join(dir, ".claude"));
  writeFileSync(join(dir, ".claude", "settings.json"), "{ broken");
  const r = sh(dir, SETUP, "x");
  assert.equal(r.status, 4);
  assert.equal(readFileSync(join(dir, ".claude", "settings.json"), "utf8"), "{ broken");
});

test("a symlinked settings.json stays a link; its file keeps its mode", () => {
  const dir = home();
  mkdirSync(join(dir, ".claude"));
  mkdirSync(join(dir, "dotfiles"));
  const real = join(dir, "dotfiles", "settings.json");
  writeFileSync(real, JSON.stringify({ model: "opus" }));
  chmodSync(real, 0o600);
  symlinkSync(real, join(dir, ".claude", "settings.json"));
  const r = sh(dir, SETUP, "x");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(lstatSync(join(dir, ".claude", "settings.json")).isSymbolicLink());
  const s = JSON.parse(readFileSync(real, "utf8"));
  assert.equal(s.model, "opus");
  assert.equal(s.hooks.SessionStart.length, 1);
  assert.equal(statSync(real).mode & 0o777, 0o600);
});

test("CHECK puts the mod's hook text over an outdated copy", () => {
  const dir = home();
  sh(dir, SETUP, "#!/bin/sh\nold\n");
  const settingsBefore = readFileSync(join(dir, ".claude", "settings.json"), "utf8");
  assert.equal(sh(dir, CHECK, "#!/bin/sh\nnew\n").stdout.trim(), "yes");
  const script = join(dir, ".claude", "hooks", "nr-task.sh");
  assert.equal(readFileSync(script, "utf8"), "#!/bin/sh\nnew\n");
  assert.ok(statSync(script).mode & 0o100);
  assert.equal(readFileSync(join(dir, ".claude", "settings.json"), "utf8"), settingsBefore);
});

test("CHECK writes no hook where it isn't set up", () => {
  const dir = home();
  assert.equal(sh(dir, CHECK, "#!/bin/sh\nnew\n").stdout.trim(), "no");
  assert.ok(!existsSync(join(dir, ".claude", "hooks", "nr-task.sh")));
});

test("CHECK says no, then yes after setup", () => {
  const dir = home();
  assert.equal(sh(dir, CHECK).stdout.trim(), "no");
  sh(dir, SETUP, "x");
  assert.equal(sh(dir, CHECK).stdout.trim(), "yes");
});
