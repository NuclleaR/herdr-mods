import { View, div, image } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, TextView, InputState, Input } from "gpui-base";
import { appHome, exec, props, readTextFile, theme, settings, terminals, panes, focused, run, notify, checking } from "herdr";
import { openInEditor } from "./editor.js";
import { execTool } from "./exec-tool.js";
import { publishFolder } from "./pane-folder.js";
import { SIGN, SWEEP, fetchArgs } from "./picture.js";
import {
  candidates, absolute, relative, extension, isMarkdown, isPicture, lineOf, lineRange, matches, nextMatch, snippet,
} from "./text.js";

const MOST = 400000;
const PICTURES = "nr-preview-pictures";
const DRAWN = 30000;
let keysBound = false;
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", cjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html", md: "markdown", mdx: "markdown" };

export default class Viewer extends View {
  init(_props, cx) {
    this.p = props() ?? {};
    this.path = null;
    this.text = null;
    this.cut = false;
    this.note = "Loading…";
    this.code = null;
    this.picture = null;
    this.showPicture = false;
    this.wide = this.p.wide === true;
    this.doc = false;
    this.docSelection = null;
    this.found = [];
    this.at = -1;
    this.copied = false;
    this.handle = cx.focus_handle();
    this.find = InputState.new({ placeholder: "Find" });
    this.find.on("change", (_e, cx) => { this.search(cx); cx.notify(); });
    this.find.on("submit", (e, cx) => { this.step(Boolean(e.shift), cx); cx.notify(); });
    if (!keysBound) {
      cx.bind_keys(["ctrl-f", "cmd-f"].flatMap((keystroke) =>
        ["NrPreview", "NrPreview > Input", "NrPreview > Editor"].map((context) => ({ keystroke, action: "nr-preview-find", context }))));
      keysBound = true;
    }
    if (checking() || !this.p.file) { this.note = "No file"; return; }
    this.named = false;
    exec("sh", ["-c", SWEEP, "sh", `${appHome()}/${PICTURES}`]).catch(() => {});
    this.wasFocused = true;
    cx.spawn(async (cx) => { await this.load(cx); cx.notify(); });
    cx.timer.every(300, (cx) => this.onFocus(cx));
  }

  onFocus(cx) {
    const own = this.paneId ? panes().find((p) => p.pane === this.paneId) : null;
    const now = Boolean(own?.focused);
    const gained = now && !this.wasFocused;
    this.wasFocused = now;
    if (!gained || this.p.ref || this.reloading) return;
    this.reloading = true;
    cx.spawn(async (cx) => {
      try { await this.reload(cx); } finally { this.reloading = false; }
      cx.notify();
    });
  }

  async reload(cx) {
    if (!this.path) { this.missing = null; await this.load(cx); return; }
    if (isPicture(this.path)) {
      const sign = await this.sign(this.path).catch(() => null);
      if (sign && sign !== this.picture?.sign) await this.fetchPicture(this.path, sign);
      if (this.text === null) return;
    }
    let text = null;
    try { text = await readTextFile(this.path, { on: this.p.on }); } catch { text = null; }
    if (text === null || text.includes("\0")) return;
    this.cut = text.length > MOST;
    const next = this.cut ? text.slice(0, MOST) : text;
    if (next === this.text) return;
    this.text = next;
    if (this.code) {
      const r = this.code.selected_range();
      this.code.set_value(next);
      const at = Math.min(r.start, next.length);
      this.code.set_selected_range({ start: at, end: Math.min(Math.max(r.end, at), next.length) });
    }
    this.search();
  }

  namePane() {
    if (this.named || checking() || !this.path) return;
    const f = focused();
    const pane = panes().find((p) => p.pane === (props()?.pane ?? f?.pane) && p.mod === "nr-preview");
    if (!pane) return;
    this.named = true;
    this.paneId = pane.pane;
    publishFolder(pane.pane, this.p.cwd || this.path.slice(0, this.path.lastIndexOf("/")) || null, this.p.on ?? null);
    if (pane.name) return;
    try { run("pane.rename", { pane: pane.pane, name: relative(this.path, this.p.cwd) }); } catch {}
  }

