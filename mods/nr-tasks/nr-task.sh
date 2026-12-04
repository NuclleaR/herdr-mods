#!/bin/sh
# Claude Code hook of the nr-tasks panel (herdr-mods), for SessionStart and
# PostToolUse (Write|Edit|MultiEdit). It writes the session's task on its Herdr
# terminal as core labels, which every Herdr client reads:
#   nr.todo        the task list the session last wrote (doc/<task>/TODO*.md,
#                  specs/<feature>/tasks.md or docs/superpowers/plans/<name>.md)
#   nr.task        its folder
#   nr.session     the Claude Code session id
#   nr.transcript  the session's transcript
# It never blocks the agent: whatever fails, it exits 0 and prints nothing.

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

# A task list: doc/<task>/TODO*.md, SpecKit's specs/<feature>/tasks.md, or a
# superpowers plan docs/superpowers/plans/<name>.md
TASKS='/doc/[^/]+/TODO[^/]*\.md$|/specs/[^/]+/tasks\.md$|/docs/superpowers/plans/[^/]+\.md$'
is_todo() { printf '%s\n' "$1" | grep -Eq "$TASKS"; }

# The newest TODO the session or its subagents wrote or edited, by the entries'
# timestamps (file order breaks ties); reads don't count.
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
