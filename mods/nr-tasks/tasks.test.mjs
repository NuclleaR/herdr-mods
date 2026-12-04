// node --test mods/nr-tasks/tasks.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTasks, inlineParts, taskId, taskFolder, isTaskPath, taskFiles, stillKnown } from "./tasks.js";

test("parseTasks: title, steps, nesting, counts", () => {
  const t = parseTasks("# PV-1: x\n\n## Steps\n\n- [x] a\n  - [ ] b\n* [X] c\n- not a step\n");
  assert.equal(t.title, "PV-1: x");
  assert.deepEqual(t.groups.map((g) => [g.heading, g.done, g.total]), [["Steps", 2, 3]]);
  assert.deepEqual(t.groups[0].steps.map((s) => [s.text, s.done, s.depth]), [["a", true, 0], ["b", false, 1], ["c", true, 0]]);
  assert.equal(t.done, 2);
  assert.equal(t.total, 3);
});

test("parseTasks: no title, steps before any heading, CRLF", () => {
  const t = parseTasks("- [ ] a\r\n- [x] b\r\n");
  assert.equal(t.title, null);
  assert.deepEqual(t.groups.map((g) => [g.heading, g.total]), [[null, 2]]);
});

test("parseTasks: SpecKit phases, ids and tags; sections without steps dropped", () => {
  const t = parseTasks([
    "# Tasks: Photo albums", "", "## Format: `[ID] [P?] [Story] Description`", "",
    "## Phase 1: Setup (Shared Infrastructure)", "- [x] T001 Create project structure",
    "## Phase 3: User Story 1 - Albums (Priority: P1) 🎯 MVP", "### Tests for User Story 1",
    "- [ ] T010 [P] [US1] Contract test in tests/contract/test_x.py",
    "- [X] T012 [US1] Create Album model",
    "## Dependencies & Execution Order",
  ].join("\n"));
  assert.equal(t.title, "Tasks: Photo albums");
  assert.deepEqual(t.groups.map((g) => [g.heading, g.done, g.total]), [
    ["Phase 1: Setup (Shared Infrastructure)", 1, 1],
    ["Phase 3: User Story 1 - Albums (Priority: P1) 🎯 MVP", 1, 2],
  ]);
  const s = t.groups[1].steps[0];
  assert.deepEqual([s.id, s.tags, s.text], ["T010", ["P", "US1"], "Contract test in tests/contract/test_x.py"]);
  assert.deepEqual([t.groups[0].steps[0].id, t.groups[0].steps[0].tags], ["T001", []]);
});

test("parseTasks: an indented line after a step continues it", () => {
  const t = parseTasks("- [x] 5.1 guard for a non-member and a\n  member of another tenant\n- [ ] next\n\n  not a continuation after a blank line\n");
  assert.deepEqual(t.groups[0].steps.map((s) => s.text), ["5.1 guard for a non-member and a member of another tenant", "next"]);
});

test("stillKnown: same terminal, label and, for a branch guess, branch", () => {
  const known = { address: "m/t1", label: null, branch: "1234-foo", task: { by: "branch" } };
  assert.equal(stillKnown(known, { address: "m/t1", label: null, branch: "1234-foo" }), true);
  assert.equal(stillKnown(known, { address: "m/t1", label: null, branch: "5678-bar" }), false);
  assert.equal(stillKnown(known, { address: "m/t2", label: null, branch: "1234-foo" }), false);
  assert.equal(stillKnown(known, { address: "m/t1", label: "/r/doc/X", branch: "1234-foo" }), false);
  const bySession = { address: "m/t1", label: "/r/doc/X", branch: "1234-foo", task: { by: "session" } };
  assert.equal(stillKnown(bySession, { address: "m/t1", label: "/r/doc/X", branch: "5678-bar" }), true);
  assert.equal(stillKnown({ ...known, task: null }, { address: "m/t1", label: null, branch: "1234-foo" }), false);
  assert.equal(stillKnown(null, { address: "m/t1", label: null, branch: null }), false);
});

test("parseTasks: a plain step keeps its brackets", () => {
  const s = parseTasks("- [ ] fix [P] flag\n").groups[0].steps[0];
  assert.deepEqual([s.id, s.tags, s.text], [null, [], "fix [P] flag"]);
});

test("inlineParts: code spans apart, bold marks gone", () => {
  assert.deepEqual(inlineParts("Add `User.members` in **app/models** (next to `tenant`)"), [
    { code: false, text: "Add " }, { code: true, text: "User.members" },
    { code: false, text: " in app/models (next to " }, { code: true, text: "tenant" }, { code: false, text: ")" },
  ]);
  assert.deepEqual(inlineParts("plain __text__"), [{ code: false, text: "plain text" }]);
  assert.deepEqual(inlineParts("an `unclosed tick"), [{ code: false, text: "an `unclosed tick" }]);
  assert.deepEqual(inlineParts("`**kept**`"), [{ code: true, text: "**kept**" }]);
});

test("taskId from a branch", () => {
  assert.equal(taskId("1234-add-language"), "1234");
  assert.equal(taskId("PV-6809-ip-data"), "6809");
  assert.equal(taskId("001-photo-albums"), "001");
  assert.equal(taskId("main"), null);
  assert.equal(taskId(null), null);
});

test("taskFolder matches both folder forms, not other numbers", () => {
  const names = ["6533-persona", "PV-6809-ip-data", "PV-68090-other", "2026-12-01-x", "001-photo-albums"];
  assert.equal(taskFolder(names, "6809"), "PV-6809-ip-data");
  assert.equal(taskFolder(names, "6533"), "6533-persona");
  assert.equal(taskFolder(names, "001"), "001-photo-albums");
  assert.equal(taskFolder(names, "1"), null);
  assert.equal(taskFolder(names, null), null);
});

test("isTaskPath: doc TODOs and SpecKit tasks", () => {
  assert.ok(isTaskPath("/r/doc/PV-1-x/TODO.md"));
  assert.ok(isTaskPath("/r/doc/PV-1-x/TODO_phase1.md"));
  assert.ok(isTaskPath("/r/specs/001-albums/tasks.md"));
  assert.ok(!isTaskPath("/r/specs/001-albums/plan.md"));
  assert.ok(!isTaskPath("/r/doc/PV-1-x/Context.md"));
  assert.ok(!isTaskPath("/r/doc/TODO.md"));
  assert.ok(!isTaskPath("/r/doc/a/b/TODO.md"));
});

test("taskFiles order", () => {
  assert.deepEqual(taskFiles(["QA.md", "TODO_b.md", "TODO.md", "TODO_a.md"]), ["TODO.md", "TODO_a.md", "TODO_b.md"]);
  assert.deepEqual(taskFiles(["spec.md", "plan.md", "tasks.md"]), ["tasks.md"]);
});
