import { run } from "herdr";
import { execTool } from "./exec-tool.js";
import { countChanges, currentWorktree, deleteDecision, strayCommits } from "./wt-git.js";
import { othersIn, spaceOf } from "./wt-spaces.js";

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function gitAt(cwd, on) {
  return async (args) => {
    const r = await execTool("git", args, { cwd, on });
    return { ok: r.code === 0, out: r.stdout.trim(), err: r.stderr.trim() };
  };
}

export async function must(git, args) {
  const r = await git(args);
  if (!r.ok) throw new Error(r.err || `git ${args[0]} failed`);
  return r.out;
}

export async function worktreeSnapshot(wt, worktrees, on, focusedCwd) {
  const at = gitAt(wt.path, on);
  const space = spaceOf(wt.path, worktrees, on) ?? null;
  return {
    changes: wt.prunable ? 0 : await countChanges(at),
    stray: wt.prunable || wt.branch ? 0 : await strayCommits(at),
    head: wt.prunable ? wt.head : await must(at, ["rev-parse", "--verify", "HEAD"]),
    space: space?.id ?? null,
    spaceName: space?.name ?? null,
    others: othersIn(wt.path, worktrees, on, space?.id ?? null),
    current: wt.main || currentWorktree(worktrees, focusedCwd) === wt.path,
  };
}

export function confirmLines(wt, confirm) {
  const lines = [];
  if (confirm.space) lines.push(`closes space "${confirm.spaceName}"`);
  if (confirm.others) lines.push(`${plural(confirm.others, "other terminal is", "other terminals are")} in it and will be left in a deleted folder`);
  if (confirm.changes) lines.push(`${plural(confirm.changes, "uncommitted change", "uncommitted changes")} will be lost`);
  if (confirm.stray) lines.push(`${plural(confirm.stray, "commit", "commits")} on no branch will be lost`);
  if (wt.prunable) lines.push("the folder is already gone");
  if (!wt.branch) lines.push("detached, there is no branch to delete");
  else if (confirm.state?.merged) lines.push("branch is merged and will be deleted");
  else lines.push(`branch is kept: ${confirm.state?.reason ?? "its merge state is not known yet"}`);
  return lines;
}

export async function removeWorktree(wt, confirm, now, { common, on }) {
  const decision = deleteDecision(confirm, now);
  if (decision === "refuse" || decision === "ask") return { decision, kept: null };
  const git = gitAt(common, on);
  if (wt.prunable) await must(git, ["worktree", "prune"]);
  else await must(git, ["worktree", "remove", ...(decision === "force" ? ["--force"] : []), wt.path]);
  if (now.space) run("space.close", { id: now.space, confirmed: true });
  if (wt.branch && confirm.state?.merged) {
    await must(git, ["branch", "-D", wt.branch]);
    return { decision, kept: null };
  }
  return { decision, kept: wt.branch ? confirm.state?.reason ?? "its merge state was not known yet" : null };
}
