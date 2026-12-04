// node --test mods/nr-tasks/hook.test.mjs
// Runs nr-task.sh with a stub hc that logs its arguments.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HOOK = join(dirname(fileURLToPath(import.meta.url)), "nr-task.sh");

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "nr-task-"));
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin", "hc"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${dir}/hc.log"\n`);
  chmodSync(join(dir, "bin", "hc"), 0o755);
  return dir;
}

function run(dir, input, env = { HC_TERMINAL_ID: "t9" }) {
  const r = spawnSync("sh", [HOOK], {
    input: typeof input === "string" ? input : JSON.stringify(input),
    env: { PATH: `${join(dir, "bin")}:${process.env.PATH}`, HOME: dir, ...env },
    encoding: "utf8",
  });
  const log = existsSync(join(dir, "hc.log")) ? readFileSync(join(dir, "hc.log"), "utf8").trim() : "";
  return { ...r, log };
}

const use = (name, path, timestamp) => JSON.stringify({ type: "assistant", ...(timestamp ? { timestamp } : {}), message: { content: [{ type: "tool_use", id: "x", name, input: { file_path: path } }] } });

function transcript(dir, lines, sub = []) {
  const path = join(dir, "s1.jsonl");
  writeFileSync(path, lines.join("\n") + "\n");
  if (sub.length) {
    mkdirSync(join(dir, "s1", "subagents"), { recursive: true });
    writeFileSync(join(dir, "s1", "subagents", "agent-a.jsonl"), sub.join("\n") + "\n");
  }
  return path;
}

test("post tool use on a todo labels the terminal", () => {
  const dir = setup();
  const r = run(dir, { hook_event_name: "PostToolUse", session_id: "s1", transcript_path: "/tr.jsonl", tool_name: "Write", tool_input: { file_path: "/r/doc/PV-1-x/TODO.md" } });
  assert.equal(r.status, 0);
  assert.equal(r.log, "label t9 nr.todo=/r/doc/PV-1-x/TODO.md nr.task=/r/doc/PV-1-x nr.session=s1 nr.transcript=/tr.jsonl");
});

test("post tool use on a SpecKit tasks.md labels the terminal", () => {
  const dir = setup();
  const r = run(dir, { hook_event_name: "PostToolUse", session_id: "s1", transcript_path: "/tr.jsonl", tool_name: "Edit", tool_input: { file_path: "/r/specs/001-albums/tasks.md" } });
  assert.equal(r.log, "label t9 nr.todo=/r/specs/001-albums/tasks.md nr.task=/r/specs/001-albums nr.session=s1 nr.transcript=/tr.jsonl");
});

test("post tool use on a superpowers plan labels the terminal", () => {
  const dir = setup();
  const r = run(dir, { hook_event_name: "PostToolUse", session_id: "s1", transcript_path: "/tr.jsonl", tool_name: "Edit", tool_input: { file_path: "/r/docs/superpowers/plans/p.md" } });
  assert.equal(r.log, "label t9 nr.todo=/r/docs/superpowers/plans/p.md nr.task=/r/docs/superpowers/plans nr.session=s1 nr.transcript=/tr.jsonl");
});

test("session start finds a SpecKit tasks.md", () => {
  const dir = setup();
  const tr = transcript(dir, [use("Write", "/r/doc/A/TODO.md"), use("Edit", "/r/specs/002-x/tasks.md"), use("Write", "/r/specs/002-x/plan.md")]);
  const r = run(dir, { hook_event_name: "SessionStart", session_id: "s1", transcript_path: tr });
  assert.equal(r.log, `label t9 nr.todo=/r/specs/002-x/tasks.md nr.task=/r/specs/002-x nr.session=s1 nr.transcript=${tr}`);
});

test("post tool use on another file does nothing", () => {
  const dir = setup();
  const r = run(dir, { hook_event_name: "PostToolUse", session_id: "s1", transcript_path: "/tr.jsonl", tool_name: "Edit", tool_input: { file_path: "/r/doc/PV-1-x/Context.md" } });
  assert.equal(r.status, 0);
  assert.equal(r.log, "");
});

test("session start finds the last written todo, subagents included", () => {
  const dir = setup();
  const tr = transcript(dir, [use("Write", "/r/doc/A/TODO.md"), use("Read", "/r/doc/C/TODO.md")], [use("Edit", "/r/doc/B/TODO_x.md")]);
  const r = run(dir, { hook_event_name: "SessionStart", session_id: "s1", transcript_path: tr, source: "resume" });
  assert.equal(r.log, `label t9 nr.todo=/r/doc/B/TODO_x.md nr.task=/r/doc/B nr.session=s1 nr.transcript=${tr}`);
});

test("session start takes the newest write by time, not the last file read", () => {
  const dir = setup();
  const tr = transcript(dir,
    [use("Write", "/r/doc/B/TODO.md", "2026-12-04T12:00:00.000Z")],
    [use("Edit", "/r/doc/A/TODO.md", "2026-12-04T09:00:00.000Z")]);
  const r = run(dir, { hook_event_name: "SessionStart", session_id: "s1", transcript_path: tr, source: "resume" });
  assert.equal(r.log, `label t9 nr.todo=/r/doc/B/TODO.md nr.task=/r/doc/B nr.session=s1 nr.transcript=${tr}`);
});

test("reads are ignored", () => {
  const dir = setup();
  const tr = transcript(dir, [use("Read", "/r/doc/C/TODO.md")]);
  const r = run(dir, { hook_event_name: "SessionStart", session_id: "s1", transcript_path: tr });
  assert.equal(r.log, `label t9 nr.todo= nr.task= nr.session=s1 nr.transcript=${tr}`);
});

test("session start without todo clears labels", () => {
  const dir = setup();
  const r = run(dir, { hook_event_name: "SessionStart", session_id: "s2", transcript_path: join(dir, "missing.jsonl") });
  assert.equal(r.log, `label t9 nr.todo= nr.task= nr.session=s2 nr.transcript=${join(dir, "missing.jsonl")}`);
});

test("no HC_TERMINAL_ID does nothing", () => {
  const dir = setup();
  const r = run(dir, { hook_event_name: "PostToolUse", session_id: "s1", transcript_path: "/tr", tool_input: { file_path: "/r/doc/A/TODO.md" } }, {});
  assert.equal(r.status, 0);
  assert.equal(r.log, "");
});

test("bad JSON exits 0 with no output", () => {
  const dir = setup();
  const r = run(dir, "{not json");
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "");
  assert.equal(r.stderr, "");
  assert.equal(r.log, "");
});

test("hc in ~/.local/bin when not on PATH", () => {
  const dir = setup();
  mkdirSync(join(dir, ".local", "bin"), { recursive: true });
  writeFileSync(join(dir, ".local", "bin", "hc"), `#!/bin/sh\nprintf 'local %s\\n' "$*" >> "${dir}/hc.log"\n`);
  chmodSync(join(dir, ".local", "bin", "hc"), 0o755);
  const r = spawnSync("sh", [HOOK], {
    input: JSON.stringify({ hook_event_name: "PostToolUse", session_id: "s1", transcript_path: "/tr", tool_input: { file_path: "/r/doc/A/TODO.md" } }),
    env: { PATH: "/usr/bin:/bin", HOME: dir, HC_TERMINAL_ID: "t9" }, encoding: "utf8",
  });
  assert.equal(r.status, 0);
  assert.match(readFileSync(join(dir, "hc.log"), "utf8"), /^local label t9 nr\.todo=\/r\/doc\/A\/TODO\.md/);
});
