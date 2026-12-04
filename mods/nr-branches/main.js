// Switch branch, as a popup (`mod.open:nr-branches`, Alt+S in keys.json, "Switch
// branch" in the command palette). Lists the local branches and origin's of the
// focused terminal's repo, those with a worktree first, then the most recent
// commit first; filters them fuzzily as you type. Enter goes to the branch's
// space: the one showing its worktree, or a new worktree and space. ↑/↓ pick,
// Esc closes.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { checking, closeOverlay, focused, notify, panes, props, settings, shared, spaces, theme } from "herdr";
import { KEY, readSetting } from "./settings.js";
import { MOD, ROWS } from "./settings-spec.js";
import { execTool } from "./exec-tool.js";
import { match } from "./fuzzy.js";
import { openBranch, worktreeBranches } from "./worktree.js";

const ROW = 34;
const BODY = 480; // px of list under the search field
// Rows drawn at most (Mod settings, ROWS); the count line says how many matched
const LIST_TIMEOUT = 15_000; // ms to wait for the branch list

// Where the focused pane is, the same way the shipped Files panel works it out.
function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}

// Tab-separated, the subject last so a tab in it does no harm.
const FORMAT = "%(refname)%09%(committerdate:unix)%09%(committerdate:relative)%09%(subject)";

// One entry per branch name: the local branch, else origin's. origin/HEAD is not a branch.
function parseBranches(stdout, worktrees) {
  const byName = new Map();
  for (const line of stdout.split("\n").filter(Boolean)) {
    const [ref, unix, when, ...rest] = line.split("\t");
    const subject = rest.join("\t");
    const local = ref.startsWith("refs/heads/");
    const name = local ? ref.slice("refs/heads/".length) : ref.slice("refs/remotes/origin/".length);
    if (!local && name === "HEAD") continue;
    if (byName.has(name) && !local) continue;
    byName.set(name, { name, local, time: Number(unix) || 0, when, subject, worktree: worktrees.get(name) ?? null });
  }
  return [...byName.values()].sort((a, b) => (!a.worktree !== !b.worktree ? (a.worktree ? -1 : 1) : b.time - a.time));
}

