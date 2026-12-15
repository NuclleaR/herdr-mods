import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { checking, closeOverlay, focused, notify, panes, props, setShared, shared, spaces, theme } from "herdr";
import { showTerminals, toggleView } from "./main-stack.js";
import { execTool } from "./exec-tool.js";
import { folderOf } from "./pane-folder.js";
import { openBranch } from "./worktree.js";
import { openUrl } from "./open-link.js";
import { KEY, readSetting } from "./settings.js";
import { TICK, due } from "./poll.js";
import { CACHE_REFRESH, MRS, cachedList, repoKey, storeList } from "./mr-cache.js";
import { fetchItems } from "./mr-list.js";
import { MERGE_METHOD, MERGE_METHODS, githubMethods, pickMethod } from "./merge-methods.js";
import { mergeRequest } from "./merge.js";
import { defaultBase, mergeState, parseWorktrees } from "./wt-git.js";
import { fetchMergeRequests } from "./wt-forge.js";
import { confirmLines, gitAt, must, removeWorktree, worktreeSnapshot } from "./wt-remove.js";
import { MOD, STALE } from "./settings-spec.js";
import { BOARD, COLORS, KINDS, TITLE, titleOf, visible, boardRepo, colorOf, columnOf, columnsFor, moveTargets, primaryTarget } from "./rules.js";
import { enteredAt, isStale } from "./stale.js";
import { fetchHistory, newMrUrl, setLabels } from "./forge.js";

const HISTORY_JOBS = 4;
const MONO = "monospace";
const PAINT = {
  purple: (t) => t.ansi5, green: (t) => t.ansi2, orange: (t) => t.blocked, blue: (t) => t.ansi4,
  red: (t) => t.ansi1, cyan: (t) => t.ansi6, grey: (t) => t.dim,
};
const CI_TEXT = { ok: ["✓ checks", "ansi2"], bad: ["✗ checks", "ansi1"], running: ["… checks", "working"], other: ["checks", "dim"] };

function focusedPlace() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  const own = pane?.mod ? folderOf(pane.pane) : null;
  if (own?.cwd) return { cwd: own.cwd, on: own.on ?? on };
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}

