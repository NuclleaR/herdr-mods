// Ctrl+click on a file path in a terminal shows it in the viewer (main.js) in a
// new tab: read-only, with selection, search, Markdown as a document, and →
// Agent back to the clicked terminal. A local file that is not text is passed
// on to Herdr's usual opener; a remote one is read and checked by the viewer.
import { exec, notify, run } from "herdr";
import { candidates, remotePath } from "./text.js";

// A plain text file, or an empty one. Directories and binaries are not for a viewer.
const IS_TEXT = '[ -f "$1" ] && { [ ! -s "$1" ] || grep -Iq . "$1"; }';

const isPositive = (n) => Number.isInteger(n) && n > 0;

export async function handleLink(click) {
  const { link, source } = click;
  if (link.kind !== "file") return "pass";

  let file = link.path;
  if (file) {
    let found = null;
    for (const path of candidates(file)) {
      const check = await exec("sh", ["-c", IS_TEXT, "sh", path]);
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
