import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FIND, USAGE, parseFind, parseUsage } from "./session.js";

function machine({ pid = 4242, session = "abc-123" } = {}) {
  const home = mkdtempSync(join(tmpdir(), "nr-context-home-"));
  mkdirSync(join(home, "bin"));
  writeFileSync(join(home, "bin", "hc"), `#!/bin/sh\n[ "$1 $2" = "get t5" ] && printf '%s\\n' '{"address":"t5","foreground":${pid === null ? "null" : `{"pid":${pid}}`}}'\n`);
  chmodSync(join(home, "bin", "hc"), 0o755);
  mkdirSync(join(home, ".claude", "sessions"), { recursive: true });
  if (pid !== null) writeFileSync(join(home, ".claude", "sessions", `${pid}.json`), JSON.stringify({ pid, sessionId: session, cwd: "/w/p" }));
  mkdirSync(join(home, ".claude", "projects", "-w-p"), { recursive: true });
  const path = join(home, ".claude", "projects", "-w-p", `${session}.jsonl`);
  writeFileSync(path, "{}\n");
  return { home, path };
}

function find(home, terminal = "t5") {
  const r = spawnSync("sh", ["-c", FIND, "sh", terminal], { encoding: "utf8", env: { PATH: `${join(home, "bin")}:${process.env.PATH}`, HOME: home } });
  assert.equal(r.status, 0, r.stderr);
  return parseFind(r.stdout);
}

test("FIND: transcript path and cwd of the terminal's session", () => {
  const { home, path } = machine();
  assert.deepEqual(find(home), { path, cwd: "/w/p" });
});
test("FIND: nothing when the terminal runs no Claude Code", () => assert.equal(find(machine({ pid: null }).home), null));
test("FIND: nothing for another terminal", () => assert.equal(find(machine().home, "t9"), null));

const assistant = (usage, extra = {}) => JSON.stringify({ type: "assistant", message: { model: "claude-opus-5-5", usage }, ...extra }) + "\n";
const user = JSON.stringify({ type: "user", message: { content: "hi" } }) + "\n";

function file(text) {
  const path = join(mkdtempSync(join(tmpdir(), "nr-context-")), "t.jsonl");
  writeFileSync(path, text);
  return path;
}

function usage(path) {
  const r = spawnSync("sh", ["-c", USAGE, "sh", path], { encoding: "utf8", maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stderr);
  return parseUsage(r.stdout);
}

test("USAGE: the sum of the last main-chain assistant usage", () => {
  const path = file(assistant({ input_tokens: 1 }) + assistant({ input_tokens: 10, cache_read_input_tokens: 300000, cache_creation_input_tokens: 8500, output_tokens: 99 }) + user);
  assert.deepEqual(usage(path), { model: "claude-opus-5-5", used: 308510 });
});
test("USAGE: sidechain and user records are skipped", () => {
  const path = file(assistant({ input_tokens: 7 }) + assistant({ input_tokens: 500 }, { isSidechain: true }) + user);
  assert.equal(usage(path).used, 7);
});
test("USAGE: no assistant record in the tail gives null", () => {
  const big = JSON.stringify({ type: "user", message: { content: "x".repeat(3 * 1024 * 1024) } }) + "\n";
  assert.equal(usage(file(assistant({ input_tokens: 7 }) + big)), null);
});
test("USAGE: a missing file says missing", () => assert.deepEqual(usage("/nonexistent/nr-context.jsonl"), { missing: true }));
