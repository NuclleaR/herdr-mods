// Go to file, like VS Code's Quick Open. Opened as a popup (`mod.open:nr-quick-open`,
// Alt+F in keys.json). Lists the project's files with `rg --files` on the space's
// machine, filters them fuzzily as you type and previews the selected one
// (Markdown rendered, anything else as highlighted source).
// ↑/↓ pick, Enter opens in micro (split below), Ctrl+Enter in VS Code, Esc closes.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Editor, EditorState, TextView } from "gpui-base";
import { checking, closeOverlay, focused, notify, panes, props, readTextFile, settings, spaces, theme } from "herdr";
import { openInMicro } from "./micro.js";
import { execTool } from "./exec-tool.js";

const ROW = 30;
const BODY = 540; // px of list and preview under the search field
const SHOWN = 200; // rows drawn at most; the count line says how many matched
const PREVIEW_BYTES = 200000;
// Shown rendered rather than as source
const MARKDOWN = new Set(["md", "markdown"]);
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };

// Where the focused pane is, the same way the shipped Files panel works it out.
function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}

// Subsequence match: every query character in order. Runs of consecutive
// characters, starts of path segments and words, and hits in the file name
// score higher; shorter paths win ties. The best placement of the characters
// is searched for (dynamic programming), not just the leftmost one.
const NONE = -Infinity;
function match(query, path) {
  const q = query.toLowerCase(), p = path.toLowerCase(), n = p.length, m = q.length;
  // Cheap reject first: most paths do not contain the query at all
  for (let i = 0, j = 0; j < m; i++) {
    if (i === n) return null;
    if (p[i] === q[j]) j++;
  }
  const base = p.lastIndexOf("/") + 1;
  const bonus = (i) => 1 + (i === 0 || "/-_. ".includes(p[i - 1]) ? 3 : 0) + (i >= base ? 2 : 0);
  // best[j][i]: best score with q[j] placed at p[i]; from[j][i]: where q[j-1] went
  const best = [], from = [];
  for (let j = 0; j < m; j++) {
    best.push(new Array(n).fill(NONE));
    from.push(new Array(n).fill(-1));
    let runMax = NONE, runAt = -1; // best of row j-1 over positions < i-1
    for (let i = j; i < n; i++) {
      if (j > 0 && i >= 2 && best[j - 1][i - 2] > runMax) { runMax = best[j - 1][i - 2]; runAt = i - 2; }
      if (p[i] !== q[j]) continue;
      if (j === 0) { best[0][i] = bonus(i); continue; }
      const joined = best[j - 1][i - 1] === NONE ? NONE : best[j - 1][i - 1] + 5;
      if (joined === NONE && runMax === NONE) continue;
      if (joined >= runMax) { best[j][i] = joined + bonus(i); from[j][i] = i - 1; }
      else { best[j][i] = runMax + bonus(i); from[j][i] = runAt; }
    }
  }
  let end = -1;
  for (let i = 0; i < n; i++) if (best[m - 1][i] !== NONE && (end < 0 || best[m - 1][i] > best[m - 1][end])) end = i;
  if (end < 0) return null;
  const hits = [];
  for (let j = m - 1, i = end; j >= 0; i = from[j][i], j--) hits.unshift(i);
  return { path, hits, score: best[m - 1][end] - n / 100 };
}