export default class SwitchBranch extends View {
  init(_props, cx) {
    this.branches = [];
    this.results = [];
    this.total = 0;
    this.at = 0;
    this.error = null;
    this.loading = true;
    this.busy = null;
    this.listHeight = BODY;
    this.handle = cx.focus_handle();

    this.input = InputState.new({ placeholder: "Switch branch…" });
    this.input.on("change", (_e, cx) => {
      this.filter();
      this.at = 0;
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.open(this.results[this.at]?.branch, cx));
    this.input.focus();

    const { cwd, on } = location();
    this.place = { cwd, on };
    if (!props()?.overlay || checking()) return;
    cx.timer.after(600, () => this.input.focus());
    if (!cwd) {
      this.error = "The focused pane has no folder";
      this.loading = false;
      return;
    }
    // A remote machine that is down (VPN off) leaves exec waiting: give up sooner.
    const timedOut = new Promise((_resolve, reject) => cx.timer.after(LIST_TIMEOUT, () =>
      reject(new Error(`no answer in ${LIST_TIMEOUT / 1000} s${on ? `, is ${on} reachable?` : ""}`))));
    cx.spawn(async (cx) => {
      try {
        const [refs, worktrees] = await Promise.race([timedOut, Promise.all([
          execTool("git", ["for-each-ref", `--format=${FORMAT}`, "refs/heads", "refs/remotes/origin"], { cwd, on }),
          worktreeBranches(cwd, on),
        ])]);
        if (refs.code !== 0) throw new Error(refs.stderr.trim() || "Not a git repository");
        this.branches = parseBranches(refs.stdout, worktrees);
        this.filter();
      } catch (error) {
        this.error = `Could not list branches: ${error.message ?? error}`;
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  filter() {
    const q = this.input.value().replace(/\s+/g, "");
    const found = q
      ? this.branches.map((branch) => { const m = match(q, branch.name); return m && { branch, hits: m.hits, score: m.score }; })
        .filter(Boolean).sort((a, b) => b.score - a.score)
      : this.branches.map((branch) => ({ branch, hits: [] }));
    this.total = found.length;
    this.results = found.slice(0, readSetting(shared(KEY), MOD, ROWS));
  }

  close() {
    closeOverlay(props().overlay);
  }

  // A new worktree takes a moment (a fetch for origin's branches): the popup
  // stays, with a spinner, and closes once the space is there.
  open(branch, cx) {
    if (!branch || this.busy) return;
    this.busy = branch.name;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await openBranch(branch.name, this.place);
        this.close();
      } catch (error) {
        notify({ title: `Could not open ${branch.name}`, body: `${error.message ?? error}`, level: "error" });
        this.busy = null;
        cx.notify();
      }
    });
  }

  move(by) {
    if (!this.results.length) return;
    this.at = (this.at + by + this.results.length) % this.results.length;
  }

  // The name with the matched characters highlighted.
  label(r, t, on) {
    const hits = new Set(r.hits), parts = [];
    let run = "", runHit = false;
    const flush = () => {
      if (!run) return;
      parts.push(div().flex_none().when(runHit, (d) => d.text_color(t.accent).font_semibold())
        .when(!runHit, (d) => d.text_color(on ? t.foreground : t.muted)).child(run));
      run = "";
    };
    for (let i = 0; i < r.branch.name.length; i++) {
      if (hits.has(i) !== runHit) flush();
      runHit = hits.has(i);
      run += r.branch.name[i];
    }
    flush();
    return h_flex().flex_none().children(parts);
  }

  row(r, index, t) {
    const b = r.branch, on = index === this.at, busy = this.busy === b.name;
    const chip = (text, color) => div().flex_none().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(color).child(text);
    return h_flex().id(`br-${index}`).h(ROW).flex_none().px(10).gap(8).items_center().rounded(7).cursor_pointer()
      .when(on, (el) => el.bg(t.hover))
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { this.at = index; this.open(b, cx); cx.notify(); })
      .child(this.label(r, t, on))
      .when(Boolean(b.worktree), (el) => el.child(chip("worktree", t.ansi2)))
      .when(!b.local, (el) => el.child(chip("origin", t.dim)))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(b.subject ?? ""))
      .child(busy
        ? svg("mods/workspace-chrome/spinner.svg").size(13).text_color(t.accent).spin(900)
        : div().flex_none().text_size(11).text_color(t.dim).child(b.when ?? ""));
  }

  render() {
    const t = theme();
    const visible = Math.max(1, Math.floor(this.listHeight / ROW));
    const start = Math.max(0, Math.min(this.at - visible + 1, this.results.length - visible));
    const rows = this.results.slice(start, start + visible);
    const status = this.error ?? (this.loading ? "Listing branches…" : this.total > this.results.length ? `${this.results.length} of ${this.total}` : `${this.total} branches`);

    return v_flex()
      .id("switch-branch")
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
        if (k === "down") this.move(1);
        else if (k === "up") this.move(-1);
        else if (k === "pagedown") this.move(Math.min(visible, this.results.length - 1 - this.at));
        else if (k === "pageup") this.move(-Math.min(visible, this.at));
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Switch branch"))
        .child(div().text_size(11).text_color(t.dim).child("Enter: its space, or a new worktree"))
        .child(div().id("switch-branch-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.close()).child("Esc")))
      .child(h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
        .child(div().flex_none().text_size(13).child("🔍"))
        .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground))
        .child(div().flex_none().text_size(11).text_color(this.error ? t.blocked : t.dim).child(status)))
      // A popup takes the height of its content, so the body needs its own
      .child(v_flex().id("switch-branch-list").h(BODY).flex_none().min_h(0).overflow_hidden()
        .on_size_change((size, cx) => {
          const h = size.height / settings().zoom;
          if (Math.abs(h - this.listHeight) >= 1) { this.listHeight = h; cx.notify(); }
        })
        .on_scroll_wheel((e, cx) => { this.move(e.delta.y < 0 ? 1 : -1); cx.notify(); })
        .children(rows.map((r, i) => this.row(r, start + i, t))));
  }
}
