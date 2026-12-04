// node --test mods/nr-tasks/colors.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mix, contrast, readable } from "./colors.js";

test("mix goes from the first colour to the second", () => {
  assert.equal(mix("#000000", "#ffffff", 0), "#000000");
  assert.equal(mix("#000000", "#ffffff", 1), "#ffffff");
  assert.equal(mix("#000000", "#ffffff", 0.5), "#808080");
  assert.equal(mix("#fff", "#000", 0), "#ffffff");
});

test("contrast is the WCAG ratio", () => {
  assert.equal(Math.round(contrast("#000000", "#ffffff") * 10) / 10, 21);
  assert.equal(contrast("#777777", "#777777"), 1);
});

test("readable fades toward the background but keeps 4.5:1", () => {
  const bg = "#21252b", fg = "#abb2bf";
  const soft = readable(fg, bg, 0.15);
  assert.ok(contrast(soft, bg) >= 4.5);
  assert.notEqual(soft, fg);
  // Asked to fade too far: it stops where 4.5:1 still holds.
  const far = readable(fg, bg, 0.9);
  assert.ok(contrast(far, bg) >= 4.5);
  assert.ok(contrast(far, bg) < contrast(soft, bg));
});

test("readable keeps the foreground when even it is below 4.5:1", () => {
  assert.equal(readable("#888888", "#777777", 0.3), "#888888");
});

test("readable passes unknown colour formats through", () => {
  assert.equal(readable("rgb(1,2,3)", "#000000", 0.3), "rgb(1,2,3)");
});
