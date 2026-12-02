// Runs a program on the space's machine (`options.on`) the way a terminal would
// find it. Herdr's exec sees only the plain PATH, so a tool from ~/.cargo/bin,
// ~/.local/bin or mise (all set up by the shell's startup files) fails there. Then
// it is asked for again through the user's login shell, and through mise. Shared by
// every mod that runs a tool: Herdr refuses an import from outside a mod's folder,
// so each gets its own copy (the release archive, or `hm dev`).
import { exec } from "herdr";

// Only shells that take `"$0" "$@"`: fish and the like fall back to sh.
const OUTER = `case "\${SHELL##*/}" in bash|zsh|ksh|dash|sh) s=$SHELL ;; *) s=sh ;; esac
script=$1; shift
exec "$s" -lc "$script" "$0" "$@"`;

// mise activates in interactive shells only, so its tools are asked of mise itself.
// `mise activate` often is the only thing that puts mise on PATH (from .bashrc or
// .zshrc, which a login shell skips), so its usual install places are tried too.
const INNER = `command -v "$0" >/dev/null 2>&1 && exec "$0" "$@"
m=$(command -v mise 2>/dev/null)
for c in "$HOME/.local/bin/mise" "$HOME/.local/share/mise/bin/mise" /usr/local/bin/mise /opt/homebrew/bin/mise; do
  [ -n "$m" ] && break
  [ -x "$c" ] && m=$c
done
[ -n "$m" ] && "$m" which "$0" >/dev/null 2>&1 && exec "$m" exec -- "$0" "$@"
exit 127`;

/**
 * An argv for `terminal.open` that runs `tool` with the same lookup: a terminal's
 * argv runs directly, without the shell that would set up mise or ~/.cargo/bin.
 */
export function toolArgv(tool, args) {
  return ["sh", "-c", OUTER, tool, INNER, ...args];
}

export async function execTool(tool, args, options = {}) {
  try {
    return await exec(tool, args, options);
  } catch {
    const r = await exec("sh", ["-c", OUTER, tool, INNER, ...args], options);
    if (r.code === 127 && !r.stdout) throw new Error(`${tool} is not installed on ${options.on ?? "this machine"}`);
    return r;
  }
}
