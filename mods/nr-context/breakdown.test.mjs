import { test } from "node:test";
import assert from "node:assert/strict";
import { FIXED, windowOf, breakdown, short } from "./breakdown.js";

const base = { used: 318500, window: 1_000_000, memory: 21900, skills: 10000, mcpTools: null, mcpInstructions: null, agents: 333 };
const row = (b, key) => b.rows.find((r) => r.key === key);

test("rows come in the spec's order with the fixed numbers", () => {
  const b = breakdown(base);
  assert.deepEqual(b.rows.map((r) => r.label), [
    "Messages", "System tools", "Memory files", "Skills", "System prompt", "MCP tools", "MCP server instructions", "Custom agents",
    "Autocompact buffer", "Free space", "MCP tools (deferred)", "System tools (deferred)",
  ]);
  assert.equal(row(b, "systemPrompt").tokens, FIXED.systemPrompt);
  assert.equal(row(b, "systemTools").tokens, 26800);
  assert.equal(row(b, "systemToolsDeferred").tokens, 25900);
  assert.equal(row(b, "autocompact").tokens, 33000);
});

test("Messages is used minus the other in-window categories", () => {
  assert.equal(row(breakdown(base), "messages").tokens, 318500 - (8900 + 26800 + 21900 + 10000 + 333));
});

test("Messages never goes below 0", () => assert.equal(row(breakdown({ ...base, used: 20000 }), "messages").tokens, 0));

test("free space = window - used - autocompact; deferred rows share null", () => {
  const b = breakdown(base);
  assert.equal(row(b, "free").tokens, 1_000_000 - 318500 - 33000);
  assert.equal(row(b, "systemToolsDeferred").share, null);
  assert.equal(row(b, "mcpToolsDeferred").share, null);
  assert.equal(b.percent, 32);
});

test("unknown MCP numbers stay null and count as 0 in Messages", () => {
  const b = breakdown(base);
  assert.equal(row(b, "mcpTools").tokens, null);
  assert.equal(row(b, "mcpInstructions").tokens, null);
  assert.equal(row(b, "mcpTools").share, null);
});

test("estimate: true on every row but Free space", () => {
  assert.deepEqual(breakdown(base).rows.filter((r) => !r.estimate).map((r) => r.key), ["free"]);
});

test("free space is never negative", () => assert.equal(row(breakdown({ ...base, used: 990000 }), "free").tokens, 0));

test("colours as the desktop app", () => {
  assert.deepEqual(breakdown(base).rows.map((r) => r.colour), ["blue", "orange", "green", "amber", "grey", "grey", "grey", "grey", "dark", "dark", "dark", "dark"]);
});

test("share is tokens / window", () => assert.equal(row(breakdown(base), "memory").share, 0.0219));

test("windowOf: a 1M model (5 family on, or [1m]) on auto compacts at 400K", () => {
  assert.equal(windowOf("claude-opus-5-5", 146_900), 400_000);
  assert.equal(windowOf("claude-sonnet-4-6[1m]", 1000), 400_000);
  assert.equal(windowOf("claude-opus-5-5", 1000, null, "auto"), 400_000);
});

test("windowOf: an older model is 200K, or 1M once more than 200K is used", () => {
  assert.equal(windowOf("claude-sonnet-4-6", 150_000), 200_000);
  assert.equal(windowOf("claude-sonnet-4-6", 250_000), 400_000);
});

test("windowOf: a session resumed past 400K counts against the full 1M", () => {
  assert.equal(windowOf("claude-opus-5-5", 450_000), 1_000_000);
});

test("windowOf: autoCompactWindow as a number, capped at the model's window", () => {
  assert.equal(windowOf("claude-opus-5-5", 1000, "auto", 600_000), 600_000);
  assert.equal(windowOf("claude-opus-5-5", 1000, "auto", "250k"), 250_000);
  assert.equal(windowOf("claude-opus-5-5", 1000, "auto", "1M"), 1_000_000);
  assert.equal(windowOf("claude-sonnet-4-6", 1000, "auto", 600_000), 200_000);
  assert.equal(windowOf("claude-opus-5-5", 1000, "auto", 50_000), 400_000);
});

test("windowOf: the Mod setting still overrides", () => {
  assert.equal(windowOf("claude-opus-5-5", 150_000, "1m"), 1_000_000);
  assert.equal(windowOf("claude-opus-5-5[1m]", 1000, "200k"), 200_000);
});

test("short: 318.5K, 1M, 926", () => {
  assert.equal(short(318500), "318.5K");
  assert.equal(short(1_000_000), "1M");
  assert.equal(short(926), "926");
  assert.equal(short(33000), "33K");
  assert.equal(short(200_000), "200K");
});
