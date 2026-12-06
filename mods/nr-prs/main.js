// Right-side panel: my open merge requests (GitLab) or pull requests (GitHub) in
// the repo of the focused terminal, which the nr-tabs mod shares as "nr.repo".
// Hosts and logins come from glab's and gh's own config, never from this repo.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, TextView } from "gpui-base";
import { checking, focused, notify, panes, props, run, settings, shared, spaces, theme } from "herdr";
import {
  GITLAB_CI, githubCi, githubOverview, gitlabOverview, githubThreads, gitlabThreads, unresolved,
  summary, githubStages, gitlabStages, agentText, threadsText, ago, duration,
} from "./branch-pr.js";
import { execTool } from "./exec-tool.js";
import { openBranch } from "./worktree.js";
// The same host rules as nr-links' Ctrl+click in a terminal (nr-links.json),
// whether or not nr-links is installed: lib/open-link.js, copied in.
import { openUrl } from "./open-link.js";
import { KEY, readSetting } from "./settings.js";
import { TICK, due } from "./poll.js";
import { MOD, REFRESH } from "./settings-spec.js";

// The focused terminal's folder and machine: the repo this list belongs to, since
// a click on the panel leaves the terminal focused.
function focusedPlace() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}

// glab and gh run here, with this machine's logins: the PATH a terminal has.
const runTool = (tool, args) => execTool(tool, args);

// GitHub only gives a label's background, so pick the text color for it.
function textOn(hex) {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 128 ? "#1F1E24" : "#FFFFFF";
}

const GITLAB_STATUS = {
  conflict: { text: "Conflicts", kind: "bad" },
  discussions_not_resolved: { text: "Unresolved threads", kind: "warn" },
  need_rebase: { text: "Needs rebase", kind: "warn" },
  not_approved: { text: "Needs approval", kind: "warn" },
  mergeable: { text: "Ready", kind: "ok" },
  // GitLab computes the status lazily: with_merge_status_recheck asks it to, and
  // a later refresh gets the real one.
  unchecked: { text: "Checking", kind: "muted" },
  checking: { text: "Checking", kind: "muted" },
  // The Draft chip already says it.
  draft_status: null,
};

function gitlabStatus(status) {
  if (status in GITLAB_STATUS) return GITLAB_STATUS[status];
  return { text: status.replaceAll("_", " "), kind: "muted" };
}

function githubStatus(pr) {
  if (pr.mergeable === "CONFLICTING") return { text: "Conflicts", kind: "bad" };
  if (pr.isDraft) return null;
  if (pr.reviewDecision === "CHANGES_REQUESTED") return { text: "Changes requested", kind: "warn" };
  if (pr.mergeable === "UNKNOWN" || pr.mergeStateStatus === "UNKNOWN") return { text: "Checking", kind: "muted" };
  if (pr.mergeStateStatus === "BEHIND") return { text: "Needs rebase", kind: "warn" };
  if (pr.mergeStateStatus === "UNSTABLE") return { text: "Checks failing", kind: "bad" };
  if (pr.reviewDecision === "REVIEW_REQUIRED") return { text: "Needs review", kind: "warn" };
  if (pr.mergeStateStatus === "CLEAN" || pr.mergeStateStatus === "HAS_HOOKS") return { text: "Ready", kind: "ok" };
  return { text: pr.mergeStateStatus.toLowerCase().replaceAll("_", " "), kind: "muted" };
}

// The REST list has no pipelines and no approvals, and one request per MR would be
// 35 of them. Both are niceties, so a failure here leaves the list as it is, only
// without the dots and the Approved chips.
async function addGitlabDetails(items, { host, path }) {
  if (!items.length) return;
  const iids = items.map((item) => JSON.stringify(String(item.iid))).join(",");
  const query = `query { project(fullPath: ${JSON.stringify(path)}) { mergeRequests(iids: [${iids}]) { nodes { iid headPipeline { status } approvedBy { count } } } } }`;
  try {
    const result = await runTool("glab", ["api", "graphql", ...(host ? ["--hostname", host] : []), "-f", `query=${query}`]);
    if (result.code !== 0) return;
    const nodes = JSON.parse(result.stdout).data.project.mergeRequests.nodes;
    const details = new Map(nodes.map((node) => [node.iid, node]));
    for (const item of items) {
      const node = details.get(String(item.iid));
      const value = node?.headPipeline?.status;
      item.ci = value ? GITLAB_CI[value] ?? "other" : null;
      // One approval is enough; "Needs approval" already says when the rules want more.
      item.approved = (node?.approvedBy?.count ?? 0) > 0;
    }
  } catch {}
}

