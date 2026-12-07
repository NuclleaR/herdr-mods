import { test } from "node:test";
import assert from "node:assert/strict";
import { MRS, CACHE_REFRESH, repoKey, cachedList, storeList } from "../../lib/mr-cache.js";

const repo = { host: null, path: "a/b" };
const other = { host: "git.x", path: "a/b" };

test("MRS and CACHE_REFRESH", () => {
  assert.equal(MRS, "nr.mrs");
  assert.deepEqual(CACHE_REFRESH, { key: "refresh", store: "nr-mrs", kind: "number", default: 120, min: 0, max: 3600 });
});

test("repoKey", () => {
  assert.equal(repoKey(repo), ":a/b");
  assert.equal(repoKey(other), "git.x:a/b");
});

test("cachedList returns a fresh entry of the same repo only", () => {
  const store = storeList(undefined, repo, [1], 1000);
  assert.deepEqual(cachedList(store, repo, 1500, 1000), { items: [1], at: 1000 });
  assert.equal(cachedList(store, repo, 2500, 1000), null);
  assert.equal(cachedList(store, other, 1500, 1000), null);
  assert.equal(cachedList(undefined, repo, 1500, 1000), null);
  assert.equal(cachedList("x", repo, 1500, 1000), null);
});

test("storeList keeps other repos; maxAgeMs 0 never expires", () => {
  const store = storeList(storeList(undefined, repo, [1], 1000), other, [2], 2000);
  assert.deepEqual(cachedList(store, repo, 1e12, 0), { items: [1], at: 1000 });
  assert.deepEqual(cachedList(store, other, 2500, 1000), { items: [2], at: 2000 });
});
