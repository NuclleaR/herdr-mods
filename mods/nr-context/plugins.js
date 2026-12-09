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

export function parseList(json) {
  let list;
  try { list = JSON.parse(json); } catch { return []; }
  if (!Array.isArray(list)) return [];
  return list.filter((p) => typeof p?.id === "string").map((p) => {
    const at = p.id.lastIndexOf("@");
    const marketplace = at > 0 ? p.id.slice(at + 1) : "";
    const builtin = marketplace === "builtin";
    return {
      id: p.id,
      name: builtin && p.displayName ? p.displayName : at > 0 ? p.id.slice(0, at) : p.id,
      marketplace,
      version: p.version && p.version !== "unknown" ? p.version : null,
      enabled: p.enabled === true,
      builtin,
      summary: p.summary ?? null,
      mcp: Object.keys(p.mcpServers ?? {}),
    };
  });
}

function tokens(text) {
  const m = /^~?([\d,.]+)(k?)$/.exec(text.trim());
  if (!m) return 0;
  const n = Number(m[1].replace(/,/g, ""));
  return Math.round(m[2] ? n * 1000 : n);
}

function names(line) {
  return line.split(/\s{2,}/)[0].split(",").map((s) => s.trim()).filter(Boolean);
}

export function parseDetails(text) {
  const out = { skills: [], agents: [], alwaysOn: 0, perComponent: {} };
  let table = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    let m;
    if ((m = /^Skills \(\d+\)\s+(.*)$/.exec(line))) out.skills = names(m[1]);
    else if ((m = /^Agents \(\d+\)\s+(.*)$/.exec(line))) out.agents = names(m[1]);
    else if ((m = /^Always-on:\s+(~?[\d,.]+k?)\s+tok/.exec(line))) out.alwaysOn = tokens(m[1]);
    else if (/^component\s+always-on/.test(line)) table = true;
    else if (table && (m = /^(\S+)\s+(~?[\d,.]+k?)\s+~?[\d,.]+k?$/.exec(line))) out.perComponent[m[1]] = tokens(m[2]);
    else if (table && !line) table = false;
  }
  return out;
}
