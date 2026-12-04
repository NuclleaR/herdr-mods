// Reads only what a transcript gained since the last read, on the agent's machine:
// a transcript runs to tens of MB, too much to read every few seconds.
//
// READ: sh -c READ sh <transcript> <bytes already read>. First line: the new byte
// count, just after the last complete line (a line still being written is left for
// the next read); "reset" when the file got shorter (read again from 0);
// "missing" when there is no file. Then one JSON record per user record:
// {t, meta, summary, c}, c being the text, or the texts of the text parts
// ([] for a tool result); and per assistant record with text: {t, a: true, c:
// [texts]}. Sub-agent records (isSidechain) are left out. BSD tools only, for macOS.
export const READ = [
  'f=$1; from=$2',
  '[ -f "$f" ] || { echo missing; exit 0; }',
  'size=$(wc -c < "$f" | tr -d " ")',
  '[ "$size" -lt "$from" ] && { echo reset; exit 0; }',
  'n=$((size - from))',
  'tmp=$(mktemp "${TMPDIR:-/tmp}/nr-timeline.XXXXXX") || exit 1',
  'trap \'rm -f "$tmp"\' EXIT',
  'tail -c +$((from + 1)) "$f" | head -c "$n" > "$tmp"',
  'done=$n',
  'if [ "$n" -gt 0 ] && [ "$(tail -c 1 "$tmp" | od -An -tx1 | tr -d " \\n")" != "0a" ]; then',
  '  done=$((n - $(tail -n 1 "$tmp" | wc -c | tr -d " ")))',
  'fi',
  'echo $((from + done))',
  'head -c "$done" "$tmp" | jq -R -c \'fromjson? | select(.isSidechain != true)'
    + ' | if .type == "user" then {t: .timestamp, meta: (.isMeta // false), summary: (.isCompactSummary // false), c: (.message.content | if type == "string" then . else [.[]? | select(.type == "text") | .text] end)}'
    + ' elif .type == "assistant" then ([.message.content[]? | select(.type == "text") | .text] as $x | if ($x | length) > 0 then {t: .timestamp, a: true, c: $x} else empty end)'
    + ' else empty end\'',
].join("\n");

// FIND: sh -c FIND sh <terminal id on its machine>. Prints the transcript of the
// Claude Code session running in that terminal, or nothing. Herdr's hc names the
// terminal's foreground process; Claude Code keeps sessions/<pid>.json with the
// session id, and the transcript is projects/<folder>/<session id>.jsonl.
export const FIND = [
  'hc=$(command -v hc 2>/dev/null); [ -n "$hc" ] || hc="$HOME/.local/bin/hc"',
  'pid=$("$hc" get "$1" 2>/dev/null | jq -r ".foreground.pid // empty" 2>/dev/null)',
  '[ -n "$pid" ] || exit 0',
  'dir=${CLAUDE_CONFIG_DIR:-$HOME/.claude}',
  'id=$(jq -r ".sessionId // empty" "$dir/sessions/$pid.json" 2>/dev/null)',
  '[ -n "$id" ] || exit 0',
  'for f in "$dir"/projects/*/"$id".jsonl; do [ -f "$f" ] && { echo "$f"; exit 0; }; done',
  'exit 0',
].join("\n");

export function parseRead(stdout) {
  const [first = "", ...rest] = stdout.split("\n");
  const head = first.trim();
  const records = [];
  for (const line of rest) {
    if (!line.trim()) continue;
    try { records.push(JSON.parse(line)); } catch { /* a broken line is skipped */ }
  }
  const size = /^\d+$/.test(head) ? Number(head) : null;
  return { size, reset: head === "reset", missing: head === "missing", records };
}
