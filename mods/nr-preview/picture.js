export const SIGN = `case "$1" in "~/"*) set -- "$HOME/\${1#"~/"}" ;; esac
[ -f "$1" ] && cksum < "$1"`;

const READ = `case "$1" in "~/"*) set -- "$HOME/\${1#"~/"}" "$2" "$3" ;; esac
if [ -n "$2" ]; then cd "$3" && git show "$2:$1"; else cat < "$1"; fi`;

const FETCH = `read=$1 on=$2 dest=$3
shift 3
mkdir -p "\${dest%/*}" || exit 1
PATH="$PATH:$HOME/.local/bin"
if [ -n "$on" ]; then hc exec --timeout 600 --on "$on" -- sh -c "$read" sh "$@"
else sh -c "$read" sh "$@"; fi > "$dest.part" && mv "$dest.part" "$dest" && exit 0
rm -f "$dest.part"
exit 1`;

export const SWEEP = `[ -d "$1" ] && find "$1" -type f -mmin +15 -exec rm -f {} \\;
exit 0`;

export function fetchArgs({ path, on, ref, cwd, dest }) {
  return ["-c", FETCH, "sh", READ, on ?? "", dest, path, ref ?? "", cwd ?? ""];
}
