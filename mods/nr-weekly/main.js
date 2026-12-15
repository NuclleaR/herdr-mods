import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, TextView } from "gpui-base";
import { appHome, checking, closeOverlay, exec, notify, panes, props, readTextFile, run, setShared, shared, spaces, theme } from "herdr";
import { loginArgv } from "./exec-tool.js";
import { openUrl } from "./open-link.js";
import { KEY, readSetting } from "./settings.js";
import { TICK } from "./poll.js";
import { MOD, REFRESH } from "./settings-spec.js";
import { INSTALL, RUN, ZONE } from "./install.js";
import {
  WEEKLY, analysisNote, cacheGet, scriptArgs, cachePut, hasPerDay, headline, hm, isCurrent, needsFetch, normalize, plainInline, pollPending, ranked, resumeIdOf,
  resumeSession, shiftWeek, stamp, weekKey, weekOf, withResumeLinks, doneFile, parseDone,
} from "./week.js";

const MONO = "monospace";
const PALETTE = (t) => [t.ansi4, t.ansi5, t.ansi6, t.ansi2, t.ansi3, t.ansi1, t.blocked];
const STATUS = { merged: ["merged", (t) => t.ansi2], mr_open: ["MR open", (t) => t.ansi3], no_mr: ["no MR", (t) => t.dim] };
const SCRIPT = "~/.local/bin/herdr-weekly";
const spinner = (t) => svg("mods/workspace-chrome/spinner.svg").size(14).text_color(t.accent).spin(900);
const DOCS ="https://github.com/NuclleaR/herdr-mods/blob/main/docs/weekly-data.md";
const message = (error) => error?.message ?? `${error}`;
const DONE_DIR = `"$HOME/.cache/herdr-weekly"`;
const READ_DONE = `cat ${DONE_DIR}/"$1" 2>/dev/null || true`;
const WRITE_DONE = `mkdir -p ${DONE_DIR} && printf '%s\\n' "$2" > ${DONE_DIR}/"$1.tmp" && mv ${DONE_DIR}/"$1.tmp" ${DONE_DIR}/"$1"`;
const column =(share) => v_flex().flex_basis(0).flex_grow(share).min_w(0).h_full().min_h(0);
const trimSlash =(p) => (p ?? "").replace(/\/+$/, "");
const machineNow = () => spaces().find((s) => s.active)?.machine ?? null;
const dateRange = (w) => `${w.from} – ${w.to}`;
const clock = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()]} ${d.toTimeString().slice(0, 5)}`;
};

function openTab() {
  const space = spaces().find((s) => s.active);
  const tabs = new Set((space?.tabs ?? []).map((tab) => tab.id));
  const open = panes().find((p) => p.mod === "nr-weekly" && tabs.has(p.tab));
  if (open) run("tab.select", { id: open.tab });
  else run("tab.new", { name: "Weekly", mod: "nr-weekly" });
}

export default class Weekly extends View {
  init(_props, cx) {
    this.overlay = props()?.overlay ?? null;
    if (this.overlay) {
      openTab();
      closeOverlay(this.overlay);
      return;
    }
    this.handle = cx.focus_handle();
    this.week = weekOf(new Date());
    this.machine = undefined;
    this.data = null;
    this.at = null;
    this.error = null;
    this.running = null;
    this.installed = null;
    this.installing = false;
    this.reinstallArmed = false;
    this.selected = null;
    this.request = 0;
    this.lastFetch = 0;
    this.pendingSince = null;
    this.cwds = new Map();
    this.doneRequest = 0;
    this.done = null;
    if (checking()) return;
    this.follow(cx);
    cx.timer.every(TICK, (cx) => {
      if (this.follow(cx) || this.running || this.installed === false) return;
      if (this.due() || pollPending(this.pendingState())) this.fetch(cx);
    });
  }

  pendingState() {
    const now = Date.now();
    return { pending: Boolean(this.data?.pending), since: this.pendingSince ?? now, last: this.lastFetch, now };
  }

  updating() {
    const p = this.pendingState();
    return Boolean(this.running) || (p.pending && p.now - p.since < 600000);
  }

  checkCwd(task, cx) {
    this.checkSession(resumeSession(task, this.data.sessions), cx);
  }

  checkSession(s, cx) {
    if (!s?.cwd || this.cwds.has(s.cwd)) return;
    const machine = this.machine;
    this.cwds.set(s.cwd, null);
    cx.spawn(async (cx) => {
      let there = false;
      try {
        there = (await exec("test", ["-d", s.cwd], { on: machine ?? undefined })).code === 0;
      } catch {
        there = false;
      }
      if (machine === this.machine) this.cwds.set(s.cwd, there);
      cx.notify();
    });
  }

  follow(cx) {
    const machine = machineNow();
    if (machine === this.machine) return false;
    this.machine = machine;
    this.installed = null;
    this.cwds = new Map();
    this.reinstallArmed = false;
    this.show(cx);
    return true;
  }

  entry() {
    return cacheGet(shared(WEEKLY), this.machine, weekKey(this.week));
  }

  due() {
    return needsFetch(this.entry(), Date.now(), readSetting(shared(KEY), MOD, REFRESH), isCurrent(this.week, new Date()));
  }

  show(cx) {
    this.request++;
    this.running = null;
    this.error = null;
    this.selected = null;
    const entry = this.entry();
    this.data = null;
    this.at = entry?.at ?? null;
    this.pendingSince = null;
    if (entry) {
      try {
        this.data = normalize(entry.data);
      } catch (e) {
        this.error = message(e);
      }
    }
    if (this.data?.pending) this.pendingSince = Date.now();
    this.checkAll(cx);
    this.loadDone(cx);
    if (!entry || this.due()) this.fetch(cx);
    cx.notify();
  }

  fetch(cx, refresh = false) {
    const request = ++this.request;
    const week = this.week, machine = this.machine, on = machine ?? undefined;
    this.running = weekKey(week);
    this.lastFetch = Date.now();
    this.error = null;
    cx.spawn(async (cx) => {
      let error = null, raw = null, installed = true;
      try {
        if (!this.zone) this.zone = (await exec("sh", ["-c", ZONE])).stdout.trim() || null;
        if (!this.zone) throw new Error("could not read Herdr's time zone ($TZ or /etc/localtime)");
        const argv = loginArgv("herdr-weekly", RUN, scriptArgs(week, this.zone, refresh));
        const r = await exec(argv[0], argv.slice(1), { on });
        if (r.code === 3) installed = false;
        else if (r.code !== 0) error = (r.stderr.trim() || r.stdout.trim() || `herdr-weekly exited with ${r.code}`).split("\n").pop();
        else {
          raw = JSON.parse(r.stdout);
          normalize(raw);
        }
      } catch (e) {
        error = `herdr-weekly: ${message(e)}`;
        raw = null;
      }
      if (raw) setShared(WEEKLY, cachePut(shared(WEEKLY), machine, weekKey(week), raw, Date.now()));
      if (request !== this.request) return;
      this.running = null;
      this.installed = installed;
      this.error = error;
      if (raw) {
        this.data = normalize(raw);
        this.at = Date.now();
        this.pendingSince = this.data.pending ? this.pendingSince ?? Date.now() : null;
        if (this.selected && !this.data.tasks.some((x) => x.key === this.selected)) this.selected = null;
        this.checkAll(cx);
      }
      cx.notify();
    });
  }

  go(n, cx) {
    this.week = shiftWeek(this.week, n);
    this.show(cx);
  }

  install(reinstall, cx) {
    if (this.installing) return;
    if (reinstall && !this.reinstallArmed) {
      this.reinstallArmed = true;
      cx.timer.after(3000, (cx) => { this.reinstallArmed = false; cx.notify(); });
      return;
    }
    this.reinstallArmed = false;
    this.installing = true;
    const on = this.machine ?? undefined, where = this.machine ?? "this machine";
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(`${appHome()}/mods/nr-weekly/herdr-weekly.py`);
        if (!text) throw new Error("herdr-weekly.py is missing from the mod");
        const r = await exec("sh", ["-c", INSTALL, "sh", text, reinstall ? "reinstall" : "install", stamp(new Date())], { on });
        if (r.code !== 0) throw new Error(r.stderr.trim() || `install exited with ${r.code}`);
        const lines = r.stdout.trim().split("\n");
        const backup = lines.find((l) => l.startsWith("backup "))?.slice(7);
        if (lines.includes("exists")) notify({ title: "herdr-weekly is already there", body: `Reinstall replaces it on ${where}.`, level: "info" });
        else notify({ title: `herdr-weekly installed on ${where}`, body: backup ? `The old script is kept. To restore it: mv ${backup} ${SCRIPT}` : SCRIPT, level: "info" });
      } catch (e) {
        notify({ title: `Could not install herdr-weekly on ${where}`, body: message(e), level: "error" });
      }
      this.installing = false;
      this.installed = null;
      this.fetch(cx);
      cx.notify();
    });
  }

  resume(task) {
    this.resumeSessionOf(resumeSession(task, this.data.sessions), task.key);
  }

  resumeSessionOf(s, what) {
    if (!s?.cwd) {
      notify({ title: `No session to resume for ${what}`, body: "No session with a folder.", level: "error" });
      return;
    }
    if (this.cwds.get(s.cwd) === false) {
      notify({ title: `Cannot resume ${what}`, body: `worktree removed: ${s.cwd}`, level: "error" });
      return;
    }
    if (this.cwds.get(s.cwd) !== true) return;
    const dir = trimSlash(s.cwd);
    const inDir = new Set(panes().filter((p) => p.cwd && trimSlash(p.cwd) === dir).map((p) => p.space));
    const space = spaces().find((x) => (x.machine ?? null) === this.machine && (trimSlash(x.folder) === dir || inDir.has(x.id)));
    if (!space) {
      notify({ title: `No space for ${what}`, body: `No open space in ${s.cwd}.`, level: "error" });
      return;
    }
    run("space.select", { id: space.id });
  }

  link(url) {
    const id = resumeIdOf(url);
    if (id) this.resumeSessionOf(this.data?.sessions.get(id), id);
    else openUrl(url).catch(() => {});
  }

  openMr(ref) {
    const url = this.data?.mrs.get(ref)?.url;
    if (url) openUrl(url).catch(() => {});
  }

  task() {
    return this.data?.tasks.find((x) => x.key === this.selected) ?? null;
  }

  key(e, cx) {
    const k = e.key, task = this.task();
    if (k === "left") this.go(-1, cx);
    else if (k === "right") this.go(1, cx);
    else if (k === "r") this.fetch(cx, true);
    else if (k === "enter" && task) this.resume(task);
    else if (k === "o" && task?.mr_refs.length) this.openMr(task.mr_refs[0]);
    else if (k === "escape" && task) this.selected = null;
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  button(t, id, label, onClick, { fill = null, busy = false } = {}) {
    return div().id(id).flex_none().h(26).px(10).flex().items_center().rounded(6).cursor_pointer().text_size(12)
      .when(Boolean(fill), (e) => e.bg(fill).text_color(t.background).font_medium())
      .when(!fill, (e) => e.bg(t.selected).text_color(t.foreground).hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => { if (!busy) onClick(cx); cx.notify(); })
      .child(busy ? spinner(t) : label);
  }

  header(t) {
    const state = this.updating() ? "updating" :this.error ?? (this.at ? `updated ${clock(new Date(this.at).toISOString())}` : "");
    const settled = !this.updating() && !this.error && this.data;
    const analysis = settled ? this.data.analysis_error : null;
    const note = settled && !analysis ? analysisNote(this.data, clock) : null;
    return h_flex().h(44).flex_none().px(16).gap(10).items_center()
      .child(div().font_semibold().child("Weekly"))
      .child(this.button(t, "week-prev", "‹", (cx) => this.go(-1, cx)))
      .child(div().font_family(MONO).text_size(12).child(dateRange(this.week)))
      .child(this.button(t, "week-next", "›", (cx) => this.go(1, cx)))
      .when(this.updating(), (e) => e.child(spinner(t)))
      .child(div().min_w(0).truncate().font_family(MONO).text_size(11.5).text_color(this.error && !this.running ? t.ansi1 : t.dim).child(state))
      .when(Boolean(analysis), (e) => e.child(div().min_w(0).truncate().font_family(MONO).text_size(11.5).text_color(t.blocked).child(`analysis: ${analysis}`)))
      .when(Boolean(note), (e) => e.child(div().min_w(0).truncate().font_family(MONO).text_size(11.5)
        .text_color(this.data.analysis_stale || !this.data.analysis_generated_at ? t.blocked : t.dim).child(note)))
      .child(div().flex_1())
      .child(div().min_w(0).truncate().font_family(MONO).text_size(11).text_color(t.dim).child("← → week · Enter resume · o MR · r refresh"))
      .when(Boolean(this.data?.report), (e) => e.child(this.button(t, "weekly-report", "Report", () => { this.reportOn = !this.reportOn; },
        { fill: this.reportOn ? t.accent : null })))
      .when(this.installed === true, (e) => e.child(this.button(t, "weekly-reinstall", this.reinstallArmed ? "Confirm reinstall" : "Reinstall",
        (cx) => this.install(true, cx), { fill: this.reinstallArmed ? t.ansi1 : null, busy: this.installing })))
      .child(this.button(t, "weekly-refresh", "↻", (cx) => this.fetch(cx, true), { busy: Boolean(this.running) }));
  }

  select(key, cx) {
    this.selected = this.selected === key ? null : key;
    const task = this.task();
    if (task) this.checkCwd(task, cx);
    this.handle.focus();
    cx.notify();
  }

  checkAll(cx) {
    const d = this.data;
    if (!d) return;
    for (const task of d.tasks) this.checkCwd(task, cx);
    for (const p of d.plan) this.checkSession(d.sessions.get(p.session_id), cx);
    for (const id of (d.report ?? "").matchAll(/claude --resume ([\w-]+)/g)) this.checkSession(d.sessions.get(id[1]), cx);
  }

  colorOf(t, row) {
    const palette = PALETTE(t);
    return row.slot === null ? t.dim : palette[row.slot % palette.length];
  }

  headlines(t, d, rows) {
    const h = headline(d, rows);
    const warn = [d.stub && `Sample data: replace ${SCRIPT}`, d.totals.gitlab_error && `GitLab: ${d.totals.gitlab_error}`].filter(Boolean);
    const half = (bar, big, small) => v_flex().flex_1().min_w(0).gap(4).pl(14).border_l(3).border_color(bar)
      .child(div().truncate().text_size(24).font_medium().child(big))
      .when(Boolean(small), (e) => e.child(div().truncate().text_size(13).text_color(t.muted).child(small)));
    return v_flex().flex_none().gap(8)
      .child(h_flex().gap(28).items_start()
        .child(half(t.ansi4, h.main, h.sub))
        .child(half(t.ansi2, h.side, null)))
      .when(warn.length > 0, (e) => e.child(div().truncate().font_family(MONO).text_size(11.5).text_color(t.blocked).child(warn.join(" · "))))
      .when(d.stub, (e) => e.child(this.docsLink(t)));
  }

  docsLink(t) {
    return h_flex().id("weekly-docs").gap(6).items_center().min_w(0).cursor_pointer()
      .on_click(() => openUrl(DOCS).catch(() => {}))
      .child(div().flex_none().font_family(MONO).text_size(11.5).text_color(t.dim).child("Data format for the script:"))
      .child(div().min_w(0).truncate().font_family(MONO).text_size(11.5).text_color(t.accent).child(DOCS));
  }

  strip(t, rows) {
    const shown = rows.filter((r) => r.ms > 0);
    return v_flex().flex_none().gap(8)
      .child(this.section(t, "Week by task", `${shown.length} with agent time`))
      .child(h_flex().h(30).w_full().rounded(6).overflow_hidden().bg(t.raised)
        .children(shown.map((r) => div().id(`strip-${r.task.key}`).h_full().w(`${r.share * 100}%`).flex().items_center().min_w(0).px(r.share >= 0.06 ? 8 : 0)
          .bg(this.colorOf(t, r)).cursor_pointer().tooltip(`${r.task.title} · ${hm(r.ms)}`)
          .when(this.selected === r.task.key, (e) => e.border_2().border_color(t.foreground))
          .on_click((_e, cx) => this.select(r.task.key, cx))
          .when(r.share >= 0.06, (e) => e.child(div().truncate().font_family(MONO).text_size(11.5).text_color(t.background)
            .child(`${r.task.key} ${hm(r.ms)}`))))));
  }

  perDay(t, d, rows) {
    const stacked = hasPerDay(d);
    const total = (i) => (stacked ? rows.reduce((sum, r) => sum + r.perDay[i], 0) : d.days[i].agent_ms);
    const max = Math.max(1, ...d.days.map((_, i) => total(i)));
    const room = Math.max(0, (this.chartH ?? 0) - 44);
    const bar = (i) => (stacked
      ? [...rows].reverse().filter((r) => r.perDay[i] > 0).map((r) => div().w_full().flex_grow(r.perDay[i]).bg(this.colorOf(t, r))
        .when(Boolean(this.selected) && this.selected !== r.task.key, (e) => e.opacity(0.35)))
      : [div().w_full().flex_1().bg(t.accent)]);
    return v_flex().flex_1().w_full().min_h(0).gap(8)
      .child(this.section(t, "Per day", stacked ? "stacked by task" : null))
      .child(h_flex().id("week-days").flex_1().min_h(0).gap(10).items_end()
        .on_size_change(({ height }, cx) => {
          if (height === this.chartH) return;
          this.chartH = height;
          cx.notify();
        })
        .children(d.days.map((day, i) => {
          const sum = total(i);
          return v_flex().flex_1().min_w(0).gap(4).items_center()
            .child(div().flex_none().font_family(MONO).text_size(10.5).text_color(sum ? t.muted : t.dim).child(sum ? hm(sum) : "–"))
            .child(v_flex().w_full().justify_end()
              .child(v_flex().w_full().h(Math.round((sum / max) * room)).rounded_t(4).overflow_hidden().children(bar(i))))
            .child(div().flex_none().font_family(MONO).text_size(10.5).text_color(t.dim).child(day.weekday));
        })));
  }

  md(id, text) {
    return TextView.markdown(id, text).selectable(true).raw_html(false).on_link_click((url) => this.link(url));
  }

  summaryPane(t, d) {
    return v_flex().size_full().min_h(0).gap(8)
      .child(this.section(t, "Summary"))
      .child(v_flex().id("week-summary-scroll").flex_1().min_h(0).overflow_y_scrollbar().pr(12)
        .child(d.summary
          ? div().text_size(15).line_height("24px").text_color(t.foreground).child(this.md("week-summary", d.summary))
          : div().text_color(t.dim).child(this.updating() ? "The analysis is on its way." : "No analysis for this week.")));
  }

  loadDone(cx) {
    const request = ++this.doneRequest, file = doneFile(this.week), on = this.machine ?? undefined;
    this.done = null;
    cx.spawn(async (cx) => {
      let done = new Set();
      try {
        done = parseDone((await exec("sh", ["-c", READ_DONE, "sh", file], { on })).stdout);
      } catch (e) {
        notify({ title: "Could not read the checked plan items", body: message(e), level: "error" });
      }
      if (request !== this.doneRequest) return;
      this.done = done;
      cx.notify();
    });
  }

  togglePlan(text, cx) {
    if (!this.done) return;
    if (this.done.has(text)) this.done.delete(text);
    else this.done.add(text);
    const file = doneFile(this.week), body = JSON.stringify([...this.done]), on = this.machine ?? undefined;
    const before = this.doneWrite ?? Promise.resolve();
    let finish = () => {};
    this.doneWrite = new Promise((resolve) => { finish = resolve; });
    cx.spawn(async () => {
      await before;
      try {
        const r = await exec("sh", ["-c", WRITE_DONE, "sh", file, body], { on });
        if (r.code !== 0) throw new Error(r.stderr.trim() || `exited with ${r.code}`);
      } catch (e) {
        notify({ title: "Could not save the checked plan items", body: message(e), level: "error" });
      }
      finish();
    });
  }

  planPane(t, d) {
    const done = this.done ?? new Set();
    const left = d.plan.filter((p) => !done.has(p.action)).length;
    return v_flex().size_full().min_h(0).gap(8)
      .child(this.section(t, "План на понеділок", d.plan.length ? `${d.plan.length - left} / ${d.plan.length}` : null))
      .child(d.plan.length
        ? v_flex().id("week-plan").flex_1().min_h(0).overflow_y_scrollbar().gap(6).pr(12)
          .children(d.plan.map((p, i) => this.planRow(t, p, i, done.has(p.action))))
        : div().text_color(t.dim).child(this.updating() ? "The analysis is on its way." : "No plan for this week."));
  }

  planRow(t, p, i, checked) {
    const s = p.session_id ? this.data.sessions.get(p.session_id) : null;
    const there = s?.cwd ? this.cwds.get(s.cwd) : null;
    return h_flex().id(`week-plan-${i}`).flex_none().gap(10).items_start().px(8).py(6).rounded(6).bg(t.raised)
      .child(div().id(`week-plan-check-${i}`).flex_none().mt(1).size(16).rounded(4).border_1().cursor_pointer()
        .flex().items_center().justify_center().text_size(11).font_bold()
        .when(checked, (e) => e.bg(t.accent).border_color(t.accent).text_color(t.background).child("✓"))
        .when(!checked, (e) => e.border_color(t.dim).hover((st) => st.border_color(t.foreground)))
        .when(!this.done, (e) => e.opacity(0.4))
        .on_click((_e, cx) => { this.togglePlan(p.action, cx); cx.notify(); }))
      .child(v_flex().flex_1().min_w(0).gap(4)
        .child(div().text_size(13).child(this.md(`week-plan-text-${i}`, p.action)))
        .when(Boolean(p.task_key), (e) => e.child(div().id(`week-plan-key-${i}`).font_family(MONO).text_size(11.5).text_color(t.muted)
          .cursor_pointer().hover((st) => st.text_color(t.foreground))
          .on_click((_e, cx) => { this.selected = null; this.select(p.task_key, cx); })
          .child(p.task_key)))
        .when(Boolean(s?.cwd) && there === false, (e) => e.child(div().font_family(MONO).text_size(11.5).text_color(t.dim).child(`worktree removed: ${s.cwd}`))))
      .when(there === true, (e) => e.child(this.button(t, `week-plan-resume-${i}`, "Resume ▶", () => this.resumeSessionOf(s, p.task_key ?? s.id), { fill: t.accent })));
  }

  taskRow(t, r) {
    const on = this.selected === r.task.key;
    const [label, paint] = STATUS[r.task.status];
    const next = r.task.next_step;
    const line = h_flex().gap(10).items_center().min_w(0)
      .child(div().flex_none().size(8).rounded(4).bg(this.colorOf(t, r)))
      .child(div().flex_none().max_w(150).truncate().font_family(MONO).text_size(11.5).text_color(t.muted).child(r.task.key))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(r.task.title))
      .child(div().flex_none().font_family(MONO).text_size(11.5).child(hm(r.ms)))
      .child(div().flex_none().w(36).text_right().font_family(MONO).text_size(11).text_color(t.dim).child(`${Math.round(r.share * 100)}%`))
      .child(div().flex_none().w(56).h(4).rounded(2).bg(t.raised).child(div().h_full().rounded(2).bg(this.colorOf(t, r)).w(`${r.share * 100}%`)))
      .child(div().flex_none().w(60).font_family(MONO).text_size(10.5).text_color(paint(t)).child(label));
    return v_flex().id(`week-row-${r.task.key}`).flex_none().gap(2).px(8).py(6).rounded(6).cursor_pointer()
      .when(on, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
      .when(r.task.key === "other", (e) => e.opacity(0.6))
      .on_click((_e, cx) => this.select(r.task.key, cx))
      .child(line)
      .when(Boolean(next), (e) => e.child(div().pl(18).truncate().text_size(12).text_color(t.muted).child(`→ ${plainInline(next)}`)));
  }

  taskList(t, rows) {
    return v_flex().w_full().min_h(0).gap(8)
      .child(this.section(t, "Tasks", `${rows.length}`))
      .child(v_flex().id("week-tasks").min_h(0).overflow_y_scrollbar().gap(2)
        .children(rows.map((r) => this.taskRow(t, r))));
  }

  detail(t, task, color) {
    const d = this.data;
    const sessions = task.session_ids.map((id) => d.sessions.get(id)).filter(Boolean)
      .sort((a, b) => Date.parse(b.last_at ?? "") - Date.parse(a.last_at ?? ""));
    const heading = (text) => div().font_family(MONO).text_size(10.5).text_color(t.dim).child(text);
    const field = (name, text, id) => v_flex().gap(4)
      .child(heading(name))
      .child(div().text_size(13).line_height("20px").child(this.md(`week-detail-${id}`, text)));
    return v_flex().id("week-detail").flex_1().min_w(0).h_full().min_h(0).overflow_y_scrollbar().gap(12).pl(14).pr(12).py(12).rounded(6).bg(t.raised)
      .border_l(3).border_color(color)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_none().font_family(MONO).text_size(11.5).text_color(t.muted).child(task.key))
        .child(div().flex_1().min_w(0).truncate().font_medium().child(task.title))
        .child(this.button(t, "week-close", "✕", () => { this.selected = null; })))
      .when(Boolean(task.what_was_done), (e) => e.child(field("ЗРОБЛЕНО", task.what_was_done, "done")))
      .when(Boolean(task.where_stopped), (e) => e.child(field("ДЕ ЗУПИНИВСЯ", task.where_stopped, "stopped")))
      .when(Boolean(task.next_step), (e) => e.child(field("ДАЛІ", task.next_step, "next")))
      .child(this.resumeRow(t, task))
      .when(sessions.length > 0, (e) => e.child(heading("SESSIONS")).children(sessions.map((s) => v_flex().gap(2)
        .child(h_flex().gap(8).min_w(0)
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(s.title || s.id))
          .child(div().flex_none().font_family(MONO).text_size(11).text_color(t.dim).child(clock(s.last_at))))
        .when(Boolean(s.stopped), (el) => el.child(div().truncate().text_size(12).text_color(t.muted).child(s.stopped))))))
      .when(task.mr_refs.length > 0, (e) => e.child(heading("MRS")).children(task.mr_refs.map((ref) => {
        const mr = d.mrs.get(ref);
        return h_flex().id(`week-mr-${ref}`).gap(8).items_center().min_w(0)
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(mr?.title ?? ref))
          .child(div().flex_none().font_family(MONO).text_size(11).text_color(t.dim).child(mr?.state ?? ""))
          .when(Boolean(mr?.url), (el) => el.child(this.button(t, `week-mr-open-${ref}`, "↗", () => this.openMr(ref))));
      })));
  }

  section(t, title, extra = null) {
    return h_flex().flex_none().gap(10).items_center()
      .child(div().font_medium().child(title))
      .when(Boolean(extra), (e) => e.child(div().font_family(MONO).text_size(11.5).text_color(t.dim).child(extra)));
  }

  resumeRow(t, task) {
    const s = resumeSession(task, this.data.sessions);
    const there = s?.cwd ? this.cwds.get(s.cwd) : false;
    const hint = !s?.cwd ? "no session with a folder" : there === false ? `worktree removed: ${s.cwd}` : there !== true ? "checking the folder…" : null;
    return h_flex().gap(8).items_center().min_w(0)
      .when(there === true, (e) => e.child(this.button(t, `week-resume-${task.key}`, "Resume ▶", () => this.resume(task), { fill: t.accent })))
      .when(Boolean(hint), (e) => e.child(div().min_w(0).truncate().font_family(MONO).text_size(11.5).text_color(t.dim).child(hint)));
  }

  body(t) {
    if (this.installed === false) {
      return v_flex().p(16).gap(10).items_start()
        .child(div().text_color(t.dim).child(`No ${SCRIPT} on ${this.machine ?? "this machine"}.`))
        .child(div().text_size(12).text_color(t.dim).child("Install puts a stub there that shows sample data. A real collector needs python3, the Claude Code transcripts in ~/.claude/projects/ and a signed-in glab (without it the MR numbers show n/a)."))
        .child(this.docsLink(t))
        .child(this.button(t, "weekly-install", "Install", (cx) => this.install(false, cx), { fill: t.accent, busy: this.installing }));
    }
    const d = this.data;
    if (!d) {
      return h_flex().p(16).gap(8).items_center().text_color(t.dim)
        .when(Boolean(this.running), (e) => e.child(spinner(t)))
        .child(this.running ? "Running herdr-weekly" : "No data for this week");
    }
    const rows = ranked(d);
    const picked = rows.find((r) => r.task.key === this.selected);
    const page = v_flex().flex_1().min_h(0).overflow_hidden().px(20).pt(6).pb(16).gap(20)
      .child(this.headlines(t, d, rows))
      .child(this.strip(t, rows));
    if (this.reportOn && d.report) {
      return page.child(div().id("week-report").flex_1().min_h(0).overflow_y_scrollbar().pr(12).text_size(14).line_height("22px")
        .child(this.md("week-report-text", withResumeLinks(d.report))));
    }
    return page
      .child(h_flex().flex_1().min_h(0).gap(24).items_start()
        .child(column(3).child(picked ? this.detail(t, picked.task, this.colorOf(t, picked)) : this.summaryPane(t, d)))
        .child(column(3).child(this.planPane(t, d)))
        .child(column(4).gap(20)
          .child(this.taskList(t, rows))
          .child(this.perDay(t, d, rows))));
  }

  render() {
    if (this.overlay) return div();
    const t = theme();
    return v_flex().id("nr-weekly").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .on_mouse_down("left", () => this.handle.focus())
      .size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13).bg(t.background)
      .child(this.header(t))
      .child(this.body(t));
  }
}
