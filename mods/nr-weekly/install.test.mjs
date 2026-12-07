import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHECK, INSTALL, RUN, ZONE } from "./install.js";
import { normalize } from "./week.js";

const stub = readFileSync(new URL("./herdr-weekly.py", import.meta.url), "utf8");
const home = () => mkdtempSync(join(tmpdir(), "weekly-"));
const sh = (h, script, ...args) => spawnSync("sh", ["-c", script, "sh", ...args], { env: { HOME: h, PATH: process.env.PATH }, encoding: "utf8" });
const bin = (h) => join(h, ".local/bin");

test("CHECK says no, then yes after install", () => {
  const h = home();
  assert.equal(sh(h, CHECK).stdout.trim(), "no");
  assert.equal(sh(h, INSTALL, stub, "install", "20261207-090000").stdout.trim(), "installed");
  assert.equal(sh(h, CHECK).stdout.trim(), "yes");
  assert.equal(readFileSync(join(bin(h), "herdr-weekly"), "utf8"), stub);
  assert.ok(statSync(join(bin(h), "herdr-weekly")).mode & 0o100);
});

test("install never overwrites a script", () => {
  const h = home();
  mkdirSync(bin(h), { recursive: true });
  writeFileSync(join(bin(h), "herdr-weekly"), "mine");
  assert.equal(sh(h, INSTALL, stub, "install", "20261207-090000").stdout.trim(), "exists");
  assert.equal(readFileSync(join(bin(h), "herdr-weekly"), "utf8"), "mine");
  assert.deepEqual(readdirSync(bin(h)), ["herdr-weekly"]);
});

test("reinstall backs the old script up, then writes the stub", () => {
  const h = home();
  mkdirSync(bin(h), { recursive: true });
  writeFileSync(join(bin(h), "herdr-weekly"), "mine");
  const out = sh(h, INSTALL, stub, "reinstall", "20261207-090000").stdout.trim().split("\n");
  assert.deepEqual(out, [`backup ${join(bin(h), "herdr-weekly.bak-20261207-090000")}`, "installed"]);
  assert.equal(readFileSync(join(bin(h), "herdr-weekly.bak-20261207-090000"), "utf8"), "mine");
  assert.equal(readFileSync(join(bin(h), "herdr-weekly"), "utf8"), stub);
  sh(h, INSTALL, stub, "reinstall", "20261207-100000");
  assert.deepEqual(readdirSync(bin(h)).sort(), ["herdr-weekly", "herdr-weekly.bak-20261207-090000", "herdr-weekly.bak-20261207-100000"]);
});

test("RUN: exit 3 without a script; with the stub, sample data for the asked week", () => {
  const h = home();
  assert.equal(sh(h, RUN, "--from", "2026-11-30", "--to", "2026-12-06").status, 3);
  sh(h, INSTALL, stub, "install", "x");
  const r = sh(h, RUN, "--from", "2026-11-30", "--to", "2026-12-06");
  assert.equal(r.status, 0, r.stderr);
  const raw = JSON.parse(r.stdout);
  assert.equal(raw.stub, true);
  assert.deepEqual(raw.window, { from: "2026-11-30", to: "2026-12-06" });
  const d = normalize(raw, raw.window);
  assert.equal(d.days[0].date, "2026-11-30");
  assert.ok(d.tasks.length >= 3);
  assert.ok(d.tasks.every((t) => t.session_ids.every((id) => d.sessions.has(id))));
});

test("RUN gives the script the PATH a terminal has: ~/.local/bin, mise shims, cargo, Homebrew", () => {
  const h = home();
  mkdirSync(bin(h), { recursive: true });
  writeFileSync(join(bin(h), "herdr-weekly"), "#!/bin/sh\necho \"$PATH\"\n", { mode: 0o755 });
  const r = spawnSync("sh", ["-c", RUN, "sh"], { env: { HOME: h, PATH: "/usr/bin:/bin" }, encoding: "utf8" });
  const path = r.stdout.trim().split(":");
  for (const dir of [bin(h), join(h, ".local/share/mise/shims"), join(h, ".cargo/bin"), "/usr/local/bin", "/opt/homebrew/bin", "/usr/bin"]) {
    assert.ok(path.includes(dir), `${dir} in ${r.stdout}`);
  }
});

test("RUN puts the folder of a mise-only glab on the script's PATH", () => {
  const h = home();
  const tools = join(h, "tools"), fake = join(h, "fakebin");
  mkdirSync(bin(h), { recursive: true });
  mkdirSync(tools);
  mkdirSync(fake);
  writeFileSync(join(fake, "mise"), `#!/bin/sh\n[ "$1" = which ] && [ "$2" = glab ] && echo "${tools}/glab" && exit 0\nexit 1\n`, { mode: 0o755 });
  writeFileSync(join(bin(h), "herdr-weekly"), "#!/bin/sh\necho \"$PATH\"\n", { mode: 0o755 });
  const r = spawnSync("sh", ["-c", RUN, "sh"], { env: { HOME: h, PATH: `${fake}:/usr/bin:/bin` }, encoding: "utf8" });
  assert.ok(r.stdout.trim().split(":").includes(tools), r.stdout);
});

test("ZONE: $TZ, else the zone /etc/localtime links to", () => {
  const run = (env) => spawnSync("sh", ["-c", ZONE], { env: { PATH: process.env.PATH, ...env }, encoding: "utf8" }).stdout.trim();
  assert.equal(run({ TZ: "America/New_York" }), "America/New_York");
  assert.equal(run({ TZ: ":Asia/Tokyo" }), "Asia/Tokyo");
  const link = execFileSync("readlink", ["/etc/localtime"], { encoding: "utf8" }).trim();
  assert.equal(run({}), link.replace(/^.*zoneinfo\//, ""));
});

test("the stub takes --tz and --refresh", () => {
  const out = execFileSync("python3", [new URL("./herdr-weekly.py", import.meta.url).pathname, "--from", "2026-11-30", "--to", "2026-12-06", "--tz", "Europe/Warsaw", "--refresh"], { encoding: "utf8" });
  assert.equal(JSON.parse(out).window.from, "2026-11-30");
});

test("the stub defaults to the previous week", () => {
  const out = execFileSync("python3", [new URL("./herdr-weekly.py", import.meta.url).pathname], { encoding: "utf8" });
  const raw = JSON.parse(out);
  const from = new Date(`${raw.window.from}T12:00:00`);
  assert.equal(from.getDay(), 1);
  assert.ok(Date.parse(raw.window.to) < Date.now());
});
