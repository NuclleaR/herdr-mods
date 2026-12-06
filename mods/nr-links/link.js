import { notify } from "herdr";
import { browserCommand, launch } from "./open-link.js";

export async function handleLink(click) {
  if (click.link.kind !== "url") return "pass";
  const command = await browserCommand(click.link.url);
  if (!command) return "pass";
  try {
    await launch(command, click.link.url);
    return "handled";
  } catch (error) {
    notify({ title: `Could not start ${command[0]}`, body: `${error.message}. Opening it in the default browser.`, level: "warning" });
    return "pass";
  }
}
