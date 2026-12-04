// The folder of the justfile at or above the focused terminal's folder. The tabs
// mod asks on every render and hands the answer to nr-just as shared "nr.just".
import { checking, exec, setShared, shared } from "herdr";
import { location } from "./repo-space.js";
import { KEY, readSetting } from "./settings.js";

// Must match JUSTFILE_CHECK in mods/nr-just/settings-spec.js (nr-tabs cannot
// import from another mod's folder).
const JUSTFILE_CHECK = { key: "justfile_check", kind: "number", default: 60, min: 0, max: 600 };

// Walks up by hand: `just` itself may not be on this exec's PATH.
const FIND_JUSTFILE = `dir=$PWD
while :; do
  for name in justfile Justfile .justfile; do
    [ -f "$dir/$name" ] && { echo "$dir"; exit 0; }
  done
  [ -z "$dir" ] || [ "$dir" = / ] && exit 1
  dir=\${dir%/*}
done`;

// key -> { just, at, asking }. An answer is asked again after the Mod settings
// interval (nr-just justfile_check, 60 s), so a justfile made or removed later
// shows (or goes) without restarting Herdr; the old answer stands while the
// new one is asked.
const answers = new Map();
let published;

function publish(just) {
  const value = JSON.stringify(just);
  if (value === published) return;
  published = value;
  setShared("nr.just", just);
}

// { root, on }, null when there is no justfile, undefined while first asked.
export function justSpace(cx) {
  const { cwd, on } = location();
  // `herdr-app check` would leave the exec stranded
  if (!cwd || checking()) return null;
  const key = JSON.stringify([cwd, on]);
  const known = answers.get(key);
  // 0 = off: asked once per folder, never again
  const again = readSetting(shared(KEY), "nr-just", JUSTFILE_CHECK) * 1000;
  if (!known || (!known.asking && again > 0 && Date.now() - known.at > again)) {
    answers.set(key, { just: known?.just, at: known?.at ?? 0, asking: true });
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", FIND_JUSTFILE], { cwd, on });
        const just = r.code === 0 ? { root: r.stdout.trim(), on } : null;
        const changed = JSON.stringify(just) !== JSON.stringify(known?.just);
        answers.set(key, { just, at: Date.now(), asking: false });
        if (changed) cx.notify();
      } catch {
        // Machine offline or folder gone: forget it so a later render asks again.
        answers.delete(key);
      }
    });
  }
  const just = answers.get(key)?.just;
  if (just) publish(just);
  return just;
}
