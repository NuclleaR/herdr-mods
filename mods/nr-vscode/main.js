import { View, div } from "gpui-kit";
import { closeOverlay, focused, notify, props, spaces } from "herdr";
import { execTool } from "./exec-tool.js";
import { folderOf } from "./pane-folder.js";

function fail(title, body) {
  notify({ title, body, level: "error" });
}

async function openFocusedFolder() {
  const now = focused();
  const space = spaces().find((s) => s.id === now?.space);
  const own = now?.pane ? folderOf(now.pane) : null;
  const folder = own?.cwd || now?.cwd || space?.folder;
  const machine = own?.cwd ? own.on ?? space?.machine : space?.machine;
  if (!folder) {
    fail("Open in VS Code", "The focused pane has no folder.");
    return;
  }

  const args = machine
    ? ["--remote", `ssh-remote+${machine}`, folder]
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