function span(ms) {
  const s = Math.max(0, ms / 1000);
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

const ago = (iso) => `${span(Date.now() - Date.parse(iso))} ago`;
const clock = (ms) => new Date(ms).toTimeString().slice(0, 5);
const message = (error) => error?.message ?? `${error}`;

const ruleCard = (item) => ({ mr: true, approved: item.approved, draft: item.draft, ci: item.ci, labels: item.labels.map((l) => l.name) });

function worktreeKind(state) {
  if (!state) return { kind: "plain" };
  if (state.merged) return { kind: "merged" };
  const after = state.badge?.text?.match(/^Merged, \+(\d+)/);
  if (after) return { kind: "after", commits: Number(after[1]) };
  if (state.badge?.text === "Merged, local differs") return { kind: "differs" };
  return { kind: "plain" };
}

export default class Board extends View {
  init(_props, cx) {
    this.overlay = props()?.overlay ?? null;
    if (this.overlay) {
      toggleView("board");
      closeOverlay(this.overlay);
      return;
    }
    this.key = undefined;
    this.repo = null;
    this.request = 0;
    this.gen = 0;
    this.editing = false;
    this.inputs = null;
    this.kind = "all";
    this.search = InputState.new({ placeholder: "🔍 Title or branch" });
    this.search.on("change", (_e, cx) => cx.notify());
    this.reset();
    if (checking()) return;
    this.follow(cx);
    this.last = Date.now();
    cx.timer.every(TICK, (cx) => {
      if (this.follow(cx)) {
        cx.notify();
        return;
      }
      if (!this.repo) return;
      const now = Date.now();
      if (!due(now, this.last, readSetting(shared(KEY), CACHE_REFRESH.store, CACHE_REFRESH))) return;
      if (this.loading || cachedList(shared(MRS), this.repo, now, this.refreshMs())) return;
      this.last = now;
      this.refresh(cx);
      cx.notify();
    });
  }

  reset() {
    this.place = focusedPlace();
    this.items = [];
    this.at = null;
    this.error = null;
    this.loading = false;
    this.wtLoading = false;
    this.wtList = [];
    this.wtStates = new Map();
    this.wtMrs = new Map();
    this.common = null;
    this.base = null;
    this.defaultBranch = null;
    this.moving = new Map();
    this.history = new Map();
    this.opening = null;
    this.methods = [];
    this.mergeArmed = null;
    this.merging = null;
    this.mergeMenu = null;
    this.removeConfirm = null;
    this.removing = null;
  }

  follow(cx) {
    const repo = boardRepo(props(), shared("nr.repo")) ?? null;
    const key = repo ? repoKey(repo) : null;
    if (key === this.key) return false;
    this.key = key;
    this.repo = repo;
    this.request++;
    this.gen++;
    this.editing = false;
    this.inputs = null;
    this.reset();
    if (!repo) return true;
    this.loadWorktrees(cx);
    this.loadRepoInfo(cx);
    if (!cachedList(shared(MRS), repo, Date.now(), this.refreshMs())) this.refresh(cx);
    return true;
  }

  refreshMs() {
    return readSetting(shared(KEY), CACHE_REFRESH.store, CACHE_REFRESH) * 1000;
  }

  hostArgs() {
    return this.repo.host ? ["--hostname", this.repo.host] : [];
  }

  refresh(cx) {
    const repo = this.repo;
    const request = ++this.request;
    this.loading = true;
    cx.spawn(async (cx) => {
      let items = null, error = null;
      try {
        ({ items, error } = await fetchItems(repo));
      } catch (e) {
        error = message(e);
      }
      if (items && !error) setShared(MRS, storeList(shared(MRS), repo, items, Date.now()));
      if (request !== this.request) return;
      this.error = error;
      this.loading = false;
      cx.notify();
    });
    this.loadWorktrees(cx);
  }

  loadRepoInfo(cx) {
    if (this.repo.forge !== "github") return;
    const name = this.repo.host ? `${this.repo.host}/${this.repo.path}` : this.repo.path;
    const gen = this.gen;
    cx.spawn(async (cx) => {
      let methods = [];
      try {
        const r = await execTool("gh", ["repo", "view", name, "--json", "viewerPermission,mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed"]);
        if (r.code === 0) methods = githubMethods(JSON.parse(r.stdout));
      } catch {
        methods = [];
      }
      if (gen !== this.gen) return;
      this.methods = methods;
      cx.notify();
    });
  }

  loadWorktrees(cx) {
    const { cwd, on } = this.place;
    if (!cwd || this.wtLoading) return;
    this.wtLoading = true;
    const repo = this.repo, gen = this.gen;
    cx.spawn(async (cx) => {
      try {
        const dir = await must(gitAt(cwd, on), ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
        const common = dir.endsWith("/.git") ? dir.slice(0, -5) : dir;
        const git = gitAt(common, on);
        const list = parseWorktrees(await must(git, ["worktree", "list", "--porcelain"]));
        const base = await defaultBase(git);
        if (gen !== this.gen) return;
        this.common = common;
        this.wtList = list;
        this.base = base;
        this.defaultBranch = base ? base.slice(base.indexOf("/") + 1) : null;
        cx.notify();
        const rows = list.filter((wt) => wt.branch && wt.branch !== this.defaultBranch);
        const { mrs, error } = await fetchMergeRequests((tool, args) => execTool(tool, args), repo, rows.map((wt) => wt.branch));
        const noun = error ? null : repo.forge === "github" ? "PR" : "MR";
        const states = new Map();
        for (const wt of rows) states.set(wt.path, { ...await mergeState(git, wt, mrs.get(wt.branch), { base, forge: noun }), head: wt.head });
        if (gen !== this.gen) return;
        this.wtMrs = mrs;
        this.wtStates = states;
      } catch {
        if (gen !== this.gen) return;
        this.wtList = [];
        this.wtStates = new Map();
      }
      this.wtLoading = false;
      cx.notify();
    });
  }

  loadHistories(cx) {
    const repo = this.repo;
    const stale = this.items.filter((item) => this.history.get(item.id)?.updated !== item.updated);
    for (const item of stale) this.history.set(item.id, { updated: item.updated, history: this.history.get(item.id)?.history ?? null });
    if (!stale.length) return;
    const queue = [...stale];
    const worker = async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        const history = await fetchHistory(repo, item);
        if (this.history.get(item.id)?.updated === item.updated) this.history.set(item.id, { updated: item.updated, history });
      }
    };
    cx.spawn(async (cx) => {
      await Promise.all(Array.from({ length: Math.min(HISTORY_JOBS, queue.length) }, worker));
      cx.notify();
    });
  }

  move(item, column, cx) {
    if (this.moving.has(item.id)) return;
    this.moving.set(item.id, column.name);
    cx.spawn(async (cx) => {
      try {
        await setLabels(this.repo, item, column.move);
      } catch (error) {
        notify({ title: `Could not move !${item.iid} to ${column.name}`, body: message(error), level: "error" });
      }
      this.moving.delete(item.id);
      this.refresh(cx);
      cx.notify();
    });
  }

  method() {
    return pickMethod(this.methods, shared(MERGE_METHOD)?.[this.repo.path]);
  }

  canMerge(item) {
    return item.approved && item.mergeable && (this.repo.forge !== "github" || this.methods.length > 0);
  }

  merge(item, cx) {
    if (this.merging) return;
    if (this.mergeArmed !== item.id) {
      this.mergeArmed = item.id;
      cx.timer.after(3000, (cx) => {
        if (this.mergeArmed !== item.id) return;
        this.mergeArmed = null;
        cx.notify();
      });
      return;
    }
    this.mergeArmed = null;
    this.mergeMenu = null;
    this.merging = item.id;
    const github = this.repo.forge === "github";
    const ref = github ? `#${item.iid}` : `!${item.iid}`;
    cx.spawn(async (cx) => {
      try {
        const { branchError } = await mergeRequest({
          forge: this.repo.forge, hostArgs: this.hostArgs(), repoPath: this.repo.path,
          project: `projects/${encodeURIComponent(this.repo.path)}`, number: item.iid, head: item.branch,
          method: github ? this.method() : null, squash: item.squash, removeBranch: item.removeBranch, deleteBranch: item.deleteBranch,
        });
        notify({ title: `Merged ${ref}`, body: item.title });
        if (branchError) notify({ title: `Could not delete ${item.branch}`, body: branchError, level: "error" });
      } catch (error) {
        notify({ title: `Could not merge ${ref}`, body: message(error), level: "error" });
      }
      this.merging = null;
      this.refresh(cx);
      cx.notify();
    });
  }

  openSpace(branch, cx) {
    if (this.opening) return;
    this.opening = branch;
    cx.spawn(async (cx) => {
      try {
        await openBranch(branch, this.place);
        showTerminals();
      } catch (error) {
        notify({ title: `Could not open ${branch}`, body: message(error), level: "error" });
      }
      this.opening = null;
      cx.notify();
    });
  }

  async stateNow(wt, head) {
    const known = this.wtStates.get(wt.path);
    if (known?.head === head) return known;
    const noun = this.repo.forge === "github" ? "PR" : "MR";
    return { ...await mergeState(gitAt(this.common, this.place.on), { ...wt, head }, this.wtMrs.get(wt.branch), { base: this.base, forge: noun }), head };
  }

  remove(wt, cx) {
    if (this.removing) return;
    this.removing = wt.path;
    const on = this.place.on;
    const confirm = this.removeConfirm?.path === wt.path ? this.removeConfirm : null;
    cx.spawn(async (cx) => {
      try {
        const now = await worktreeSnapshot(wt, this.wtList, on, focusedPlace().cwd);
        if (!confirm) {
          if (now.current) throw new Error(`${wt.branch} is the current worktree and cannot be removed`);
          this.removeConfirm = { path: wt.path, ...now, state: await this.stateNow(wt, now.head) };
        } else {
          const { decision, kept } = await removeWorktree(wt, confirm, now, { common: this.common, on });
          if (decision === "refuse") throw new Error(`${wt.branch} is the current worktree and cannot be removed`);
          if (decision === "ask") this.removeConfirm = { path: wt.path, ...now, state: await this.stateNow(wt, now.head) };
          else {
            this.removeConfirm = null;
            if (kept) notify({ title: `Kept ${wt.branch}`, body: kept, level: "info" });
            this.loadWorktrees(cx);
          }
        }
      } catch (error) {
        this.removeConfirm = null;
        notify({ title: `Could not remove ${wt.branch}`, body: message(error), level: "error" });
      }
      this.removing = null;
      cx.notify();
    });
  }

  rules() {
    return columnsFor(shared(BOARD), repoKey(this.repo));
  }

  button(t, id, label, onClick, { busy = false, fill = null } = {}) {
    return div().id(id).flex_none().h(26).px(10).flex().items_center().rounded(6).cursor_pointer().text_size(12)
      .when(Boolean(fill), (e) => e.bg(fill).text_color(t.background).font_medium())
      .when(!fill, (e) => e.bg(t.selected).text_color(t.foreground).hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => { if (!busy) onClick(cx); cx.notify(); })
      .child(busy ? "…" : label);
  }

  card(t, id, bar, top, corner, cornerColor, body) {
    return v_flex().id(id).flex_none().pl(12).pr(10).py(10).gap(6).rounded(6).bg(t.raised).border_l(3).border_color(bar)
      .child(h_flex().gap(8).items_center().min_w(0)
        .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(11.5).text_color(t.dim).child(top))
        .when(Boolean(corner), (e) => e.child(div().flex_none().font_family(MONO).text_size(11.5).text_color(cornerColor).child(corner))))
      .children(body);
  }

  meta(t, parts) {
    return h_flex().gap(10).items_center().flex_wrap().font_family(MONO).text_size(11.5).text_color(t.dim)
      .children(parts.filter(Boolean).map(([text, color]) => div().text_color(color ?? t.dim).child(text)));
  }

  mergeControls(t, item) {
    const armed = this.mergeArmed === item.id;
    const github = this.repo.forge === "github";
    const label = armed ? "Confirm merge" : github ? MERGE_METHODS[this.method()].button : "Merge";
    const merge = this.button(t, `merge-${item.id}`, label, (cx) => this.merge(item, cx),
      { busy: this.merging === item.id, fill: armed ? t.ansi1 : t.ansi2 });
    if (!github) return [merge];
    return [h_flex().flex_none().gap(1).items_center()
      .child(merge)
      .child(this.button(t, `merge-menu-${item.id}`, "▾", () => { this.mergeMenu = this.mergeMenu === item.id ? null : item.id; }, { fill: t.ansi2 }))];
  }

  methodMenu(t, item) {
    const picked = this.method();
    return v_flex().flex_none().p(4).rounded(8).bg(t.background)
      .children(this.methods.map((m) => h_flex().id(`method-${item.id}-${m}`).flex_none().px(8).py(6).gap(8).items_start().rounded(6)
        .cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => {
          setShared(MERGE_METHOD, { ...(shared(MERGE_METHOD) ?? {}), [this.repo.path]: m });
          this.mergeMenu = null;
          this.mergeArmed = null;
          cx.notify();
        })
        .child(div().flex_none().w(14).child(m === picked ? "✓" : ""))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().text_size(12.5).font_semibold().child(MERGE_METHODS[m].title))
          .child(div().text_size(11.5).text_color(t.muted).child(MERGE_METHODS[m].description(null))))));
  }

  mrCard(t, item, column, columns, order, days) {
    const at = enteredAt(column, this.history.get(item.id)?.history ?? null, item.created);
    const stale = isStale(at, Date.now(), days);
    const moving = this.moving.get(item.id);
    const targets = moveTargets(ruleCard(item), columns);
    const primary = primaryTarget(targets, order, column.name);
    const merge = item.approved && this.canMerge(item);
    const ci = item.ci ? CI_TEXT[item.ci] ?? CI_TEXT.other : null;
    const moveButton = (c) => this.button(t, `move-${item.id}-${c.name}`, `→ ${c.name}`, (cx) => this.move(item, c, cx),
      { busy: moving === c.name, fill: c === primary && !merge ? PAINT[colorOf(c)](t) : null });
    const ordered = primary && !merge ? [primary, ...targets.filter((c) => c !== primary)] : targets;
    const reason = item.approved && !merge
      ? (this.repo.forge === "github" && item.mergeable ? "No merge rights" : item.status?.text ?? "Can't merge yet")
      : null;
    return this.card(t, `card-${item.id}`, stale ? t.ansi1 : PAINT[colorOf(column)](t), item.branch,
      at ? `${span(Date.now() - Date.parse(at))} in ${column.name}` : null, stale ? t.ansi1 : t.dim, [
        div().text_size(13.5).font_medium().child(item.title),
        ...(item.labels.length ? [h_flex().flex_wrap().gap(4).children(item.labels.map((label) =>
          div().px(6).py(1).rounded(4).bg(label.color).text_size(10.5).text_color(label.text_color).child(label.name)))] : []),
        this.meta(t, [
          [`!${item.iid}`],
          item.draft && ["draft"],
          ci && [ci[0], t[ci[1]]],
          item.comments > 0 && [`${item.comments} ${item.comments === 1 ? "comment" : "comments"}`],
          [`updated ${ago(item.updated)}`],
        ]),
        h_flex().gap(6).items_center().flex_wrap()
          .children(merge ? this.mergeControls(t, item) : [])
          .children(ordered.map(moveButton))
          .when(Boolean(reason), (e) => e.child(div().font_family(MONO).text_size(11.5).text_color(t.dim).child(reason)))
          .when(this.wtList.some((wt) => wt.branch === item.branch), (e) => e.child(this.button(t, `space-${item.id}`, "Open space",
            (cx) => this.openSpace(item.branch, cx), { busy: this.opening === item.branch })))
          .child(div().flex_1())
          .child(this.button(t, `open-${item.id}`, "↗", () => { openUrl(item.url).catch(() => {}); })),
        ...(this.mergeMenu === item.id && merge ? [this.methodMenu(t, item)] : []),
      ]);
  }

  worktreeCard(t, wt) {
    const { kind, commits } = worktreeKind(this.wtStates.get(wt.path));
    const confirm = this.removeConfirm?.path === wt.path ? this.removeConfirm : null;
    const busy = this.removing === wt.path;
    const space = (fill) => this.button(t, `wt-space-${wt.branch}`, "Open space", (cx) => this.openSpace(wt.branch, cx),
      { busy: this.opening === wt.branch, fill });
    const create = (fill) => this.button(t, `wt-mr-${wt.branch}`, "Create MR ↗", () => { openUrl(newMrUrl(this.repo, wt.branch)).catch(() => {}); }, { fill });
    const removable = (kind === "merged" || kind === "differs") && !wt.main;
    const remove = this.button(t, `wt-remove-${wt.branch}`, confirm ? "Confirm remove" : "Remove worktree", (cx) => this.remove(wt, cx),
      { busy, fill: t.ansi1 });
    const corner = kind === "merged" ? ["merged", t.ansi4]
      : kind === "after" ? [`+${commits} commits after merge`, t.blocked]
        : kind === "differs" ? ["merged, local differs", t.blocked] : [null, t.dim];
    const bar = kind === "merged" ? t.ansi4 : kind === "plain" ? t.dim : t.blocked;
    const actions = removable ? [remove, space(null)]
      : kind === "after" ? [create(t.ansi2), space(null)]
        : [space(t.ansi2), create(null)];
    return this.card(t, `wt-${wt.path}`, bar, wt.branch, corner[0], corner[1], [
      div().text_size(13.5).font_medium().child(wt.branch),
      ...(kind === "after" ? [div().text_size(12).text_color(t.blocked).child(`${commits} ${commits === 1 ? "commit came" : "commits came"} after the merge: keep working or open a new MR`)] : []),
      this.meta(t, [[wt.path]]),
      ...(confirm ? [v_flex().gap(2).p(8).rounded(6).bg(t.background).children(confirmLines(wt, confirm).map((line) =>
        div().text_size(12).text_color(t.muted).child(`· ${line}`)))] : []),
      h_flex().gap(6).items_center().flex_wrap().children(actions)
        .when(Boolean(confirm), (e) => e.child(this.button(t, `wt-cancel-${wt.branch}`, "Cancel", () => { this.removeConfirm = null; }))),
    ]);
  }

  layout() {
    const { columns, order } = this.rules();
    const mine = new Set(this.items.map((i) => i.branch));
    const filter = { query: this.search.value(), kind: this.kind };
    const items = this.items.filter((i) => visible({ mr: true, title: i.title, branch: i.branch }, filter));
    const trees = this.wtList.filter((wt) => wt.branch && wt.branch !== this.defaultBranch && !mine.has(wt.branch)
      && visible({ mr: false, branch: wt.branch }, filter));
    const byColumn = new Map(columns.map((c) => [c, { mrs: [], trees: [] }]));
    for (const item of items) byColumn.get(columnOf(ruleCard(item), columns))?.mrs.push(item);
    for (const wt of trees) byColumn.get(columnOf({ mr: false, approved: false, draft: false, ci: null, labels: [] }, columns))?.trees.push(wt);
    const shown = order.map((name) => columns.find((c) => c.name === name)).filter(Boolean);
    return { columns, order, byColumn, shown, items, trees };
  }

  board(t, view) {
    const { columns, order, byColumn, shown } = view;
    const days = readSetting(shared(KEY), MOD, STALE);
    return h_flex().id("board-columns").flex_1().min_h(0).items_start().gap(16).px(16).pt(4).overflow_x_scrollbar()
      .children(shown.map((column, i) => {
        const { mrs, trees } = byColumn.get(column);
        return v_flex().id(`column-${i}`).w(340).flex_none().h_full().min_h(0).gap(8)
          .child(h_flex().flex_none().h(28).gap(8).items_center()
            .child(div().size(8).rounded(4).bg(PAINT[colorOf(column)](t)))
            .child(div().font_family(MONO).text_size(11.5).text_color(t.muted).child(column.name.toUpperCase()))
            .child(div().px(6).rounded(8).bg(t.raised).font_family(MONO).text_size(10.5).text_color(t.muted).child(`${mrs.length + trees.length}`)))
          .child(v_flex().id(`column-list-${i}`).flex_1().min_h(0).overflow_y_scrollbar().gap(10).pb(12)
            .children(mrs.map((item) => this.mrCard(t, item, column, columns, order, days)))
            .children(trees.map((wt) => this.worktreeCard(t, wt))));
      }));
  }

  statusStrip(t, view) {
    const days = readSetting(shared(KEY), MOD, STALE);
    const { columns, byColumn, shown, items, trees } = view;
    const stale = items.filter((item) => {
      const column = columnOf(ruleCard(item), columns);
      return column && isStale(enteredAt(column, this.history.get(item.id)?.history ?? null, item.created), Date.now(), days);
    }).length;
    return h_flex().flex_none().h(30).px(16).gap(14).items_center().font_family(MONO).text_size(11.5).text_color(t.dim)
      .child(div().child(`${items.length} MRs${trees.length ? ` · ${trees.length} worktrees` : ""}`))
      .children(shown.map((column) => h_flex().gap(5).items_center()
        .child(div().size(6).rounded(3).bg(PAINT[colorOf(column)](t)))
        .child(`${byColumn.get(column).mrs.length + byColumn.get(column).trees.length} ${column.name.toLowerCase()}`)))
      .when(stale > 0, (e) => e.child(div().text_color(t.ansi1).child(`${stale} stale`)))
      .child(div().flex_1())
      .when(Boolean(this.at), (e) => e.child(div().child(`updated ${clock(this.at)}`)));
  }

  render(cx) {
    if (this.overlay) return div();
    const t = theme();
    if (this.repo) {
      const cached = cachedList(shared(MRS), this.repo, Date.now(), 0);
      if (cached && cached.at !== this.at) {
        this.items = cached.items;
        this.at = cached.at;
        this.loadHistories(cx);
      }
    }
    const icon = (id, label, onClick, on = false) => div().id(id).size(24).flex().items_center().justify_center().rounded(6).cursor_pointer()
      .text_color(on ? t.foreground : t.dim).when(on, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { onClick(cx); cx.notify(); })
      .child(label);
    const view = this.repo && !this.editing ? this.layout() : null;
    return v_flex().id("nr-board").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13).bg(t.background)
      .child(h_flex().h(44).flex_none().px(16).gap(10).items_center()
        .child(div().font_semibold().child(titleOf(this.repo ? this.rules() : null)))
        .child(div().min_w(0).truncate().font_family(MONO).text_size(11.5).text_color(t.dim).child(this.repo?.path ?? ""))
        .child(div().flex_1())
        .when(Boolean(view), (e) => e
          .child(Input.new(this.search).w(240).h(26).px(8).items_center().rounded(6).bg(t.raised).text_size(12))
          .child(h_flex().gap(2).p(2).rounded(7).bg(t.raised)
            .children(KINDS.map((kind) => div().id(`board-kind-${kind}`).h(22).px(8).flex().items_center().rounded(5).cursor_pointer().text_size(12)
              .when(this.kind === kind, (el) => el.bg(t.selected).text_color(t.foreground))
              .when(this.kind !== kind, (el) => el.text_color(t.dim).hover((s) => s.text_color(t.foreground)))
              .on_click((_e, cx) => { this.kind = kind; cx.notify(); })
              .child({ all: "All", mrs: "MRs", worktrees: "Worktrees" }[kind])))))
        .when(Boolean(this.repo), (e) => e
          .child(icon("board-edit", "⚙", () => {
            this.editing = !this.editing;
            if (this.editing) this.makeInputs(this.rules().columns);
          }, this.editing))
          .child(icon("board-refresh", this.loading ? svg("mods/workspace-chrome/spinner.svg").size(14).text_color(t.accent).spin(900) : "↻",
            (cx) => { this.error = null; this.refresh(cx); }))))
      .when(Boolean(this.error), (e) => e.child(div().px(16).pb(8).text_color(t.ansi1).child(this.error)))
      .child(!this.repo
        ? div().p(16).text_color(t.dim).child("Show a space with a GitLab or GitHub repo")
        : this.editing ? this.editor(t) : this.board(t, view))
      .when(Boolean(view), (e) => e.child(this.statusStrip(t, view)));
  }

  saveRules(next) {
    const store = shared(BOARD);
    const all = store && typeof store === "object" ? { ...store } : {};
    if (next) all[repoKey(this.repo)] = next;
    else delete all[repoKey(this.repo)];
    setShared(BOARD, all);
    this.makeInputs(this.rules().columns);
  }

  change(fn) {
    const { columns, order, title } = this.rules();
    const next = { columns: columns.map((c) => ({ ...c, when: { ...c.when }, ...(c.move ? { move: { ...c.move } } : {}) })), order: [...order], ...(title ? { title } : {}) };
    fn(next);
    this.saveRules(next);
  }

  commitField(i, field, raw) {
    const text = raw.trim();
    this.change(({ columns, order }) => {
      const c = columns[i];
      if (!c) return;
      if (field === "name") {
        if (!text || columns.some((o, j) => j !== i && o.name === text)) return;
        const at = order.indexOf(c.name);
        if (at >= 0) order[at] = text;
        c.name = text;
      } else if (field === "label") {
        if (text) c.when.label = text;
        else delete c.when.label;
      } else {
        const list = text.split(",").map((s) => s.trim()).filter(Boolean);
        const move = { ...c.move, [field]: list };
        if (!list.length) delete move[field];
        if (Object.keys(move).length) c.move = move;
        else delete c.move;
      }
    });
  }

  resetColumns() {
    const { title } = this.rules();
    this.saveRules(title ? { title } : null);
  }

  makeInputs(columns) {
    this.inputs = {};
    const title = this.rules().title ?? "";
    const titleState = InputState.new({ placeholder: TITLE });
    titleState.set_value(title);
    const commitTitle = (_e, cx) => {
      const text = titleState.value().trim();
      if (text !== title) this.change((n) => { if (text) n.title = text; else delete n.title; });
      cx.notify();
    };
    titleState.on("blur", commitTitle);
    titleState.on("submit", commitTitle);
    this.inputs.title = titleState;
    columns.forEach((c, i) => {
      const values = { name: c.name, label: c.when?.label ?? "", add: (c.move?.add ?? []).join(", "), remove: (c.move?.remove ?? []).join(", ") };
      for (const [field, value] of Object.entries(values)) {
        const state = InputState.new({ placeholder: field === "name" ? "Column name" : field === "label" ? "any label" : "labels, comma-separated" });
        state.set_value(value);
        state.on("blur", (_e, cx) => { if (state.value() !== value) this.commitField(i, field, state.value()); cx.notify(); });
        state.on("submit", (_e, cx) => { if (state.value() !== value) this.commitField(i, field, state.value()); cx.notify(); });
        this.inputs[`${i}.${field}`] = state;
      }
    });
  }

  cycle(i, key, values) {
    this.change(({ columns }) => {
      const when = columns[i].when;
      const next = values[(values.indexOf(when[key]) + 1) % values.length];
      if (next === undefined) delete when[key];
      else when[key] = next;
    });
  }

  swap(list, i, j) {
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
  }

  editor(t) {
    const { columns, order } = this.rules();
    const field = (i, name, w) => (this.inputs?.[`${i}.${name}`] ? Input.new(this.inputs[`${i}.${name}`]) : div()).w(w).h(26).px(8).items_center().rounded(6)
      .bg(t.background).text_size(12);
    const show = (v) => (v === undefined ? "any" : v === true ? "yes" : v === false ? "no" : v);
    const chip = (i, key, values) => this.button(t, `when-${i}-${key}`, `${key}: ${show(columns[i].when?.[key])}`, () => this.cycle(i, key, values));
    const tri = [undefined, true, false];
    const label = (text) => div().font_family(MONO).text_size(11).text_color(t.dim).child(text);
    return v_flex().id("board-editor").flex_1().min_h(0).overflow_y_scrollbar().px(16).pb(16).gap(10)
      .child(h_flex().gap(8).items_center()
        .child(label("BOARD NAME"))
        .child((this.inputs?.title ? Input.new(this.inputs.title) : div()).w(260).h(26).px(8).items_center().rounded(6).bg(t.raised).text_size(12)))
      .child(div().text_size(12).text_color(t.dim).child("A card goes to the first column whose conditions all hold (top to bottom). A column with labels to add or remove is a move target. ← → set the order on screen."))
      .children(columns.map((c, i) => v_flex().id(`rule-${i}`).flex_none().pl(12).pr(10).py(10).gap(8).rounded(6).bg(t.raised)
        .border_l(3).border_color(PAINT[colorOf(c)](t))
        .child(h_flex().gap(6).items_center()
          .child(div().w(18).font_family(MONO).text_size(11).text_color(t.dim).child(`${i + 1}`))
          .child(field(i, "name", 180))
          .children(COLORS.map((name) => div().id(`rule-color-${i}-${name}`).size(16).rounded(8).cursor_pointer().bg(PAINT[name](t))
            .when(colorOf(c) === name, (el) => el.border_2().border_color(t.foreground))
            .on_click((_e, cx) => { this.change((n) => { n.columns[i].color = name; }); cx.notify(); })))
          .child(div().flex_1())
          .child(this.button(t, `rule-up-${i}`, "↑", () => this.change((n) => this.swap(n.columns, i, i - 1))))
          .child(this.button(t, `rule-down-${i}`, "↓", () => this.change((n) => this.swap(n.columns, i, i + 1))))
          .child(this.button(t, `rule-left-${i}`, "←", () => this.change((n) => { const at = n.order.indexOf(n.columns[i]?.name); if (at >= 0) this.swap(n.order, at, at - 1); })))
          .child(this.button(t, `rule-right-${i}`, "→", () => this.change((n) => { const at = n.order.indexOf(n.columns[i]?.name); if (at >= 0) this.swap(n.order, at, at + 1); })))
          .child(this.button(t, `rule-delete-${i}`, "🗑", () => this.change((n) => {
            const [gone] = n.columns.splice(i, 1);
            n.order = n.order.filter((name) => name !== gone?.name);
          }))))
        .child(h_flex().gap(6).items_center().flex_wrap().pl(24)
          .child(label("WHEN"))
          .child(label("label"))
          .child(field(i, "label", 140))
          .child(chip(i, "approved", tri))
          .child(chip(i, "draft", tri))
          .child(chip(i, "ci", [undefined, "ok", "bad", "running"]))
          .child(chip(i, "mr", tri)))
        .child(h_flex().gap(6).items_center().flex_wrap().pl(24)
          .child(label("MOVE"))
          .child(label("add"))
          .child(field(i, "add", 200))
          .child(label("remove"))
          .child(field(i, "remove", 200)))))
      .child(h_flex().gap(6)
        .child(this.button(t, "rule-add", "+ Column", () => this.change((n) => {
          let k = n.columns.length + 1;
          while (n.columns.some((c) => c.name === `Column ${k}`)) k += 1;
          n.columns.push({ name: `Column ${k}`, color: "grey", when: {} });
          n.order.push(`Column ${k}`);
        })))
        .child(this.button(t, "rule-reset", "Reset", () => this.resetColumns())))
      .child(div().font_family(MONO).text_size(11).text_color(t.dim).child(`Screen order: ${order.join(" · ")}`));
  }
}
