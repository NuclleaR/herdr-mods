import { test } from "node:test";
import assert from "node:assert/strict";
import { gitlabHistory, githubHistory, enteredAt, isStale } from "./stale.js";
import { DEFAULT_COLUMNS } from "./rules.js";

const [approved, openQuestion, ready, inWork] = DEFAULT_COLUMNS.columns;
const DAY = 86_400_000;

test("gitlabHistory", () => {
  const events = [
    { action: "add", created_at: "2026-12-01T00:00:00Z", label: { name: "Ready" } },
    { action: "remove", created_at: "2026-12-02T00:00:00Z", label: { name: "Ready" } },
    { action: "add", created_at: "2026-12-03T00:00:00Z", label: null },
  ];
  const approvals = { approved_by: [{ approved_at: "2026-12-04T00:00:00Z" }, { approved_at: "2026-12-05T00:00:00Z" }, {}] };
  assert.deepEqual(gitlabHistory(events, approvals), {
    labels: [
      { name: "Ready", action: "add", at: "2026-12-01T00:00:00Z" },
      { name: "Ready", action: "remove", at: "2026-12-02T00:00:00Z" },
    ],
    approvedAt: "2026-12-05T00:00:00Z",
  });
  assert.deepEqual(gitlabHistory([], null), { labels: [], approvedAt: null });
  const zones = { approved_by: [{ approved_at: "2026-12-04T23:30:00Z" }, { approved_at: "2026-12-05T01:00:00+02:00" }] };
  assert.equal(gitlabHistory([], zones).approvedAt, "2026-12-04T23:30:00Z");
});

test("githubHistory", () => {
  const nodes = [
    { __typename: "LabeledEvent", createdAt: "2026-12-01T00:00:00Z", label: { name: "Ready" } },
    { __typename: "UnlabeledEvent", createdAt: "2026-12-02T00:00:00Z", label: { name: "Ready" } },
    { __typename: "PullRequestReview", state: "COMMENTED", submittedAt: "2026-12-03T00:00:00Z" },
    { __typename: "PullRequestReview", state: "APPROVED", submittedAt: "2026-12-04T00:00:00Z" },
  ];
  assert.deepEqual(githubHistory(nodes), {
    labels: [
      { name: "Ready", action: "add", at: "2026-12-01T00:00:00Z" },
      { name: "Ready", action: "remove", at: "2026-12-02T00:00:00Z" },
    ],
    approvedAt: "2026-12-04T00:00:00Z",
  });
});

test("enteredAt per kind of column", () => {
  const history = {
    labels: [
      { name: "Ready", action: "add", at: "2026-12-01T00:00:00Z" },
      { name: "ready", action: "remove", at: "2026-12-02T00:00:00Z" },
      { name: "Ready", action: "add", at: "2026-12-03T00:00:00Z" },
      { name: "open question", action: "add", at: "2026-12-04T00:00:00Z" },
    ],
    approvedAt: "2026-12-05T00:00:00Z",
  };
  const created = "2026-11-01T00:00:00Z";
  assert.equal(enteredAt(approved, history, created), "2026-12-05T00:00:00Z");
  assert.equal(enteredAt(ready, history, created), "2026-12-03T00:00:00Z");
  assert.equal(enteredAt(openQuestion, history, created), "2026-12-04T00:00:00Z");
  assert.equal(enteredAt(inWork, history, created), "2026-12-02T00:00:00Z");
  assert.equal(enteredAt(inWork, { labels: [], approvedAt: null }, created), created);
  assert.equal(enteredAt(approved, { labels: [], approvedAt: null }, created), null);
  assert.equal(enteredAt(ready, { labels: [], approvedAt: null }, created), null);
  assert.equal(enteredAt(ready, null, created), null);
  assert.equal(enteredAt(inWork, null, created), null);
});

test("isStale", () => {
  const now = Date.parse("2026-12-10T00:00:00Z");
  assert.equal(isStale(new Date(now - 4.9 * DAY).toISOString(), now, 5), false);
  assert.equal(isStale(new Date(now - 5.1 * DAY).toISOString(), now, 5), true);
  assert.equal(isStale(null, now, 5), false);
  assert.equal(isStale(new Date(now - 50 * DAY).toISOString(), now, 0), false);
});
