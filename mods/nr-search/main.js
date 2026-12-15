import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Editor, EditorState } from "gpui-base";
import { checking, closeOverlay, exec, focused, nextCommand, panes, props, readTextFile, run, settings, setShared, shared, spaces, theme } from "herdr";
import { KEY, readSetting } from "./settings.js";
import { MOD, MATCHES } from "./settings-spec.js";
import { execTool, loginArgv } from "./exec-tool.js";
import { folderOf } from "./pane-folder.js";
import { SH_RG, SH_GIT, SH_NESTED, rgArgs, gitGrepArgs, parseRg, parseGitGrep, group, lineStart } from "./search.js";

const TARGET = "nr-search.target";
const ROW = 24;
const WAIT = 250;
const WIDE = 200;
const LEAD = 40;
const SHOWN_REFS = 3;
const MOST = 400000;
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", cjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html", md: "markdown", mdx: "markdown" };

function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  const own = pane?.mod ? folderOf(pane.pane) : null;
  if (own?.cwd) return { cwd: own.cwd, on: own.on ?? on };
  return { cwd: pane?.cwd || f?.cwd || space?.folder || null, on };
}

function sh(script, args, options) {
  const [program, ...rest] = loginArgv(MOD, script, args);
  return exec(program, rest, options);
}

function launch(overlay) {
  const { cwd, on } = location();
  const space = spaces().find((s) => s.active);
  const f = focused();
  const here = f?.pane ? panes().find((p) => p.pane === f.pane)?.mod === MOD : false;
  setShared(TARGET, { cwd, on, space: space?.id ?? null, keep: here, at: Date.now() });
  const tabs = new Set((space?.tabs ?? []).map((t) => t.id));
  const pane = panes().find((p) => p.mod === MOD && tabs.has(p.tab));
  if (pane) run("tab.select", { id: pane.tab });
  else run("tab.new", { name: "Search", mod: MOD, props: { cwd, on } });
  closeOverlay(overlay);
}

function shown(m) {
  const lead = m.text.length - m.text.trimStart().length;
  const first = m.hits[0]?.start ?? lead;
  const from = Math.max(lead, first - LEAD);
  const text = m.text.slice(from, from + WIDE);
  const hits = m.hits.map((h) => ({ start: h.start - from, end: h.end - from }))
    .filter((h) => h.end > 0 && h.start < text.length)
    .map((h) => ({ start: Math.max(0, h.start), end: Math.min(text.length, h.end) }));
  return { text, hits };
}

