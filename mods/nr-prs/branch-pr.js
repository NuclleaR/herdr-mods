// The Branch tab's data: gh's and glab's answers for one MR/PR, turned into one
// shape for both forges. Pure: no Herdr import, so node:test runs it.

// CI as "ok", "bad", "running" or "other"; null when nothing ran.
export const GITLAB_CI = {
  SUCCESS: "ok",
  FAILED: "bad",
  RUNNING: "running",
  PENDING: "running",
  CREATED: "running",
  PREPARING: "running",
  WAITING_FOR_RESOURCE: "running",
  WAITING_FOR_CALLBACK: "running",
  SCHEDULED: "running",
};

const BAD = ["FAILURE", "ERROR", "TIMED_OUT", "STARTUP_FAILURE", "ACTION_REQUIRED"];
const RUNNING = ["PENDING", "EXPECTED", "QUEUED", "IN_PROGRESS", "WAITING", "REQUESTED"];
const OK = ["SUCCESS", "NEUTRAL"];

// A check run has a status and a conclusion, a commit status only a state.
const checkState = (check) => {
  const s = check.conclusion || check.state || check.status;
  if (BAD.includes(s)) return "bad";
  if (RUNNING.includes(s)) return "running";
  if (OK.includes(s)) return "ok";
  if (s === "SKIPPED") return "skipped";
  return "other";
};

export function githubCi(checks) {
  if (!checks?.length) return null;
  const states = checks.map(checkState);
  if (states.includes("bad")) return "bad";
  if (states.includes("running")) return "running";
  if (states.every((s) => s === "ok" || s === "skipped")) return "ok";
  return "other";
}

const REVIEW = { APPROVED: "approved", CHANGES_REQUESTED: "changes", COMMENTED: "commented", DISMISSED: "commented" };

// Reviewers: each one's last review, else "requested" for a pending request.
export function githubOverview(pr) {
  const state = pr.state === "MERGED" ? "merged" : pr.state === "CLOSED" ? "closed" : pr.isDraft ? "draft" : "open";
  const reviewers = new Map();
  for (const r of pr.latestReviews ?? []) {
    const name = r.author?.login;
    if (name) reviewers.set(name, REVIEW[r.state] ?? "commented");
  }
  for (const r of pr.reviewRequests ?? []) {
    const name = r.login ?? r.name ?? r.slug;
    if (name) reviewers.set(name, "requested");
  }
  return {
    number: pr.number, title: pr.title, url: pr.url, state, author: pr.author?.login ?? "",
    head: pr.headRefName, base: pr.baseRefName, body: cleanBody(pr.body),
    ci: githubCi(pr.statusCheckRollup),
    reviewers: [...reviewers].map(([name, state]) => ({ name, state })),
    // A PR has no squash/delete checkboxes of its own to follow: no Merge here yet
    merge: null,
  };
}

// GitLab's REST gives approvals, not "changes requested": a reviewer has
// approved or is still requested.
export function gitlabOverview(mr, approvals) {
  const state = mr.state === "merged" ? "merged" : mr.state === "closed" ? "closed" : mr.draft ? "draft" : "open";
  const pipeline = mr.head_pipeline?.status?.toUpperCase();
  const approved = new Set((approvals?.approved_by ?? []).map((a) => a.user?.username).filter(Boolean));
  const reviewers = (mr.reviewers ?? []).map((u) => ({ name: u.username, state: approved.has(u.username) ? "approved" : "requested" }));
  for (const name of approved) if (!reviewers.some((r) => r.name === name)) reviewers.push({ name, state: "approved" });
  return {
    number: mr.iid, title: mr.title, url: mr.web_url, state, author: mr.author?.username ?? "",
    head: mr.source_branch, base: mr.target_branch, body: cleanBody(mr.description),
    ci: pipeline ? GITLAB_CI[pipeline] ?? "other" : null,
    reviewers,
    // Merge: only when GitLab says it can be merged, by you; with the MR's own
    // squash and delete-branch checkboxes
    merge: state === "open" && mr.detailed_merge_status === "mergeable" && mr.user?.can_merge === true
      ? { squash: Boolean(mr.squash), removeBranch: Boolean(mr.force_remove_source_branch) }
      : null,
  };
}

// HTML comments are markers for bots (`<!-- nancy:smoke -->`), not text.
export function cleanBody(text) {
  return (text ?? "").replace(/<!--[\s\S]*?-->/g, "").trim();
}

const byTime = (a, b) => Date.parse(a.notes[0].at) - Date.parse(b.notes[0].at);
const note = (author, body, at, url) => ({ author: author ?? "ghost", body: cleanBody(body), at, url });

// The last lines of a diff hunk: the commented line and a few above it.
const tail = (hunk, n = 4) => {
  if (!hunk) return null;
  const lines = hunk.split("\n");
  return [lines[0], ...lines.slice(1).slice(-n)].join("\n");
};

