import { execTool } from "./exec-tool.js";
import { GITLAB_CI, githubCi } from "./ci-state.js";
import { GITHUB_READY } from "./merge-methods.js";

const runTool = (tool, args) => execTool(tool, args);

export function textOn(hex) {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 128 ? "#1F1E24" : "#FFFFFF";
}

export const GITLAB_STATUS = {
  conflict: { text: "Conflicts", kind: "bad" },
  discussions_not_resolved: { text: "Unresolved threads", kind: "warn" },
  need_rebase: { text: "Needs rebase", kind: "warn" },
  not_approved: { text: "Needs approval", kind: "warn" },
  mergeable: { text: "Ready", kind: "ok" },
  unchecked: { text: "Checking", kind: "muted" },
  checking: { text: "Checking", kind: "muted" },
  draft_status: null,
};

function gitlabStatus(status) {
  if (status in GITLAB_STATUS) return GITLAB_STATUS[status];
  return { text: status.replaceAll("_", " "), kind: "muted" };
}

function githubStatus(pr) {
  if (pr.mergeable === "CONFLICTING") return { text: "Conflicts", kind: "bad" };
  if (pr.isDraft) return null;
  if (pr.reviewDecision === "CHANGES_REQUESTED") return { text: "Changes requested", kind: "warn" };
  if (pr.mergeable === "UNKNOWN" || pr.mergeStateStatus === "UNKNOWN") return { text: "Checking", kind: "muted" };
  if (pr.mergeStateStatus === "BEHIND") return { text: "Needs rebase", kind: "warn" };
  if (pr.mergeStateStatus === "UNSTABLE") return { text: "Checks failing", kind: "bad" };
  if (pr.reviewDecision === "REVIEW_REQUIRED") return { text: "Needs review", kind: "warn" };
  if (pr.mergeStateStatus === "CLEAN" || pr.mergeStateStatus === "HAS_HOOKS") return { text: "Ready", kind: "ok" };
  return { text: pr.mergeStateStatus.toLowerCase().replaceAll("_", " "), kind: "muted" };
}

async function addGitlabDetails(items, { host, path }) {
  if (!items.length) return;
  const iids = items.map((item) => JSON.stringify(String(item.iid))).join(",");
  const query = `query { project(fullPath: ${JSON.stringify(path)}) { mergeRequests(iids: [${iids}]) { nodes { iid headPipeline { status } approvedBy { count } } } } }`;
  try {
    const result = await runTool("glab", ["api", "graphql", ...(host ? ["--hostname", host] : []), "-f", `query=${query}`]);
    if (result.code !== 0) return;
    const nodes = JSON.parse(result.stdout).data.project.mergeRequests.nodes;
    const details = new Map(nodes.map((node) => [node.iid, node]));
    for (const item of items) {
      const node = details.get(String(item.iid));
      const value = node?.headPipeline?.status;
      item.ci = value ? GITLAB_CI[value] ?? "other" : null;
      item.approved = (node?.approvedBy?.count ?? 0) > 0;
    }
  } catch {}
}

export const FORGES = {
  gitlab: {
    tool: "glab",
    title: "Merge requests",
    args: ({ host, path }) => [
      "api",
      ...(host ? ["--hostname", host] : []),
      `projects/${encodeURIComponent(path)}/merge_requests?scope=created_by_me&state=opened&order_by=updated_at&sort=desc&per_page=50&with_labels_details=true&with_merge_status_recheck=true`,
    ],
    item: (mr) => ({
      id: mr.id, title: mr.title, url: mr.web_url, draft: mr.draft, ref: mr.references.full, labels: mr.labels,
      branch: mr.source_branch, updated: mr.updated_at, created: mr.created_at, iid: mr.iid, ci: null, approved: false,
      status: mr.has_conflicts ? GITLAB_STATUS.conflict : gitlabStatus(mr.detailed_merge_status),
      comments: mr.user_notes_count,
      mergeable: !mr.has_conflicts && mr.detailed_merge_status === "mergeable",
      squash: Boolean(mr.squash), removeBranch: Boolean(mr.force_remove_source_branch), deleteBranch: false,
    }),
  },
  github: {
    tool: "gh",
    title: "Pull requests",
    args: ({ host, path }) => [
      "pr", "list", "--repo", host ? `${host}/${path}` : path, "--author", "@me", "--state", "open",
      "--limit", "50", "--json", "number,title,url,isDraft,headRefName,updatedAt,createdAt,statusCheckRollup,labels,mergeable,mergeStateStatus,reviewDecision,latestReviews,comments,isCrossRepository",
    ],
    item: (pr, { path }) => ({
      id: pr.number, iid: pr.number, title: pr.title, url: pr.url, draft: pr.isDraft, ref: `${path}#${pr.number}`,
      branch: pr.headRefName, updated: pr.updatedAt, created: pr.createdAt, ci: githubCi(pr.statusCheckRollup),
      labels: pr.labels.map((l) => ({ name: l.name, color: `#${l.color}`, text_color: textOn(l.color) })),
      status: githubStatus(pr), comments: pr.comments.length,
      approved: pr.latestReviews.some((review) => review.state === "APPROVED"),
      mergeable: pr.mergeable === "MERGEABLE" && GITHUB_READY.has(pr.mergeStateStatus),
      squash: false, removeBranch: false, deleteBranch: pr.isCrossRepository !== true,
    }),
  },
};

export async function fetchItems(repo) {
  const forge = FORGES[repo.forge];
  let result;
  try {
    result = await runTool(forge.tool, forge.args(repo));
  } catch {
    return { items: [], error: `${forge.tool} не встановлено` };
  }
  if (result.code !== 0) {
    const stderr = result.stderr.trim();
    if (/401|unauthorized|auth login/i.test(stderr)) return { items: [], error: "не авторизовано" };
    return { error: stderr || `${forge.tool} exited with ${result.code}` };
  }
  try {
    const items = JSON.parse(result.stdout).map((item) => forge.item(item, repo));
    items.sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
    if (repo.forge === "gitlab") await addGitlabDetails(items, repo);
    return { items, error: null };
  } catch (error) {
    return { error: `Unexpected ${forge.tool} output: ${error}` };
  }
}
