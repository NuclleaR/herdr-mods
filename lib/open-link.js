// Opening a link in the browser nr-links.json picks for its host, else in the
// system's default one. Used by nr-links for Ctrl+click in terminals and by
// nr-prs' ↗ button, so the rules apply with either mod alone. Herdr refuses an
// import from outside a mod's folder, so each gets its own copy, with
// link-rules.js and exec-tool.js. Browsers start on this computer, also for a
// terminal on another machine. Without nr-links.json every link goes to the
// default browser.
import { appHome, exec, notify, readTextFile, window } from "herdr";
import { browserFor, launchArgs, parseRules } from "./link-rules.js";
import { execTool } from "./exec-tool.js";

/** The rules file: `hm links` and the tab bar's Links button open it. */
export const linksFile = () => `${appHome()}/nr-links.json`;

let reported = null;

// Read on every click, so an edit to the file applies at once. A problem with it
// is told once, not on every click.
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

/** The browser command nr-links.json gives this URL, null for the system's default. */
export async function browserCommand(url) {
  return browserFor(await rules(), url);
}

/** Starts it in the background; throws when it is not installed or did not start. */
export async function launch(command, url) {
  const r = await exec("sh", launchArgs(command, url));
  if (r.code === 127) throw new Error(`${command[0]} is not installed`);
  if (r.code !== 0) throw new Error(r.stderr.trim() || `${command[0]} exited with ${r.code}`);
}

/** For a panel's button: the configured browser, else (or when it fails) the default one. */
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
