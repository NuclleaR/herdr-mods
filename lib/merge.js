import { execTool } from "./exec-tool.js";

export async function mergeRequest({ forge, hostArgs, repoPath, project, number, head, method, squash, removeBranch, deleteBranch }) {
  const r = forge === "github"
    ? await execTool("gh", ["api", ...hostArgs, "-X", "PUT", `repos/${repoPath}/pulls/${number}/merge`, "-f", `merge_method=${method}`])
    : await execTool("glab", ["api", ...hostArgs, "-X", "PUT", `${project}/merge_requests/${number}/merge`,
      "-f", `squash=${Boolean(squash)}`, "-f", `should_remove_source_branch=${Boolean(removeBranch)}`]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || `${forge === "github" ? "gh" : "glab"} exited with ${r.code}`);
  if (forge !== "github" || !deleteBranch) return { branchError: null };
  const del = await execTool("gh", ["api", ...hostArgs, "-X", "DELETE",
    `repos/${repoPath}/git/refs/heads/${head.split("/").map(encodeURIComponent).join("/")}`]);
  return { branchError: del.code !== 0 && !/Reference does not exist/i.test(del.stderr) ? del.stderr.trim() : null };
}
