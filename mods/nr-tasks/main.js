import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, TextView } from "gpui-base";
import { props, theme, focused, terminals, panes, exec, readTextFile, appHome, run, checking, layout, window, shared } from "herdr";
import { parseTasks, inlineParts, taskId, taskFolder, taskFiles, stillKnown, isPlanPath } from "./tasks.js";

const plain = (text) => inlineParts(text).map((p) => p.text).join("");

let shades = { key: null };
function stepColors(t) {
  const key = `${t.foreground}|${t.background}`;
  if (shades.key !== key) {
    const done = readable(t.foreground, t.background, 0.3);
    shades = { key, open: readable(t.foreground, t.background, 0.12), done: done === t.foreground ? t.muted : done };
  }
  return shades;
}
import { SETUP, CHECK } from "./setup.js";
import { FIND_FEATURE, featureTask, featureStart } from "./speckit.js";
import { readable } from "./colors.js";

import { KEY, readSetting } from "./settings.js";
import { TICK, pollDue, panelShown } from "./poll.js";
import { MOD, REFRESH_OPEN, REFRESH_HIDDEN } from "./settings-spec.js";

const machineOf = (address) => (address.includes("/") ? address.slice(0, address.lastIndexOf("/")) : null);

async function lines(cmd, args, opts) {
  try {
    const r = await exec(cmd, args, opts);
    return r.code === 0 ? r.stdout.split("\n").map((l) => l.trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

let hook = null;
async function hookText() {
  if (hook === null) {
    try { hook = (await readTextFile(`${appHome()}/mods/nr-tasks/nr-task.sh`)) ?? ""; } catch { hook = ""; }
  }
  return hook;
}

async function findFeature(from, on) {
  if (!from) return null;
  try {
    return featureTask((await exec("sh", ["-c", FIND_FEATURE, "sh", from], { on })).stdout);
  } catch {
    return undefined;
  }
}

async function findTask(t, on) {
  const label = t.labels?.["nr.task"];
  const todo = t.labels?.["nr.todo"];
  if (label && isPlanPath(todo)) return { folder: todo.slice(0, todo.lastIndexOf("/")), file: todo.slice(todo.lastIndexOf("/") + 1), root: null, by: "session" };
  if (label) return { folder: label, root: null, by: "session" };
  const pane = panes().find((p) => p.terminal === t.address);
  const branch = pane?.branch ?? null;
  const id = taskId(branch);
  if (!branch || !pane?.cwd) return null;
  const [root] = await lines("git", ["rev-parse", "--show-toplevel"], { cwd: pane.cwd, on });
  if (!root) return null;
  for (const dir of ["doc", "specs"]) {
    const name = taskFolder(await lines("ls", [`${root}/${dir}`], { on }), id, branch);
    if (name) return { folder: `${root}/${dir}/${name}`, root, by: "branch" };
  }
  return null;
}

async function load(address, known) {
  const t = terminals().find((x) => x.address === address);
  if (!t) return { address, gone: true, on: machineOf(address), hooked: true, task: null, files: [] };
  const on = machineOf(address);
  const label = t.labels?.["nr.task"] ?? null;
  const todo = t.labels?.["nr.todo"] ?? null;
  const pane = panes().find((p) => p.terminal === address);
  const branch = pane?.branch ?? null;
  const kept = stillKnown(known, { address, label, todo, branch });
  const feature = await findFeature(featureStart(todo, pane?.cwd), on);
  const hooked = kept ? known.hooked : (await lines("sh", ["-c", CHECK, "sh", await hookText()], { on }))[0] === "yes";
  let task = kept ? known.task : null;
  if (feature) task = feature;
  else if (!kept || (task.by === "speckit" && feature === null)) task = await findTask(t, on);
  const base = { address, label, todo, branch, on, hooked, task };
  if (!task) return { ...base, files: [] };
  const files = [];
  const names = task.file ? [task.file] : taskFiles(await lines("ls", [task.folder], { on }));
  for (const name of names) {
    const path = `${task.folder}/${name}`;
    let text = null;
    try { text = await readTextFile(path, { on }); } catch { text = null; }
    if (text !== null) files.push({ name, path, ...parseTasks(text, task.file ? 3 : 2) });
  }
  return { ...base, files };
}

export default class Tasks extends View {
  init(_props, cx) {
    this.address = null;
    this.data = null;
    this.error = null;
    this.busy = false;
    this.request = 0;
    this.open = {};
    this.handle = cx.focus_handle();
    this.loading = null;
    this.last = 0;
    this.wasShown = false;
    if (!checking()) cx.timer.every(TICK, (cx) => this.tick(cx));
  }

  tick(cx) {
    const now = Date.now();
    const shown = panelShown(layout(), "tasks", window());
    const store = shared(KEY);
    if (pollDue({ now, last: this.last, shown, wasShown: this.wasShown, open: readSetting(store, MOD, REFRESH_OPEN), hidden: readSetting(store, MOD, REFRESH_HIDDEN) })) {
      this.last = now;
      this.refresh(cx, false, true);
    }
    this.wasShown = shown;
  }

  refresh(cx, full = false, tick = false) {
    if (!this.address) return;
    if (tick && this.loading === this.address) return;
    const request = ++this.request;
    const address = this.address;
    const known = full ? null : this.data;
    this.loading = address;
    cx.spawn(async (cx) => {
      try {
        const data = await load(address, known);
        if (request !== this.request) return;
        this.data = data;
        cx.notify();
      } finally {
        if (request === this.request) this.loading = null;
      }
    });
  }

  setUp(cx) {
    const on = this.data?.on ?? null;
    const address = this.address;
    this.busy = true;
    this.error = null;
    cx.spawn(async (cx) => {
      let error = null;
      try {
        const text = await hookText();
        if (!text) throw new Error("nr-task.sh is missing from the mod");
        const r = await exec("sh", ["-c", SETUP, "sh", text], { on });
        if (r.code !== 0) error = (r.stdout.trim() || r.stderr.trim() || `setup exited with ${r.code}`) + (on ? ` on ${on}` : "");
      } catch (e) {
        error = `${e.message ?? e}`;
      }
      if (this.address === address) this.error = error;
      this.busy = false;
      this.refresh(cx, true);
      cx.notify();
    });
  }

  preview(file) {
    run("tab.new", { name: file.name, mod: "nr-preview", props: { file: file.path, on: this.data?.on ?? null, cwd: this.data?.task?.root ?? null, line: null, terminal: this.address } });
  }

  step(s, t, key) {
    return h_flex().gap(6).items_start().pl(8 + s.depth * 14).pr(8).py(2).min_w(0)
      .text_color(s.done ? stepColors(t).done : stepColors(t).open)
      .child(div().flex_none().w(18).child(s.done ? "✅" : "⬜"))
      .when(Boolean(s.id), (e) => e.child(div().flex_none().text_size(11).text_color(t.dim).child(s.id)))
      .children(s.tags.map((tag) => div().flex_none().px(4).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(tag)))
      .child(div().flex_1().min_w(0).child(TextView.markdown(`tasks-step-${key}`, s.text).selectable(true).raw_html(false)));
  }

  group(file, g, i, t) {
    const key = `${file.path}#${i}`;
    const open = this.open[key] ?? g.done < g.total;
    const pct = g.total ? (g.done / g.total) * 100 : 0;
    return v_flex().flex_none().pb(4)
      .child(v_flex().id(`tasks-${key}`).px(8).py(4).gap(3).rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { this.open[key] = !open; cx.notify(); })
        .child(h_flex().gap(6).items_center().min_w(0)
          .child(div().flex_none().text_size(10).text_color(t.dim).child(open ? "▾" : "▸"))
          .when(g.done === g.total, (e) => e.child(div().flex_none().child("✅")))
          .child(div().flex_1().min_w(0).truncate().text_size(12).font_medium().child(g.heading ? plain(g.heading) : "Steps"))
          .child(div().flex_none().text_size(11).text_color(g.done === g.total ? t.ansi2 : t.muted).child(`${g.done}/${g.total}`)))
        .child(div().h(4).w_full().rounded(2).bg(t.raised).child(div().h_full().rounded(2).bg(g.done === g.total ? t.ansi2 : t.accent).w(`${pct}%`))))
      .when(open, (e) => e.children(g.steps.map((s, j) => this.step(s, t, `${key}#${j}`))));
  }

  file(f, t, many) {
    return v_flex().flex_none().pb(8)
      .child(h_flex().px(8).pt(4).pb(2).gap(6).items_center().min_w(0)
        .child(div().id(`tasks-file-${f.name}`).flex_1().min_w(0).truncate().font_semibold().cursor_pointer()
          .hover((s) => s.text_color(t.accent)).on_click(() => this.preview(f))
          .child(f.title ? plain(f.title) : f.name))
        .when(many, (e) => e.child(div().flex_none().text_size(11).text_color(t.dim).child(f.name))))
      .children(f.groups.map((g, i) => this.group(f, g, i, t)))
      .when(!f.groups.length, (e) => e.child(div().px(8).text_color(t.dim).child("No steps")));
  }

  render(cx) {
    const t = theme();
    const f = focused();
    if (f?.terminal && f.terminal !== this.address) {
      this.address = f.terminal;
      this.data = null;
      this.error = null;
      this.refresh(cx);
    }
    const d = this.data;
    const done = d?.files.reduce((n, x) => n + x.done, 0) ?? 0;
    const total = d?.files.reduce((n, x) => n + x.total, 0) ?? 0;
    const bare = props()?.bare === true;
    const folder = d?.task?.file ?? d?.task?.folder.split("/").pop();
    return v_flex().id("nr-tasks").track_focus(this.handle)
      .size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, (el) => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, (el) => el.text_size(12.5))
        .when(!bare, (el) => el.border_b(1).border_color(t.border))
        .child((bare ? div().font_medium() : div().font_semibold()).child("Tasks"))
        .when(total > 0, (e) => e.child(div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(`${done}/${total}`)))
        .child(div().flex_1())
        .child(div().id("tasks-refresh").size(22).flex().items_center().justify_center().rounded(5).cursor_pointer().text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { this.refresh(cx, true); cx.notify(); })
          .child(this.busy ? svg("mods/workspace-chrome/spinner.svg").size(14).text_color(t.accent).spin(900) : "↻")))
      .when(Boolean(folder), (e) => e.child(h_flex().px(14).pb(6).gap(4).items_center().min_w(0).text_size(11).text_color(t.dim)
        .child(div().flex_shrink_1().min_w(0).truncate().child(`${folder}${d.task.by === "branch" ? " · by branch" : ""}${d.on ? ` · ${d.on}` : ""}`))
        .when(!d.hooked, (e) => e.child(div().id("tasks-setup-link").flex_none().cursor_pointer().text_color(t.accent)
          .hover((s) => s.underline()).tooltip("Put the hook on this machine, so each session shows its own task")
          .on_click((_e, cx) => { this.setUp(cx); cx.notify(); })
          .child("· Set up")))))
      .when(Boolean(this.error), (e) => e.child(div().px(14).py(6).text_color(t.ansi1).child(this.error)))
      .when(Boolean(d) && !d.hooked && !folder, (e) => e.child(h_flex().mx(14).my(6).px(10).py(8).gap(8).items_center().rounded(7).border_1().border_color(t.border)
        .child(div().flex_1().min_w(0).text_size(12).text_color(t.muted)
          .child(`Claude Code here${d.on ? ` (${d.on})` : ""} doesn't tell this panel its task yet.`))
        .child(div().id("tasks-setup").flex_none().px(8).py(3).rounded(6).bg(t.accent).text_color(t.background).text_size(12).cursor_pointer()
          .on_click((_e, cx) => { this.setUp(cx); cx.notify(); })
          .child("Set up"))))
      .child(v_flex().id("tasks-list").flex_1().min_h(0).overflow_y_scrollbar().p(6)
        .children((d?.files ?? []).map((x) => this.file(x, t, d.files.length > 1)))
        .when(!d?.files.length, (e) => e.child(div().p(8).text_color(t.dim)
          .child(!this.address ? "Focus a terminal" : !d ? "Loading…" : d.gone ? "The terminal is closed" : "No task yet"))));
  }
}
