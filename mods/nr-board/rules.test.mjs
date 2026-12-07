import { test } from "node:test";
import assert from "node:assert/strict";
import { BOARD, COLORS, DEFAULT_COLUMNS, TITLE, titleOf, KINDS, visible, boardRepo, colorOf, primaryTarget, columnsFor, matches, columnOf, applyMove, labelChange, moveTargets } from "./rules.js";

const { columns } = DEFAULT_COLUMNS;
const card = (over = {}) => ({ mr: true, approved: false, draft: false, ci: null, labels: [], ...over });
const names = (cols) => cols.map((c) => c.name);

test("BOARD and the default columns", () => {
  assert.equal(BOARD, "nr.board");
  assert.deepEqual(names(columns), ["Approved", "Open question", "Ready", "In work"]);
  assert.deepEqual(DEFAULT_COLUMNS.order, ["In work", "Ready", "Open question", "Approved"]);
  assert.deepEqual(columns[1].move, { add: ["open question"], remove: ["Ready"] });
  assert.deepEqual(columns[2].move, { add: ["Ready"], remove: ["open question"] });
  assert.deepEqual(columns[3].move, { remove: ["Ready", "open question"] });
  assert.equal(columns[0].move, undefined);
});

test("column colours", () => {
  assert.deepEqual(columns.map((c) => c.color), ["blue", "orange", "green", "purple"]);
  assert.deepEqual(COLORS, ["purple", "green", "orange", "blue", "red", "cyan", "grey"]);
  assert.equal(colorOf({ color: "red" }), "red");
  assert.equal(colorOf({ color: "pink" }), "grey");
  assert.equal(colorOf({}), "grey");
});

test("primaryTarget: the first target to the right on screen, else the first", () => {
  const order = ["In work", "Ready", "Open question", "Approved"];
  const [, oq, ready, inWork] = columns;
  assert.equal(primaryTarget([oq, ready], order, "In work"), ready);
  assert.equal(primaryTarget([oq, inWork], order, "Ready"), oq);
  assert.equal(primaryTarget([ready, inWork], order, "Open question"), ready);
  assert.equal(primaryTarget([], order, "In work"), null);
});

test("columnOf: the first matching rule wins", () => {
  assert.equal(columnOf(card({ approved: true, labels: ["Ready"] }), columns).name, "Approved");
  assert.equal(columnOf(card({ labels: ["open question", "Ready"] }), columns).name, "Open question");
  assert.equal(columnOf(card({ labels: ["ready"] }), columns).name, "Ready");
  assert.equal(columnOf(card(), columns).name, "In work");
  assert.equal(columnOf({ mr: false, labels: [] }, columns).name, "In work");
  assert.equal(columnOf(card(), [{ name: "X", when: { draft: true } }]), null);
});

test("matches: every condition must hold", () => {
  assert.equal(matches(card({ ci: "bad", draft: true }), { ci: "bad", draft: true }), true);
  assert.equal(matches(card({ ci: "bad" }), { ci: "bad", draft: true }), false);
  assert.equal(matches(card({ ci: "ok" }), { ci: "bad" }), false);
  assert.equal(matches(card({ draft: true }), { draft: true }), true);
  assert.equal(matches({ mr: false, labels: [] }, { mr: false }), true);
  assert.equal(matches(card(), { mr: false }), false);
  assert.equal(matches(card({ labels: ["Open Question"] }), { label: "open question" }), true);
  assert.equal(matches(card(), {}), true);
});

test("applyMove: case-insensitive, keeps the forge's spelling", () => {
  assert.deepEqual(applyMove(["Ready", "bug"], { add: ["open question"], remove: ["ready"] }), ["bug", "open question"]);
  assert.deepEqual(applyMove(["Ready"], { add: ["ready"] }), ["Ready"]);
  assert.deepEqual(applyMove(["bug"], { remove: ["Ready"] }), ["bug"]);
  assert.deepEqual(applyMove(["bug"], {}), ["bug"]);
});

test("moveTargets: only targets the card would land in", () => {
  assert.deepEqual(names(moveTargets(card(), columns)), ["Open question", "Ready"]);
  assert.deepEqual(names(moveTargets(card({ approved: true }), columns)), []);
  assert.deepEqual(names(moveTargets(card({ labels: ["Ready"] }), columns)), ["Open question", "In work"]);
  assert.deepEqual(names(moveTargets(card({ labels: ["open question"] }), columns)), ["Ready", "In work"]);
  assert.deepEqual(names(moveTargets({ mr: false, labels: [] }, columns)), []);
});

test("labelChange: what to add and remove on the forge", () => {
  assert.deepEqual(labelChange(["Ready", "bug"], { add: ["open question"], remove: ["ready"] }), { add: ["open question"], remove: ["Ready"] });
  assert.deepEqual(labelChange(["Ready"], { add: ["READY"] }), { add: [], remove: [] });
  assert.deepEqual(labelChange([], { remove: ["Ready", "open question"] }), { add: [], remove: [] });
});

test("columnsFor", () => {
  const custom = { columns: [{ name: "All", when: {} }], order: ["All"] };
  assert.deepEqual(columnsFor(undefined, "k"), DEFAULT_COLUMNS);
  assert.deepEqual(columnsFor({ k: custom }, "k"), custom);
  assert.deepEqual(columnsFor({ k: custom }, "other"), DEFAULT_COLUMNS);
  assert.deepEqual(columnsFor({ k: { columns: "x" } }, "k"), DEFAULT_COLUMNS);
  assert.deepEqual(columnsFor({ k: { title: "PV" } }, "k"), { ...DEFAULT_COLUMNS, title: "PV" });
});

test("titleOf: the repo's board name, else Project board", () => {
  assert.equal(TITLE, "Project board");
  assert.equal(titleOf(undefined), "Project board");
  assert.equal(titleOf(DEFAULT_COLUMNS), "Project board");
  assert.equal(titleOf({ title: "  " }), "Project board");
  assert.equal(titleOf({ title: " PV sprint " }), "PV sprint");
});

test("visible: search title and branch, any case; kind MRs or worktrees", () => {
  const mr = { mr: true, title: "Settings theme row", branch: "PV-6817-settings-theme" };
  const wt = { mr: false, branch: "partner-dashboard-ui" };
  assert.deepEqual(KINDS, ["all", "mrs", "worktrees"]);
  assert.equal(visible(mr), true);
  assert.equal(visible(mr, { query: "  THEME " }), true);
  assert.equal(visible(mr, { query: "pv-6817" }), true);
  assert.equal(visible(mr, { query: "paypal" }), false);
  assert.equal(visible(wt, { query: "dashboard" }), true);
  assert.equal(visible(wt, { query: "theme" }), false);
  assert.equal(visible(mr, { kind: "mrs" }), true);
  assert.equal(visible(mr, { kind: "worktrees" }), false);
  assert.equal(visible(wt, { kind: "worktrees" }), true);
  assert.equal(visible(wt, { kind: "mrs" }), false);
  assert.equal(visible(wt, { kind: "mrs", query: "dashboard" }), false);
});

test("boardRepo: the repo it opened for", () => {
  const A = { path: "a" }, B = { path: "b" };
  assert.equal(boardRepo({ repo: A }, B), A);
  assert.equal(boardRepo({}, B), B);
  assert.equal(boardRepo(null, B), B);
});
