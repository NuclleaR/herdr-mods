import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FIND_FEATURE, featureTask, featureStart } from "./speckit.js";

const find = (from) => spawnSync("sh", ["-c", FIND_FEATURE, "sh", from], { encoding: "utf8" });

test("the current feature is found from a folder below the project, and from a removed one", () => {
  const root = mkdtempSync(join(tmpdir(), "nr-speckit-"));
  mkdirSync(join(root, ".specify"));
  mkdirSync(join(root, "src", "ui"), { recursive: true });
  assert.equal(featureTask(find(root).stdout), null);
  writeFileSync(join(root, ".specify", "feature.json"), '{\n  "feature_directory": "specs/003-files"\n}\n');
  const task = { folder: `${root}/specs/003-files`, root, by: "speckit" };
  for (const from of [root, join(root, "src", "ui"), join(root, "specs", "002-gone")]) assert.deepEqual(featureTask(find(from).stdout), task);
});

test("no SpecKit project: nothing, and the search ends", () => {
  const r = find(mkdtempSync(join(tmpdir(), "nr-plain-")));
  assert.equal(r.status, 0);
  assert.equal(featureTask(r.stdout), null);
});

test("featureTask: absolute folder, trailing slash, broken file", () => {
  assert.equal(featureTask('/r\n{"feature_directory":"/x/specs/001-a/"}').folder, "/x/specs/001-a");
  assert.equal(featureTask('/r\n{"feature_directory":"./specs/001-a"}').folder, "/r/specs/001-a");
  for (const text of ["{", "{}", "null", '{"feature_directory":""}']) assert.equal(featureTask(`/r\n${text}`), null);
});

test("featureStart: the session's spec or the terminal's folder; a TODO or a plan stays", () => {
  assert.equal(featureStart(null, "/r/src"), "/r/src");
  assert.equal(featureStart("/wt/specs/002-x/tasks.md", "/r"), "/wt/specs/002-x");
  assert.equal(featureStart("/r/doc/A/TODO.md", "/r"), null);
  assert.equal(featureStart("/r/docs/superpowers/plans/p.md", "/r"), null);
});
