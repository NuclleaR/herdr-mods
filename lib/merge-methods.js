export const MERGE_METHOD = "nr.prs.mergeMethod";

export const GITHUB_READY = new Set(["CLEAN", "HAS_HOOKS", "UNSTABLE"]);
const CAN_WRITE = new Set(["ADMIN", "MAINTAIN", "WRITE"]);

const commitsText = (n) => (n == null ? "The commits" : `The ${n} commit${n === 1 ? "" : "s"}`);

export const MERGE_METHODS = {
  merge: {
    button: "Merge pull request", title: "Create a merge commit",
    description: () => "All commits from this branch will be added to the base branch via a merge commit.",
  },
  squash: {
    button: "Squash and merge", title: "Squash and merge",
    description: (n) => `${commitsText(n)} from this branch will be combined into one commit in the base branch.`,
  },
  rebase: {
    button: "Rebase and merge", title: "Rebase and merge",
    description: (n) => `${commitsText(n)} from this branch will be rebased and added to the base branch.`,
  },
};

export function githubMethods(repo) {
  if (!CAN_WRITE.has(repo?.viewerPermission)) return [];
  return [repo.mergeCommitAllowed && "merge", repo.squashMergeAllowed && "squash", repo.rebaseMergeAllowed && "rebase"].filter(Boolean);
}

export function pickMethod(methods, remembered) {
  return methods.includes(remembered) ? remembered : methods[0];
}
