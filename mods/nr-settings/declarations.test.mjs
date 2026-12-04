// Every mod that declares settings in mod-info.json keeps the same specs in
// its settings-spec.js: the dialog reads the first, the mod the second.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { checkDeclaration } from "./values.js";

const MODS = new URL("../", import.meta.url);

test("mod-info.json settings match settings-spec.js", async () => {
  for (const name of await readdir(MODS)) {
    let info;
    try {
      info = JSON.parse(await readFile(new URL(`${name}/mod-info.json`, MODS), "utf8"));
    } catch {
      continue;
    }
    let spec = null;
    try {
      spec = await import(new URL(`${name}/settings-spec.js`, MODS));
    } catch {
      spec = null;
    }
    if (!info.settings && !spec) continue;
    assert.ok(spec, `${name}: mod-info.json has settings but no settings-spec.js`);
    // Every spec the code can import is in SETTINGS, so the dialog shows it.
    const exported = Object.values(spec).filter((v) => v && typeof v === "object" && !Array.isArray(v) && "key" in v);
    for (const s of exported) assert.ok(spec.SETTINGS.includes(s), `${name}.${s.key}: not in SETTINGS`);
    assert.deepEqual(checkDeclaration(name, { ...info, settings: info.settings ?? [] }, spec.SETTINGS), [], name);
  }
});

// nr-tabs cannot import from nr-just's folder, so just-space.js keeps a copy.
test("just-space.js has nr-just's justfile_check spec", async () => {
  const { JUSTFILE_CHECK } = await import(new URL("nr-just/settings-spec.js", MODS));
  const text = await readFile(new URL("../patches/tabs/just-space.js", MODS), "utf8");
  const m = /const JUSTFILE_CHECK = (\{[^}]*\});/.exec(text);
  assert.ok(m, "JUSTFILE_CHECK in just-space.js");
  assert.deepEqual(Function(`return ${m[1]}`)(), JUSTFILE_CHECK);
});
