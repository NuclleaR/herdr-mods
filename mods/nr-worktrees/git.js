export function parseWorktrees(porcelain) {
  return porcelain.split(/\n\n+/).filter((block) => block.trim()).map((block, index) => {
    const lines = block.split("\n");
    const line = (key) => lines.find((l) => l === key || l.startsWith(`${key} `));
    return {
      bare: Boolean(line("bare")),
      path: line("worktree")?.slice(9) ?? "",
      head: line("HEAD")?.slice(5) ?? "",
      branch: line("branch")?.slice(7).replace(/^refs\/heads\//, "") ?? null,
      main: index === 0,
      prunable: Boolean(line("prunable")),
      locked: Boolean(line("locked")),
    };
  }).filter((wt) => !wt.bare).map(({ bare, ...wt }) => wt);
}

export function currentWorktree(worktrees, cwd) {
  if (!cwd) return null;
  let found = null;
  for (const { path } of worktrees) {
    if ((cwd === path || cwd.startsWith(`${path}/`)) && (!found || path.length > found.length)) found = path;
  }
  return found;
}

export async function countChanges(git) {
  const r = await git(["status", "--porcelain", "--untracked-files=normal", "--ignore-submodules=none"]);
  if (!r.ok) throw new Error(r.err || "git status failed");
  return r.out ? r.out.split("\n").length : 0;
}

export async function defaultBase(git) {
  const head = await git(["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
  if (head.ok && head.out) return head.out;
  for (const ref of ["origin/main", "origin/master"]) {
    if ((await git(["rev-parse", "--verify", "--quiet", `refs/remotes/${ref}`])).ok) return ref;
  }
  return null;
}

export async function strayCommits(git) {
  const r = await git(["rev-list", "--count", "HEAD", "--not", "--branches", "--tags", "--remotes"]);
  if (!r.ok) throw new Error(r.err || "git rev-list failed");
  return Number(r.out) || 0;
}

export function deleteDecision(shown, now) {
  if (now.current) return "refuse";
  if (now.head !== shown.head || now.changes > shown.changes || now.stray > shown.stray
    || now.others > shown.others || (now.space && now.space !== shown.space)) return "ask";
  return now.changes ? "force" : "plain";
}

const plural = (n, one, many) => (n === 1 ? one : many);

function merged() {
  return { badge: { text: "Merged", kind: "ok" }, merged: true, reason: null };
}

async function onBaseLine(git, tip, base) {
  if (!(await git(["merge-base", "--is-ancestor", tip, base])).ok) return false;
  const r = await git(["rev-list", "--first-parent", "--parents", base, "--not", tip]);
  if (!r.ok) return false;
  if (!r.out) return true;
  return r.out.split("\n").pop().split(" ")[1] === tip;
}

async function inBase(git, tip, base) {
  if ((await git(["merge-base", "--is-ancestor", tip, base])).ok) return { merged: true, ahead: 0 };
  const cherry = await git(["cherry", base, tip]);
  const lines = cherry.ok && cherry.out ? cherry.out.split("\n") : [];
  const ahead = cherry.ok ? lines.filter((l) => l.startsWith("+")).length : null;
  if (lines.length && ahead === 0) return { merged: true, ahead: 0 };
  const mb = await git(["merge-base", base, tip]);
  if (mb.ok) {
    const squash = await git(["-c", "user.name=squash-check", "-c", "user.email=squash-check",
      "commit-tree", "--no-gpg-sign", "-p", mb.out, "-m", "squash-check", `${tip}^{tree}`]);
    if (squash.ok && (await git(["cherry", base, squash.out])).out.startsWith("-")) return { merged: true, ahead: 0 };
  }
  return { merged: false, ahead };
}

export async function mergeState(git, wt, mr, { base, forge }) {
  const tip = wt.head;
  if (base && wt.branch === base.slice(base.indexOf("/") + 1)) {
    return { badge: { text: "Default branch", kind: "muted" }, merged: false, reason: "it is the default branch" };
  }
  if (mr?.state === "merged" && tip === mr.head) return merged();
  if (base && await onBaseLine(git, tip, base)) {
    return { badge: { text: "No commits", kind: "muted" }, merged: false, reason: "it has no commits of its own" };
  }
  if (mr?.state === "merged") {
    if ((await git(["merge-base", "--is-ancestor", tip, mr.head])).ok) return merged();
    if ((await git(["cat-file", "-e", `${mr.head}^{commit}`])).ok) {
      const n = Number((await git(["rev-list", "--count", tip, "--not", mr.head, ...(base ? [base] : [])])).out) || 0;
      return {
        badge: { text: `Merged, +${n} local ${plural(n, "commit", "commits")}`, kind: "warn" },
        merged: false,
        reason: `merged, but ${n} local ${plural(n, "commit came", "commits came")} after it`,
      };
    }
    if (base && (await inBase(git, tip, base)).merged) return merged();
    return {
      badge: { text: "Merged, local differs", kind: "warn" },
      merged: false,
      reason: "merged, but the local branch differs from what was merged",
    };
  }
  if (mr?.state === "open") {
    return { badge: { text: `${mr.label} open`, kind: "warn" }, merged: false, reason: `${mr.label} is still open` };
  }
  const badge = mr ? { text: `${mr.label} closed`, kind: "muted" } : { text: "Not merged", kind: "muted" };
  if (!base) return { badge, merged: false, reason: "no origin/main or origin/master to compare with" };
  const check = await inBase(git, tip, base);
  if (check.merged) return merged();
  const missing = check.ahead
    ? `${check.ahead} ${plural(check.ahead, "commit is", "commits are")} not in ${base}`
    : `the changes are not in ${base}`;
  const reason = mr ? `${mr.label} was closed and ${missing}` : forge ? `no ${forge} found and ${missing}` : missing;
  return { badge, merged: false, reason };
}
