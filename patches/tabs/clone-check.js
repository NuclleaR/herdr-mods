import { appHome, checking, notify, readTextFile } from "herdr";

const BUILT_FROM = [
  ["mods/sheet-tabs/main.js", "mods/nr-tabs/shipped/sheet-tabs-main.txt"],
  ["mods/files/main.js", "mods/nr-tabs/shipped/files-main.txt"],
  ["layouts/main.json", "mods/nr-tabs/shipped/main-layout.txt"],
];

let checked = false;

export function checkClones(cx) {
  if (checked || checking()) return;
  checked = true;
  cx.spawn(async () => {
    for (const [shipped, copy] of BUILT_FROM) {
      const [now, then] = await Promise.all([
        readTextFile(`${appHome()}/${shipped}`),
        readTextFile(`${appHome()}/${copy}`),
      ]);
      if (then === null || now === then) continue;
      notify({
        title: "Herdr changed, nr- clones are stale",
        body: "Run hm rebuild",
        level: "warning",
      });
      return;
    }
  });
}