const FORGES = {
  gitlab: {
    tool: "glab",
    title: "Merge requests",
    args: ({ host, path }) => [
      "api",
      ...(host ? ["--hostname", host] : []),
      `projects/${encodeURIComponent(path)}/merge_requests?scope=created_by_me&state=opened&order_by=updated_at&sort=desc&per_page=50&with_labels_details=true&with_merge_status_recheck=true`,
    ],
    item: (mr) => ({
      id: mr.id, title: mr.title, url: mr.web_url, draft: mr.draft, ref: mr.references.full, labels: mr.labels,
      branch: mr.source_branch, updated: mr.updated_at, iid: mr.iid, ci: null, approved: false,
      // A draft or an unresolved thread hides a conflict from detailed_merge_status.
      status: mr.has_conflicts ? GITLAB_STATUS.conflict : gitlabStatus(mr.detailed_merge_status),
      comments: mr.user_notes_count,
    }),
  },
  github: {
    tool: "gh",
    title: "Pull requests",
    args: ({ host, path }) => [
      "pr", "list", "--repo", host ? `${host}/${path}` : path, "--author", "@me", "--state", "open",
      "--limit", "50", "--json", "number,title,url,isDraft,headRefName,updatedAt,statusCheckRollup,labels,mergeable,mergeStateStatus,reviewDecision,latestReviews,comments",
    ],
    item: (pr, { path }) => ({
      id: pr.number, title: pr.title, url: pr.url, draft: pr.isDraft, ref: `${path}#${pr.number}`,
      branch: pr.headRefName, updated: pr.updatedAt, ci: githubCi(pr.statusCheckRollup),
      labels: pr.labels.map((l) => ({ name: l.name, color: `#${l.color}`, text_color: textOn(l.color) })),
      status: githubStatus(pr), comments: pr.comments.length,
      // Each reviewer's last review: one of them approving is enough.
      approved: pr.latestReviews.some((review) => review.state === "APPROVED"),
    }),
  },
};

async function fetchItems(repo) {
  const forge = FORGES[repo.forge];
  let result;
  try {
    result = await runTool(forge.tool, forge.args(repo));
  } catch {
    return { items: [], error: `${forge.tool} не встановлено` };
  }
  if (result.code !== 0) {
    const stderr = result.stderr.trim();
    if (/401|unauthorized|auth login/i.test(stderr)) return { items: [], error: "не авторизовано" };
    return { error: stderr || `${forge.tool} exited with ${result.code}` };
  }
  try {
    const items = JSON.parse(result.stdout).map((item) => forge.item(item, repo));
    // Most recently updated first. gh has no reliable order of its own for this.
    items.sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
    if (repo.forge === "gitlab") await addGitlabDetails(items, repo);
    return { items, error: null };
  } catch (error) {
    return { error: `Unexpected ${forge.tool} output: ${error}` };
  }
}

// The Branch tab: the MR/PR whose source is the focused terminal's branch.
// { branch, pr: overview | null, items: comments, stages: checks, error }.
async function fetchBranch(repo, place) {
  const head = await execTool("git", ["rev-parse", "--abbrev-ref", "HEAD"], place);
  const branch = head.code === 0 ? head.stdout.trim() : null;
  if (!branch || branch === "HEAD") return { branch: null, pr: null };
  const json = async (tool, args) => {
    const r = await runTool(tool, args);
    if (r.code !== 0) throw new Error(r.stderr.trim() || `${tool} exited with ${r.code}`);
    return JSON.parse(r.stdout);
  };
  const hostArgs = repo.host ? ["--hostname", repo.host] : [];
  if (repo.forge === "github") {
    const name = repo.host ? `${repo.host}/${repo.path}` : repo.path;
    const view = await runTool("gh", ["pr", "view", branch, "--repo", name, "--json",
      "number,title,url,state,isDraft,body,author,headRefName,baseRefName,statusCheckRollup,latestReviews,reviewRequests,reviews"]);
    if (view.code !== 0) {
      if (/no pull requests? found/i.test(view.stderr)) return { branch, pr: null };
      throw new Error(view.stderr.trim() || `gh exited with ${view.code}`);
    }
    const pr = JSON.parse(view.stdout);
    const [owner, ...rest] = repo.path.split("/");
    const query = `query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $number) {
      reviewThreads(first: 100) { nodes { isResolved path line originalLine comments(first: 50) { nodes { author { login } body createdAt url diffHunk } } } }
      comments(first: 100) { nodes { author { login } body createdAt url } } } } }`;
    const data = await json("gh", ["api", "graphql", ...hostArgs, "-f", `query=${query}`,
      "-f", `owner=${owner}`, "-f", `name=${rest.join("/")}`, "-F", `number=${pr.number}`]);
    return { branch, pr: githubOverview(pr), items: githubThreads(data, pr.reviews), stages: githubStages(pr.statusCheckRollup) };
  }
  const project = `projects/${encodeURIComponent(repo.path)}`;
  const list = await json("glab", ["api", ...hostArgs,
    `${project}/merge_requests?source_branch=${encodeURIComponent(branch)}&state=all&order_by=updated_at&sort=desc&per_page=10`]);
  // The open one, else the latest
  const found = list.find((m) => m.state === "opened") ?? list[0];
  if (!found) return { branch, pr: null };
  const base = `${project}/merge_requests/${found.iid}`;
  const [mr, approvals, discussions] = await Promise.all([
    json("glab", ["api", ...hostArgs, base]),
    json("glab", ["api", ...hostArgs, `${base}/approvals`]).catch(() => null),
    json("glab", ["api", ...hostArgs, `${base}/discussions?per_page=100`]),
  ]);
  const jobs = mr.head_pipeline?.id
    ? await json("glab", ["api", ...hostArgs, `${project}/pipelines/${mr.head_pipeline.id}/jobs?per_page=100`]).catch(() => [])
    : [];
  return {
    branch, pr: gitlabOverview(mr, approvals), items: gitlabThreads(discussions, mr.web_url), stages: gitlabStages(jobs),
    target: { project, iid: mr.iid, hostArgs },
  };
}

