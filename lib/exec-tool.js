import { exec } from "herdr";

const OUTER = `case "\${SHELL##*/}" in bash|zsh|ksh|dash|sh) s=$SHELL ;; *) s=sh ;; esac
script=$1; shift
exec "$s" -lc "$script" "$0" "$@"`;

const INNER = `command -v "$0" >/dev/null 2>&1 && exec "$0" "$@"
[ -x "$HOME/.local/bin/$0" ] && exec "$HOME/.local/bin/$0" "$@"
m=$(command -v mise 2>/dev/null)
for c in "$HOME/.local/bin/mise" "$HOME/.local/share/mise/bin/mise" /usr/local/bin/mise /opt/homebrew/bin/mise; do
  [ -n "$m" ] && break
  [ -x "$c" ] && m=$c
done
[ -n "$m" ] && "$m" which "$0" >/dev/null 2>&1 && exec "$m" exec -- "$0" "$@"
exit 127`;

export function toolArgv(tool, args) {
  return ["sh", "-c", OUTER, tool, INNER, ...args];
}

export function loginArgv(name, script, args) {
  return ["sh", "-c", OUTER, name, script, ...args];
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
