import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseList, COMPONENTS, parseComponents, costOf, LATEST, parseLatest } from "./plugins.js";
import { tokensOf } from "./disk.js";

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

test("list: other projects' entries are dropped; local beats project beats user", () => {
  const list = JSON.stringify([
    { id: "spec@m", version: "1.5.0", scope: "user", enabled: true, projectPath: null },
    { id: "spec@m", version: "1.1.6", scope: "local", enabled: true, projectPath: "/other" },
    { id: "spec@m", version: "1.2.0", scope: "project", enabled: false, projectPath: "/work" },
    { id: "figma@m", version: "2", scope: "project", enabled: true, projectPath: "/work" },
    { id: "figma@m", version: "3", scope: "local", enabled: false, projectPath: "/work" },
    { id: "only@m", version: "1", scope: "local", enabled: true, projectPath: "/other" },
  ]);
  assert.deepEqual(parseList(list, "/work").map((p) => [p.id, p.version, p.scope, p.enabled]), [
    ["spec@m", "1.2.0", "project", false],
    ["figma@m", "3", "local", false],
  ]);
  assert.deepEqual(parseList(list, null).map((p) => [p.id, p.scope]), [["spec@m", "user"]]);
});

test("list: mcp server names from mcpServers", () => assert.deepEqual(parseList(LIST)[2].mcp, ["figma"]));
test("list: broken JSON gives []", () => assert.deepEqual(parseList("nope"), []));

function put(path, text) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
}

test("COMPONENTS: skills, commands and agents of every installed plugin, from disk", () => {
  const home = mkdtempSync(join(tmpdir(), "nr-context-components-"));
  const p = join(home, ".claude", "plugins");
  const gf = join(p, "cache", "m", "git-flow", "0.6.0");
  const sp = join(p, "cache", "m", "sp", "1.0");
  const old = join(p, "cache", "m", "git-flow", "0.5.0");
  put(join(p, "installed_plugins.json"), JSON.stringify({ plugins: {
    "git-flow@m": [{ installPath: old, version: "0.5.0" }, { installPath: gf, version: "0.6.0" }, { installPath: gf, version: "0.6.0", projectPath: "/a" }, { installPath: gf, version: "0.6.0", projectPath: "/b" }],
    "sp@m": [{ installPath: sp }],
    "gone@m": [{ installPath: join(p, "cache", "m", "gone") }],
  } }));
  put(join(old, "skills", "legacy", "SKILL.md"), "---\nname: legacy\n---\n");
  put(join(gf, "skills", "smart-push", "SKILL.md"), "---\nname: smart-push\ndescription: stage and push\n---\nlong body");
  put(join(gf, "skills", "gh-pr", "SKILL.md"), "---\ndescription: open a PR\n---\n");
  put(join(gf, "commands", "main.md"), "---\ndescription: to main\n---\nbody");
  put(join(sp, "agents", "reviewer.md"), "---\nname: code-reviewer\ndescription: reviews\n---\n");
  const r = spawnSync("sh", ["-c", COMPONENTS], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: home } });
  assert.equal(r.status, 0, r.stderr);
  const d = parseComponents(r.stdout);
  assert.deepEqual(d["git-flow@m#0.5.0"].skills, ["legacy"]);
  assert.deepEqual(d["git-flow@m#0.6.0"].skills, ["gh-pr", "smart-push", "main"]);
  assert.deepEqual(d["git-flow@m"].skills, ["gh-pr", "smart-push", "main"]);
  assert.deepEqual(d["git-flow@m"].agents, []);
  assert.equal(d["git-flow@m"].perComponent["smart-push"], tokensOf("name: smart-push\ndescription: stage and push\n".length));
  assert.deepEqual(d["sp@m"], { skills: [], agents: ["code-reviewer"], perComponent: { "code-reviewer": tokensOf("name: code-reviewer\ndescription: reviews\n".length) } });
  assert.equal(d["gone@m"], undefined);
});

test("costOf: a plugin's skills and agents summed; no details gives null", () => {
  assert.equal(costOf({ skills: ["a", "b"], agents: ["c"], perComponent: { a: 10, b: 5, c: 7 } }), 22);
  assert.equal(costOf(undefined), null);
});

test("COMPONENTS: no installed_plugins.json prints nothing", () => {
  const home = mkdtempSync(join(tmpdir(), "nr-context-components-"));
  const r = spawnSync("sh", ["-c", COMPONENTS], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: home } });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(parseComponents(r.stdout), {});
});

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
