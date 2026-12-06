import { appHome, exec, notify, readTextFile, window } from "herdr";
import { browserFor, launchArgs, parseRules } from "./link-rules.js";
import { execTool } from "./exec-tool.js";

export const linksFile = () => `${appHome()}/nr-links.json`;

let reported = null;

async function rules() {
  let text = null;
  try {
    text = await readTextFile(linksFile());
  } catch {}
  const { rules, error } = parseRules(text);
  if (error && error !== reported) notify({ title: "Link rules", body: error, level: "warning" });
  reported = error;
  return rules;
}

export async function browserCommand(url) {
  return browserFor(await rules(), url);
}

export async function launch(command, url) {
  const r = await exec("sh", launchArgs(command, url));
  if (r.code === 127) throw new Error(`${command[0]} is not installed`);
  if (r.code !== 0) throw new Error(r.stderr.trim() || `${command[0]} exited with ${r.code}`);
}

export async function openUrl(url) {
  const command = await browserCommand(url);
  if (command) {
    try {
      await launch(command, url);
      return;
    } catch (error) {
      notify({ title: `Could not start ${command[0]}`, body: `${error.message}. Opening it in the default browser.`, level: "warning" });
    }
  }
  const opener = window()?.platform === "macos" ? "open" : "xdg-open";
  try {
    await execTool(opener, [url]);
  } catch (error) {
    notify({ title: "Could not open the link", body: `${error}`, level: "error" });
  }
}
