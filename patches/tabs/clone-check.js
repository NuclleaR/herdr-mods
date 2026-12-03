// Tells once per run if Herdr's own files changed since the clones were built. It
// compares the files themselves: a build from source can change without a version.
// `hm rebuild` keeps a copy of each shipped file it built from in shipped/.
import { appHome, checking, notify, readTextFile } from "herdr";

const BUILT_FROM = [
  ["mods/sheet-tabs/main.js", "mods/nr-tabs/shipped/sheet-tabs-main.txt"],
  ["mods/files/main.js", "mods/nr-tabs/shipped/files-main.txt"],
  ["layouts/main.json", "mods/nr-tabs/shipped/main-layout.txt"],
];

let checked = false;

export function checkClones(cx) {
  // `herdr-app check` would leave the file reads stranded
  if (checked || checking()) return;
  checked = true;
  cx.spawn(async () => {
    for (const [shipped, copy] of BUILT_FROM) {
      const [now, then] = await Promise.all([
        readTextFile(`${appHome()}/${shipped}`),
        readTextFile(`${appHome()}/${copy}`),
      ]);
      // Not built from it (no nr-files): nothing to compare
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
