// Text helpers for the viewer and the link handler. Imports nothing from Herdr,
// so plain `node --test` runs text.test.mjs. Offsets are UTF-16, as JS strings
// and Herdr's EditorState count them.

// What a sentence may put right after a path: `see a.js.`, `(a.js)`, `"a.js",`
export const TRAILING = /[.,;:!?)\]}"'>`]$/;

// The path as clicked, then without each trailing punctuation mark in turn.
export function candidates(path) {
  const out = [path];
  while (TRAILING.test(out[out.length - 1])) out.push(out[out.length - 1].slice(0, -1));
  return out;
}

// Herdr gives no resolved path for a remote terminal, only the text that was
// clicked, which may still carry the :line:column suffix it parsed (before any
// punctuation after it). The viewer tries what is left without the punctuation.
export function remotePath(link) {
  if (link.raw.startsWith("file:")) return null;
  if (link.line === undefined) return link.raw;
  return link.raw.replace(/[.,;:!?)\]}"'>`]*$/, "").replace(/(:\d+(-\d+)?(:\d+)?|#L\d+(-L?\d+)?)$/, "");
}

// A path from a terminal, absolute: a relative one is under the terminal's folder.
export function absolute(path, cwd) {
  if (path.startsWith("/") || !cwd) return path;
  if (path.startsWith("~/")) return path;
  return `${cwd.replace(/\/+$/, "")}/${path.replace(/^\.\//, "")}`;
}

// The path as the agent in that folder would write it.
export function relative(path, cwd) {
  if (!cwd) return path;
  const dir = cwd.replace(/\/+$/, "") + "/";
  return path.startsWith(dir) ? path.slice(dir.length) : path;
}

const MARKDOWN = new Set(["md", "markdown", "mdx", "mdown", "mkd"]);
export const extension = (path) => {
  const name = path.split("/").pop();
  return name.includes(".") ? name.split(".").pop().toLowerCase() : "";
};
export const isMarkdown = (path) => MARKDOWN.has(extension(path));

// The 1-based line an offset is on.
export function lineOf(text, offset) {
  let line = 1;
  for (let i = text.indexOf("\n"); i !== -1 && i < offset; i = text.indexOf("\n", i + 1)) line++;
  return line;
}

// Where a 1-based line starts and ends (without its newline); past the end: the last line.
export function lineRange(text, line) {
  let start = 0;
  for (let n = 1; n < line; n++) {
    const next = text.indexOf("\n", start);
    if (next === -1) break;
    start = next + 1;
  }
  const end = text.indexOf("\n", start);
  return { start, end: end === -1 ? text.length : end };
}

// Every match of the query, case-insensitive unless it has a capital letter.
export function matches(text, query, most = 5000) {
  if (!query) return [];
  const sensitive = query !== query.toLowerCase();
  const hay = sensitive ? text : text.toLowerCase(), needle = sensitive ? query : query.toLowerCase();
  const out = [];
  for (let i = hay.indexOf(needle); i !== -1 && out.length < most; i = hay.indexOf(needle, i + needle.length)) {
    out.push({ start: i, end: i + needle.length });
  }
  return out;
}

// The match to go to from an offset: the first after it (forward) or before
// it (back), wrapping round.
export function nextMatch(found, from, back = false) {
  if (!found.length) return -1;
  if (back) {
    for (let i = found.length - 1; i >= 0; i--) if (found[i].start < from) return i;
    return found.length - 1;
  }
  for (let i = 0; i < found.length; i++) if (found[i].start >= from) return i;
  return 0;
}

// What → Agent and Copy give: `path:12-20` and the text in a fence longer
// than any run of backticks inside it.
export function snippet({ path, text, from, to }) {
  const where = from ? `${path}:${from}${to && to !== from ? `-${to}` : ""}` : path;
  if (!text) return where;
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((r) => r.length));
  const fence = "`".repeat(longest + 1), lang = extension(path);
  return `${where}\n${fence}${lang}\n${text.replace(/\n+$/, "")}\n${fence}\n`;
}
