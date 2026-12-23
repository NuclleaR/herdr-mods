export const FIND_FEATURE = `d=$1
while [ -n "$d" ]; do
  if [ -d "$d/.specify" ]; then
    [ -f "$d/.specify/feature.json" ] || exit 0
    printf '%s\\n' "$d"
    cat "$d/.specify/feature.json"
    exit 0
  fi
  d=\${d%/*}
done`;

export function featureTask(stdout) {
  const at = stdout.indexOf("\n");
  if (at < 1) return null;
  const root = stdout.slice(0, at);
  let dir;
  try { dir = JSON.parse(stdout.slice(at + 1))?.feature_directory; } catch { return null; }
  if (typeof dir !== "string") return null;
  dir = dir.trim().replace(/^\.\//, "").replace(/\/+$/, "");
  return dir ? { folder: dir.startsWith("/") ? dir : `${root}/${dir}`, root, by: "speckit" } : null;
}

export function featureStart(todo, cwd) {
  if (!todo) return cwd || null;
  return /\/specs\/[^/]+\/tasks\.md$/.test(todo) ? todo.slice(0, todo.lastIndexOf("/")) : null;
}
