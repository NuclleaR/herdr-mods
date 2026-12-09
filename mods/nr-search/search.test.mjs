import { test } from "node:test";
import assert from "node:assert/strict";
import { SH_GIT, rgArgs, gitGrepArgs, parseRg, parseGitGrep, group, lineStart } from "./search.js";

const base = { caseSensitive: false, regex: false, word: false, skip: [] };

const rgLine = (path, line, text, submatches) => JSON.stringify({
  type: "match",
  data: { path: { text: path }, lines: { text }, line_number: line, absolute_offset: 0, submatches: submatches.map(([start, end]) => ({ match: { text: "" }, start, end })) },
});

test("args: the query is argv after -e", () => {
  assert.deepEqual(rgArgs({ ...base, query: "-x \"$(rm)\"" }), ["--json", "--no-messages", "-i", "-F", "-e", "-x \"$(rm)\"", "--", "."]);
});

test("args: switches and skips", () => {
  assert.deepEqual(rgArgs({ query: "a", caseSensitive: true, regex: true, word: true, skip: ["wt/a"] }),
    ["--json", "--no-messages", "-s", "-w", "-g", "!wt/a/**", "-e", "a", "--", "."]);
});

test("gitGrepArgs", () => {
  const head = ["-z", "--no-color", "-n", "--column", "-I"];
  assert.deepEqual(gitGrepArgs({ ...base, query: "foo" }), [...head, "-i", "-F", "-e", "foo"]);
  assert.deepEqual(gitGrepArgs({ ...base, query: "foo", regex: true }), [...head, "-i", "-E", "-e", "foo"]);
  assert.deepEqual(gitGrepArgs({ query: "foo", caseSensitive: true, regex: false, word: true }), [...head, "-F", "-w", "-e", "foo"]);
});

test("SH_GIT ends the refs with -- so a branch named like a folder is no path", () => {
  assert.match(SH_GIT, /'refs\/remotes\/origin\/HEAD'\) -- \|/);
});

test("parseGitGrep: full ref names lose refs/heads/ and refs/remotes/", () => {
  const out = "refs/heads/main:a.md\x001\x001\x00foo\nrefs/remotes/origin/PV-1:a.md\x001\x001\x00foo\n";
  assert.deepEqual(parseGitGrep(out, { query: "foo", caseSensitive: false, regex: false }).map((m) => m.refs[0]), ["main", "origin/PV-1"]);
});

test("parseRg: byte offsets become UTF-16", () => {
  const out = rgLine("a.md", 3, "її foo\n", [[5, 8]]) + "\n";
  assert.deepEqual(parseRg(out), [{ path: "a.md", line: 3, text: "її foo", hits: [{ start: 3, end: 6 }], refs: [] }]);
});

test("parseRg: emoji before the match", () => {
  const out = rgLine("a.md", 1, "😀 foo", [[5, 8]]);
  assert.deepEqual(parseRg(out)[0].hits, [{ start: 3, end: 6 }]);
});

test("parseRg: path with spaces; bytes paths and other records skipped", () => {
  const bytes = JSON.stringify({ type: "match", data: { path: { bytes: "/w==" }, lines: { text: "foo" }, line_number: 1, submatches: [] } });
  const begin = JSON.stringify({ type: "begin", data: { path: { text: "x" } } });
  const out = [begin, rgLine("./a b/c.ts", 2, "foo", [[0, 3]]), bytes, ""].join("\n");
  assert.deepEqual(parseRg(out), [{ path: "a b/c.ts", line: 2, text: "foo", hits: [{ start: 0, end: 3 }], refs: [] }]);
});

test("parseGitGrep: ref with slash, path with colon", () => {
  assert.deepEqual(parseGitGrep("origin/PV-1:a:b.md\x0012\x003\x00x foo\n", { query: "foo", caseSensitive: false, regex: false }),
    [{ refs: ["origin/PV-1"], path: "a:b.md", line: 12, text: "x foo", hits: [{ start: 2, end: 5 }] }]);
});

test("parseGitGrep: text holding :1:2:, a non-ASCII path, CRLF", () => {
  const [m] = parseGitGrep("main:ї.md\x007\x001\x00foo x:1:2:y\r\n", { query: "foo", caseSensitive: false, regex: false });
  assert.deepEqual([m.path, m.line, m.text], ["ї.md", 7, "foo x:1:2:y"]);
});

test("parseGitGrep: byte column and regex end", () => {
  const [m] = parseGitGrep("main:a.md\x001\x006\x00її foo123\n", { query: "foo\\d+", caseSensitive: false, regex: true });
  assert.deepEqual(m.hits, [{ start: 3, end: 9 }]);
  const [bad] = parseGitGrep("main:a.md\x001\x001\x00foo\n", { query: "a{", caseSensitive: false, regex: true });
  assert.equal(bad.hits.length, 1);
});

test("lineStart: offset of a 1-based line, clamped to the end", () => {
  assert.equal(lineStart("a\nbb\nc", 1), 0);
  assert.equal(lineStart("a\nbb\nc", 3), 5);
  assert.equal(lineStart("a\nbb\nc", 9), 5);
});

test("group: collapses identical rows across refs", () => {
  const m = (refs, line, text) => ({ path: "justfile", line, text, hits: [], refs });
  const rows = group([m(["PV-1"], 12, "app"), { ...m(["main"], 1, "x"), path: "a.md" }, m(["origin/PV-1"], 12, "app"), m(["PV-1"], 13, "app")]);
  assert.deepEqual(rows.map((g) => g.path), ["justfile", "a.md"]);
  assert.deepEqual(rows[0].matches.map((x) => [x.line, x.refs]), [[12, ["PV-1", "origin/PV-1"]], [13, ["PV-1"]]]);
});