export default class Search extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.launcher = Boolean(p.overlay);
    if (this.launcher) {
      if (!checking()) launch(p.overlay);
      return;
    }
    this.cwd = p.cwd ?? null;
    this.on = p.on ?? null;
    this.root = null;
    this.repo = false;
    this.skip = [];
    this.opts = { caseSensitive: false, regex: false, word: false, branches: false };
    this.groups = [];
    this.closed = new Set();
    this.rows = [];
    this.at = 0;
    this.top = 0;
    this.listHeight = 600;
    this.status = null;
    this.error = null;
    this.busy = false;
    this.typed = 0;
    this.request = 0;
    this.preview = { key: null, code: null, text: null, note: null };
    this.previewRequest = 0;
    this.seen = shared(TARGET)?.at ?? 0;
    this.space = checking() ? null : focused()?.space ?? null;
    this.moves = 0;
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Search in files" });
    this.input.on("change", (_e, cx) => {
      const typed = ++this.typed;
      cx.timer.after(WAIT, (cx) => { if (typed === this.typed) this.search(cx); });
    });
    this.input.on("submit", (_e, cx) => { this.enter(cx); cx.notify(); });
    if (checking()) return;
    this.focusQuery(cx);
    cx.spawn(async (cx) => {
      await this.locate(cx);
      if (this.input.value()) this.search(cx);
      cx.notify();
    });
    cx.timer.every(300, (cx) => this.follow(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        if ((await nextCommand()) === "focus") { this.focusQuery(cx); cx.notify(); }
      }
    });
  }

  focusQuery(cx) {
    const focus = () => {
      const tab = focused()?.tab;
      const mine = panes().find((p) => p.mod === MOD && p.tab === tab);
      if (mine && !mine.focused) run("pane.focus", { pane: mine.pane });
      this.input.focus();
      this.input.set_selected_range({ start: 0, end: this.input.value().length });
    };
    focus();
    // The launcher's popup hands focus back to the pane under it when it closes, after this runs.
    cx.timer.after(150, focus);
    cx.timer.after(600, focus);
  }

  follow(cx) {
    const target = shared(TARGET);
    if (!target || !(target.at > this.seen)) return;
    this.seen = target.at;
    if (target.space && this.space && target.space !== this.space) return;
    this.focusQuery(cx);
    cx.notify();
    if (target.keep) return;
    const move = ++this.moves;
    cx.spawn(async (cx) => {
      const root = await this.rootOf(target.cwd, target.on);
      if (move !== this.moves) return;
      if (root.path !== this.root || (target.on ?? null) !== this.on) {
        this.cwd = target.cwd;
        this.on = target.on ?? null;
        this.clear();
        await this.locate(cx, root);
        if (move !== this.moves) return;
        this.search(cx);
      }
      cx.notify();
    });
  }

  async rootOf(cwd, on) {
    if (!cwd) return { path: null, repo: false };
    const top = await execTool("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
    return top?.code === 0 ? { path: top.stdout.trim(), repo: true } : { path: cwd, repo: false };
  }

  async locate(cx, known = null) {
    const root = known ?? await this.rootOf(this.cwd, this.on);
    this.root = root.path;
    this.repo = root.repo;
    this.skip = [];
    if (!this.root) { this.error = "The focused pane has no folder"; return; }
    this.error = null;
    if (!this.repo) { this.opts.branches = false; return; }
    const r = await sh(SH_NESTED, [], { cwd: this.root, on: this.on }).catch(() => null);
    this.skip = r?.code === 0 ? r.stdout.split("\n").filter(Boolean) : [];
  }

  clear() {
    this.groups = [];
    this.rows = [];
    this.at = 0;
    this.top = 0;
    this.status = null;
    this.error = this.root ? null : this.error;
    this.previewRequest++;
    this.setPreview(null);
  }

  search(cx) {
    const query = this.input.value();
    const request = ++this.request;
    if (!query || !this.root) { this.busy = false; this.clear(); cx.notify(); return; }
    const limit = readSetting(shared(KEY), MOD, MATCHES);
    const o = { ...this.opts, query };
    const script = o.branches ? SH_GIT : SH_RG;
    const args = [String(limit), ...(o.branches ? gitGrepArgs(o) : rgArgs({ ...o, skip: this.skip }))];
    this.busy = true;
    cx.notify();
    cx.spawn(async (cx) => {
      let matches = [], error = null;
      try {
        const r = await sh(script, args, { cwd: this.root, on: this.on });
        matches = o.branches ? parseGitGrep(r.stdout, o) : parseRg(r.stdout);
        if (!matches.length && r.stderr.trim()) error = r.stderr.trim().split("\n").slice(-3).join("\n");
      } catch (e) {
        error = `${e?.message ?? e}`;
      }
      if (request !== this.request) return;
      this.busy = false;
      this.error = error;
      this.groups = group(matches);
      this.closed = new Set();
      const lines = this.groups.reduce((n, g) => n + g.matches.length, 0);
      this.status = error ? null : matches.length >= limit ? `showing ${limit} — refine the query`
        : `${this.groups.length} files · ${lines} matches`;
      this.layout();
      this.at = Math.max(0, this.rows.findIndex((r) => r.m));
      this.top = 0;
      this.showPreview(cx);
      cx.notify();
    });
  }

  layout() {
    this.rows = this.groups.flatMap((g) => [{ g }, ...(this.closed.has(g.path) ? [] : g.matches.map((m) => ({ g, m })))]);
  }

  setOpen(open) {
    const row = this.rows[this.at];
    if (!row) return;
    if (open) this.closed.delete(row.g.path);
    else this.closed.add(row.g.path);
    this.layout();
    this.at = Math.max(0, this.rows.findIndex((r) => r.g === row.g && !r.m));
    this.inView = true;
  }

  move(by, cx) {
    if (!this.rows.length) return;
    this.at = Math.max(0, Math.min(this.rows.length - 1, this.at + by));
    this.inView = true;
    this.showPreview(cx);
  }

  scroll(dy) {
    this.wheel = (this.wheel ?? 0) - dy / ROW;
    const rows = Math.trunc(this.wheel);
    if (!rows) return false;
    this.wheel -= rows;
    this.top += rows;
    return true;
  }

  selected() {
    const row = this.rows[this.at];
    return row ? row.m ?? row.g.matches[0] : null;
  }

  enter(cx) {
    const row = this.rows[this.at];
    if (!row) return;
    if (!row.m) { this.setOpen(this.closed.has(row.g.path)); this.showPreview(cx); return; }
    this.open(row.m);
  }

  open(m) {
    const ref = m.refs[0];
    run("tab.new", {
      name: m.path.split("/").pop(), mod: "nr-preview",
      props: { file: ref ? m.path : `${this.root}/${m.path}`, on: this.on, cwd: this.root, line: m.line, terminal: focused()?.terminal ?? null, ...(ref ? { ref } : {}) },
    });
  }

  setPreview(next) {
    if (this.preview.code && this.preview.code !== next?.code) this.preview.code.release();
    this.preview = next ?? { key: null, code: null, text: null, note: null };
  }

  showPreview(cx) {
    const m = this.selected();
    if (!m) { this.setPreview(null); return; }
    const ref = m.refs[0] ?? null, key = `${ref ?? ""}:${m.path}`;
    if (key === this.preview.key) { this.reveal(m, cx); return; }
    const request = ++this.previewRequest, root = this.root, on = this.on;
    this.setPreview({ key, code: null, text: null, note: "Loading…" });
    cx.spawn(async (cx) => {
      let text = null, note = null;
      try {
        if (ref) {
          const r = await execTool("git", ["show", `${ref}:${m.path}`], { cwd: root, on });
          text = r.code === 0 ? r.stdout : null;
        } else text = await readTextFile(`${root}/${m.path}`, { on });
      } catch { text = null; }
      if (request !== this.previewRequest) return;
      if (text === null) note = "This file is no longer available";
      else if (text.includes("\0")) { note = "Binary file · no preview"; text = null; }
      let code = null;
      if (text !== null) {
        if (text.length > MOST) text = text.slice(0, MOST);
        const t = theme(), s = settings(), ext = m.path.includes(".") ? m.path.split(".").pop().toLowerCase() : "txt";
        code = EditorState.new({
          language: LANG[ext] ?? ext, readonly: true, value: text, font_family: s.font_family,
          syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 },
        });
      }
      this.setPreview({ key, code, text, note });
      if (code) cx.timer.after(50, (cx) => this.reveal(this.selected(), cx));
      cx.notify();
    });
  }

  reveal(m, cx) {
    const { code, text } = this.preview;
    if (!code || !text || !m) return;
    const rows = Math.max(1, Math.floor((this.listHeight || 600) / window.line_height()));
    const start = lineStart(text, m.line), hit = m.hits[0];
    const range = hit ? { start: start + hit.start, end: start + hit.end } : { start, end: start };
    const below = lineStart(text, m.line + Math.max(1, Math.floor(rows / 2)));
    code.set_selected_range({ start: below, end: below });
    cx.timer.after(30, (cx) => { if (this.preview.code === code) code.set_selected_range(range); cx.notify(); });
  }

  close() { this.setPreview(null); }

  toggle(id, label, key, t, enabled = true) {
    const on = this.opts[key];
    return h_flex().id(id).h(24).px(8).flex_none().items_center().rounded(6).text_size(12)
      .when(enabled, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { this.opts[key] = !on; this.search(cx); cx.notify(); }))
      .text_color(!enabled ? t.dim : on ? t.foreground : t.muted).when(on, (e) => e.bg(t.raised).border_1().border_color(t.accent))
      .child(label);
  }

  label(m, t) {
    const { text, hits } = shown(m), parts = [];
    let at = 0;
    for (const h of hits) {
      if (h.start > at) parts.push(div().flex_none().text_color(t.foreground).child(text.slice(at, h.start)));
      if (h.end > h.start) parts.push(div().flex_none().text_color(t.accent).font_semibold().bg(t.selection).child(text.slice(h.start, h.end)));
      at = Math.max(at, h.end);
    }
    if (at < text.length) parts.push(div().flex_none().text_color(t.foreground).child(text.slice(at)));
    return h_flex().flex_1().min_w(0).overflow_hidden().children(parts);
  }

  row(r, index, t) {
    const on = index === this.at;
    const base = h_flex().id(`search-row-${index}`).h(ROW).flex_none().px(8).gap(8).items_center().rounded(6).cursor_pointer()
      .when(on, (e) => e.bg(t.hover)).hover((s) => s.bg(t.hover))
      .on_click((e, cx) => {
        this.at = index;
        if (e.click_count >= 2) this.enter(cx);
        else this.showPreview(cx);
        cx.notify();
      });
    if (!r.m) {
      const open = !this.closed.has(r.g.path);
      return base.child(div().flex_none().w(12).text_color(t.dim).child(open ? "▾" : "▸"))
        .child(div().flex_1().min_w(0).truncate().font_medium().text_color(t.foreground).child(r.g.path))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(String(r.g.matches.length)));
    }
    const refs = r.m.refs;
    const more = refs.length > SHOWN_REFS ? ` +${refs.length - SHOWN_REFS}` : "";
    return base.pl(28)
      .child(div().flex_none().w(40).text_size(11).text_color(t.dim).child(String(r.m.line)))
      .child(this.label(r.m, t))
      .when(refs.length > 0, (e) => e.child(div().flex_none().max_w(220).truncate().text_size(11).text_color(t.dim)
        .child(refs.slice(0, SHOWN_REFS).join(", ") + more)));
  }

  render() {
    if (this.launcher) return div();
    const t = theme();
    const visible = Math.max(1, Math.floor(this.listHeight / ROW));
    if (this.inView) {
      if (this.at < this.top) this.top = this.at;
      if (this.at >= this.top + visible) this.top = this.at - visible + 1;
      this.inView = false;
    }
    this.top = Math.max(0, Math.min(this.top, Math.max(0, this.rows.length - visible)));
    const rows = this.rows.slice(this.top, this.top + visible);
    const status = this.busy ? "Searching…" : this.status ?? "";
    const font = settings();
    return v_flex().id("search").track_focus(this.handle).size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
      .on_key_down((e, cx) => {
        if (e.keystroke === "alt-left") this.setOpen(false);
        else if (e.keystroke === "alt-right") this.setOpen(true);
        else if (e.key === "down") this.move(1, cx);
        else if (e.key === "up") this.move(-1, cx);
        else if (e.key === "pagedown") this.move(visible, cx);
        else if (e.key === "pageup") this.move(-visible, cx);
        else return;
        if (e.keystroke.startsWith("alt-")) this.showPreview(cx);
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().h(40).flex_none().px(10).gap(6).items_center().border_b(1).border_color(t.border).bg(t.chrome)
        .child(h_flex().w(360).h(28).flex_none().px(8).gap(6).items_center().rounded(6).border_1().border_color(t.accent).bg(t.background)
          .child(div().flex_none().text_size(12).child("🔍"))
          .child(Input.new(this.input).flex_1().text_size(12.5)))
        .child(this.toggle("search-case", "Aa", "caseSensitive", t))
        .child(this.toggle("search-regex", ".*", "regex", t))
        .child(this.toggle("search-word", "ab", "word", t))
        .child(this.toggle("search-branches", "Branches", "branches", t, this.repo))
        .child(div().flex_none().text_size(12).text_color(t.dim).child(status))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim)
          .child([this.root, this.on].filter(Boolean).join(" · "))))
      .child(h_flex().flex_1().min_h(0)
        .child(v_flex().id("search-list").flex_basis(0).flex_grow(35).min_w(0).h_full().min_h(0).overflow_hidden().p(6).border_r(1).border_color(t.border)
          .on_size_change((size, cx) => {
            const h = size.height / settings().zoom - 12;
            if (Math.abs(h - this.listHeight) >= 1) { this.listHeight = h; cx.notify(); }
          })
          .on_scroll_wheel((e, cx) => { if (this.scroll(e.delta.y)) cx.notify(); })
          .when(Boolean(this.error), (e) => e.child(div().p(8).text_size(12).text_color(t.blocked).child(this.error ?? "")))
          .children(rows.map((r, i) => this.row(r, this.top + i, t))))
        .child(v_flex().flex_basis(0).flex_grow(65).min_w(0).h_full().min_h(0)
          .when(Boolean(this.preview.key), (e) => e.child(h_flex().h(28).flex_none().px(10).items_center().border_b(1).border_color(t.border).bg(t.chrome)
            .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(this.preview.key?.replace(/^:/, "") ?? ""))))
          .child(this.preview.code
            ? Editor.new(this.preview.code).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0)
            : div().p(12).text_color(t.dim).child(this.preview.note ?? ""))));
  }
}