// Only emoji drawn in colour by default: ⚠️, ⚪, ⏭️ and ⚙️ are text symbols first,
// and the UI font's own outline glyph wins over the colour one (seen in Herdr).
const CHECK_ICON = { ok: "✅", bad: "❌", warn: "🟠", running: "⏳", skipped: "⏩", manual: "🔧", other: "🔘" };
const REVIEWER = {
  approved: ["✅", "Approved"], changes: ["❌", "Changes requested"], requested: ["⏳", "Review requested"], commented: ["💬", "Commented"],
};
// Plain text the user can select: a TextView, as a div's text can't be.
const selectable = (id, text) =>
  TextView.markdown(id, text.replace(/[\\`*_[\]<>#|~]/g, "\\$&")).selectable(true).raw_html(false);

// What Send to agent pastes for a CI job: enough for the agent to look it up.
const jobText = (stage, job) =>
  `CI job ${job.name} (stage ${stage.name}) is ${job.state === "bad" ? "failing" : job.state}${job.url ? `: ${job.url}` : ""}`;

const STATE_TEXT = { open: "Open", draft: "Draft", merged: "✅ Merged", closed: "Closed" };
const STATE_COLOR = { open: (t) => t.ansi2, draft: (t) => t.muted, merged: (t) => t.ansi5, closed: (t) => t.ansi1 };

export default class MyPrs extends View {
  init(_props, cx) {
    this.mrs = [];
    this.error = null;
    this.loading = false;
    this.request = 0;
    // Branch first and by default (the user's call)
    this.tab = "branch";
    this.branchData = null;
    this.branchLoading = false;
    this.branchRequest = 0;
    this.fold = new Set();
    this.branchCache = new Map();
    this.mineCache = new Map();
    // `herdr-app check` runs init for real and would leave the timer stranded
    if (checking()) return;
    // The interval follows Mod settings: read on every tick
    this.last = Date.now();
    cx.timer.every(TICK, (cx) => {
      const now = Date.now();
      if (!due(now, this.last, readSetting(shared(KEY), MOD, REFRESH))) return;
      this.last = now;
      if (this.tab === "branch") this.refreshBranch(cx);
      else this.refresh(cx);
      cx.notify();
    });
  }

  // The answer is kept per branch key: switching back shows it at once, while
  // this refresh runs behind it (only ↻ turns).
  refreshBranch(cx) {
    const repo = shared("nr.repo");
    if (!repo) return;
    this.pruneBranchCache();
    const request = ++this.branchRequest;
    const key = this.branchKey;
    this.branchLoading = true;
    cx.spawn(async (cx) => {
      let answer;
      try {
        answer = { ...(await fetchBranch(repo, focusedPlace())), error: null };
      } catch (error) {
        answer = { ...this.branchCache.get(key), error: error.message ?? `${error}` };
      }
      this.branchCache.set(key, answer);
      if (request !== this.branchRequest) return;
      this.branchData = answer;
      this.branchLoading = false;
      cx.notify();
    });
  }

  // An answer lives while some terminal or space is in its folder: a removed
  // worktree's terminals go with it, and so does its answer here.
  pruneBranchCache() {
    const live = new Set([...panes().map((p) => p.cwd), ...spaces().map((s) => s.folder)].filter(Boolean));
    for (const key of this.branchCache.keys()) {
      const cwd = JSON.parse(key)[1]?.cwd;
      if (!live.has(cwd)) this.branchCache.delete(key);
    }
  }

  // Pasted into the focused terminal's prompt without Enter, so it can be added to.
  // The panel click leaves the terminal focused; the clipboard carries the text.
  sendToAgent(text, key, cx) {
    cx.write_to_clipboard(text);
    run("terminal.paste");
    this.flash(key, cx);
  }

  // A button's "done" mark for a moment
  flash(key, cx) {
    this.copied = key;
    cx.notify();
    cx.timer.after(1500, (cx) => {
      if (this.copied !== key) return;
      this.copied = null;
      cx.notify();
    });
  }

  // Two clicks: the first arms the button for 3 s, the second merges.
  merge(d, cx) {
    if (this.merging) return;
    if (this.mergeArmed !== d.pr.number) {
      this.mergeArmed = d.pr.number;
      cx.notify();
      cx.timer.after(3000, (cx) => {
        if (this.mergeArmed !== d.pr.number) return;
        this.mergeArmed = null;
        cx.notify();
      });
      return;
    }
    this.mergeArmed = null;
    this.merging = true;
    cx.notify();
    const { project, iid, hostArgs } = d.target;
    const { squash, removeBranch } = d.pr.merge;
    cx.spawn(async (cx) => {
      try {
        const r = await runTool("glab", ["api", ...hostArgs, "-X", "PUT", `${project}/merge_requests/${iid}/merge`,
          "-f", `squash=${squash}`, "-f", `should_remove_source_branch=${removeBranch}`]);
        if (r.code !== 0) throw new Error(r.stderr.trim() || `glab exited with ${r.code}`);
        notify({ title: `Merged !${iid}`, body: d.pr.title });
      } catch (error) {
        notify({ title: `Could not merge !${iid}`, body: error.message ?? `${error}`, level: "error" });
      }
      this.merging = false;
      this.refreshBranch(cx);
      cx.notify();
    });
  }

  toggle(key, cx) {
    if (this.fold.has(key)) this.fold.delete(key);
    else this.fold.add(key);
    cx.notify();
  }

  // ▾ Title [count] ……… right
  sectionHead(t, key, title, count, right) {
    const open = !this.fold.has(key);
    return h_flex().id(`sec-${key}`).flex_none().h(34).px(10).gap(6).items_center().cursor_pointer()
      .on_click((_e, cx) => this.toggle(key, cx))
      .child(div().flex_none().w(10).text_size(10).text_color(t.dim).child(open ? "▾" : "▸"))
      .child(div().flex_none().text_size(12.5).text_color(t.muted).child(title))
      .when(count != null, (e) => e.child(div().flex_none().px(5).rounded(4).border_1().border_color(t.border).text_size(10.5).text_color(t.muted).child(`${count}`)))
      .child(div().flex_1())
      .when(Boolean(right), (e) => e.child(right));
  }

  // The Mine list's action button
  iconButton(t, id, label, onClick) {
    return div().id(id).flex_none().size(26).flex().items_center().justify_center().rounded(5).cursor_pointer()
      .text_size(15).text_color(t.muted).hover((s) => s.bg(t.raised).text_color(t.foreground))
      .on_click(onClick)
      .child(label);
  }

  button(t, id, label, onClick, { primary = false, danger = false } = {}) {
    return div().id(id).flex_none().h(28).px(10).flex().items_center().rounded(7).cursor_pointer().text_size(12.5)
      .border_1().border_color(danger ? t.ansi1 : t.border)
      .when(primary, (e) => e.bg(t.solid).text_color(t.solid_foreground).hover((s) => s.opacity(0.88)))
      .when(!primary, (e) => e.bg(t.raised).text_color(danger ? t.ansi1 : t.foreground).hover((s) => s.bg(t.hover)))
      .on_click(onClick)
      .child(label);
  }

  overviewTab(pr, t) {
    const worst = ["changes", "requested", "commented", "approved"].find((s) => pr.reviewers.some((r) => r.state === s));
    return v_flex().flex_none()
      .child(this.sectionHead(t, "reviewers", "Reviewers", pr.reviewers.length,
        worst ? div().text_size(12).text_color(worst === "changes" ? t.ansi1 : worst === "approved" ? t.ansi2 : t.muted).child(REVIEWER[worst][1]) : null))
      .when(!this.fold.has("reviewers"), (e) => e.child(v_flex().flex_none().px(12).pb(8).gap(2)
        .children(pr.reviewers.map((r) => h_flex().h(28).gap(8).items_center()
          .child(div().flex_none().text_size(12).child(REVIEWER[r.state][0]))
          .child(div().flex_1().min_w(0).text_size(13.5).child(selectable(`reviewer-${r.name}`, r.name)))
          .child(div().flex_none().text_size(12).text_color(t.dim).child(REVIEWER[r.state][1]))))
        .when(!pr.reviewers.length, (e) => e.child(div().text_size(12.5).text_color(t.dim).child("No reviewers")))))
      .child(div().h(1).mx(10).bg(t.border))
      .child(this.sectionHead(t, "description", "Description"))
      .when(!this.fold.has("description"), (e) => e.child(div().px(12).pb(10).min_w(0).text_size(13.5).text_color(t.foreground)
        .child(pr.body ? TextView.markdown("branch-body", pr.body).selectable(true).raw_html(false) : div().text_color(t.dim).child("No description"))));
  }

  commentsTab(d, t) {
    const now = Date.now();
    const authors = [...new Set(d.items.flatMap((i) => i.notes.map((n) => n.author)))];
    const shown = d.items
      .filter((i) => !this.author || i.notes.some((n) => n.author === this.author))
      .filter((i) => !this.onlyUnresolved || i.label === "Unresolved");
    const toSend = unresolved(shown);
    const chip = (id, label, on, onClick) => div().id(id).flex_none().h(28).px(10).flex().items_center().gap(4).rounded(7).cursor_pointer()
      .border_1().border_color(on ? t.input : t.border).text_size(12.5).text_color(on ? t.foreground : t.dim)
      .hover((s) => s.text_color(t.foreground)).on_click(onClick).child(label);
    return v_flex().flex_none()
      .child(h_flex().flex_none().px(10).py(8).gap(6).items_center().border_b(1).border_color(t.border)
        .child(chip("c-author", `Author ${this.author ?? "All"} ▾`, Boolean(this.author), (_e, cx) => { this.authorMenu = !this.authorMenu; cx.notify(); }))
        .child(chip("c-unresolved", "Unresolved", Boolean(this.onlyUnresolved), (_e, cx) => { this.onlyUnresolved = !this.onlyUnresolved; cx.notify(); }))
        .child(div().flex_1())
        .when(toSend.length > 0, (e) => e.child(this.button(t, "c-send-all",
          this.copied === "send-all" ? "✅ Sent" : `Send ${toSend.length} to agent`,
          (_e, cx) => this.sendToAgent(threadsText(shown), "send-all", cx)))))
      .when(Boolean(this.authorMenu), (e) => e.child(v_flex().flex_none().mx(10).my(4).p(4).rounded(8).border_1().border_color(t.border).bg(t.raised)
        .children([null, ...authors].map((a) => div().id(`c-author-${a ?? "all"}`).h(26).px(8).flex().items_center().rounded(5).cursor_pointer()
          .text_size(12.5).text_color(this.author === a ? t.accent : t.foreground).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { this.author = a; this.authorMenu = false; cx.notify(); })
          .child(a ?? "All")))))
      .children(shown.map((item, i) => this.thread(item, i, t, now)))
      .when(!shown.length, (e) => e.child(div().p(12).text_size(12.5).text_color(t.dim).child("No comments")));
  }

  thread(item, i, t, now) {
    const key = `thread-${i}`;
    // Resolved threads start folded
    const open = item.resolved ? this.fold.has(key) : !this.fold.has(key);
    const labelColor = item.label === "Unresolved" ? t.blocked : item.label === "Changes requested" ? t.ansi1 : t.muted;
    return v_flex().flex_none().border_b(1).border_color(t.border)
      .child(h_flex().id(`th-${i}`).flex_none().h(34).px(10).gap(6).items_center().min_w(0).cursor_pointer()
        .on_click((_e, cx) => this.toggle(key, cx))
        .child(div().flex_none().w(10).text_size(10).text_color(t.dim).child(open ? "▾" : "▸"))
        .child(div().flex_none().text_size(12.5).text_color(labelColor).child(item.label))
        .when(Boolean(item.file), (e) => e.child(div().min_w(0).truncate().text_size(12.5).text_color(t.accent).child(`${item.file}${item.line ? `:${item.line}` : ""}`)))
        .when(!open, (e) => e.child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(`${item.notes[0].author}: ${item.notes[0].body.split("\n")[0]}`))))
      .when(open, (e) => e.child(v_flex().flex_none().px(12).pb(10).gap(10)
        .when(Boolean(item.hunk), (e) => e.child(v_flex().flex_none().p(8).rounded(7).bg(t.raised)
          .font_family(settings().font_family ?? "JetBrains Mono").text_size(12)
          .children(item.hunk.split("\n").map((line) => div().truncate()
            .text_color(line.startsWith("+") ? t.ansi2 : line.startsWith("-") ? t.ansi1 : line.startsWith("@@") ? t.dim : t.foreground)
            .child(line || " ")))))
        .children(item.notes.map((n, j) => v_flex().flex_none().gap(4)
          .child(h_flex().gap(6).items_center()
            .child(div().flex_none().text_size(13).font_semibold().child(n.author))
            .child(div().flex_none().text_size(12).text_color(t.dim).child(ago(n.at, now)))
            .child(div().flex_1())
            .child(div().id(`copy-${i}-${j}`).flex_none().size(24).flex().items_center().justify_center().rounded(5).cursor_pointer()
              .text_size(12).hover((s) => s.bg(t.hover))
              .on_click((_e, cx) => { cx.write_to_clipboard(n.body); this.flash(`copy-${i}-${j}`, cx); })
              .child(this.copied === `copy-${i}-${j}` ? "✅" : "📋"))
            .when(Boolean(n.url), (e) => e.child(div().id(`open-${i}-${j}`).flex_none().size(24).flex().items_center().justify_center().rounded(5).cursor_pointer()
              .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click(() => { openUrl(n.url).catch(() => {}); })
              .child("↗"))))
          .child(div().min_w(0).text_size(13.5).child(TextView.markdown(`note-${i}-${j}`, n.body).selectable(true).raw_html(false)))
          .when(!item.resolved, (e) => e.child(h_flex().child(div().flex_1())
            .child(this.button(t, `send-${i}-${j}`, this.copied === `send-${i}-${j}` ? "✅ Sent" : "Send to agent",
              (_e, cx) => this.sendToAgent(agentText(item, n), `send-${i}-${j}`, cx)))))))));
  }

  checksTab(stages, t) {
    return v_flex().flex_none()
      // The stages in a row, as GitLab's pipeline graph
      .when(stages.length > 0, (e) => e.child(h_flex().flex_none().flex_wrap().px(12).py(10).gap(2).items_center().border_b(1).border_color(t.border)
        .children(stages.flatMap((s, i) => [
          ...(i ? [div().flex_none().w(8).h(1).bg(t.border)] : []),
          div().id(`stage-dot-${i}`).flex_none().text_size(14).tooltip(s.name).child(CHECK_ICON[s.state]),
        ]))))
      .children(stages.map((s, i) => {
        const key = `stage-${s.name}`;
        // Every stage starts folded (the user's call); the strip above shows which failed
        const open = this.fold.has(key);
        return v_flex().flex_none().border_b(1).border_color(t.border)
          .child(h_flex().id(`stage-${i}`).flex_none().h(34).px(10).gap(8).items_center().cursor_pointer()
            .on_click((_e, cx) => this.toggle(key, cx))
            .child(div().flex_none().w(10).text_size(10).text_color(t.dim).child(open ? "▾" : "▸"))
            .child(div().flex_none().text_size(13).child(CHECK_ICON[s.state]))
            .child(div().flex_1().min_w(0).truncate().text_size(13).font_medium().child(s.name))
            .child(div().flex_none().text_size(12).text_color(t.dim).child(`${s.jobs.length}`)))
          // A job row does nothing on click, so its name can be selected; Send to
          // agent and ↗ are buttons, as in the Mine list (the user's call)
          .when(open, (e) => e.child(v_flex().flex_none().pb(6)
            .children(s.jobs.map((j, k) => h_flex().flex_none().min_h(32).pl(30).pr(8).gap(8).items_center()
              .child(div().flex_none().text_size(12).child(CHECK_ICON[j.state]))
              .child(div().flex_1().min_w(0).text_size(13).child(selectable(`job-name-${i}-${k}`, j.name)))
              .child(div().flex_none().text_size(12).text_color(t.dim).child(duration(j.seconds)))
              .child(this.button(t, `job-send-${i}-${k}`, this.copied === `job-send-${i}-${k}` ? "✅ Sent" : "Send to agent",
                (_e, cx) => this.sendToAgent(jobText(s, j), `job-send-${i}-${k}`, cx)))
              .when(Boolean(j.url), (e) => e.child(this.iconButton(t, `job-open-${i}-${k}`, "↗", () => { openUrl(j.url).catch(() => {}); })))))));
      }))
      .when(!stages.length, (e) => e.child(div().p(12).text_size(12.5).text_color(t.dim).child("No checks")));
  }

  // After the reference the user gave: title card, the numbers strip, then
  // Overview | Comments | Checks. Read-only, except Merge (the user's call).
  branchView(t) {
    const d = this.branchData;
    if (!d) return div().p(12).text_color(t.dim).child("Loading…");
    if (!d.branch) return div().p(12).text_color(t.dim).child(d.error ?? "Not on a branch");
    if (!d.pr) return div().p(12).text_color(t.dim).child(d.error ?? `No merge request for ${d.branch}`);
    const pr = d.pr;
    const sum = summary(pr, d.items, d.stages);
    const num = ([a, b]) => div().text_color(a < b ? t.ansi1 : t.ansi2).child(`${a}/${b}`);
    const dot = () => div().text_color(t.dim).child("·");
    const sub = this.subTab ?? "overview";
    const subTab = (id, label, count) => h_flex().id(`sub-${id}`).flex_none().h(36).gap(6).items_center().cursor_pointer()
      .border_b(2).border_color(sub === id ? t.foreground : t.background)
      .text_size(13.5).text_color(sub === id ? t.foreground : t.dim).hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { this.subTab = id; cx.notify(); })
      .child(label)
      .when(count != null, (e) => e.child(div().px(5).rounded(4).border_1().border_color(t.border).text_size(10.5).text_color(t.muted).child(`${count}`)));
    const armed = this.mergeArmed === pr.number;
    return v_flex().flex_none()
      .when(Boolean(d.error), (e) => e.child(div().px(12).pt(8).text_size(12).text_color(t.ansi1).child(d.error)))
      .child(v_flex().flex_none().px(12).pt(10).pb(10).gap(8)
        .child(h_flex().gap(8).items_center().min_w(0)
          .child(svg("mods/nr-tabs/branch.svg").flex_none().size(15).text_color(t.ansi2))
          .child(div().flex_1().min_w(0).text_size(14.5).font_semibold().child(selectable("branch-title", pr.title)))
          .child(div().flex_none().text_size(13).text_color(t.dim).child(`#${pr.number}`))
          .child(div().id("branch-open").flex_none().size(26).flex().items_center().justify_center().rounded(5).cursor_pointer()
            .text_size(14).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_click(() => { openUrl(pr.url).catch(() => {}); })
            .child("↗")))
        .child(h_flex().gap(8).items_center().min_w(0)
          // The state as a coloured chip: after a Merge it has to show (the user's complaint)
          .child(div().flex_none().h(22).px(8).flex().items_center().rounded(11).border_1().text_size(12).font_medium()
            .border_color(STATE_COLOR[pr.state](t)).text_color(STATE_COLOR[pr.state](t))
            .child(STATE_TEXT[pr.state]))
          .child(div().flex_1().min_w(0).text_size(12.5).text_color(t.dim)
            .child(selectable("branch-refs", `${pr.author} · ${pr.head} → ${pr.base}`)))
          .when(Boolean(pr.merge), (e) => e.child(this.button(t, "branch-merge",
            this.merging ? "Merging…" : armed ? "Confirm merge" : "Merge",
            (_e, cx) => this.merge(d, cx), { primary: !armed, danger: armed }))))
        .child(h_flex().flex_none().flex_wrap().h(34).px(12).gap(8).items_center().rounded(7).bg(t.raised).text_size(12.5).text_color(t.dim)
          .child("Checks").child(num(sum.checks)).child(dot())
          .child("Reviews").child(num(sum.reviews)).child(dot())
          .child("Unresolved").child(div().text_color(sum.unresolved ? t.ansi1 : t.ansi2).child(`${sum.unresolved}`))))
      .child(h_flex().flex_none().px(12).gap(18).items_end().border_b(1).border_color(t.border)
        .child(subTab("overview", "Overview"))
        .child(subTab("comments", "Comments", d.items.length))
        .child(subTab("checks", `${pr.ci ? `${CHECK_ICON[pr.ci]} ` : ""}Checks`)))
      .child(sub === "overview" ? this.overviewTab(pr, t) : sub === "comments" ? this.commentsTab(d, t) : this.checksTab(d.stages, t));
  }

  refresh(cx) {
    const repo = shared("nr.repo");
    if (!repo) return;
    const request = ++this.request;
    this.loading = true;
    cx.spawn(async (cx) => {
      const { items, error } = await fetchItems(repo);
      if (items) this.mineCache.set(JSON.stringify(repo), items);
      // Another repo was picked meanwhile: its answer is the one to show.
      if (request !== this.request) return;
      if (items) this.mrs = items;
      this.error = error;
      this.loading = false;
      cx.notify();
    });
  }

  openWorktree(mr, cx) {
    if (this.opening) return;
    this.opening = mr.id;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await openBranch(mr.branch, focusedPlace());
      } catch (error) {
        notify({ title: `Could not open ${mr.branch}`, body: error.message ?? `${error}`, level: "error" });
      }
      this.opening = null;
      cx.notify();
    });
  }

  // The link: for a browser that isn't the system's default, where `open` would land.
  // The branch: for a checkout or a command that needs its name.
  copy(mr, what, text, cx) {
    const key = `${what}-${mr.id}`;
    cx.write_to_clipboard(text);
    this.copied = key;
    cx.notify();
    cx.timer.after(1500, (cx) => {
      if (this.copied !== key) return;
      this.copied = null;
      cx.notify();
    });
  }

  row(mr, t) {
    const statusColor = { bad: t.ansi1, warn: t.blocked, ok: t.ansi2, muted: t.dim };
    const ciColor = { ok: t.ansi2, bad: t.ansi1, running: t.working, other: t.dim };
    const action = (id) => div().id(`${id}-${mr.id}`).flex_none().size(26).flex().items_center().justify_center().rounded(5).cursor_pointer()
      .text_size(15).text_color(t.muted)
      .hover((s) => s.bg(t.raised).text_color(t.foreground));
    // Side by side, not nested: a click on these must never reach the worktree.
    return v_flex().id(`mr-row-${mr.id}`).flex_none().rounded(7)
      .hover((s) => s.bg(t.hover))
      .child(h_flex().id(`mr-title-${mr.id}`).px(8).pt(6).gap(6).items_center().min_w(0).cursor_pointer()
        .on_click((_e, cx) => this.openWorktree(mr, cx))
        .when(mr.draft, (e) => e.child(div().flex_none().px(4).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted).child("Draft")))
        .child(div().flex_1().min_w(0).truncate().child(mr.title)))
      .child(h_flex().items_end().min_w(0).pr(3).pb(3)
        .child(v_flex().id(`mr-${mr.id}`).flex_1().min_w(0).pl(8).pb(3).gap(4).cursor_pointer()
          .on_click((_e, cx) => this.openWorktree(mr, cx))
          .child(div().truncate().text_size(11).text_color(t.dim).child(mr.ref))
          .when(mr.labels.length > 0, (e) => e.child(h_flex().flex_wrap().gap(4).children(mr.labels.map((label) =>
            div().px(5).py(1).rounded(4).bg(label.color).text_size(10).text_color(label.text_color).child(label.name))))))
        .child(h_flex().flex_none().items_center().gap(8).pl(8).text_size(11)
        .when(mr.comments > 0, (e) => e.child(div().text_color(t.dim).child(`${mr.comments} ${mr.comments === 1 ? "comment" : "comments"}`)))
        .when(Boolean(mr.ci), (e) => e.child(div().flex_none().size(8).rounded(4).bg(ciColor[mr.ci])))
        .when(Boolean(mr.status), (e) => e.child(div().text_color(statusColor[mr.status.kind]).child(mr.status.text)))
        .when(mr.approved, (e) => e.child(h_flex().items_center().gap(3).text_color(t.ansi2)
          .child(div().text_size(11).child("✅"))
          .child("Approved")))
        .child(h_flex()
        .child(action("mr-branch")
          .on_click((_e, cx) => this.copy(mr, "branch", mr.branch, cx))
          .child(this.copied === `branch-${mr.id}` ? "✅" : svg("mods/nr-tabs/branch.svg").size(13)))
        .child(action("mr-copy")
          .on_click((_e, cx) => this.copy(mr, "link", mr.url, cx))
          .child(this.copied === `link-${mr.id}` ? "✅" : "📋"))
        .child(action("mr-browser")
          .on_click(() => { openUrl(mr.url).catch(() => {}); })
          .child(this.opening === mr.id
            ? svg("mods/workspace-chrome/spinner.svg").size(14).text_color(t.accent).spin(900)
            : "↗")))));
  }

  render(cx) {
    const t = theme();
    const repo = shared("nr.repo");
    const key = JSON.stringify(repo);
    if (key !== this.key) {
      this.key = key;
      // The last answer for this repo at once; the refresh runs behind it
      this.mrs = this.mineCache.get(key) ?? [];
      this.error = null;
      this.refresh(cx);
    }
    // The Branch tab follows the focused terminal: another folder or machine, another branch.
    const branchKey = JSON.stringify([repo, focusedPlace()]);
    if (this.tab === "branch" && branchKey !== this.branchKey) {
      this.branchKey = branchKey;
      this.branchData = this.branchCache.get(branchKey) ?? null;
      this.fold = new Set();
      this.author = null;
      this.authorMenu = false;
      this.onlyUnresolved = false;
      this.mergeArmed = null;
      this.refreshBranch(cx);
    }
    const branchTab = this.tab === "branch";
    const loading = branchTab ? this.branchLoading : this.loading;
    const tabButton = (id, label) => div().id(`prs-tab-${id}`).h(22).px(8).flex().items_center().rounded(5).cursor_pointer().text_size(11.5)
      .when(this.tab === id, (e) => e.bg(t.raised).text_color(t.foreground))
      .when(this.tab !== id, (e) => e.text_color(t.dim).hover((s) => s.text_color(t.foreground)))
      .on_click((_e, cx) => { this.tab = id; cx.notify(); })
      .child(label);
    const title = FORGES[repo?.forge]?.title ?? "Merge requests";
    const empty = this.loading ? `Loading ${title.toLowerCase()}…` : `No open ${title.toLowerCase()}`;
    // bare: drawn flat on the sheet, as Herdr's own panels since 0.1.20
    const bare = props()?.bare === true;
    return v_flex().id("nr-prs").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, (el) => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, (el) => el.text_size(12.5))
        .when(!bare, (el) => el.border_b(1).border_color(t.border))
        .child((bare ? div().font_medium() : div().font_semibold()).child(title))
        .child(h_flex().gap(2).p(2).rounded(7).border_1().border_color(t.border)
          .child(tabButton("branch", "Branch"))
          .child(tabButton("mine", `Mine ${this.mrs.length}`)))
        .child(div().flex_1())
        .child(div().id("prs-refresh").size(22).flex().items_center().justify_center().rounded(5).cursor_pointer().text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { if (branchTab) this.refreshBranch(cx); else this.refresh(cx); cx.notify(); })
          .child(loading ? svg("mods/workspace-chrome/spinner.svg").size(14).text_color(t.accent).spin(900) : "↻")))
      .when(!branchTab && Boolean(this.error), (e) => e.child(div().px(14).py(10).text_color(t.ansi1).child(this.error)))
      .when(branchTab, (e) => e.child(v_flex().id("prs-branch").flex_1().min_h(0).overflow_y_scrollbar()
        .child(this.branchView(t))))
      .when(!branchTab, (e) => e.child(v_flex().id("prs-list").flex_1().min_h(0).overflow_y_scrollbar().p(6)
        .children(this.mrs.map((mr) => this.row(mr, t)))
        .when(!this.mrs.length && !this.error, (e) => e.child(div().p(8).text_color(t.dim).child(empty)))));
  }
}
