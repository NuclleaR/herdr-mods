export const SH_RG = `n=$1; shift; rg "$@" | grep '^{"type":"match"' | head -n "$n"`;

export const SH_GIT = `n=$1; shift; git grep "$@" $(git for-each-ref --format='%(refname)' refs/heads refs/remotes/origin | grep -vx 'refs/remotes/origin/HEAD') -- | head -n "$n"`;

export const SH_NESTED = `git ls-files -o --exclude-standard --directory | while IFS= read -r d; do [ -e "$d.git" ] && printf '%s\\n' "\${d%/}"; done`;

export function rgArgs({ query, caseSensitive, regex, word, skip = [] }) {
  return [
    "--json", "--no-messages", caseSensitive ? "-s" : "-i",
    ...(regex ? [] : ["-F"]), ...(word ? ["-w"] : []),
    ...skip.flatMap((d) => ["-g", `!${d.replace(/\/+$/, "")}/**`]),
    "-e", query, "--", ".",
  ];
}

export function gitGrepArgs({ query, caseSensitive, regex, word }) {
  return ["-z", "--no-color", "-n", "--column", "-I", ...(caseSensitive ? [] : ["-i"]), regex ? "-E" : "-F", ...(word ? ["-w"] : []), "-e", query];
}

function utf8Length(cp) {
  return cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
}

function utf16At(text, byte) {
  let bytes = 0, i = 0;
  while (i < text.length && bytes < byte) {
    const cp = text.codePointAt(i);
    bytes += utf8Length(cp);
    i += cp > 0xffff ? 2 : 1;
  }
  return i;
}

const chomp = (s) => s.replace(/\r?\n$/, "");

export function parseRg(stdout) {
  const out = [];
  for (const raw of stdout.split("\n")) {
    if (!raw.startsWith('{"type":"match"')) continue;
    let rec;
    try { rec = JSON.parse(raw); } catch { continue; }
    const d = rec.data;
    if (typeof d?.path?.text !== "string" || typeof d?.lines?.text !== "string") continue;
    const full = d.lines.text;
    const text = chomp(full);
    const hits = (d.submatches ?? []).map((s) => ({ start: utf16At(full, s.start), end: utf16At(full, s.end) }))
      .map((h) => ({ start: Math.min(h.start, text.length), end: Math.min(h.end, text.length) }));
    out.push({ path: d.path.text.replace(/^\.\//, ""), line: d.line_number, text, hits, refs: [] });
  }
  return out;
}

function hitEnd(text, start, { query, caseSensitive, regex }) {
  if (!regex) return Math.min(text.length, start + query.length);
  let re;
  try { re = new RegExp(query, "y" + (caseSensitive ? "" : "i")); } catch { return start; }
  re.lastIndex = start;
  const m = re.exec(text);
  return m ? start + m[0].length : start;
}

export function parseGitGrep(stdout, opts) {
  const out = [];
  for (const raw of stdout.split("\n")) {
    const m = /^([^:]+):([^\0]*)\0(\d+)\0(\d+)\0(.*)$/.exec(raw.replace(/\r$/, ""));
    if (!m) continue;
    const text = m[5];
    const start = utf16At(text, Number(m[4]) - 1);
    out.push({ refs: [m[1].replace(/^refs\/(heads|remotes)\//, "")], path: m[2], line: Number(m[3]), text, hits: [{ start, end: hitEnd(text, start, opts) }] });
  }
  return out;
}

export function lineStart(text, line) {
  let at = 0;
  for (let n = 1; n < line; n++) {
    const next = text.indexOf("\n", at);
    if (next === -1) break;
    at = next + 1;
  }
  return at;
}

export function group(matches) {
  const files = new Map();
  for (const m of matches) {
    let g = files.get(m.path);
    if (!g) files.set(m.path, (g = { path: m.path, matches: [], byLine: new Map() }));
    const key = `${m.line}\n${m.text}`;
    const same = g.byLine.get(key);
    if (same) {
      for (const r of m.refs) if (!same.refs.includes(r)) same.refs.push(r);
      continue;
    }
    const row = { ...m, refs: [...m.refs] };
    g.byLine.set(key, row);
    g.matches.push(row);
  }
  return [...files.values()].map(({ path, matches }) => ({ path, matches }));
}
