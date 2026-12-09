import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseList, parseDetails, LATEST, parseLatest } from "./plugins.js";

const LIST = JSON.stringify([
  { id: "superpowers@claude-plugins-official", version: "7.0.2", scope: "user", enabled: true },
  { id: "code@nucllear", version: "0.4.0", scope: "user", enabled: false },
  { id: "figma@claude-plugins-official", version: "2.2.211", scope: "user", enabled: true, mcpServers: { figma: { type: "http" } } },
  { id: "cc-plugin-easel@builtin", version: "unknown", scope: "user", enabled: true, displayName: "Easel", summary: "Charts in the transcript" },
]);

test("list: id split into name and marketplace; builtin marked", () => {
  const got = parseList(LIST);
  assert.deepEqual(got.map((p) => [p.id, p.name, p.marketplace, p.version, p.enabled, p.builtin]), [
    ["superpowers@claude-plugins-official", "superpowers", "claude-plugins-official", "7.0.2", true, false],
    ["code@nucllear", "code", "nucllear", "0.4.0", false, false],
    ["figma@claude-plugins-official", "figma", "claude-plugins-official", "2.2.211", true, false],
    ["cc-plugin-easel@builtin", "Easel", "builtin", null, true, true],
  ]);
});

test("list: mcp server names from mcpServers", () => assert.deepEqual(parseList(LIST)[2].mcp, ["figma"]));
test("list: broken JSON gives []", () => assert.deepEqual(parseList("nope"), []));

const SUPERPOWERS = `superpowers 7.0.2
  Source: superpowers@claude-plugins-official

Component inventory
  Skills (15)  brainstorming, diagnosing-superpowers, dispatching-parallel-agents, executing-plans, finishing-a-development-branch, receiving-code-review, requesting-code-review, subagent-driven-development, systematic-debugging, test-driven-development, using-git-worktrees, using-superpowers, verification-before-completion, writing-plans, writing-skills
  Agents (0)
  Hooks (1)  SessionStart  (harness-only — no model context cost)
  MCP servers (0)
  LSP servers (0)

Projected token cost
  Always-on:   ~848 tok   added to every session

Per-component (rounded)
  component                       always-on  on-invoke
  brainstorming                         ~70      ~5.4k
  writing-skills                        ~40        ~6k
`;

const FIGMA = `figma 2.2.211
Component inventory
  Skills (2)  figma-use, figma-spec
  Agents (1)  helper
  MCP servers (1)  figma  (tool schemas resolved at runtime; not counted)

Projected token cost
  Always-on:   ~2,577 tok   added to every session

Per-component (rounded)
  component                 always-on  on-invoke
  figma-use                      ~1.2k     ~12.7k
`;

test("details: skills names and count, always-on tokens", () => {
  const d = parseDetails(SUPERPOWERS);
  assert.equal(d.skills.length, 15);
  assert.equal(d.skills[0], "brainstorming");
  assert.equal(d.alwaysOn, 848);
  assert.deepEqual(d.agents, []);
  assert.deepEqual(d.perComponent, { brainstorming: 70, "writing-skills": 40 });
});

test("details: ~1.2k reads as 1200, ~2,577 as 2577; agents listed", () => {
  const d = parseDetails(FIGMA);
  assert.equal(d.alwaysOn, 2577);
  assert.equal(d.perComponent["figma-use"], 1200);
  assert.deepEqual(d.agents, ["helper"]);
});

test("details: empty text gives empty lists and 0", () => assert.deepEqual(parseDetails(""), { skills: [], agents: [], alwaysOn: 0, perComponent: {} }));

function put(path, text) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
}

test("LATEST: an update shows by marketplace version, sha, or the plugin's own plugin.json", () => {
  const home = mkdtempSync(join(tmpdir(), "nr-context-latest-"));
  const p = join(home, ".claude", "plugins");
  put(join(p, "installed_plugins.json"), JSON.stringify({ plugins: {
    "a@m": [{ version: "1.0.0", gitCommitSha: "s1" }],
    "b@m": [{ version: "2.0.0", gitCommitSha: "old" }],
    "c@m": [{ version: "0.1.0", gitCommitSha: "x" }],
    "d@m": [{ version: "5.0.0", gitCommitSha: "same" }],
    "e@gone": [{ version: "1.0.0" }],
  } }));
  put(join(p, "marketplaces", "m", ".claude-plugin", "marketplace.json"), JSON.stringify({ plugins: [
    { name: "a", version: "1.1.0", source: "./plugins/a" },
    { name: "b", version: null, source: { source: "url", url: "u", sha: "new" } },
    { name: "c", source: "./plugins/c" },
    { name: "d", source: { source: "url", url: "u", sha: "same" } },
  ] }));
  put(join(p, "marketplaces", "m", "plugins", "c", ".claude-plugin", "plugin.json"), JSON.stringify({ version: "0.2.0" }));
  const r = spawnSync("sh", ["-c", LATEST], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: home } });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(parseLatest(r.stdout), { "a@m": "1.1.0", "b@m": "new", "c@m": "0.2.0" });
});
