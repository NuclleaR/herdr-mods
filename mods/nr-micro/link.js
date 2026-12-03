// Ctrl+click on a file path in a terminal opens it in the text editor ($EDITOR), in a split below
// the clicked terminal. Only text files: a local binary file is passed
// on to Herdr's usual opener, a remote one is refused inside the new split.
import { exec, notify } from "herdr";
import { openInEditor } from "./editor.js";

// A plain text file, or an empty one. Directories and binaries are not for a text editor.
const IS_TEXT = '[ -f "$1" ] && { [ ! -s "$1" ] || grep -Iq . "$1"; }';

// Herdr gives no resolved path for a remote terminal, only the text that was
// clicked, which may still carry the :line:column suffix it parsed.
function remotePath(link) {
  if (link.raw.startsWith("file:")) return null;
  if (link.line === undefined) return link.raw;
  return link.raw.replace(/(:\d+(-\d+)?(:\d+)?|#L\d+(-L?\d+)?)$/, "");
}

export async function handleLink(click) {
  const { link, source } = click;
  if (link.kind !== "file") return "pass";

  let file = link.path;
  if (file) {
    const check = await exec("sh", ["-c", IS_TEXT, "sh", file]);
    if (check.code !== 0) return "pass";
  } else if (source.machine) {
    file = remotePath(link);
  }
  if (!file) return "pass";

  try {
    await openInEditor({ file, folder: source.cwd, line: link.line, column: link.column, machine: source.machine ?? null });
    return "handled";
  } catch (error) {
    notify({ title: "Could not open the editor", body: `${error}`, level: "error" });
    return "pass";
  }
}
