// Opens a file in the user's text editor. $VISUAL or $EDITOR runs in a split
// below the focused pane or, with place: "tab", in a new tab. With neither set,
// a local file goes to the system's default app for text (`open -t` on macOS,
// `xdg-open` on Linux), and a file on a remote machine to the first of micro,
// nano, vim, vi there. Shared by nr-quick-open, nr-files-edit, nr-changes,
// nr-links and nr-preview: Herdr refuses an import from outside
// a mod's folder, so each gets its own copy (the release archive, or `hm dev`).
import { exec, run, spaces, window } from "herdr";

// $VISUAL or $EDITOR, from Herdr's environment or else from the user's login
// shell (an app started from the Dock has neither); prints nothing when unset.
const FIND = [
  'ed=${VISUAL:-$EDITOR}',
  'if [ -z "$ed" ] && [ -n "$SHELL" ]; then',
  `  ed=$("$SHELL" -lic 'printf "\\n%s" "\${VISUAL:-$EDITOR}"' </dev/null 2>/dev/null | tail -n 1)`,
  'fi',
  'printf %s "$ed"',
].join("\n");

// Runs in the new split, on the space's machine, as `sh -c OPEN sh line column file`
// (line and column empty when unknown). The editor is the one FIND gives, else
// the first of micro, nano, vim, vi that is there.
const OPEN = [
  'line=$1 col=$2 f=$3',
  'ed=$(' + FIND + ')',
  'if [ -z "$ed" ]; then',
  '  for e in micro nano vim vi; do command -v "$e" >/dev/null && { ed=$e; break; }; done',
  'fi',
  '[ -n "$ed" ] || { echo "No text editor here: set \\$EDITOR"; read -r _; exit 1; }',
  'if [ -s "$f" ] && ! grep -Iq . "$f"; then echo "$f is not a text file"; read -r _; exit 1; fi',
  'set -f; set -- $ed; set +f',
  'command -v "$1" >/dev/null || { echo "Editor $1 (\\$EDITOR) is not installed here"; read -r _; exit 1; }',
  'if [ -z "$line" ]; then exec "$@" "$f"; fi',
  'case "${1##*/}" in',
  '  micro) exec "$@" "+$line:$col" "$f" ;;',
  '  nano) exec "$@" "+$line,$col" "$f" ;;',
  '  vi|vim|nvim|view|emacs|emacsclient|kak|mg|joe|jed|ne) exec "$@" "+$line" "$f" ;;',
  '  hx|helix|subl|zed) exec "$@" "$f:$line:$col" ;;',
  '  code|code-insiders|codium|cursor|windsurf) exec "$@" -g "$f:$line:$col" ;;',
  '  *) exec "$@" "$f" ;;',
  'esac',
].join("\n");

const isPositive = (n) => Number.isInteger(n) && n > 0;

async function userEditor() {
  try {
    const r = await exec("sh", ["-c", FIND]);
    return r.code === 0 ? r.stdout.trim() : "";
  } catch {
    return "";
  }
}

async function openWithSystem(file) {
  const [opener, ...args] = window()?.platform === "macos" ? ["open", "-t"] : ["xdg-open"];
  const r = await exec(opener, [...args, file]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || `${opener} exited with ${r.code}`);
}

// `machine` is where the file is: the active space's machine unless given
// (null for this computer).
export async function openInEditor({ file, folder, line, column, place = "down", machine }) {
  const on = machine !== undefined ? machine : spaces().find((s) => s.active)?.machine;
  if (!on && !(await userEditor())) {
    return openWithSystem(file.startsWith("/") || !folder ? file : `${folder}/${file}`);
  }
  // Herdr's link.line/column are 1-based and present only when valid; anything
  // else (0, negative, fractional) opens the file at its top rather than guessing.
  const at = isPositive(line) ? [`${line}`, `${isPositive(column) ? column : 1}`] : ["", ""];
  return run("terminal.open", {
    argv: ["sh", "-c", OPEN, "sh", ...at, file],
    folder: folder ?? undefined,
    place,
    name: file.split("/").pop(),
  });
}
