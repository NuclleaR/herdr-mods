// Pure helpers of the Tasks panel: no Herdr import, so node:test runs them.
// A task list is one of:
// - doc/<folder>/TODO*.md (the agents' process, PV/CLAUDE.md): the folder is
//   `{task_id}-…` or `<KEY>-{task_id}-…`, the branch `{task_id}-…`;
// - specs/<folder>/tasks.md (GitHub SpecKit): folder and branch `001-name`,
//   phases as `## ` headings, steps as `- [ ] T012 [P] [US1] Description`.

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

// The first `# ` line, and the steps grouped under their `## ` heading (null
// before the first one); a heading without steps is left out.
export function parseTasks(text) {
  let title = null;
  const groups = [{ heading: null, steps: [] }];
  let last = null; // the step an indented line right after it continues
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
    else if (line.startsWith("## ")) groups.push({ heading: line.slice(3).trim(), steps: [] });
  }
  const kept = groups.filter((g) => g.steps.length).map((g) => ({
    ...g, done: g.steps.filter((s) => s.done).length, total: g.steps.length,
  }));
  return { title, groups: kept, done: kept.reduce((n, g) => n + g.done, 0), total: kept.reduce((n, g) => n + g.total, 0) };
}

// A step's Markdown as plain runs and `code` runs; ** and __ marks dropped
// outside code. An unmatched backtick stays as it is.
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

// The task number at the start of a branch: `1234-…`, `PV-1234-…`, `001-…`.
export function taskId(branch) {
  return branch ? (/^(?:[A-Za-z]+-)?(\d+)-/.exec(branch)?.[1] ?? null) : null;
}

// The doc/ or specs/ folder of a task number; the last by name when several.
export function taskFolder(names, id) {
  if (!id) return null;
  const re = new RegExp(`^(?:[A-Za-z]+-)?${id}-`);
  return names.filter((n) => re.test(n)).sort().pop() ?? null;
}

// Whether the last answer's task still stands: the same terminal and nr.task
// label, and for a task guessed from the branch, the same branch.
export function stillKnown(known, now) {
  if (!known?.task || known.address !== now.address || known.label !== now.label) return false;
  return known.task.by !== "branch" || known.branch === now.branch;
}

export function isTaskPath(path) {
  return /\/doc\/[^/]+\/TODO[^/]*\.md$/.test(path) || /\/specs\/[^/]+\/tasks\.md$/.test(path);
}

// tasks.md, or TODO.md first and then the subtasks' TODO_<name>.md by name.
export function taskFiles(names) {
  const first = (n) => n === "TODO.md" || n === "tasks.md";
  return names.filter((n) => n === "tasks.md" || /^TODO[^/]*\.md$/.test(n))
    .sort((a, b) => (first(a) ? -1 : first(b) ? 1 : a.localeCompare(b)));
}
