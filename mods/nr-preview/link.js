import { exec, notify, run } from "herdr";
import { candidates, isPicture, remotePath } from "./text.js";

const IS_TEXT = '[ -f "$1" ] && { [ ! -s "$1" ] || grep -Iq . "$1"; }';

const IS_FILE = '[ -f "$1" ]';

const isPositive = (n) => Number.isInteger(n) && n > 0;

export async function handleLink(click) {
  const { link, source } = click;
  if (link.kind !== "file") return "pass";

  let file = link.path;
  if (file) {
    let found = null;
    for (const path of candidates(file)) {
      const check = await exec("sh", ["-c", isPicture(path) ? IS_FILE : IS_TEXT, "sh", path]);
      if (check.code === 0) { found = path; break; }
    }
    if (!found) return "pass";
    file = found;
  } else if (source.machine) {
    file = remotePath(link);
  }
  if (!file) return "pass";

  try {
    run("tab.new", {
      name: file.split("/").pop(),
      mod: "nr-preview",
      props: {
        file,
        on: link.path ? null : source.machine,
        cwd: source.cwd,
        line: isPositive(link.line) ? link.line : null,
        terminal: source.terminal,
      },
    });
    return "handled";
  } catch (error) {
    notify({ title: "Could not show the file", body: `${error}`, level: "error" });
    return "pass";
  }
}
