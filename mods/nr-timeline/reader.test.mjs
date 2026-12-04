// node --test mods/nr-timeline/reader.test.mjs
// Runs READ with sh on transcripts in a temp folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, appendFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdirSync, chmodSync } from "node:fs";
import { READ, FIND, parseRead } from "./reader.js";

// A machine: a stub hc that reports `pid` as t5's foreground, and Claude Code's
// session file for that pid.
function machine({ pid = 4242, session = "abc-123", transcript = true } = {}) {
  const home = mkdtempSync(join(tmpdir(), "nr-timeline-home-"));
  mkdirSync(join(home, "bin"));
  writeFileSync(join(home, "bin", "hc"), `#!/bin/sh\n[ "$1 $2" = "get t5" ] && printf '%s\\n' '{"address":"t5","foreground":${pid === null ? "null" : `{"pid":${pid}}`}}'\n`);
  chmodSync(join(home, "bin", "hc"), 0o755);
  mkdirSync(join(home, ".claude", "sessions"), { recursive: true });
  if (pid !== null) writeFileSync(join(home, ".claude", "sessions", `${pid}.json`), JSON.stringify({ pid, sessionId: session, cwd: "/w/p" }));
  mkdirSync(join(home, ".claude", "projects", "-w-p"), { recursive: true });
  const path = join(home, ".claude", "projects", "-w-p", `${session}.jsonl`);
  if (transcript) writeFileSync(path, user("one"));
  return { home, path };
}

function find(home, terminal = "t5", env = {}) {
  const r = spawnSync("sh", ["-c", FIND, "sh", terminal], { encoding: "utf8", env: { PATH: `${join(home, "bin")}:${process.env.PATH}`, HOME: home, ...env } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

test("FIND: the transcript of the session the terminal's foreground process runs", () => {
  const { home, path } = machine();
  assert.equal(find(home), path);
});
test("FIND: nothing when the terminal runs no Claude Code", () => assert.equal(find(machine({ pid: null }).home), ""));
test("FIND: nothing for another terminal", () => assert.equal(find(machine().home, "t9"), ""));
test("FIND: nothing before the session wrote its transcript", () => assert.equal(find(machine({ transcript: false }).home), ""));
test("FIND: CLAUDE_CONFIG_DIR is where Claude Code keeps its files", () => {
  const { home } = machine();
  assert.equal(find(home, "t5", { CLAUDE_CONFIG_DIR: join(home, "elsewhere") }), "");
});

const user = (text, t = "2026-12-04T16:21:00Z") => JSON.stringify({ type: "user", timestamp: t, message: { role: "user", content: text } }) + "\n";
const toolResult = JSON.stringify({ type: "user", timestamp: "2026-12-04T16:22:00Z", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: "big output" }] } }) + "\n";
const assistant = JSON.stringify({ type: "assistant", timestamp: "2026-12-04T16:22:00Z", message: { role: "assistant", content: [{ type: "text", text: "hi" }] } }) + "\n";

function file(text) {
  const path = join(mkdtempSync(join(tmpdir(), "nr-timeline-")), "t.jsonl");
  writeFileSync(path, text);
  return path;
}

function read(path, from) {
  const r = spawnSync("sh", ["-c", READ, "sh", path, `${from}`], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return parseRead(r.stdout);
}

test("reads complete lines and returns the new byte count", () => {
  const path = file(user("one") + user("two"));
  const r = read(path, 0);
  assert.equal(r.size, statSync(path).size);
  assert.deepEqual(r.records.map((x) => x.c), ["one", "two"]);
  assert.equal(r.records[0].t, "2026-12-04T16:21:00Z");
  assert.equal(r.records[0].meta, false);
});

test("a partial last line is left for the next read", () => {
  const whole = user("two");
  const path = file(user("one") + whole.slice(0, 20));
  const r = read(path, 0);
  assert.equal(r.size, Buffer.byteLength(user("one")));
  assert.equal(r.records.length, 1);
  appendFileSync(path, whole.slice(20));
  const next = read(path, r.size);
  assert.deepEqual(next.records.map((x) => x.c), ["two"]);
  assert.equal(next.size, statSync(path).size);
});

test("from a byte count, only newer records come back", () => {
  const path = file(user("one") + user("двa"));
  const r = read(path, Buffer.byteLength(user("one")));
  assert.deepEqual(r.records.map((x) => x.c), ["двa"]);
});

test("nothing new: the same count, no records", () => {
  const path = file(user("one"));
  const size = statSync(path).size;
  assert.deepEqual(read(path, size), { size, reset: false, missing: false, records: [] });
});

test("a shorter file says reset", () => assert.equal(read(file(user("one")), 10_000).reset, true));

test("a missing file says missing", () => assert.equal(read("/nonexistent/nr-timeline.jsonl", 0).missing, true));

test("the agent's text comes as {a: true}, its tool calls do not; tool results come with no text", () => {
  const toolUse = JSON.stringify({ type: "assistant", timestamp: "2026-12-04T16:22:00Z", message: { role: "assistant", content: [{ type: "tool_use", name: "Bash", input: { command: "ls" } }] } }) + "\n";
  const r = read(file(assistant + toolUse + toolResult + "not json\n" + user("one")), 0);
  assert.deepEqual(r.records.map((x) => [x.a ?? false, x.c]), [[true, ["hi"]], [false, []], [false, "one"]]);
});
test("a sub-agent's records (isSidechain) are left out", () => {
  const side = JSON.stringify({ type: "user", isSidechain: true, timestamp: "2026-12-04T16:22:00Z", message: { role: "user", content: "task for a helper" } }) + "\n";
  assert.deepEqual(read(file(side + user("one")), 0).records.map((x) => x.c), ["one"]);
});
