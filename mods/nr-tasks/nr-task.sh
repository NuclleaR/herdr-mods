#!/bin/sh

[ -n "$HC_TERMINAL_ID" ] || exit 0
command -v jq >/dev/null 2>&1 || exit 0
hc=$(command -v hc 2>/dev/null)
[ -n "$hc" ] || hc="$HOME/.local/bin/hc"
[ -x "$hc" ] || exit 0

input=$(cat)
field() { printf '%s' "$input" | jq -r "$1 // empty" 2>/dev/null; }
event=$(field .hook_event_name)
session=$(field .session_id)
transcript=$(field .transcript_path)

TASKS='/doc/[^/]+/TODO[^/]*\.md$|/specs/[^/]+/tasks\.md$|/docs/superpowers/plans/[^/]+\.md$'
is_todo() { printf '%s\n' "$1" | grep -Eq "$TASKS"; }

last_todo() {
  [ -f "$transcript" ] || return 0
  set -- "$transcript"
  for f in "${transcript%.jsonl}"/subagents/*.jsonl; do [ -f "$f" ] && set -- "$@" "$f"; done
  tab=$(printf '\t')
  grep -h -E '"name":"(Write|Edit|MultiEdit)"' "$@" 2>/dev/null \
    | jq -R -r 'fromjson? | (.timestamp // "") as $t | .message.content[]? | select(.type == "tool_use" and (.name == "Write" or .name == "Edit" or .name == "MultiEdit")) | .input.file_path // empty | "\($t)\t\(.)"' 2>/dev/null \
    | grep -E "$TASKS" | sort -s -t "$tab" -k1,1 | tail -n 1 | cut -f2-
}

case "$event" in
  PostToolUse)
    todo=$(field .tool_input.file_path)
    is_todo "$todo" || exit 0
    "$hc" label "$HC_TERMINAL_ID" "nr.todo=$todo" "nr.task=${todo%/*}" "nr.session=$session" "nr.transcript=$transcript" >/dev/null 2>&1
    ;;
  SessionStart)
    todo=$(last_todo)
    task=""
    [ -n "$todo" ] && task=${todo%/*}
    "$hc" label "$HC_TERMINAL_ID" "nr.todo=$todo" "nr.task=$task" "nr.session=$session" "nr.transcript=$transcript" >/dev/null 2>&1
    ;;
esac
exit 0
