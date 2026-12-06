import { View, div } from "gpui-kit";
import { closeOverlay, notify, props, spaces, window } from "herdr";
import { linksFile } from "./open-link.js";
import { openInEditor } from "./editor.js";
import { execTool } from "./exec-tool.js";

async function editRules() {
  const file = linksFile(), folder = file.slice(0, file.lastIndexOf("/"));
  if (!spaces().find((s) => s.active)?.machine) {
    await openInEditor({ file, folder, place: "tab" });
    return;
  }
  const [opener, ...args] = window()?.platform === "macos" ? ["open", "-t"] : ["xdg-open"];
  const r = await execTool(opener, [...args, file]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || `${opener} exited with ${r.code}`);
}

export default class LinkRules extends View {
  init(_props, cx) {
    const overlay = props()?.overlay;
    if (!overlay) return;
    cx.spawn(async () => {
      try {
        await editRules();
      } catch (error) {
        notify({ title: "Could not open nr-links.json", body: `${error.message ?? error}`, level: "error" });
      }
      closeOverlay(overlay);
    });
  }

  render() {
    return div();
  }
}
