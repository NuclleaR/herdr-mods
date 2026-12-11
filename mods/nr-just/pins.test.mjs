import { test } from "node:test";
import assert from "node:assert/strict";
import { pinKey, pinsOf, togglePin, splitPinned, filterGroups, groupRecipes, needsInput } from "./pins.js";

test("needsInput: a + parameter or one without a default; * and defaulted ones don't", () => {
  const p = (kind, def = null) => ({ name: "x", kind, default: def });
  assert.equal(needsInput({ parameters: [] }), false);
  assert.equal(needsInput({ parameters: [p("star")] }), false);
  assert.equal(needsInput({ parameters: [p("singular", "dev")] }), false);
  assert.equal(needsInput({ parameters: [p("singular")] }), true);
  assert.equal(needsInput({ parameters: [p("plus")] }), true);
  assert.equal(needsInput({ parameters: [p("singular", "a"), p("star")] }), false);
});

test("groupRecipes: the justfile's order, groups by their first recipe; private ones out", () => {
  const g = (group) => [{ group }];
  const recipes = {
    all: { name: "all", attributes: g("all") }, check: { name: "check", attributes: g("all") },
    default: { name: "default", attributes: [] }, dev: { name: "dev", attributes: g("web") },
    lint: { name: "lint", attributes: g("all") }, _hidden: { name: "_hidden", private: true, attributes: [] },
    up: { name: "up", attributes: g("docker") },
  };
  const order = ["default", "all", "lint", "check", "dev", "up"];
  assert.deepEqual(groupRecipes(recipes, order).map(([grp, rs]) => [grp, rs.map((r) => r.name)]), [
    ["", ["default"]], ["all", ["all", "lint", "check"]], ["web", ["dev"]], ["docker", ["up"]],
  ]);
  assert.deepEqual(groupRecipes(recipes, ["up"]).map(([grp]) => grp), ["docker", "all", "", "web"]);
});

test("filterGroups: by the name only, any case; empty groups go", () => {
  const groups = [["", [{ name: "test", doc: "Unit tests" }, { name: "rebuild", doc: "Rebuild (after a change)" }]], ["build", [{ name: "release", doc: "Build for prod" }]]];
  const names = (q) => filterGroups(groups, q).map(([g, rs]) => [g, rs.map((r) => r.name)]);
  assert.equal(filterGroups(groups, "").length, 2);
  assert.deepEqual(names("te"), [["", ["test"]]]);
  assert.deepEqual(names("REL"), [["build", ["release"]]]);
  assert.deepEqual(names("prod"), []);
});

test("pinKey: per justfile folder and machine", () => {
  assert.equal(pinKey({ root: "/r/a", on: null }), "/r/a");
  assert.equal(pinKey({ root: "/r/a", on: "vps" }), "vps:/r/a");
  assert.equal(pinKey(null), null);
});

test("togglePin adds at the end, removes, drops an empty project", () => {
  let s = togglePin(undefined, "/r/a", "dev");
  assert.deepEqual(s, { "/r/a": ["dev"] });
  s = togglePin(s, "/r/a", "test");
  assert.deepEqual(pinsOf(s, "/r/a"), ["dev", "test"]);
  s = togglePin(s, "/r/a", "dev");
  assert.deepEqual(pinsOf(s, "/r/a"), ["test"]);
  assert.deepEqual(togglePin(s, "/r/a", "test"), {});
  assert.deepEqual(pinsOf("broken", "/r/a"), []);
  assert.deepEqual(pinsOf({ "/r/a": "x" }, "/r/a"), []);
});

test("splitPinned: pinned recipes in pin order, out of their groups; a gone recipe is skipped", () => {
  const r = (name) => ({ name });
  const groups = [["", [r("dev"), r("lint")]], ["build", [r("release"), r("test")]]];
  const { pinned, rest } = splitPinned(groups, ["test", "gone", "dev"]);
  assert.deepEqual(pinned.map((x) => x.name), ["test", "dev"]);
  assert.deepEqual(rest.map(([g, rs]) => [g, rs.map((x) => x.name)]), [["", ["lint"]], ["build", ["release"]]]);
  const all = splitPinned([["build", [r("test")]]], ["test"]);
  assert.deepEqual(all.rest, []);
});
