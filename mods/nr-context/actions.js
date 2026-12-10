export const SET_OVERRIDE = [
  'cwd=$1; name=$2; value=$3',
  'f="$cwd/.claude/settings.local.json"',
  'mkdir -p "$cwd/.claude" || exit 1',
  '[ -s "$f" ] || printf "{}" > "$f"',
  'tmp="$f.nr-context"',
  'trap \'rm -f "$tmp"\' EXIT',
  'if [ "$value" = off ]; then',
  '  jq --arg n "$name" \'.skillOverrides[$n] = "off"\' "$f" > "$tmp" || exit 1',
  'else',
  '  jq --arg n "$name" \'if .skillOverrides then del(.skillOverrides[$n]) | if .skillOverrides == {} then del(.skillOverrides) else . end else . end\' "$f" > "$tmp" || exit 1',
  'fi',
  'mv "$tmp" "$f"',
].join("\n");

export function pluginArgs(action, id, scope = "user") {
  return ["plugin", action, id, "--scope", scope];
}

export function reloadSteps(pending, terminal) {
  if (!pending.plugins && !pending.skills) return [];
  return [
    ["keys", terminal, "ctrl+u"],
    ...(pending.plugins ? [["send", terminal, "/reload-plugins"]] : []),
    ...(pending.skills ? [["send", terminal, "/reload-skills"]] : []),
  ];
}
