import { View, div } from "gpui-kit";
import { closeOverlay, focused, notify, props, spaces } from "herdr";
import { execTool } from "./exec-tool.js";

function fail(title, body) {
  notify({ title, body, level: "error" });
}

async function openFocusedFolder() {
  const now = focused();
  const space = spaces().find((s) => s.id === now?.space);
  const folder = now?.cwd || space?.folder;
  if (!folder) {
    fail("Open in VS Code", "The focused pane has no folder.");
    return;
  }

  const args = space?.machine
    ? ["--remote", `ssh-remote+${space.machine}`, folder]
    : [folder];

  try {
    const result = await execTool("code", args);
    if (result.code !== 0) {
      fail("VS Code could not open the folder", result.stderr.trim() || folder);
    }
  } catch (error) {
    fail("Could not start VS Code", `${error}`);
  }
}

export default class OpenInVscode extends View {
  init(_props, cx) {
    const overlay = props()?.overlay;
    if (!overlay) return;
    cx.spawn(async () => {
      await openFocusedFolder();
      closeOverlay(overlay);
    });
  }

  render() {
    return div();
  }
}
