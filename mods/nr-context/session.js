export const FIND = [
  'hc=$(command -v hc 2>/dev/null); [ -n "$hc" ] || hc="$HOME/.local/bin/hc"',
  'pid=$("$hc" get "$1" 2>/dev/null | jq -r ".foreground.pid // empty" 2>/dev/null)',
  '[ -n "$pid" ] || exit 0',
  'dir=${CLAUDE_CONFIG_DIR:-$HOME/.claude}',
  'id=$(jq -r ".sessionId // empty" "$dir/sessions/$pid.json" 2>/dev/null)',
  '[ -n "$id" ] || exit 0',
  'cwd=$(jq -r ".cwd // empty" "$dir/sessions/$pid.json" 2>/dev/null)',
  'for f in "$dir"/projects/*/"$id".jsonl; do [ -f "$f" ] && { echo "$f"; echo "$cwd"; exit 0; }; done',
  'exit 0',
].join("\n");

export const USAGE = [
  'f=$1',
  '[ -f "$f" ] || { echo missing; exit 0; }',
  'tail -c 2097152 "$f" | jq -R -c \'fromjson? | select(.type == "assistant" and .isSidechain != true and .message.usage != null)'
    + ' | .message.usage as $u | {model: (.message.model // ""), used: (($u.input_tokens // 0) + ($u.cache_read_input_tokens // 0) + ($u.cache_creation_input_tokens // 0))}\' | tail -n 1',
].join("\n");

export function parseFind(stdout) {
  const [path = "", cwd = ""] = stdout.split("\n").map((l) => l.trim());
  return path ? { path, cwd } : null;
}

export function parseUsage(stdout) {
  const line = stdout.trim();
  if (line === "missing") return { missing: true };
  if (!line) return null;
  try {
    const u = JSON.parse(line);
    return typeof u.used === "number" ? { model: u.model ?? "", used: u.used } : null;
  } catch {
    return null;
  }
}
