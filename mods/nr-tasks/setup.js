// Puts the nr-task.sh hook on a machine: run there as `sh -c SETUP sh <hook text>`
// (exec with {on}). Needs jq and hc. Keeps everything already in
// ~/.claude/settings.json and adds each hook only once; a settings.json jq
// can't read is left alone. Exit 3: a tool is missing (printed as
// "missing <tool>"); exit 4: settings.json is not JSON.
export const SETUP = [
  'command -v jq >/dev/null 2>&1 || { echo "missing jq"; exit 3; }',
  'command -v hc >/dev/null 2>&1 || [ -x "$HOME/.local/bin/hc" ] || { echo "missing hc"; exit 3; }',
  's="$HOME/.claude/settings.json"',
  'mkdir -p "$HOME/.claude/hooks" || exit 1',
  '[ -f "$s" ] || echo "{}" > "$s"',
  'jq -e . "$s" >/dev/null 2>&1 || { echo "$s is not JSON"; exit 4; }',
  'printf "%s" "$1" > "$HOME/.claude/hooks/nr-task.sh" && chmod 755 "$HOME/.claude/hooks/nr-task.sh" || exit 1',
  // The file a symlinked settings.json (dotfiles) points at is the one replaced, so
  // the link stays; the new copy starts as a copy of it, so it keeps its mode.
  't=$(readlink -f "$s" 2>/dev/null) && [ -n "$t" ] || t="$s"',
  'cp -p "$t" "$t.nr-new" || exit 1',
  `jq --arg c 'sh "$HOME/.claude/hooks/nr-task.sh"' '`,
  '  def ours: any(.[]?; any(.hooks[]?; (.command // "") | contains("nr-task.sh")));',
  '  def add($e; $entry): .hooks[$e] = ((.hooks[$e] // []) | if ours then . else . + [$entry] end);',
  '  add("SessionStart"; {hooks: [{type: "command", command: $c}]})',
  '  | add("PostToolUse"; {matcher: "Write|Edit|MultiEdit", hooks: [{type: "command", command: $c}]})',
  `' "$t" > "$t.nr-new" && mv "$t.nr-new" "$t"`,
].join("\n");

// Run as `sh -c CHECK sh <hook text>`: prints yes when the hook is set up on this
// machine, else no. Where it is set up and its copy differs from <hook text>,
// the copy is replaced (settings.json untouched), so a changed hook reaches every
// machine without a click.
export const CHECK = [
  'h="$HOME/.claude/hooks/nr-task.sh"',
  'if [ -f "$h" ] && grep -q nr-task.sh "$HOME/.claude/settings.json" 2>/dev/null; then',
  '  if [ -n "$1" ] && ! printf "%s" "$1" | cmp -s - "$h"; then',
  '    printf "%s" "$1" > "$h.nr-new" && chmod 755 "$h.nr-new" && mv "$h.nr-new" "$h"',
  '  fi',
  '  echo yes',
  'else echo no; fi',
].join("\n");
