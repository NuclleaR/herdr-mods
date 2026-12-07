import { execTool } from "./exec-tool.js";
import { labelChange } from "./rules.js";
import { gitlabHistory, githubHistory } from "./stale.js";

const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const hostArgs = (repo) => (repo.host ? ["--hostname", repo.host] : []);
const project = (repo) => `projects/${encodeURIComponent(repo.path)}`;
const ghRepo = (repo) => (repo.host ? `${repo.host}/${repo.path}` : repo.path);

async function json(tool, args) {
  const r = await execTool(tool, args);
  if (r.code !== 0) throw new Error(r.stderr.trim() || `${tool} exited with ${r.code}`);
  return JSON.parse(r.stdout);
}

async function gitlabLabel(repo, name) {
  const found = await json("glab", ["api", ...hostArgs(repo), `${project(repo)}/labels?search=${encodeURIComponent(name)}&per_page=100`]);
  const label = found.find((l) => same(l.name, name));
  if (!label) throw new Error(`Label "${name}" doesn't exist in ${repo.path}`);
  return label.name;
}

export async function setLabels(repo, item, move) {
  const { add, remove } = labelChange(item.labels.map((l) => l.name), move);
  if (!add.length && !remove.length) return;
  if (repo.forge === "gitlab") {
    const names = [];
    for (const name of add) names.push(await gitlabLabel(repo, name));
    await json("glab", ["api", ...hostArgs(repo), "-X", "PUT", `${project(repo)}/merge_requests/${item.iid}`,
      "-f", `add_labels=${names.join(",")}`, "-f", `remove_labels=${remove.join(",")}`]);
    return;
  }
  const args = ["pr", "edit", String(item.iid), "--repo", ghRepo(repo)];
  for (const name of add) args.push("--add-label", name);
  for (const name of remove) args.push("--remove-label", name);
  const r = await execTool("gh", args);
  if (r.code !== 0) throw new Error(r.stderr.trim() || `gh exited with ${r.code}`);
}

const TIMELINE = `query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $number) {
  timelineItems(last: 100, itemTypes: [LABELED_EVENT, UNLABELED_EVENT, PULL_REQUEST_REVIEW]) { nodes { __typename
    ... on LabeledEvent { createdAt label { name } }
    ... on UnlabeledEvent { createdAt label { name } }
    ... on PullRequestReview { state submittedAt } } } } } }`;

export async function fetchHistory(repo, item) {
  try {
    if (repo.forge === "gitlab") {
      const base = `${project(repo)}/merge_requests/${item.iid}`;
      const [events, approvals] = await Promise.all([
        json("glab", ["api", ...hostArgs(repo), `${base}/resource_label_events?per_page=100`]),
        json("glab", ["api", ...hostArgs(repo), `${base}/approvals`]).catch(() => null),
      ]);
      return gitlabHistory(events, approvals);
    }
    const [owner, ...rest] = repo.path.split("/");
    const data = await json("gh", ["api", "graphql", ...hostArgs(repo), "-f", `query=${TIMELINE}`,
      "-f", `owner=${owner}`, "-f", `name=${rest.join("/")}`, "-F", `number=${item.iid}`]);
    const nodes = data.data?.repository?.pullRequest?.timelineItems?.nodes;
    return Array.isArray(nodes) ? githubHistory(nodes) : null;
  } catch {
    return null;
  }
}

export function newMrUrl(repo, branch) {
  const b = encodeURIComponent(branch);
  if (repo.forge === "gitlab") return `https://${repo.host ?? "gitlab.com"}/${repo.path}/-/merge_requests/new?merge_request[source_branch]=${b}`;
  return `https://${repo.host ?? "github.com"}/${repo.path}/compare/${b}?expand=1`;
}
