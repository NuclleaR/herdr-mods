import { test } from "node:test";
import assert from "node:assert/strict";
import { promptOf, addRecords, clock } from "./prompts.js";

const T = "2026-12-04T16:21:00Z";
const rec = (c, extra = {}) => ({ t: T, meta: false, summary: false, c, ...extra });
const reply = (c) => ({ t: T, a: true, c });

test("a typed string is a prompt", () => assert.deepEqual(promptOf(rec("make checkout one page")), { text: "make checkout one page", at: Date.parse(T), reply: "" }));
test("text parts are joined", () => assert.equal(promptOf(rec(["a", "b"])).text, "a\nb"));
test("no text parts (a tool result) is not a prompt", () => assert.equal(promptOf(rec([])), null));
test("meta and summary records are not prompts", () => {
  assert.equal(promptOf(rec("x", { meta: true })), null);
  assert.equal(promptOf(rec("x", { summary: true })), null);
});
test("command output and interrupts are not prompts", () => {
  for (const c of ["<local-command-stdout>ok</local-command-stdout>", "<local-command-caveat>x</local-command-caveat>", "[Request interrupted by user]", "[Request interrupted by user for tool use]"]) assert.equal(promptOf(rec(c)), null);
});
test("a slash command shows as /name args", () => assert.equal(promptOf(rec("<command-name>/review</command-name>\n<command-message>review</command-message>\n<command-args>42</command-args>")).text, "/review 42"));
test("a slash command without args shows as /name", () => assert.equal(promptOf(rec("<command-name>/clear</command-name>\n<command-message>clear</command-message>\n<command-args></command-args>")).text, "/clear"));

test("the agent's text goes to the prompt before it, parts apart", () => {
  const p = addRecords([], [rec("first"), reply(["Looking."]), rec([]), reply(["Done: it works."]), rec("second"), reply(["Ok."])]);
  assert.deepEqual(p.map((x) => [x.text, x.reply]), [["first", "Looking.\n\nDone: it works."], ["second", "Ok."]]);
});
test("text before any prompt is dropped", () => assert.deepEqual(addRecords([], [reply(["hi"])]), []));
test("a later read goes on with the last prompt, without changing the old list", () => {
  const before = addRecords([], [rec("first"), reply(["a"])]);
  const after = addRecords(before, [reply(["b"])]);
  assert.equal(after[0].reply, "a\n\nb");
  assert.equal(before[0].reply, "a");
});
test("an assistant record with no text adds nothing", () => assert.equal(addRecords([], [rec("x"), reply([])])[0].reply, ""));

test("clock is local HH:MM", () => {
  const d = new Date(2026, 11, 4, 9, 5);
  assert.equal(clock(d.getTime()), "09:05");
});
