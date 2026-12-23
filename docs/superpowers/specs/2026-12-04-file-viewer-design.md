# File viewer for Ctrl+click — design

Status: approved 2026-12-04 (approach A).

## Why

Ctrl+click on a path in a terminal shows the file with `bat` in a terminal tab
(`nr-micro`, since 2026-12-03). Selecting text in a terminal is awkward, and a
Markdown file reads as source, not as a document. The file is looked at, not
edited: editing has the Edit buttons and `$VISUAL`/`$EDITOR`.

What the selection is for: pasting it into the agent that printed the path, or
into a team chat.

## Goals

- Ctrl+click opens the file in a Herdr view in a new tab, read-only.
- Code: Herdr's own `Editor` (readonly), syntax colours, line numbers,
  selection and copy. A clicked `file:12` puts the cursor on line 12.
- Markdown opens as a rendered document; a Code button shows its source and
  back.
- **→ Agent** pastes the selection into the terminal where the path was
  clicked, as `path:12-20` and a fenced block, without Enter.
- Copy: Ctrl+C in the text (native). A Copy button copies the same text as
  → Agent.
- Search, since Herdr makes it cheap: a field in the header, Enter / Shift+Enter
  for the next and previous match, a count.
- Works for files on another machine (`readTextFile(path, { on })`): no `bat`
  needed anywhere.

## Non-goals

- Editing. Edit opens `$VISUAL`/`$EDITOR` as elsewhere.
- Images, PDF, HTML: binaries still go to Herdr's usual opener.
- Following changes on disk; a new click opens the file as it is now.

## Approaches

- **A. A view mod opened in a new tab (picked).** `tab.new {mod, props}`
  puts the view in a tab of its own, where the `bat` tab was. Native
  selection, copy and Markdown; works over ssh.
- B. The Files panel's preview (`nr-files` patch): narrow, and a patch on
  Herdr's code that breaks on its updates.
- C. Keep the terminal and add `glow` for Markdown: the selection stays a
  terminal selection, the thing being fixed.

## Design

- The mod `nr-micro` is renamed `nr-preview` (`hm add preview`), since it no
  longer has anything to do with micro (one install, switched by hand: no
  migration in `hm`). It gets a `main.js` (the view) beside `link.js`.
- `link.js` finds the file as now (the clicked path, then without trailing
  punctuation; a local file must be a text file) and runs
  `tab.new {name, mod: "nr-preview", props: {file, on, line, terminal}}`.
  `on` is the source's machine (null here), `terminal` the clicked terminal.
  A remote path may be relative: the view joins it to the source's folder
  (`props.cwd`) and tries it without trailing punctuation too.
- The view reads the file with `readTextFile`. More than 400 000 characters
  are cut, with a note, as Herdr's Files does. `\0` in the text: "not a text
  file".
- Header: file name, folder (dim), search field with "n/m", and buttons
  **Doc/Code** (Markdown only), **Copy**, **→ Agent** (while the source
  terminal is alive), **Edit** (`lib/editor.js`, in a new tab).
- Code mode: `EditorState` readonly; after the first frame the cursor goes to
  the clicked line's start, nothing selected, and the line sits mid-view.
  Search selects the match and brings it mid-view too. The editor has no
  scroll call and only scrolls a selection into sight, so the line half a view
  below is selected first, then the target (a selection shows only while the
  editor has focus, so during typing in Find only the bold line number marks it).
- Ctrl/Cmd+F focuses Find. The focused editor binds the chord itself and takes
  it before any key_down handler, so the viewer binds it with `cx.bind_keys` in
  the contexts `NrPreview`, `NrPreview > Input` and `NrPreview > Editor` to its
  own action `nr-preview-find`. New bindings need a Herdr restart to take hold.
- Doc mode: `TextView.markdown` selectable; matches are highlighted with
  `highlight_range`, the current one stronger. A TextView can't be scrolled
  to an offset, so a Markdown file clicked with a line opens in Code mode.
- The paste: lines from the selection's offsets (UTF-16, as `value()`),
  the path relative to the terminal's folder when it is under it. Written to
  the clipboard, the terminal focused, `terminal.paste`. hc has no "type
  without Enter", so the clipboard keeps the snippet (handy for the team chat).
- `ref` (from Search's Branches, 2026-12-09): `file` is relative to `cwd`,
  the text comes from `git show <ref>:<file>`, the header names the branch,
  no Edit.
- Pictures (the user, 2026-12-23; `picture.js`): by extension, `image()` instead
  of text. It draws only files under `~/.config/herdr-app`, so each is copied to
  `nr-preview-pictures/`, a remote one with `hc exec … cat` (binary-safe, unlike
  `exec`'s text), a branch's with `git show`. Herdr keeps a drawn picture in
  memory, so the copy is deleted 30 s after it is first shown and nothing piles up
  on the disk (the user; not RAM, macOS has no `$XDG_RUNTIME_DIR`). One left by a
  Herdr closed within those 30 s goes when the next preview opens. A new name
  per copy, so a changed picture is not taken from memory; on focus `cksum`
  decides whether to copy again. Fit is the default,
  Width scrolls (full-page screenshots). Edit, Copy, Find and → Agent are for text.
- Pure helpers (lines from offsets, matches, the snippet, trailing
  punctuation) in `text.js` with no Herdr import, tested with `node --test`.

## Left to the builder

Exact layout and sizes of the header; whether focusing the editor is needed
for a selection to scroll into view (try it in the app).