  async load(cx) {
    const { file, on, cwd, line, ref } = this.p;
    const tries = ref ? [file] : on ? candidates(absolute(file, cwd)) : [file];
    for (const path of tries) {
      if (isPicture(path)) {
        let sign = null;
        try { sign = ref ? ref : await this.sign(path); } catch (error) { this.note = `Could not read ${path}: ${error.message ?? error}`; return; }
        if (!sign) continue;
        this.path = path;
        await this.fetchPicture(path, sign);
        this.showPicture = !line;
        if (extension(path) !== "svg") { this.showPicture = true; return; }
      }
      let text = null;
      try { text = ref ? await this.fromRef(ref, path) : await readTextFile(path, { on }); } catch { text = null; }
      if (text === null) continue;
      this.path = path;
      if (text.includes("\0")) { this.note = `${path} is not a text file`; return; }
      this.cut = text.length > MOST;
      this.text = this.cut ? text.slice(0, MOST) : text;
      this.note = null;
      break;
    }
    if (this.text === null) { this.note = null; this.missing = { path: ref ? `${ref}:${file}` : tries[tries.length - 1], on }; return; }
    this.doc = isMarkdown(this.path) && !line;
    if (this.showPicture) return;
    const at = (r) => ({ start: r.start, end: r.start });
    if (!this.doc) this.showCode(line ? at(lineRange(this.text, line)) : null, cx);
  }

  async sign(path) {
    const r = await exec("sh", ["-c", SIGN, "sh", path], { on: this.p.on });
    return r.code === 0 ? r.stdout.trim() : null;
  }

