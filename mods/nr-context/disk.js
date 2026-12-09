export const DISK = [
  'cwd=$1; dir=${CLAUDE_CONFIG_DIR:-$HOME/.claude}; T=$(printf "\\t")',
  'export LC_ALL=C',
  'mem() { [ -f "$1" ] && printf "memory\\t%s\\t%s\\n" "$(wc -c < "$1" | tr -d " ")" "$1"; return 0; }',
  'rules() { [ -d "$1" ] && find "$1" -type f -name "*.md" 2>/dev/null | sort | while IFS= read -r f; do mem "$f"; done; return 0; }',
  'mem "$dir/CLAUDE.md"',
  'rules "$dir/rules"',
  'if [ -n "$cwd" ]; then',
  '  d=$cwd',
  '  while :; do',
  '    mem "$d/CLAUDE.md"; mem "$d/CLAUDE.local.md"',
  '    [ "$d" = "/" ] || [ -z "$d" ] && break',
  '    d=$(dirname "$d")',
  '  done',
  '  mem "$cwd/.claude/CLAUDE.md"',
  '  rules "$cwd/.claude/rules"',
  '  slug=$(printf "%s" "$cwd" | tr -c "A-Za-z0-9-" "-")',
  '  m="$dir/projects/$slug/memory/MEMORY.md"',
  '  [ -f "$m" ] && printf "memory\\t%s\\t%s\\n" "$(head -n 200 "$m" | wc -c | tr -d " ")" "$m"',
  'fi',
  'skills() {',
  '  for f in "$2"/*/SKILL.md; do',
  '    [ -f "$f" ] || continue',
  '    fm=$(awk \'NR == 1 && $0 == "---" { on = 1; next } on && $0 == "---" { exit } on { print }\' "$f")',
  '    name=$(printf "%s\\n" "$fm" | sed -n "s/^name:[[:space:]]*//p" | head -n 1 | tr -d "\\"\'")',
  '    [ -n "$name" ] || name=$(basename "$(dirname "$f")")',
  '    bytes=0; [ -n "$fm" ] && bytes=$(printf "%s\\n" "$fm" | wc -c | tr -d " ")',
  '    printf "skill\\t%s\\t%s\\t%s\\t%s\\n" "$1" "$name" "$bytes" "$f"',
  '  done',
  '}',
  'skills user "$dir/skills"',
  '[ -n "$cwd" ] && skills project "$cwd/.claude/skills"',
  '[ -n "$cwd" ] && [ -f "$cwd/.claude/settings.local.json" ] && jq -r \'(.skillOverrides // {}) | to_entries[] | "override\\t\\(.key)\\t\\(.value)"\' "$cwd/.claude/settings.local.json" 2>/dev/null',
  'for f in "$dir/settings.json" ${cwd:+"$cwd/.claude/settings.json" "$cwd/.claude/settings.local.json"}; do',
  '  [ -f "$f" ] && jq -r \'.autoCompactWindow // empty | "compact\\t\\(.)"\' "$f" 2>/dev/null',
  'done',
  'off=""',
  '[ -f "$HOME/.claude.json" ] && off=$(jq -c --arg p "$cwd" \'.projects[$p].disabledMcpServers // []\' "$HOME/.claude.json" 2>/dev/null)',
  '[ -n "$off" ] || off="[]"',
  'mcp() { jq -r --arg s "$1" --argjson off "$off" "$2"\' // {} | keys[] | "mcp\\t\\($s)\\t\\(.)\\t\\(if (. as $n | $off | index($n)) then "off" else "on" end)"\' "$3" 2>/dev/null; return 0; }',
  '[ -f "$HOME/.claude.json" ] && mcp user ".mcpServers" "$HOME/.claude.json"',
  '[ -n "$cwd" ] && [ -f "$HOME/.claude.json" ] && mcp local ".projects[\\"$cwd\\"].mcpServers" "$HOME/.claude.json"',
  '[ -n "$cwd" ] && [ -f "$cwd/.mcp.json" ] && mcp project ".mcpServers" "$cwd/.mcp.json"',
  'exit 0',
].join("\n");

export function tokensOf(bytes) {
  return Math.ceil(bytes / 4);
}

export function parseDisk(stdout) {
  const out = { memory: [], skills: [], overrides: {}, mcp: [], autoCompact: null };
  for (const line of stdout.split("\n")) {
    const [kind, ...f] = line.split("\t");
    if (kind === "memory" && f.length === 2) out.memory.push({ path: f[1], bytes: Number(f[0]) || 0 });
    else if (kind === "skill" && f.length === 4) out.skills.push({ scope: f[0], name: f[1], bytes: Number(f[2]) || 0, path: f[3] });
    else if (kind === "override" && f.length === 2) out.overrides[f[0]] = f[1];
    else if (kind === "compact" && f.length === 1) out.autoCompact = f[0];
    else if (kind === "mcp" && f.length === 3) out.mcp.push({ scope: f[0], name: f[1], on: f[2] !== "off" });
  }
  return out;
}
