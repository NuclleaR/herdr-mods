import { home, watchFolder } from "herdr";
import { panelOn } from "./panels.js";

export function askAgain(panel, file) {
  let key, on = false, hit = false, watch = null;

  const stop = () => {
    const pending = watch?.pending;
    watch = null;
    pending?.cancel();
  };

  const start = (cwd, cx) => {
    const mine = { pending: null };
    watch = mine;
    cx.spawn(async (cx) => {
      try {
        while (watch === mine) {
          mine.pending = watchFolder(cwd);
          const paths = await mine.pending;
          if (watch !== mine) return;
          if (!paths.length) {
            watch = null;
            return;
          }
          if (paths.some((path) => path === cwd || file.test(path))) {
            hit = true;
            cx.notify();
          }
        }
      } catch {
        mine.pending = null;
      }
    });
  };

  return (cx, now, { cwd, on: machine }, missing) => {
    const shown = panelOn(panel);
    const again = missing && shown && (now !== key || !on || hit);
    if (now !== key || !missing || !shown) stop();
    if (missing) hit = false;
    key = now;
    on = shown;
    if (missing && shown && !machine && cwd !== home() && !watch) start(cwd, cx);
    return again;
  };
}