// One list for the Comments tab, oldest first. An item:
// { kind: "comment" | "review" | "thread", label, file, line, hunk, resolved, notes: [{author, body, at, url}] }.
export function githubThreads(data, reviews) {
  const pr = data?.data?.repository?.pullRequest ?? {};
  const items = [];
  for (const t of pr.reviewThreads?.nodes ?? []) {
    const notes = (t.comments?.nodes ?? []).map((c) => note(c.author?.login, c.body, c.createdAt, c.url));
    if (!notes.length) continue;
    items.push({
      kind: "thread", label: t.isResolved ? "Resolved" : "Unresolved", file: t.path ?? null, line: t.line ?? t.originalLine ?? null,
      hunk: tail(t.comments.nodes[0].diffHunk), resolved: Boolean(t.isResolved), notes,
    });
  }
  for (const c of pr.comments?.nodes ?? []) {
    items.push({ kind: "comment", label: "Comment", file: null, line: null, hunk: null, resolved: false, notes: [note(c.author?.login, c.body, c.createdAt, c.url)] });
  }
  // A review's own text; its line comments are threads already
  const LABEL = { CHANGES_REQUESTED: "Changes requested", APPROVED: "Approved", COMMENTED: "Review" };
  for (const r of reviews ?? []) {
    if (!cleanBody(r.body)) continue;
    items.push({ kind: "review", label: LABEL[r.state] ?? "Review", file: null, line: null, hunk: null, resolved: false, notes: [note(r.author?.login, r.body, r.submittedAt, null)] });
  }
  return items.filter((i) => i.notes.some((n) => n.body)).sort(byTime);
}

// GitLab's notes carry no link of their own here: the MR's page stands in.
export function gitlabThreads(discussions, url) {
  const items = [];
  for (const d of discussions ?? []) {
    const notes = (d.notes ?? []).filter((n) => !n.system);
    if (!notes.length) continue;
    const first = notes[0], p = first.position;
    const thread = Boolean(first.resolvable);
    const resolved = thread && Boolean(first.resolved);
    items.push({
      kind: thread && p ? "thread" : "comment",
      label: !thread ? "Comment" : resolved ? "Resolved" : "Unresolved",
      file: p?.new_path ?? p?.old_path ?? null, line: p?.new_line ?? p?.old_line ?? null, hunk: null, resolved,
      notes: notes.map((n) => note(n.author?.username, n.body, n.created_at, url)),
    });
  }
  return items.filter((i) => i.notes.some((n) => n.body)).sort(byTime);
}

export const unresolved = (items) => items.filter((i) => i.label === "Unresolved");

// The numbers under the title: Checks 4/6 · Reviews 1/3 · Unresolved 2.
export function summary(pr, items, stages) {
  // A manual job waits for a click, it is not a failing check: GitLab's own count leaves it out
  const jobs = stages.flatMap((s) => s.jobs).filter((j) => j.state !== "manual");
  return {
    checks: [jobs.filter((j) => j.state === "ok" || j.state === "skipped").length, jobs.length],
    reviews: [pr.reviewers.filter((r) => r.state === "approved").length, pr.reviewers.length],
    unresolved: unresolved(items).length,
  };
}

// A stage's state, from its jobs: a failure that may fail is a warning.
function stageState(jobs) {
  const states = jobs.map((j) => j.state);
  if (states.includes("bad")) return "bad";
  if (states.includes("warn")) return "warn";
  if (states.includes("running")) return "running";
  if (states.every((s) => s === "skipped")) return "skipped";
  if (states.every((s) => s === "ok" || s === "skipped")) return "ok";
  return "other";
}

// Jobs grouped in the order their groups first come; not sorted otherwise.
function group(jobs, keyOf) {
  const stages = new Map();
  for (const job of jobs) {
    const key = keyOf(job);
    if (!stages.has(key)) stages.set(key, []);
    stages.get(key).push(job);
  }
  return [...stages].map(([name, list]) => ({ name, state: stageState(list), jobs: list }));
}

const seconds = (start, end) => {
  const a = Date.parse(start), b = Date.parse(end);
  return a && b ? Math.round((b - a) / 1000) : null;
};

// GitHub: grouped by workflow; a commit status has none.
export function githubStages(rollup) {
  const jobs = (rollup ?? []).map((c) => ({
    name: c.name ?? c.context, state: checkState(c), seconds: seconds(c.startedAt, c.completedAt),
    url: c.detailsUrl ?? c.targetUrl ?? null, group: c.workflowName || "Other checks",
  }));
  return group(jobs, (j) => j.group).map((s) => ({ ...s, jobs: s.jobs.map(({ group: _g, ...j }) => j) }));
}

const GITLAB_JOB = { success: "ok", failed: "bad", running: "running", pending: "running", created: "running", preparing: "running", waiting_for_resource: "running", skipped: "skipped", manual: "manual", canceled: "other" };

// GitLab: grouped by stage, in the pipeline's order (the API lists the newest job first).
export function gitlabStages(jobs) {
  const list = [...(jobs ?? [])].sort((a, b) => a.id - b.id).map((j) => ({
    name: j.name, stage: j.stage,
    state: j.status === "failed" && j.allow_failure ? "warn" : GITLAB_JOB[j.status] ?? "other",
    seconds: j.duration == null ? null : Math.round(j.duration), url: j.web_url ?? null,
  }));
  return group(list, (j) => j.stage).map((s) => ({ ...s, jobs: s.jobs.map(({ stage: _s, ...j }) => j) }));
}

// What Send to agent pastes (the user's wording).
export function agentText(item, n) {
  const where = item.file ? ` on ${item.file}${item.line ? `:${item.line}` : ""}` : "";
  return `Review comment${where} by @${n.author}: ${n.body}`;
}

// Send N to agent: every unresolved thread, its first note, one per paragraph.
export function threadsText(items) {
  return unresolved(items).map((i) => agentText(i, i.notes[0])).join("\n\n");
}

export function ago(at, now) {
  const s = Math.max(0, Math.round((now - Date.parse(at)) / 1000));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export function duration(s) {
  if (s == null) return "";
  if (s < 60) return `${s}s`;
  const pad = (n) => String(n).padStart(2, "0");
  if (s < 3600) return `${Math.floor(s / 60)}m ${pad(s % 60)}s`;
  return `${Math.floor(s / 3600)}h ${pad(Math.floor((s % 3600) / 60))}m`;
}
