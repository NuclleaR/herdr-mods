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

let viewer = false;
if (!checking()) {
  readTextFile(`${appHome()}/mods/nr-preview/mod.json`)
    .then((text) => { viewer = Boolean(text); })
    .catch(() => { viewer = false; });
}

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

let last = null;
export function stickyLocation(now) {
  const f = focused();
  if (f?.pane && !f.terminal && last && last.space === now.space) return last;
  last = now;
  return now;
}
