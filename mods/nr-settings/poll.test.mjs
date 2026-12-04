import { test } from "node:test";
import assert from "node:assert/strict";
import { TICK, due, pollDue, panelShown } from "../../lib/poll.js";

test("TICK", () => {
  assert.equal(TICK, 1000);
});

test("due", () => {
  assert.equal(due(10_000, 0, 0), false);
  assert.equal(due(10_000, 0, 10), true);
  assert.equal(due(9_999, 0, 10), false);
});

test("pollDue", () => {
  const base = { now: 600_000, last: 0, open: 3, hidden: 0 };
  assert.equal(pollDue({ ...base, shown: true, wasShown: false }), true);
  assert.equal(pollDue({ ...base, shown: true, wasShown: false, last: 599_900 }), true);
  assert.equal(pollDue({ ...base, shown: false, wasShown: false }), false);
  assert.equal(pollDue({ ...base, shown: false, wasShown: true }), false);
  assert.equal(pollDue({ ...base, shown: false, wasShown: false, hidden: 300, last: 360_000 }), false);
  assert.equal(pollDue({ ...base, shown: false, wasShown: false, hidden: 300, last: 300_000 }), true);
  assert.equal(pollDue({ ...base, shown: true, wasShown: true, last: 598_000 }), false);
  assert.equal(pollDue({ ...base, shown: true, wasShown: true, last: 597_000 }), true);
  // 0 = off while open too: only the refresh on opening
  assert.equal(pollDue({ ...base, open: 0, shown: true, wasShown: true }), false);
  assert.equal(pollDue({ ...base, open: 0, shown: true, wasShown: false }), true);
});

test("panelShown", () => {
  const tree = (hidden, active) => ({ id: "root", children: [{ id: "panel", hidden, children: [{ id: "panel-body", active, children: [{ id: "tasks" }, { id: "timeline" }] }] }] });
  assert.equal(panelShown(tree(false, "tasks"), "tasks", { visible: true }), true);
  assert.equal(panelShown(tree(false, "timeline"), "tasks", { visible: true }), false);
  assert.equal(panelShown(tree(true, "tasks"), "tasks", { visible: true }), false);
  assert.equal(panelShown(tree(false, "tasks"), "tasks", { visible: false }), false);
  assert.equal(panelShown(tree(false, "tasks"), "nr-other", { visible: true }), true);
  assert.equal(panelShown({ id: "root", children: [] }, "tasks", null), true);
  assert.equal(panelShown(null, "tasks", undefined), true);
});
