import { test } from "node:test";
import assert from "node:assert/strict";
import { setValue, resetValue, resetMod, isChanged, declaredMods, checkDeclaration, storeOf } from "./values.js";

const open = { key: "refresh_open", kind: "number", default: 3, min: 1, max: 60 };
const hidden = { key: "refresh_hidden", kind: "number", default: 0, min: 0, max: 600 };

test("setValue and isChanged", () => {
  const before = { "nr-prs": { refresh: 60 } };
  const s = setValue(before, "nr-tasks", open, 10);
  assert.deepEqual(s, { "nr-prs": { refresh: 60 }, "nr-tasks": { refresh_open: 10 } });
  assert.deepEqual(before, { "nr-prs": { refresh: 60 } });
  assert.equal(isChanged(s, "nr-tasks", open), true);
  assert.equal(isChanged(s, "nr-tasks", hidden), false);
});

test("setValue to the default leaves no entry", () => {
  assert.deepEqual(setValue({ "nr-tasks": { refresh_open: 10 } }, "nr-tasks", open, 3), {});
  assert.deepEqual(setValue(undefined, "nr-tasks", open, 3), {});
  assert.deepEqual(setValue("x", "nr-tasks", open, 4), { "nr-tasks": { refresh_open: 4 } });
});

test("a broken stored value counts as unchanged", () => {
  assert.equal(isChanged({ "nr-tasks": { refresh_open: "10" } }, "nr-tasks", open), false);
  assert.equal(isChanged({ "nr-tasks": { refresh_open: 3 } }, "nr-tasks", open), false);
});

test("resetValue and resetMod", () => {
  const s = { "nr-tasks": { refresh_open: 10, refresh_hidden: 30 }, "nr-prs": { refresh: 60 } };
  assert.deepEqual(resetValue(s, "nr-tasks", "refresh_open"), { "nr-tasks": { refresh_hidden: 30 }, "nr-prs": { refresh: 60 } });
  assert.deepEqual(resetValue({ "nr-tasks": { refresh_open: 10 } }, "nr-tasks", "refresh_open"), {});
  assert.deepEqual(resetMod(s, "nr-tasks"), { "nr-prs": { refresh: 60 } });
  assert.deepEqual(resetMod(undefined, "nr-tasks"), {});
});

test("storeOf: a setting may live under a shared store key", () => {
  const shared = { key: "refresh", store: "nr-mrs", kind: "number", default: 120, min: 0, max: 3600 };
  assert.equal(storeOf({ name: "nr-prs" }, open), "nr-prs");
  assert.equal(storeOf({ name: "nr-prs" }, shared), "nr-mrs");
  const s = setValue({ "nr-prs": { other: 1 } }, storeOf({ name: "nr-prs" }, shared), shared, 60);
  assert.deepEqual(s, { "nr-prs": { other: 1 }, "nr-mrs": { refresh: 60 } });
  assert.equal(isChanged(s, storeOf({ name: "nr-board" }, shared), shared), true);
});

test("resetMod also resets the mod's shared settings", () => {
  const shared = { key: "refresh", store: "nr-mrs", kind: "number", default: 120, min: 0, max: 3600 };
  const s = { "nr-prs": { a: 1 }, "nr-mrs": { refresh: 60, other: 2 }, "nr-x": { b: 1 } };
  assert.deepEqual(resetMod(s, "nr-prs", [open, shared]), { "nr-mrs": { other: 2 }, "nr-x": { b: 1 } });
});

test("declaredMods", () => {
  const infos = {
    "nr-a": { order: 30, settings: [open] },
    "nr-b": { title: "Bee", order: 10, settings: [hidden] },
    "nr-c": { order: 5 },
    "nr-d": { settings: [open] },
  };
  assert.deepEqual(declaredMods(["nr-a", "nr-b", "nr-c", "nr-d", "nr-missing"], infos), [
    { name: "nr-b", title: "Bee", order: 10, settings: [hidden] },
    { name: "nr-a", title: "a", order: 30, settings: [open] },
    { name: "nr-d", title: "d", order: 50, settings: [open] },
  ]);
});

test("checkDeclaration", () => {
  const decl = { ...open, label: "Refresh while open", description: "How often.", unit: "s" };
  assert.deepEqual(checkDeclaration("nr-x", { settings: [decl] }, [open]), []);
  assert.equal(checkDeclaration("nr-x", { settings: [decl] }, [{ ...open, default: 5 }]).length, 1);
  assert.equal(checkDeclaration("nr-x", { settings: [decl] }, []).length, 1);
  assert.equal(checkDeclaration("nr-x", { settings: [{ ...decl, label: undefined }] }, [open]).length, 1);
  assert.equal(checkDeclaration("nr-x", { settings: [{ ...decl, default: 0 }] }, [{ ...open, default: 0 }]).length, 1);
  const choice = { key: "run_in", kind: "choice", default: "down", choices: ["down", "tab"] };
  const choiceDecl = { ...choice, label: "Run in", description: "Where.", choices: [{ value: "down", label: "Split below" }, { value: "tab", label: "New tab" }] };
  assert.deepEqual(checkDeclaration("nr-x", { settings: [choiceDecl] }, [choice]), []);
  assert.equal(checkDeclaration("nr-x", { settings: [{ ...choiceDecl, default: "left" }] }, [{ ...choice, default: "left" }]).length, 1);
  const action = { key: "edit_rules", kind: "action" };
  const actionDecl = { ...action, label: "Link rules", description: "Rules.", button: "Edit link rules", action: { command: "mod.open", args: { name: "nr-links" } } };
  assert.deepEqual(checkDeclaration("nr-x", { settings: [actionDecl] }, [action]), []);
  assert.equal(checkDeclaration("nr-x", { settings: [{ ...actionDecl, button: undefined }] }, [action]).length, 1);
  const stored = { ...open, store: "nr-shared" };
  assert.deepEqual(checkDeclaration("nr-x", { settings: [{ ...decl, store: "nr-shared" }] }, [stored]), []);
  assert.equal(checkDeclaration("nr-x", { settings: [decl] }, [stored]).length, 1);
  assert.equal(checkDeclaration("nr-x", { settings: [{ ...decl, store: "nr-shared" }] }, [{ ...stored, default: 5 }]).length, 1);
});

test("checkDeclaration: a hotkey matches the mod's keys, needs no spec", () => {
  const hot = { key: "hotkey", label: "Hotkey", description: "Opens it.", kind: "key", section: "global", default: "alt-f", binds: "mod.open:nr-x" };
  const keys = { global: { "alt-f": "mod.open:nr-x" } };
  assert.deepEqual(checkDeclaration("nr-x", { keys, settings: [hot] }, []), []);
  assert.equal(checkDeclaration("nr-x", { keys, settings: [{ ...hot, default: "alt-g" }] }, []).length, 1);
  assert.equal(checkDeclaration("nr-x", { settings: [hot] }, []).length, 1);
  assert.equal(checkDeclaration("nr-x", { keys, settings: [{ ...hot, binds: undefined }] }, []).length, 1);
});
