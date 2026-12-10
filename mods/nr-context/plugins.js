export const LATEST = [
  'dir=${CLAUDE_CONFIG_DIR:-$HOME/.claude}/plugins',
  '[ -f "$dir/installed_plugins.json" ] || exit 0',
  'jq -r \'.plugins // {} | to_entries[] | [.key, (.value[0].version // ""), (.value[0].gitCommitSha // "")] | @tsv\' "$dir/installed_plugins.json" 2>/dev/null |',
  'while IFS="$(printf "\\t")" read -r id version sha; do',
  '  name=${id%@*}; m=${id##*@}',
  '  mj="$dir/marketplaces/$m/.claude-plugin/marketplace.json"',
  '  [ -f "$mj" ] || continue',
  '  entry=$(jq -c --arg n "$name" \'[.plugins[]? | select(.name == $n)][0] // empty\' "$mj" 2>/dev/null)',
  '  [ -n "$entry" ] || continue',
  '  latest=$(printf "%s" "$entry" | jq -r \'.version // empty\')',
  '  if [ -n "$latest" ]; then [ "$latest" != "$version" ] && printf "%s\\t%s\\n" "$id" "$latest"; continue; fi',
  '  new=$(printf "%s" "$entry" | jq -r \'.source | objects | .sha // empty\')',
  '  if [ -n "$new" ]; then [ -n "$sha" ] && [ "$new" != "$sha" ] && printf "%s\\t%s\\n" "$id" "$new"; continue; fi',
  '  src=$(printf "%s" "$entry" | jq -r \'.source | strings\')',
  '  [ -n "$src" ] || continue',
  '  pj="$dir/marketplaces/$m/$src/.claude-plugin/plugin.json"',
  '  latest=$(jq -r \'.version // empty\' "$pj" 2>/dev/null)',
  '  [ -n "$latest" ] && [ "$latest" != "$version" ] && printf "%s\\t%s\\n" "$id" "$latest"',
  'done',
  'exit 0',
].join("\n");

export function parseLatest(stdout) {
  const out = {};
  for (const line of stdout.split("\n")) {
    const [id, latest] = line.split("\t");
    if (id && latest) out[id] = latest;
  }
  return out;
}

const RANK = { user: 0, project: 1, local: 2 };

export function parseList(json, cwd = null) {
  let list;
  try { list = JSON.parse(json); } catch { return []; }
  if (!Array.isArray(list)) return [];
  const here = new Map();
  for (const p of list) {
    if (typeof p?.id !== "string") continue;
    const scope = p.scope ?? "user";
    if (scope !== "user" && (!cwd || p.projectPath !== cwd)) continue;
    const was = here.get(p.id);
    if (!was || (RANK[scope] ?? 0) > (RANK[was.scope ?? "user"] ?? 0)) here.set(p.id, p);
  }
  return [...here.values()].map((p) => {
    const at = p.id.lastIndexOf("@");
    const marketplace = at > 0 ? p.id.slice(at + 1) : "";
    const builtin = marketplace === "builtin";
    return {
      id: p.id,
      name: builtin && p.displayName ? p.displayName : at > 0 ? p.id.slice(0, at) : p.id,
      marketplace,
      version: p.version && p.version !== "unknown" ? p.version : null,
      enabled: p.enabled === true,
      scope: p.scope ?? "user",
      builtin,
      summary: p.summary ?? null,
      mcp: Object.keys(p.mcpServers ?? {}),
    };
  });
}

export const COMPONENTS = [
  'dir=${CLAUDE_CONFIG_DIR:-$HOME/.claude}/plugins',
  '[ -f "$dir/installed_plugins.json" ] || exit 0',
  'export LC_ALL=C',
  'fm() { awk \'NR == 1 && $0 == "---" { on = 1; next } on && $0 == "---" { exit } on { print }\' "$1"; }',
  'one() {',
  '  front=$(fm "$4")',
  '  name=$(printf "%s\\n" "$front" | sed -n "s/^name:[[:space:]]*//p" | head -n 1 | tr -d "\\"\'")',
  '  [ "$3" = command ] || [ -z "$name" ] && name=$5',
  '  bytes=0; [ -n "$front" ] && bytes=$(printf "%s\\n" "$front" | wc -c | tr -d " ")',
  '  printf "comp\\t%s\\t%s\\t%s\\t%s\\n" "$1" "$2" "$name" "$bytes"',
  '}',
  'jq -r \'.plugins // {} | to_entries[] | .key as $k | .value | unique_by(.installPath) | .[] | [($k + "#" + (.version // "")), (.installPath // "")] | @tsv\' "$dir/installed_plugins.json" 2>/dev/null |',
  'while IFS="$(printf "\\t")" read -r id path; do',
  '  [ -n "$path" ] && [ -d "$path" ] || continue',
  '  for f in "$path"/skills/*/SKILL.md; do [ -f "$f" ] && one "$id" skill skill "$f" "$(basename "$(dirname "$f")")"; done',
  '  for f in "$path"/commands/*.md; do [ -f "$f" ] && one "$id" skill command "$f" "$(basename "$f" .md)"; done',
  '  for f in "$path"/agents/*.md; do [ -f "$f" ] && one "$id" agent agent "$f" "$(basename "$f" .md)"; done',
  'done',
  'exit 0',
].join("\n");

export function costOf(details) {
  if (!details) return null;
  return [...details.skills, ...details.agents].reduce((n, name) => n + (details.perComponent[name] ?? 0), 0);
}

export function parseComponents(stdout) {
  const out = {};
  for (const line of stdout.split("\n")) {
    const [kind, id, what, name, bytes] = line.split("\t");
    if (kind !== "comp" || !id || !name) continue;
    const d = (out[id] ??= { skills: [], agents: [], perComponent: {} });
    out[id.slice(0, id.lastIndexOf("#"))] = d;
    (what === "agent" ? d.agents : d.skills).push(name);
    d.perComponent[name] = Math.ceil((Number(bytes) || 0) / 4);
  }
  return out;
}
