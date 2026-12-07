export const ZONE = `z="\${TZ#:}"; [ -n "$z" ] || z="$(readlink /etc/localtime)"; echo "\${z##*zoneinfo/}"`;

export const CHECK =`[ -e "$HOME/.local/bin/herdr-weekly" ] && echo yes || echo no`;

export const INSTALL = `dir="$HOME/.local/bin"
f="$dir/herdr-weekly"
mkdir -p "$dir" || exit 1
if [ -e "$f" ]; then
  [ "$2" = reinstall ] || { echo exists; exit 0; }
  b="$f.bak-$3"
  cp -p "$f" "$b" || exit 1
  echo "backup $b"
fi
t="$f.tmp.$$"
if printf '%s' "$1" > "$t" && chmod +x "$t" && mv "$t" "$f"; then echo installed; else rm -f "$t"; exit 1; fi`;

export const RUN = `f="$HOME/.local/bin/herdr-weekly"
[ -e "$f" ] || exit 3
PATH="$HOME/.local/bin:$HOME/.local/share/mise/shims:$HOME/.cargo/bin:/usr/local/bin:/opt/homebrew/bin:$PATH"
m=$(command -v mise 2>/dev/null)
for t in glab claude; do
  p=$(command -v "$t" 2>/dev/null)
  [ -z "$p" ] && [ -n "$m" ] && p=$("$m" which "$t" 2>/dev/null)
  [ -n "$p" ] && PATH="\${p%/*}:$PATH"
done
export PATH
exec "$f" "$@"`;
