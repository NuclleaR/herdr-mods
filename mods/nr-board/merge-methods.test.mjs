import { test } from "node:test";
import assert from "node:assert/strict";
import { MERGE_METHOD, MERGE_METHODS, githubMethods, pickMethod } from "../../lib/merge-methods.js";

test("MERGE_METHOD key", () => {
  assert.equal(MERGE_METHOD, "nr.prs.mergeMethod");
  assert.deepEqual(Object.keys(MERGE_METHODS), ["merge", "squash", "rebase"]);
});

test("githubMethods: allowed methods in GitHub's order, none without write access", () => {
  const all = { viewerPermission: "WRITE", mergeCommitAllowed: true, squashMergeAllowed: true, rebaseMergeAllowed: true };
  assert.deepEqual(githubMethods(all), ["merge", "squash", "rebase"]);
  assert.deepEqual(githubMethods({ ...all, mergeCommitAllowed: false }), ["squash", "rebase"]);
  assert.deepEqual(githubMethods({ ...all, viewerPermission: "READ" }), []);
  assert.deepEqual(githubMethods(null), []);
});

test("pickMethod", () => {
  assert.equal(pickMethod(["merge", "squash"], "squash"), "squash");
  assert.equal(pickMethod(["merge", "squash"], "rebase"), "merge");
});
