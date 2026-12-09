import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DISK, parseDisk, tokensOf } from "./disk.js";

function put(path, text) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
}

function setup() {
  const root = mkdtempSync(join(tmpdir(), "nr-context-disk-"));
  const home = join(root, "home");
  const work = join(root, "work");
  const project = join(work, "app");
  const claude = join(home, ".claude");
  put(join(claude, "CLAUDE.md"), "global");
  put(join(claude, "rules", "a.md"), "rule a");
  put(join(claude, "rules", "sub", "b.md"), "rule b");
  put(join(work, "CLAUDE.md"), "parent");
  put(join(project, "CLAUDE.md"), "project");
  put(join(project, ".claude", "rules", "c.md"), "rule c");
  const slug = project.replace(/[^A-Za-z0-9-]/g, "-");
  put(join(claude, "projects", slug, "memory", "MEMORY.md"), "index");
  put(join(claude, "skills", "mine", "SKILL.md"), "---\nname: my-skill\ndescription: does it\n---\nbody that is long");
  put(join(claude, "skills", "bare", "SKILL.md"), "---\ndescription: x\n---\n");
  put(join(project, ".claude", "skills", "local", "SKILL.md"), "---\nname: local-skill\n---\n");
  put(join(project, ".claude", "settings.local.json"), JSON.stringify({ permissions: {}, skillOverrides: { "my-skill": "off" } }));
  put(join(home, ".claude.json"), JSON.stringify({ mcpServers: { figma: {} }, projects: { [project]: { mcpServers: { db: {} }, disabledMcpServers: ["figma"] } } }));
  put(join(project, ".mcp.json"), JSON.stringify({ mcpServers: { docs: {} } }));
  return { home, work, project, claude };
}

function disk(home, cwd) {
  const r = spawnSync("sh", ["-c", DISK, "sh", cwd], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: home } });
  assert.equal(r.status, 0, r.stderr);
  return parseDisk(r.stdout);
}

test("memory: global, rules, project and parents, auto-memory index", () => {
  const { home, work, project, claude } = setup();
  const got = disk(home, project).memory;
  const slug = project.replace(/[^A-Za-z0-9-]/g, "-");
  assert.deepEqual(got.map((m) => m.path).sort(), [
    join(claude, "CLAUDE.md"), join(claude, "projects", slug, "memory", "MEMORY.md"), join(claude, "rules", "a.md"), join(claude, "rules", "sub", "b.md"),
    join(project, ".claude", "rules", "c.md"), join(project, "CLAUDE.md"), join(work, "CLAUDE.md"),
  ].sort());
  assert.equal(got.find((m) => m.path === join(work, "CLAUDE.md")).bytes, 6);
});

test("memory: a missing file is not listed", () => {
  const { home, project } = setup();
  assert.equal(disk(home, project).memory.some((m) => m.path.endsWith("CLAUDE.local.md")), false);
});

test("skills: user and project, name from front matter, else folder", () => {
  const { home, project } = setup();
  const skills = disk(home, project).skills.map((s) => [s.scope, s.name]).sort();
  assert.deepEqual(skills, [["project", "local-skill"], ["user", "bare"], ["user", "my-skill"]]);
  assert.equal(disk(home, project).skills.find((s) => s.name === "my-skill").bytes, "name: my-skill\ndescription: does it\n".length);
});

test("overrides: read from settings.local.json; no file → {}", () => {
  const { home, project, work } = setup();
  assert.deepEqual(disk(home, project).overrides, { "my-skill": "off" });
  assert.deepEqual(disk(home, work).overrides, {});
});

test("mcp: user, local and project servers; disabledMcpServers → on: false", () => {
  const { home, project } = setup();
  assert.deepEqual(disk(home, project).mcp.sort((a, b) => a.name.localeCompare(b.name)), [
    { scope: "local", name: "db", on: true },
    { scope: "project", name: "docs", on: true },
    { scope: "user", name: "figma", on: false },
  ]);
});

test("an empty cwd lists only global files and user skills", () => {
  const { home } = setup();
  const got = disk(home, "");
  assert.equal(got.memory.length, 3);
  assert.deepEqual(got.skills.map((s) => s.scope), ["user", "user"]);
  assert.deepEqual(got.mcp, [{ scope: "user", name: "figma", on: true }]);
});

test("autoCompactWindow: the user's, else unset; the project's local file wins", () => {
  const { home, project, claude, work } = setup();
  assert.equal(disk(home, project).autoCompact, null);
  put(join(claude, "settings.json"), JSON.stringify({ autoCompactWindow: "auto" }));
  assert.equal(disk(home, work).autoCompact, "auto");
  put(join(project, ".claude", "settings.json"), JSON.stringify({ autoCompactWindow: 600000 }));
  assert.equal(disk(home, project).autoCompact, "600000");
  put(join(project, ".claude", "settings.local.json"), JSON.stringify({ autoCompactWindow: "250k" }));
  assert.equal(disk(home, project).autoCompact, "250k");
});

test("tokensOf rounds up bytes / 4", () => assert.equal(tokensOf(9), 3));
