import { test } from "node:test";
import assert from "node:assert/strict";
import {
  githubCi, githubOverview, gitlabOverview, cleanBody, githubThreads, gitlabThreads, unresolved,
  summary, githubStages, gitlabStages, agentText, threadsText, ago, duration, pickMethod, MERGE_METHODS, labelChoices,
} from "./branch-pr.js";

test("labelChoices: the repo's labels not on the MR, matching the filter", () => {
  const all = [{ name: "Bug" }, { name: "needs-review" }, { name: "ready" }];
  assert.deepEqual(labelChoices(all, ["bug"], "").map((l) => l.name), ["needs-review", "ready"]);
  assert.deepEqual(labelChoices(all, [], " REV ").map((l) => l.name), ["needs-review"]);
});

test("githubOverview: one shape; reviewers from last reviews and pending requests", () => {
  const pr = {
    number: 482, title: "Save trips", url: "u", state: "OPEN", isDraft: false, author: { login: "sam" },
    body: "<!-- x -->Trips", headRefName: "offline-trips", baseRefName: "main",
    statusCheckRollup: [{ status: "COMPLETED", conclusion: "SUCCESS" }],
    latestReviews: [{ author: { login: "priya" }, state: "CHANGES_REQUESTED" }, { author: { login: "noor" }, state: "APPROVED" }],
    reviewRequests: [{ login: "lee" }], labels: [{ name: "bug", color: "d73a4a" }],
  };
  assert.deepEqual(githubOverview(pr), {
    number: 482, title: "Save trips", url: "u", state: "open", author: "sam", head: "offline-trips", base: "main",
    body: "Trips", ci: "ok", labels: ["bug"],
    reviewers: [{ name: "priya", state: "changes" }, { name: "noor", state: "approved" }, { name: "lee", state: "requested" }],
    merge: null,
  });
  assert.equal(githubOverview({ ...pr, isDraft: true }).state, "draft");
  assert.equal(githubOverview({ ...pr, state: "MERGED" }).state, "merged");
  assert.deepEqual(githubOverview({ ...pr, reviewRequests: [{ login: "priya" }] }).reviewers[0], { name: "priya", state: "requested" });
  const ready = { ...pr, mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", commitCount: 3 };
  const repo = { viewerPermission: "WRITE", mergeCommitAllowed: false, squashMergeAllowed: true, rebaseMergeAllowed: true };
  assert.deepEqual(githubOverview(ready, repo).merge, { methods: ["squash", "rebase"], commits: 3, deleteBranch: true });
  assert.equal(githubOverview({ ...ready, isCrossRepository: true }, repo).merge.deleteBranch, false);
  assert.deepEqual(githubOverview(ready, { ...repo, mergeCommitAllowed: true }).merge.methods, ["merge", "squash", "rebase"]);
  assert.deepEqual(githubOverview({ ...ready, mergeStateStatus: "UNSTABLE" }, repo).merge.methods, ["squash", "rebase"]);
  assert.equal(githubOverview(ready, { ...repo, squashMergeAllowed: false, rebaseMergeAllowed: false }).merge, null);
  assert.equal(githubOverview({ ...ready, mergeStateStatus: "BLOCKED" }, repo).merge, null);
  assert.equal(githubOverview({ ...ready, mergeable: "CONFLICTING" }, repo).merge, null);
  assert.equal(githubOverview({ ...ready, isDraft: true }, repo).merge, null);
  assert.equal(githubOverview(ready, { ...repo, viewerPermission: "READ" }).merge, null);
  assert.equal(githubOverview(ready, null).merge, null);
});

test("gitlabOverview: reviewers approved or requested; an approver who is no reviewer is added", () => {
  const mr = {
    iid: 7, title: "Add X", web_url: "w", state: "opened", draft: false, author: { username: "sam" },
    description: null, source_branch: "feat", target_branch: "develop", head_pipeline: { status: "failed" },
    reviewers: [{ username: "anna" }, { username: "bob" }],
  };
  assert.deepEqual(gitlabOverview(mr, { approved_by: [{ user: { username: "bob" } }, { user: { username: "cy" } }] }), {
    number: 7, title: "Add X", url: "w", state: "open", author: "sam", head: "feat", base: "develop", body: "", ci: "bad", labels: [],
    reviewers: [{ name: "anna", state: "requested" }, { name: "bob", state: "approved" }, { name: "cy", state: "approved" }],
    merge: null,
  });
  assert.equal(gitlabOverview({ ...mr, state: "merged", head_pipeline: null }, null).ci, null);
  const ready = { ...mr, detailed_merge_status: "mergeable", user: { can_merge: true }, squash: true, force_remove_source_branch: false };
  assert.deepEqual(gitlabOverview(ready, null).merge, { squash: true, removeBranch: false });
  assert.equal(gitlabOverview({ ...ready, user: { can_merge: false } }, null).merge, null);
  assert.equal(gitlabOverview({ ...ready, detailed_merge_status: "not_approved" }, null).merge, null);
  assert.equal(gitlabOverview({ ...ready, draft: true }, null).merge, null);
});

test("cleanBody drops bot markers", () => {
  assert.equal(cleanBody("<!-- nancy:smoke -->\n\n## Report"), "## Report");
  assert.equal(cleanBody(null), "");
});

test("githubThreads: threads with file:line and hunk tail, comments, reviews with text; oldest first", () => {
  const hunk = ["@@ -38,4 +38,6 @@", " a", " b", " c", "+d", "+e"].join("\n");
  const data = { data: { repository: { pullRequest: {
    reviewThreads: { nodes: [
      { isResolved: false, path: "src/sync.ts", line: 42, comments: { nodes: [
        { author: { login: "priya" }, body: "Retry?", createdAt: "2026-12-02T10:00:00Z", url: "u1", diffHunk: hunk },
        { author: { login: "sam" }, body: "ok", createdAt: "2026-12-02T11:00:00Z", url: "u1b" },
      ] } },
      { isResolved: true, path: "b.ts", line: null, originalLine: 7, comments: { nodes: [
        { author: { login: "bob" }, body: "Typo", createdAt: "2026-12-01T10:00:00Z", url: "u2" },
      ] } },
    ] },
    comments: { nodes: [{ author: { login: "noor" }, body: "Nice", createdAt: "2026-12-01T09:00:00Z", url: "u3" }] },
  } } } };
  const reviews = [
    { author: { login: "priya" }, state: "CHANGES_REQUESTED", body: "The sync needs a retry.", submittedAt: "2026-12-01T12:00:00Z" },
    { author: { login: "noor" }, state: "APPROVED", body: "", submittedAt: "2026-12-01T12:30:00Z" },
  ];
  const items = githubThreads(data, reviews);
  assert.deepEqual(items.map((i) => [i.kind, i.label, i.file, i.line, i.notes.length]), [
    ["comment", "Comment", null, null, 1],
    ["thread", "Resolved", "b.ts", 7, 1],
    ["review", "Changes requested", null, null, 1],
    ["thread", "Unresolved", "src/sync.ts", 42, 2],
  ]);
  assert.equal(items[3].hunk, ["@@ -38,4 +38,6 @@", " b", " c", "+d", "+e"].join("\n"));
  assert.deepEqual(unresolved(items).map((i) => i.file), ["src/sync.ts"]);
});

test("gitlabThreads: system notes out; resolvable with position = thread; bot markers cleaned", () => {
  const discussions = [
    { notes: [{ system: true, body: "added 1 commit", author: { username: "me" }, created_at: "2026-12-01T00:00:00Z" }] },
    { notes: [
      { body: "Rename", author: { username: "anna" }, created_at: "2026-12-02T00:00:00Z", resolvable: true, resolved: false,
        position: { new_path: "a.js", new_line: null, old_path: "a.js", old_line: 9 } },
      { body: "done", author: { username: "me" }, created_at: "2026-12-02T01:00:00Z", resolvable: true, resolved: false },
    ] },
    { notes: [{ body: "Old", author: { username: "bob" }, created_at: "2026-12-01T00:00:00Z", resolvable: true, resolved: true,
      position: { new_path: "b.js", new_line: 3 } }] },
    { notes: [{ body: "<!-- nancy:smoke -->\nReport", author: { username: "bot" }, created_at: "2026-12-03T00:00:00Z", resolvable: false }] },
  ];
  const items = gitlabThreads(discussions, "w");
  assert.deepEqual(items.map((i) => [i.kind, i.label, i.file, i.line, i.notes.length, i.notes[0].body]), [
    ["thread", "Resolved", "b.js", 3, 1, "Old"],
    ["thread", "Unresolved", "a.js", 9, 2, "Rename"],
    ["comment", "Comment", null, null, 1, "Report"],
  ]);
  assert.equal(items[0].notes[0].url, "w");
});

test("githubStages: grouped by workflow in order; skipped counts as passed", () => {
  const rollup = [
    { name: "lint", workflowName: "CI", status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-12-01T10:00:00Z", completedAt: "2026-12-01T10:01:05Z", detailsUrl: "d1" },
    { context: "ci/deploy", state: "PENDING", targetUrl: "d2" },
    { name: "test", workflowName: "CI", status: "COMPLETED", conclusion: "FAILURE", detailsUrl: "d3" },
    { name: "docs", workflowName: "Docs", status: "COMPLETED", conclusion: "SKIPPED" },
  ];
  assert.deepEqual(githubStages(rollup), [
    { name: "CI", state: "bad", jobs: [{ name: "lint", state: "ok", seconds: 65, url: "d1", action: null, run: null }, { name: "test", state: "bad", seconds: null, url: "d3", action: null, run: null }] },
    { name: "Other checks", state: "running", jobs: [{ name: "ci/deploy", state: "running", seconds: null, url: "d2", action: null, run: null }] },
    { name: "Docs", state: "skipped", jobs: [{ name: "docs", state: "skipped", seconds: null, url: null, action: null, run: null }] },
  ]);
  assert.deepEqual(githubStages(null), []);
  const unfinished = githubStages([
    { name: "check", workflowName: "CI", status: "IN_PROGRESS", startedAt: "2026-12-01T10:00:00Z", completedAt: "0001-01-01T00:00:00Z" },
    { name: "integration", workflowName: "CI", status: "QUEUED", startedAt: "2026-12-01T10:00:01Z", completedAt: "2026-12-01T10:00:00Z" },
  ]);
  assert.deepEqual(unfinished[0].jobs.map((j) => j.seconds), [null, null]);
  const url = (run) => `https://github.com/o/r/actions/runs/${run}/job/1`;
  const twice = githubStages([
    { name: "check", workflowName: "CI", status: "COMPLETED", conclusion: "SUCCESS", detailsUrl: url(20) },
    { name: "check", workflowName: "CI", status: "COMPLETED", conclusion: "SUCCESS", detailsUrl: url(9) },
    { name: "lint", workflowName: "Lint", status: "COMPLETED", conclusion: "SUCCESS", detailsUrl: url(5) },
  ]);
  assert.deepEqual(twice.map((s) => s.jobs.map((j) => j.run)), [[2, 1], [null]]);
  assert.equal(githubCi([{ conclusion: "SUCCESS" }, { conclusion: "SKIPPED" }]), "ok");
});

test("gitlabStages: by stage in pipeline order (by id); allowed failure is a warning", () => {
  const jobs = [
    { id: 4, name: "deploy", stage: "deploy", status: "manual", duration: null, web_url: "j4" },
    { id: 3, name: "e2e", stage: "test", status: "failed", allow_failure: true, duration: 12.4, web_url: "j3" },
    { id: 2, name: "unit", stage: "test", status: "success", duration: 30, web_url: "j2" },
    { id: 1, name: "build", stage: "build", status: "success", duration: 80.4, web_url: "j1" },
  ];
  assert.deepEqual(gitlabStages(jobs), [
    { name: "build", state: "ok", jobs: [{ name: "build", state: "ok", seconds: 80, url: "j1", action: { kind: "retry", id: "1" } }] },
    { name: "test", state: "warn", jobs: [{ name: "unit", state: "ok", seconds: 30, url: "j2", action: { kind: "retry", id: "2" } }, { name: "e2e", state: "warn", seconds: 12, url: "j3", action: { kind: "retry", id: "3" } }] },
    { name: "deploy", state: "other", jobs: [{ name: "deploy", state: "manual", seconds: null, url: "j4", action: { kind: "play", id: "4" } }] },
  ]);
});

test("job actions: GitLab starts, stops and retries; GitHub Actions only reruns a finished job", () => {
  const gitlab = (status) => gitlabStages([{ id: 42, name: "j", stage: "s", status }])[0].jobs[0].action;
  for (const s of ["manual", "scheduled"]) assert.deepEqual(gitlab(s), { kind: "play", id: "42" });
  for (const s of ["created", "pending", "running"]) assert.deepEqual(gitlab(s), { kind: "cancel", id: "42" });
  for (const s of ["success", "failed", "canceled"]) assert.deepEqual(gitlab(s), { kind: "retry", id: "42" });
  for (const s of ["skipped", "canceling"]) assert.equal(gitlab(s), null);
  const github = (check) => githubStages([{ name: "j", detailsUrl: "https://github.com/o/r/actions/runs/7/job/99", ...check }])[0].jobs[0].action;
  assert.deepEqual(github({ status: "COMPLETED", conclusion: "FAILURE" }), { kind: "retry", id: "99" });
  assert.equal(github({ status: "IN_PROGRESS" }), null);
  assert.equal(github({ status: "COMPLETED", conclusion: "SKIPPED" }), null);
  assert.equal(github({ status: "COMPLETED", conclusion: "FAILURE", detailsUrl: "https://ci.example.com/5" }), null);
});

test("summary: checks passed/all, approvals/reviewers, unresolved threads", () => {
  const pr = { reviewers: [{ state: "approved" }, { state: "changes" }, { state: "requested" }] };
  const items = [{ label: "Unresolved" }, { label: "Comment" }, { label: "Unresolved" }, { label: "Resolved" }];
  const stages = [{ jobs: [{ state: "ok" }, { state: "bad" }] }, { jobs: [{ state: "skipped" }, { state: "manual" }] }];
  assert.deepEqual(summary(pr, items, stages), { checks: [2, 3], reviews: [1, 3], unresolved: 2 });
});

test("agentText and threadsText: the user's wording; file:line only when known", () => {
  const t = { file: "src/a.ts", line: 42, label: "Unresolved", notes: [{ author: "anna", body: "Use the helper" }] };
  assert.equal(agentText(t, t.notes[0]), "Review comment on src/a.ts:42 by @anna: Use the helper");
  assert.equal(agentText({ file: null }, { author: "bob", body: "Add a test" }), "Review comment by @bob: Add a test");
  const u = { file: "b.ts", line: null, label: "Unresolved", notes: [{ author: "bob", body: "x" }] };
  assert.equal(threadsText([t, { label: "Comment", notes: [] }, u]),
    "Review comment on src/a.ts:42 by @anna: Use the helper\n\nReview comment on b.ts by @bob: x");
});

test("pickMethod: the remembered method when the repo still allows it, else the first", () => {
  assert.equal(pickMethod(["merge", "squash"], "squash"), "squash");
  assert.equal(pickMethod(["merge", "squash"], "rebase"), "merge");
  assert.equal(pickMethod(["squash"], undefined), "squash");
  assert.equal(MERGE_METHODS.squash.description(3), "The 3 commits from this branch will be combined into one commit in the base branch.");
  assert.equal(MERGE_METHODS.rebase.description(1), "The 1 commit from this branch will be rebased and added to the base branch.");
  assert.equal(MERGE_METHODS.squash.description(null), "The commits from this branch will be combined into one commit in the base branch.");
});

test("ago and duration", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  assert.equal(ago("2026-12-04T11:59:30Z", now), "now");
  assert.equal(ago("2026-12-04T11:20:00Z", now), "40m ago");
  assert.equal(ago("2026-12-04T09:00:00Z", now), "3h ago");
  assert.equal(ago("2026-12-01T12:00:00Z", now), "3d ago");
  assert.equal(duration(null), "");
  assert.equal(duration(65), "1m 05s");
  assert.equal(duration(3725), "1h 02m");
});
