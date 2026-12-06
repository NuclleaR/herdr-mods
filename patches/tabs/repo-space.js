import { checking, focused, panes, setShared, spaces } from "herdr";
import { execTool as exec } from "./exec-tool.js";

const answers = new Map();
let published;

export function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}

function parseOrigin(url) {
  const match = /^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^/:]+)(?::\d+)?[:/](.+?)(?:\.git)?\/?$/.exec(url.trim());
  if (!match) return null;
  const [, host, path] = match;
  const forge = /gitlab/i.test(host) ? "gitlab" : /github/i.test(host) ? "github" : null;
  return forge && { forge, host: host.includes(".") ? host : null, path };
}

function publish(repo) {
  const value = JSON.stringify(repo);
  if (value === published) return;
  published = value;
  setShared("nr.repo", repo);
}

export function repoSpace(cx) {
  const { cwd, on } = location();
  if (!cwd || checking()) return null;
  const key = JSON.stringify([cwd, on]);
  if (!answers.has(key)) {
    answers.set(key, undefined);
    cx.spawn(async (cx) => {
      try {
        const r = await exec("git", ["remote", "get-url", "origin"], { cwd, on });
        answers.set(key, r.code === 0 ? parseOrigin(r.stdout) : null);
        cx.notify();
      } catch {
        answers.delete(key);
      }
    });
  }
  const repo = answers.get(key);
  if (repo) publish(repo);
  return repo;
}
