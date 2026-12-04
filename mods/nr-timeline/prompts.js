// Prompts and the agent's replies from transcript records (reader.js). Nothing
// here imports Herdr, so node --test runs it.

const NOT_TYPED = [/^<local-command-/, /^<command-message>/, /^\[Request interrupted by user/, /^<system-reminder>/];

// One user record as READ prints it: {t, meta, summary, c}. A prompt is text the
// person typed: not a tool result (no text parts), meta record, compaction
// summary, command output or interrupt note.
export function promptOf(record) {
  if (!record || record.a || record.meta || record.summary) return null;
  const text = (Array.isArray(record.c) ? record.c.join("\n") : `${record.c ?? ""}`).trim();
  if (!text) return null;
  const at = Date.parse(record.t);
  const command = text.match(/^<command-name>\s*(\S+?)\s*<\/command-name>/);
  if (command) {
    const args = text.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1].trim() ?? "";
    return { text: args ? `${command[1]} ${args}` : command[1], at, reply: "" };
  }
  if (NOT_TYPED.some((r) => r.test(text))) return null;
  return { text, at, reply: "" };
}

// The list after more records: a prompt starts an entry, the agent's text
// ({a: true, c: [texts]}) goes to the entry before it, parts a blank line apart.
// Returns a new list; the one passed in is not changed.
export function addRecords(prompts, records) {
  const out = prompts.slice();
  for (const r of records) {
    if (r.a) {
      const said = (r.c ?? []).map((s) => s.trim()).filter(Boolean).join("\n\n");
      if (!said || !out.length) continue;
      const last = out[out.length - 1];
      out[out.length - 1] = { ...last, reply: last.reply ? `${last.reply}\n\n${said}` : said };
      continue;
    }
    const p = promptOf(r);
    if (p) out.push(p);
  }
  return out;
}

const two = (n) => `${n}`.padStart(2, "0");
export function clock(at) {
  const d = new Date(at);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}
