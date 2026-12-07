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

export const checkState = (check) => {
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
