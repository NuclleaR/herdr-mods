// The Files panel patch (nr-files): an Edit button in the preview header that
// opens the shown file in the text editor ($EDITOR), in a new tab, and a click
// on a file in the tree that shows it in nr-preview's viewer tab when nr-preview
// is installed (else the panel's own preview, as shipped). `herdr-mods` splices
// both calls into the shipped Files panel; editor.js is lib/editor.js, copied in.
import { h_flex } from "gpui-base";
import { notify, readTextFile, appHome, focused, run, checking } from "herdr";
import { openInEditor } from "./editor.js";

async function edit(root, file) {
  try {
    await openInEditor({ file, folder: root, place: "tab" });
  } catch (error) {
    notify({ title: "Could not open the editor", body: `${error}`, level: "error" });
  }
}

export function editButton(root, file, t) {
  return h_flex().id("files-edit").h(24).px(8).flex_none().items_center().rounded(6)
    .text_size(12).bg(t.chrome).text_color(t.muted).cursor_pointer()
    .hover(s => s.bg(t.hover))
    .on_click(() => edit(root, file))
    .child("Edit");
}

// Whether nr-preview is installed, read once when the panel loads.
let viewer = false;
if (!checking()) {
  readTextFile(`${appHome()}/mods/nr-preview/mod.json`)
    .then((text) => { viewer = Boolean(text); })
    .catch(() => { viewer = false; });
}

// A click on a file in the tree: true when nr-preview took it, false when the
// panel should show it itself.
export function openFile(root, on, path) {
  if (!viewer || !root) return false;
  try {
    run("tab.new", { name: path.split("/").pop(), mod: "nr-preview", props: { file: `${root}/${path}`, on: on ?? null, cwd: root, line: null, terminal: focused()?.terminal ?? null } });
    return true;
  } catch (error) {
    notify({ title: "Could not show the file", body: `${error}`, level: "error" });
    return false;
  }
}

// The panel follows the focused pane, and a mod tab (nr-preview) has no folder:
// the panel would jump to the space's folder. While a mod pane has focus in the
// same space, the last folder stands.
let last = null;
export function stickyLocation(now) {
  const f = focused();
  if (f?.pane && !f.terminal && last && last.space === now.space) return last;
  last = now;
  return now;
}