export default class QuickOpen extends View {
  init(_props, cx) {
    this.files = [];
    this.results = [];
    this.total = 0;
    this.at = 0;
    this.error = null;
    this.loading = true;
    this.listHeight = BODY;
    this.preview = { path: null, code: null, markdown: null, note: null };
    this.request = 0;
    this.handle = cx.focus_handle();

    this.input = InputState.new({ placeholder: "Go to file…" });
    this.input.on("change", (_e, cx) => {
      this.filter();
      this.at = 0;
      this.showPreview(cx);
      cx.notify();
    });
    this.input.on("submit", (e) => this.open(this.results[this.at]?.path, e.secondary ? "vscode" : "micro"));
    this.input.focus();

    const { cwd, on } = location();
    this.on = on;
    if (!props()?.overlay || checking()) return;
    cx.timer.after(600, () => this.input.focus());
    if (!cwd) {
      this.error = "The focused pane has no folder";
      this.loading = false;
      return;
    }
    cx.spawn(async (cx) => {
      try {
        const top = await execTool("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        this.root = top?.code === 0 ? top.stdout.trim() : cwd;
        const r = await execTool("rg", ["--files"], { cwd: this.root, on });
        if (r.code !== 0 && !r.stdout) throw new Error(r.stderr.trim() || `rg exited with ${r.code}`);
        this.files = r.stdout.split("\n").filter(Boolean).sort((a, b) => a.length - b.length || a.localeCompare(b));
        this.filter();
        this.showPreview(cx);
      } catch (error) {
        this.error = `Could not list files: ${error.message ?? error}`;
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  filter() {
    const q = this.input.value().replace(/\s+/g, "");
    const found = q ? this.files.map((f) => match(q, f)).filter(Boolean).sort((a, b) => b.score - a.score) : this.files.map((path) => ({ path, hits: [] }));
    this.total = found.length;
    this.results = found.slice(0, SHOWN);
  }

  close() {
    this.preview.code?.release();
    closeOverlay(props().overlay);
  }

  open(path, how) {
    if (!path) return;
    const root = this.root, on = this.on;
    this.close();
    if (how === "micro") {
      openInMicro({ file: path, folder: root }).catch((error) =>
        notify({ title: "Could not open micro", body: `${error}`, level: "error" }));
      return;
    }
    const args = on ? ["--remote", `ssh-remote+${on}`, root, `${root}/${path}`] : [root, `${root}/${path}`];
    execTool("code", args)
      .then((r) => { if (r.code !== 0) notify({ title: "VS Code could not open the file", body: r.stderr.trim() || path, level: "error" }); })
      .catch((error) => notify({ title: "Could not start VS Code", body: `${error}`, level: "error" }));
  }

  showPreview(cx) {
    const path = this.results[this.at]?.path ?? null;
    if (path === this.preview.path) return;
    this.preview.code?.release();
    this.preview = { path, code: null, markdown: null, note: path ? "Loading…" : null };
    if (!path) return;
    const request = ++this.request, root = this.root, on = this.on;
    cx.spawn(async (cx) => {
      let note = null, code = null, markdown = null;
      try {
        const text = await readTextFile(`${root}/${path}`, { on });
        if (text === null) note = "This file is no longer available";
        else if (text.includes("\0")) note = "Binary file · no preview";
        else {
          const t = theme(), ext = path.includes(".") ? path.split(".").pop().toLowerCase() : "txt";
          const value = text.length > PREVIEW_BYTES ? text.slice(0, PREVIEW_BYTES) + "\n\n… (file truncated)" : text;
          if (MARKDOWN.has(ext)) markdown = value;
          else code = EditorState.new({
            language: LANG[ext] ?? ext, readonly: true, value,
            syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 },
          });
        }
      } catch {
        note = "Cannot preview this file";
      }
      // A newer selection won meanwhile: its preview is the one to keep.
      if (request !== this.request) { code?.release(); return; }
      this.preview = { path, code, markdown, note };
      cx.notify();
    });
  }

  move(by, cx) {
    if (!this.results.length) return;
    this.at = (this.at + by + this.results.length) % this.results.length;
    this.showPreview(cx);
  }

  // The path with the matched characters highlighted, the file name brighter
  // than its folder.
  label(r, t, on) {
    const base = r.path.lastIndexOf("/") + 1, hits = new Set(r.hits), parts = [];
    let run = "", runHit = false, runBase = false;
    const flush = () => {
      if (!run) return;
      parts.push(div().flex_none().when(runHit, (d) => d.text_color(t.accent).font_semibold())
        .when(!runHit, (d) => d.text_color(runBase || on ? t.foreground : t.dim)).child(run));
      run = "";
    };
    for (let i = 0; i < r.path.length; i++) {
      const hit = hits.has(i), inBase = i >= base;
      if (hit !== runHit || inBase !== runBase) flush();
      runHit = hit;
      runBase = inBase;
      run += r.path[i];
    }
    flush();
    return h_flex().flex_1().min_w(0).overflow_hidden().children(parts);
  }

  render() {
    const t = theme();
    const visible = Math.max(1, Math.floor(this.listHeight / ROW));
    const start = Math.max(0, Math.min(this.at - visible + 1, this.results.length - visible));
    const rows = this.results.slice(start, start + visible);
    const status = this.error ?? (this.loading ? "Listing files…" : this.total > SHOWN ? `${SHOWN} of ${this.total}` : `${this.total} files`);
    const font = this.preview.code ? settings() : null;

    return v_flex()
      .id("quick-open")
      .track_focus(this.handle)
      .size_full()
      .min_h(0)
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => {
        const k = e.key;
        if (k === "escape") return this.close();
        if (k === "down") this.move(1, cx);
        else if (k === "up") this.move(-1, cx);
        else if (k === "pagedown") this.move(Math.min(visible, this.results.length - 1 - this.at), cx);
        else if (k === "pageup") this.move(-Math.min(visible, this.at), cx);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Go to file"))
        .child(div().text_size(11).text_color(t.dim).child("Enter micro · Ctrl+Enter VS Code"))
        .child(div().id("quick-open-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.close()).child("Esc")))
      .child(h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
        .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.dim))
        .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground))
        .child(div().flex_none().text_size(11).text_color(this.error ? t.blocked : t.dim).child(status)))
      // A popup takes the height of its content, so the body needs its own
      .child(h_flex().h(BODY).flex_none().gap(10)
        .child(v_flex().id("quick-open-list").w(400).flex_none().h_full().min_h(0).overflow_hidden()
          .on_size_change((size, cx) => {
            const h = size.height / settings().zoom;
            if (Math.abs(h - this.listHeight) >= 1) { this.listHeight = h; cx.notify(); }
          })
          .on_scroll_wheel((e, cx) => { this.move(e.delta.y < 0 ? 1 : -1, cx); cx.notify(); })
          .children(rows.map((r, i) => {
            const index = start + i, on = index === this.at;
            return h_flex().id(`qo-${index}`).h(ROW).flex_none().px(10).items_center().rounded(7).cursor_pointer()
              .when(on, (el) => el.bg(t.hover))
              .hover((s) => s.bg(t.hover))
              .on_click((_e, cx) => { this.at = index; this.showPreview(cx); cx.notify(); })
              .child(this.label(r, t, on));
          })))
        .child(v_flex().flex_1().h_full().min_w(0).min_h(0).rounded(8).overflow_hidden().border_1().border_color(t.border).bg(t.background)
          .child(this.preview.code
            ? Editor.new(this.preview.code).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0)
            : this.preview.markdown !== null
              ? TextView.markdown("quick-open-md", this.preview.markdown).scrollable(true).selectable(true).flex_1().min_h(0).p(12).text_color(t.foreground)
              : div().p(12).text_color(t.dim).child(this.preview.note ?? ""))));
  }
}
