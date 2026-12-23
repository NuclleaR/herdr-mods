import { checking, exec, setShared, shared } from "herdr";
import { askAgain } from "./ask-again.js";
import { location } from "./repo-space.js";
import { KEY, readSetting } from "./settings.js";

const JUSTFILE_CHECK = { key: "justfile_check", kind: "number", default: 60, min: 0, max: 600 };

const FIND_JUSTFILE = `dir=$PWD
while :; do
  for name in justfile Justfile .justfile; do
    [ -f "$dir/$name" ] && { echo "$dir"; exit 0; }
  done
  [ -z "$dir" ] || [ "$dir" = / ] && exit 1
  dir=\${dir%/*}
done`;

const missingAgain = askAgain("just", /\/\.?justfile$/i);
const answers = new Map();
let published;

function publish(just) {
  const value = JSON.stringify(just);
  if (value === published) return;
  published = value;
  setShared("nr.just", just);
}

export function justSpace(cx) {
  const { cwd, on } = location();
  if (!cwd || checking()) return null;
  const key = JSON.stringify([cwd, on]);
  const known = answers.get(key);
  const again = readSetting(shared(KEY), "nr-just", JUSTFILE_CHECK) * 1000;
  const retry = missingAgain(cx, key, { cwd, on }, known?.asking === false && !known.just);
  if (!known || (!known.asking && (retry || (again > 0 && Date.now() - known.at > again)))) {
    answers.set(key, { just: known?.just, at: known?.at ?? 0, asking: true });
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", FIND_JUSTFILE], { cwd, on });
        const just = r.code === 0 ? { root: r.stdout.trim(), on } : null;
        const changed = JSON.stringify(just) !== JSON.stringify(known?.just);
        answers.set(key, { just, at: Date.now(), asking: false });
        if (changed) cx.notify();
      } catch {
        answers.delete(key);
      }
    });
  }
  const just = answers.get(key)?.just;
  if (just) publish(just);
  return just;
}
