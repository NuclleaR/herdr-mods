import test from "node:test";
import assert from "node:assert/strict";
import {
  candidates, remotePath, absolute, relative, isMarkdown, isPicture, lineOf, lineRange, matches, nextMatch, snippet,
} from "./text.js";

test("isPicture: by extension, any case", () => {
  for (const path of ["/a/home.png", "x.JPG", "l.svg"]) assert.equal(isPicture(path), true);
  for (const path of ["/a/png", "x.png.txt", "home.md"]) assert.equal(isPicture(path), false);
});

test("candidates drop trailing punctuation one mark at a time", () => {
  assert.deepEqual(candidates("a.js"), ["a.js"]);
  assert.deepEqual(candidates("a.js)."), ["a.js).", "a.js)", "a.js"]);
});

test("remotePath keeps the raw text, without :line and punctuation", () => {
  assert.equal(remotePath({ raw: "src/a.js" }), "src/a.js");
  assert.equal(remotePath({ raw: "src/a.js:12:3.", line: 12 }), "src/a.js");
  assert.equal(remotePath({ raw: "src/a.js#L5-L9", line: 5 }), "src/a.js");
  assert.equal(remotePath({ raw: "file:///x/a.js" }), null);
});

test("absolute and relative paths against the terminal's folder", () => {
  assert.equal(absolute("src/a.js", "/p"), "/p/src/a.js");
  assert.equal(absolute("./a.js", "/p/"), "/p/a.js");
  assert.equal(absolute("/x/a.js", "/p"), "/x/a.js");
  assert.equal(absolute("a.js", null), "a.js");
  assert.equal(relative("/p/src/a.js", "/p"), "src/a.js");
  assert.equal(relative("/q/a.js", "/p"), "/q/a.js");
  assert.equal(relative("/p2/a.js", "/p"), "/p2/a.js");
});

test("isMarkdown by extension", () => {
  assert.equal(isMarkdown("/x/README.md"), true);
  assert.equal(isMarkdown("/x/notes.MARKDOWN"), true);
  assert.equal(isMarkdown("/x/md"), false);
  assert.equal(isMarkdown("/x.md/a.js"), false);
});

test("lineOf and lineRange", () => {
  const t = "one\ntwo\nthree";
  assert.equal(lineOf(t, 0), 1);
  assert.equal(lineOf(t, 3), 1);
  assert.equal(lineOf(t, 4), 2);
  assert.equal(lineOf(t, 13), 3);
  assert.deepEqual(lineRange(t, 1), { start: 0, end: 3 });
  assert.deepEqual(lineRange(t, 2), { start: 4, end: 7 });
  assert.deepEqual(lineRange(t, 3), { start: 8, end: 13 });
  assert.deepEqual(lineRange(t, 9), { start: 8, end: 13 });
});

test("matches: smart case, no overlaps", () => {
  assert.deepEqual(matches("Foo foo FOO", "foo").map((m) => m.start), [0, 4, 8]);
  assert.deepEqual(matches("Foo foo FOO", "Foo").map((m) => m.start), [0]);
  assert.deepEqual(matches("aaaa", "aa").map((m) => m.start), [0, 2]);
  assert.deepEqual(matches("abc", ""), []);
});

test("nextMatch wraps both ways", () => {
  const found = [{ start: 2 }, { start: 10 }, { start: 20 }];
  assert.equal(nextMatch(found, 0), 0);
  assert.equal(nextMatch(found, 11), 2);
  assert.equal(nextMatch(found, 21), 0);
  assert.equal(nextMatch(found, 10, true), 0);
  assert.equal(nextMatch(found, 1, true), 2);
  assert.equal(nextMatch([], 0), -1);
});

test("snippet: path with lines and a fence that outlasts the text's backticks", () => {
  assert.equal(snippet({ path: "src/a.js", text: "x = 1\n", from: 3, to: 3 }), "src/a.js:3\n```js\nx = 1\n```\n");
  assert.equal(snippet({ path: "a.md", text: "```sh\nls\n```", from: 1, to: 3 }), "a.md:1-3\n````md\n```sh\nls\n```\n````\n");
  assert.equal(snippet({ path: "a", text: "" }), "a");
});
