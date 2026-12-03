// Ctrl+click on a file path in a terminal shows it in a new tab: bat (batcat on
// Debian), else cat. Only text files: a local binary file is passed on to
// Herdr's usual opener, a remote one is refused inside the new tab.
import { exec, notify, run } from "herdr";

// A plain text file, or an empty one. Directories and binaries are not for a preview.
const IS_TEXT = '[ -f "$1" ] && { [ ! -s "$1" ] || grep -Iq . "$1"; }';

// bat often lives in ~/.cargo/bin or ~/.local/bin, which only the shell's
// startup files put on PATH: the preview runs in the user's login shell (fish
// and the like fall back to sh), on the space's machine.
const OUTER = `case "\${SHELL##*/}" in bash|zsh|ksh|dash|sh) s=$SHELL ;; *) s=sh ;; esac
script=$1; shift
exec "$s" -lc "$script" "$0" "$@"`;

// $1 the file, $2 the clicked line (empty: none), which bat highlights.
const PREVIEW = `f=$1 l=$2
if [ ! -f "$f" ]; then echo "$f is not a file here"; exit 1; fi
if [ -s "$f" ] && ! grep -Iq . "$f"; then echo "$f is not a text file"; exit 1; fi
for b in bat batcat; do
  command -v "$b" >/dev/null 2>&1 && exec "$b" \${l:+--highlight-line "$l"} -- "$f"
done
exec cat -- "$f"`;

const isPositive = (n) => Number.isInteger(n) && n > 0;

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
    await run("terminal.open", {
      argv: ["sh", "-c", OUTER, "preview", PREVIEW, file, isPositive(link.line) ? String(link.line) : ""],
      folder: source.cwd ?? undefined,
      place: "tab",
      name: file.split("/").pop(),
    });
    return "handled";
  } catch (error) {
    notify({ title: "Could not show the file", body: `${error}`, level: "error" });
    return "pass";
  }
}
