// Opens a file in micro, in a split below the focused pane or, with
// place: "tab", in a new tab. Shared by nr-micro,
// nr-quick-open and nr-files-edit: Herdr refuses an import from outside a mod's
// folder, so each gets its own copy (the release archive, or `herdr-mods dev`).
import { run } from "herdr";

// Runs in the new split, on the space's machine: micro may be missing there,
// and a remote file could not be checked before the split was opened.
const OPEN = [
  'command -v micro >/dev/null || { echo "micro is not installed on this machine"; read -r _; exit 1; }',
  // The file is the last argument: a +line:column one may come before it
  'for f; do :; done',
  'if [ -s "$f" ] && ! grep -Iq . "$f"; then echo "$f is not a text file"; read -r _; exit 1; fi',
  'exec micro "$@"',
].join("\n");

const isPositive = (n) => Number.isInteger(n) && n > 0;

// Herdr's link.line/column are 1-based and present only when valid; anything
// else (0, negative, fractional) opens the file at its top rather than guessing.
export function openInMicro({ file, folder, line, column, place = "down" }) {
  const at = isPositive(line) ? `+${line}:${isPositive(column) ? column : 1}` : null;
  const args = at ? [at, file] : [file];
  return run("terminal.open", {
    argv: ["sh", "-c", OPEN, "micro", ...args],
    folder: folder ?? undefined,
    place,
    name: `micro ${file.split("/").pop()}`,
  });
}
