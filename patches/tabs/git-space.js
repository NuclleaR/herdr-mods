import { checking, setShared } from "herdr";
import { askAgain } from "./ask-again.js";
import { execTool as exec } from "./exec-tool.js";
import { location } from "./repo-space.js";

const missingAgain = askAgain("worktrees", /\/\.git(\/|$)/);
const answers = new Map();
let published;

function publish(git) {
  const value = JSON.stringify(git);
  if (value === published) return;
  published = value;
  setShared("nr.git", git);
}

export function gitSpace(cx, repo) {
  const { cwd, on } = location();
  if (!cwd || checking()) return null;
  const key = JSON.stringify([cwd, on]);
  const retry = missingAgain(cx, key, { cwd, on }, answers.get(key) === null);
  if (!answers.has(key) || retry) {
    answers.set(key, undefined);
    cx.spawn(async (cx) => {
      try {
        const r = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on });
        answers.set(key, r.code === 0 ? { common: r.stdout.trim(), on } : null);
        cx.notify();
      } catch {
        answers.delete(key);
      }
    });
  }
  const git = answers.get(key);
  if (git && repo !== undefined) publish({ ...git, forge: repo || null });
  return git;
}
