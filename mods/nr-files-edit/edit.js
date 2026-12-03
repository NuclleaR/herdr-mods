// The Edit button in the preview header of nr-files: opens the shown file in
// the text editor ($EDITOR), in a new tab. `herdr-mods` splices the call into the
// header of the shipped Files panel; editor.js is lib/editor.js, copied in.
import { h_flex } from "gpui-base";
import { notify } from "herdr";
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
