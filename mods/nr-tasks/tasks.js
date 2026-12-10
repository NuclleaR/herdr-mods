const STEP = /^(\s*)[-*] \[( |x|X)\] (.*)$/;
const SPECKIT = /^(T\d+)\s+((?:\[[^\]]+\]\s*)*)(.*)$/;

function step(indent, mark, rest) {
  const m = SPECKIT.exec(rest.trim());
  const tags = m ? [...m[2].matchAll(/\[([^\]]+)\]/g)].map((t) => t[1]) : [];
  return {
    id: m ? m[1] : null, tags, text: m ? m[3].trim() : rest.trim(),
    done: mark !== " ", depth: Math.floor(indent.replace(/\t/g, "  ").length / 2),
  };
}

export function parseTasks(text, level = 2) {
  const mark = "#".repeat(level) + " ";
  let title = null;
  let phase = null;
  const groups = [{ heading: null, steps: [] }];
  let last = null;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "");
    const m = STEP.exec(line);
    if (m) {
      last = step(m[1], m[2], m[3]);
      groups[groups.length - 1].steps.push(last);
      continue;
    }
    if (last && /^\s+\S/.test(line) && !/^\s*[-*+] /.test(line)) { last.text += ` ${line.trim()}`; continue; }
    last = null;
    if (title === null && line.startsWith("# ")) title = line.slice(2).trim();
    else if (line.startsWith(mark)) {
      let heading = line.slice(mark.length).trim();
      if (level === 3 && !heading.includes(":") && phase) heading = `${heading}: ${phase}`;
      groups.push({ heading, steps: [] });
    } else if (level === 3 && line.startsWith("## ")) {
      const h = line.slice(3).trim();
      phase = h.includes(":") ? h.slice(h.indexOf(":") + 1).trim() : null;
      groups.push({ heading: h, steps: [] });
    }
  }
  const kept = groups.filter((g) => g.steps.length).map((g) => ({
    ...g, done: g.steps.filter((s) => s.done).length, total: g.steps.length,
  }));
  return { title, groups: kept, done: kept.reduce((n, g) => n + g.done, 0), total: kept.reduce((n, g) => n + g.total, 0) };
}

export function inlineParts(text) {
  const parts = [];
  const plain = (s) => s.replace(/\*\*|__/g, "");
  const re = /`([^`]+)`/g;
  let at = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > at) parts.push({ code: false, text: plain(text.slice(at, m.index)) });
    parts.push({ code: true, text: m[1] });
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push({ code: false, text: plain(text.slice(at)) });
  return parts;
}

export function taskId(branch) {
  const name = branch ? branch.slice(branch.lastIndexOf("/") + 1) : "";
  if (!name || /^\d{4}-\d{2}-\d{2}-/.test(name)) return null;
  return /^(?:[A-Za-z]+-)?(\d+)-/.exec(name)?.[1] ?? null;
}

export function taskFolder(names, id, branch = null) {
  const own = branch ? branch.slice(branch.lastIndexOf("/") + 1) : "";
  if (own && names.includes(own)) return own;
  if (!id) return null;
  const re = new RegExp(`^(?:[A-Za-z]+-)?${id}-`);
  return names.filter((n) => re.test(n)).sort().pop() ?? null;
}

export function stillKnown(known, now) {
  if (!known?.task || known.address !== now.address || known.label !== now.label || (known.todo ?? null) !== (now.todo ?? null)) return false;
  return known.task.by !== "branch" || known.branch === now.branch;
}

export function isPlanPath(path) {
  return /\/docs\/superpowers\/plans\/[^/]+\.md$/.test(path ?? "");
}

export function isTaskPath(path) {
  return /\/doc\/[^/]+\/TODO[^/]*\.md$/.test(path) || /\/specs\/[^/]+\/tasks\.md$/.test(path) || isPlanPath(path);
}

export function taskFiles(names) {
  const first = (n) => n === "TODO.md" || n === "tasks.md";
  return names.filter((n) => n === "tasks.md" || /^TODO[^/]*\.md$/.test(n))
    .sort((a, b) => (first(a) ? -1 : first(b) ? 1 : a.localeCompare(b)));
}
