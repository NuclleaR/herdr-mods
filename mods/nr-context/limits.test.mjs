import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LIMITS, parseLimits, left, hudWindow } from "./limits.js";

const NOW = 1_800_000_000;

test("LIMITS: prints claude-hud's limits file; nothing when it is missing", () => {
  const home = mkdtempSync(join(tmpdir(), "nr-context-limits-"));
  const run = () => spawnSync("sh", ["-c", LIMITS], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: home } });
  assert.equal(run().stdout, "");
  assert.equal(run().status, 0);
  mkdirSync(join(home, ".cache", "claude-hud"), { recursive: true });
  writeFileSync(join(home, ".cache", "claude-hud", "limits.json"), '{"at":1}');
  assert.equal(run().stdout, '{"at":1}');
});

test("parseLimits: 5 hours and week, rounded; a window past its reset is dropped", () => {
  const json = JSON.stringify({ at: NOW, five_hour: { used_percentage: 63.6, resets_at: NOW + 3600 }, seven_day: { used_percentage: 40, resets_at: NOW - 1 } });
  assert.deepEqual(parseLimits(json, NOW), [{ label: "5 hours", percent: 64, resetsAt: NOW + 3600 }]);
});

test("hudWindow: this session's window from claude-hud; none → null", () => {
  const json = JSON.stringify({ at: NOW, sessions: { abc: { window: 400000, at: NOW } } });
  assert.equal(hudWindow(json, "/x/abc.jsonl"), 400000);
  assert.equal(hudWindow(json, "/x/other.jsonl"), null);
  assert.equal(hudWindow("{ half", "/x/abc.jsonl"), null);
  assert.equal(hudWindow(JSON.stringify({ sessions: { abc: { window: 0 } } }), "/x/abc.jsonl"), null);
});

test("parseLimits: broken or empty gives []", () => {
  assert.deepEqual(parseLimits("", NOW), []);
  assert.deepEqual(parseLimits("{ half", NOW), []);
});

test("left: minutes, hours and minutes, days and hours", () => {
  assert.equal(left(NOW + 47 * 60, NOW), "47m");
  assert.equal(left(NOW + 3 * 3600 + 12 * 60, NOW), "3h 12m");
  assert.equal(left(NOW + 4 * 86400 + 13 * 3600, NOW), "4d 13h");
  assert.equal(left(NOW - 5, NOW), "now");
});
