import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { utimesSync, chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SIGN, SWEEP, fetchArgs } from "./picture.js";

const BYTES = Buffer.from([0x89, 0x50, 0, 0xff, 0x0a, 0, 0x0d]);

function home() {
  const dir = mkdtempSync(join(tmpdir(), "nr-picture-"));
  mkdirSync(join(dir, ".local", "bin"), { recursive: true });
  writeFileSync(join(dir, "a b.png"), BYTES);
  return dir;
}
const env = (dir) => ({ PATH: "/usr/bin:/bin", HOME: dir });
const fetch = (dir, options) => spawnSync("sh", fetchArgs(options), { env: env(dir), encoding: "utf8" });
const sign = (dir, path) => spawnSync("sh", ["-c", SIGN, "sh", path], { env: env(dir), encoding: "utf8" });

test("a local picture is copied byte for byte; ~ is the home folder", () => {
  const dir = home(), dest = join(dir, "cache", "p1-1.png");
  assert.equal(fetch(dir, { path: join(dir, "a b.png"), dest }).status, 0);
  assert.deepEqual(readFileSync(dest), BYTES);
  assert.equal(fetch(dir, { path: "~/a b.png", dest: join(dir, "cache", "p1-2.png") }).status, 0);
  assert.equal(sign(dir, "~/a b.png").stdout, sign(dir, join(dir, "a b.png")).stdout);
  assert.notEqual(sign(dir, join(dir, "none.png")).status, 0);
});

test("a remote picture comes through hc exec", () => {
  const dir = home(), hc = join(dir, ".local", "bin", "hc"), dest = join(dir, "cache", "p1-1.png");
  writeFileSync(hc, '#!/bin/sh\necho "$5" > "$HOME/on"\nshift 6\nexec "$@"\n');
  chmodSync(hc, 0o755);
  const r = fetch(dir, { path: join(dir, "a b.png"), on: "10.0.0.1", dest });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(dir, "on"), "utf8").trim(), "10.0.0.1");
  assert.deepEqual(readFileSync(dest), BYTES);
});

test("a branch's picture comes from git show", () => {
  const dir = home(), dest = join(dir, "cache", "p1-1.png");
  const git = (...args) => assert.equal(spawnSync("git", ["-c", "user.name=a", "-c", "user.email=a@b", ...args], { cwd: dir, env: env(dir) }).status, 0);
  git("init", "-q", "-b", "main");
  git("add", "a b.png");
  git("commit", "-qm", "x");
  writeFileSync(join(dir, "a b.png"), "changed");
  assert.equal(fetch(dir, { path: "a b.png", ref: "main", cwd: dir, dest }).status, 0);
  assert.deepEqual(readFileSync(dest), BYTES);
});

test("a failed copy leaves nothing", () => {
  const dir = home(), cache = join(dir, "cache");
  assert.notEqual(fetch(dir, { path: join(dir, "none.png"), dest: join(cache, "1.png") }).status, 0);
  assert.deepEqual(readdirSync(cache), []);
});

test("SWEEP removes copies a closed Herdr left, not one being made", () => {
  const dir = home(), cache = join(dir, "cache");
  const sweep = () => spawnSync("sh", ["-c", SWEEP, "sh", cache], { env: env(dir) });
  assert.equal(sweep().status, 0);
  mkdirSync(cache);
  for (const name of ["old.png", "new.png"]) writeFileSync(join(cache, name), "x");
  utimesSync(join(cache, "old.png"), 1, 1);
  assert.equal(sweep().status, 0);
  assert.deepEqual(readdirSync(cache), ["new.png"]);
});