  async fetchPicture(path, sign) {
    const { on, ref, cwd } = this.p;
    const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension(path)}`;
    let error = null;
    try {
      const r = await exec("sh", fetchArgs({ path, on, ref, cwd, dest: `${appHome()}/${PICTURES}/${name}` }), { timeout: 600000 });
      if (r.code !== 0) error = r.stderr.trim() || `exit ${r.code}`;
    } catch (e) {
      error = `${e.message ?? e}`;
    }
    if (error === null) this.picture = { src: `${PICTURES}/${name}`, sign, drawn: false };
    else this.note = `Could not read ${path}: ${error}`;
  }

  dropCopy(cx) {
    const { picture } = this;
    if (picture.drawn) return;
    picture.drawn = true;
    cx.timer.after(DRAWN, () => { exec("rm", ["-f", `${appHome()}/${picture.src}`]).catch(() => {}); });
  }

  async fromRef(ref, file) {
    const r = await execTool("git", ["show", `${ref}:${file}`], { cwd: this.p.cwd, on: this.p.on });
    return r.code === 0 ? r.stdout : null;
  }

  makeCode() {
    if (this.code) return this.code;
    const t = theme(), s = settings(), ext = extension(this.path);
    this.code = EditorState.new({
      language: LANG[ext] ?? (ext || "txt"), readonly: true, value: this.text,
      font_family: s.font_family, soft_wrap: isMarkdown(this.path),
      syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 },
    });
    return this.code;
  }

  showCode(range, cx) {
    this.doc = false;
    this.makeCode();
    if (range) cx.timer.after(50, (cx) => this.reveal(range, cx, true));
  }

  reveal(range, cx, focus = false) {
    const below = lineRange(this.text, lineOf(this.text, range.start) + Math.max(1, Math.floor((this.rows ?? 30) / 2))).start;
    this.code?.set_selected_range({ start: below, end: below });
    cx.timer.after(30, (cx) => { this.code?.set_selected_range(range); if (focus) this.code?.focus(); cx.notify(); });
  }

  close() { this.code?.release(); this.code = null; }

  selection() {
    if (this.text === null) return null;
    if (!this.doc && this.code) {
      const r = this.code.selected_range();
      if (r.start === r.end) return null;
      const text = this.text.slice(r.start, r.end);
      return { text, from: lineOf(this.text, r.start), to: lineOf(this.text, r.end - (text.endsWith("\n") ? 1 : 0)) };
    }
    const s = this.docSelection;
    if (!s) return null;
    if (!s.range) return { text: s.text, from: null, to: null };
    return { text: this.text.slice(s.range.start, s.range.end), from: lineOf(this.text, s.range.start), to: lineOf(this.text, s.range.end) };
  }

  snippet() {
    const s = this.selection();
    return snippet({ path: relative(this.path, this.p.cwd), text: s?.text ?? "", from: s?.from, to: s?.to });
  }

  terminalAlive() {
    const want = this.p.terminal;
    return Boolean(want) && terminals().some((t) => t.address === want);
  }

  toAgent(cx) {
    if (!this.terminalAlive()) {
      notify({ title: "The terminal is gone", body: "The snippet is copied instead.", level: "warning" });
      cx.write_to_clipboard(this.snippet());
      return;
    }
    cx.write_to_clipboard(this.snippet());
    run("pane.focus", { terminal: this.p.terminal });
    run("terminal.paste");
  }

  splitTarget() {
    const own = panes().find((p) => p.pane === (props()?.pane ?? focused()?.pane) && p.mod === "nr-preview");
    const host = this.p.terminal ? panes().find((p) => p.terminal === this.p.terminal) : null;
    return own && host && own.tab !== host.tab ? { own, host } : null;
  }

  splitRight() {
    const target = this.splitTarget();
    if (!target) return;
    const { own, host } = target;
    const r = !this.doc && this.code ? this.code.selected_range() : null;
    const { file, on, cwd, ref, terminal } = this.p;
    try {
      run("pane.focus", { pane: host.pane });
      run("pane.split", {
        pane: host.pane, direction: "right", mod: "nr-preview",
        props: { file, on: on ?? null, cwd: cwd ?? null, ref: ref ?? null, terminal, wide: this.wide, line: r ? lineOf(this.text, r.start) : null },
      });
      if (panes().filter((p) => p.tab === own.tab).length > 1) run("pane.close", { pane: own.pane });
      else run("tab.close", { id: own.tab });
    } catch (error) {
      notify({ title: "Could not open the split", body: `${error}`, level: "error" });
    }
  }

  copy(cx) {
    cx.write_to_clipboard(this.snippet());
    this.copied = true;
    cx.timer.after(1200, (cx) => { this.copied = false; cx.notify(); });
  }

  edit() {
    const r = !this.doc && this.code ? this.code.selected_range() : null;
    openInEditor({
      file: this.path, folder: this.p.cwd ?? undefined, place: "tab", machine: this.p.on ?? null,
      line: r ? lineOf(this.text, r.start) : undefined,
    }).catch((error) => notify({ title: "Could not open the editor", body: `${error}`, level: "error" }));
  }

  vscode() {
    const r = !this.doc && this.code ? this.code.selected_range() : null;
    const at = `${this.path}${r ? `:${lineOf(this.text, r.start)}` : ""}`;
    const args = [...(this.p.on ? ["--remote", `ssh-remote+${this.p.on}`] : []), ...(this.p.cwd ? [this.p.cwd] : []), "--goto", at];
    execTool("code", args)
      .then((res) => { if (res.code !== 0) notify({ title: "VS Code could not open the file", body: res.stderr.trim() || at, level: "error" }); })
      .catch((error) => notify({ title: "Could not start VS Code", body: `${error}`, level: "error" }));
  }

  search(cx) {
    this.found = this.text === null ? [] : matches(this.text, this.find.value());
    const from = !this.doc && this.code ? this.code.selected_range().start : 0;
    this.at = nextMatch(this.found, from);
    if (this.at >= 0 && !this.doc && cx) this.reveal(this.found[this.at], cx);
  }

  step(back, cx) {
    if (!this.found.length) return;
    if (this.doc) { this.showCode(this.found[this.at], cx); return; }
    this.at = (this.at + (back ? -1 : 1) + this.found.length) % this.found.length;
    this.reveal(this.found[this.at], cx);
  }

  button(id, label, action, t, on = false) {
    return h_flex().id(id).h(24).px(8).flex_none().items_center().rounded(6).text_size(12).cursor_pointer()
      .text_color(on ? t.foreground : t.muted).when(on, (e) => e.bg(t.raised))
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { action(cx); cx.notify(); })
      .child(label);
  }

  body(t, cx) {
    if (this.missing) {
      const { path, on } = this.missing;
      return v_flex().p(16).gap(6)
        .child(div().text_size(15).font_medium().text_color(t.foreground).child(`File not found${on ? ` on ${on}` : ""}`))
        .child(div().text_size(12).text_color(t.dim).child(path));
    }
    if (this.showPicture && this.picture) {
      this.dropCopy(cx);
      const picture = image(this.picture.src);
      if (!this.wide) return div().flex_1().min_h(0).p(12).flex().items_center().justify_center().child(picture.max_w_full().max_h_full());
      return div().id("viewer-picture").flex_1().min_h(0).p(12).overflow_y_scrollbar().child(picture.w_full());
    }
    if (this.text === null || this.showPicture) return div().p(16).text_color(t.dim).child(this.note ?? "");
    if (this.doc) {
      let view = TextView.markdown("viewer-md", this.text).selectable(true).scrollable(true).raw_html(false)
        .on_selection_change((s, cx) => { this.docSelection = s; cx.notify(); });
      this.found.forEach((m, i) => { view = view.highlight_range(m.start, m.end, i === this.at ? t.accent : t.selection); });
      return view.flex_1().min_h(0).px(24).py(16).text_color(t.foreground).text_size(14);
    }
    const s = settings();
    return Editor.new(this.makeCode()).font_family(s.font_family).text_size(s.font_size).flex_1().min_h(0);
  }

  render(cx) {
    this.namePane();
    const t = theme(), md = this.path && isMarkdown(this.path), pic = this.showPicture, alive = this.terminalAlive();
    this.rows = Math.floor((window.viewport_size().height - 120) / window.line_height());
    const name = this.path ?? this.p.file ?? "";
    const count = this.find.value() ? (this.found.length ? `${this.at + 1}/${this.found.length}` : "0") : "";
    return v_flex().id("viewer").track_focus(this.handle).key_context("NrPreview")
      .on_action("nr-preview-find", (_e, cx) => { this.find.focus(); cx.notify(); }).size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
      .on_key_down((e, cx) => {
        if (e.keystroke === "ctrl-f" || e.keystroke === "cmd-f") { this.find.focus(); cx.stop_propagation(); }
        else if (e.key === "escape" && this.find.value()) { this.find.set_value(""); this.search(); this.code?.focus(); cx.stop_propagation(); cx.notify(); }
      })
      .child(h_flex().h(36).flex_none().px(10).gap(6).items_center().border_b(1).border_color(t.border).bg(t.chrome)
        .child(div().flex_none().font_medium().child(name.split("/").pop()))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim)
          .child([this.p.ref, this.p.on, this.cut ? "cut at 400 000 characters" : null].filter(Boolean).join(" · ")))
        .when(pic && Boolean(this.picture), (e) => e.child(h_flex().flex_none().gap(2)
          .child(this.button("viewer-fit", "Fit", () => { this.wide = false; }, t, !this.wide))
          .child(this.button("viewer-wide", "Width", () => { this.wide = true; }, t, this.wide))))
        .when(Boolean(this.picture) && this.text !== null, (e) => e.child(h_flex().flex_none().gap(2)
          .child(this.button("viewer-image", "Image", () => { this.showPicture = true; }, t, pic))
          .child(this.button("viewer-source", "Code", (cx) => { this.showPicture = false; this.showCode(null, cx); }, t, !pic))))
        .when(this.text !== null && !pic, (e) => e
          .child(h_flex().w(200).h(24).flex_none().px(8).gap(6).items_center().rounded(6).border_1().border_color(t.border).bg(t.background)
            .child(Input.new(this.find).flex_1().text_size(12))
            .child(div().flex_none().text_size(11).text_color(t.dim).child(count)))
          .when(Boolean(md), (e) => e.child(h_flex().flex_none().gap(2)
            .child(this.button("viewer-doc", "Doc", () => { this.doc = true; }, t, this.doc))
            .child(this.button("viewer-code", "Code", (cx) => this.showCode(null, cx), t, !this.doc))))
          .child(this.button("viewer-copy", this.copied ? "Copied" : "Copy", (cx) => this.copy(cx), t))
          .when(alive, (e) => e.child(this.button("viewer-agent", "→ Agent", (cx) => this.toAgent(cx), t)))
          .when(!this.p.ref, (e) => e.child(this.button("viewer-edit", "Edit", () => this.edit(), t))))
        .when((this.text !== null || Boolean(this.picture)) && Boolean(this.splitTarget()), (e) => e
          .child(this.button("viewer-split", "⇥ Split right", () => this.splitRight(), t)))
        .when((this.text !== null || Boolean(this.picture)) && !this.p.ref, (e) => e
          .child(this.button("viewer-vscode", "VS Code", () => this.vscode(), t))))
      .child(this.body(t, cx));
  }
}
