const DAY = 86_400_000;

const latest = (times) => times.filter(Boolean).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? null;
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

export function gitlabHistory(labelEvents, approvals) {
  return {
    labels: (labelEvents ?? []).filter((e) => e.label?.name)
      .map((e) => ({ name: e.label.name, action: e.action, at: e.created_at })),
    approvedAt: latest((approvals?.approved_by ?? []).map((a) => a.approved_at)),
  };
}

const GITHUB_LABEL = { LabeledEvent: "add", UnlabeledEvent: "remove" };

export function githubHistory(nodes) {
  return {
    labels: (nodes ?? []).filter((n) => GITHUB_LABEL[n.__typename] && n.label?.name)
      .map((n) => ({ name: n.label.name, action: GITHUB_LABEL[n.__typename], at: n.createdAt })),
    approvedAt: latest((nodes ?? []).filter((n) => n.__typename === "PullRequestReview" && n.state === "APPROVED").map((n) => n.submittedAt)),
  };
}

export function enteredAt(column, history, createdAt) {
  if (!history) return null;
  const when = column.when ?? {};
  if (when.approved) return history.approvedAt;
  const last = (pick) => latest(history.labels.filter(pick).map((e) => e.at));
  if (when.label) return last((e) => e.action === "add" && same(e.name, when.label));
  const removed = column.move?.remove ?? [];
  return last((e) => e.action === "remove" && removed.some((r) => same(r, e.name))) ?? createdAt ?? null;
}

export function isStale(at, now, days) {
  if (!at || !days) return false;
  return now - Date.parse(at) >= days * DAY;
}
