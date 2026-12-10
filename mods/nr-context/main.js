import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { props, theme, focused, terminals, exec, checking, layout, window, shared } from "herdr";
import { FIND, USAGE, parseFind, parseUsage } from "./session.js";
import { DISK, parseDisk, tokensOf } from "./disk.js";
import { LATEST, parseLatest, parseList, COMPONENTS, parseComponents, costOf } from "./plugins.js";
import { breakdown, windowOf, short } from "./breakdown.js";
import { SET_OVERRIDE, pluginArgs, reloadSteps } from "./actions.js";
import { KEY, readSetting } from "./settings.js";
import { execTool } from "./exec-tool.js";
import { LIMITS, parseLimits, left, hudWindow } from "./limits.js";
import { TICK, pollDue, panelShown } from "./poll.js";
import { MOD, REFRESH_OPEN, REFRESH_HIDDEN, WINDOW } from "./settings-spec.js";

const machineOf = (address) => (address.includes("/") ? address.slice(0, address.lastIndexOf("/")) : null);
const idOf = (address) => {
  const on = machineOf(address);
  return on ? address.slice(on.length + 1) : address;
};
const errorOf = (r, what) => (r.stderr || r.stdout || "").trim().split("\n").pop() || `${what} exited with ${r.code}`;
const pct = (share) => (share === null ? "—" : `${(share * 100).toFixed(1)}%`);

async function loadContext(address) {
  if (!terminals().some((x) => x.address === address)) return { address, gone: true };
  const on = machineOf(address);
  const found = await exec("sh", ["-c", FIND, "sh", idOf(address)], { on });
  const session = found.code === 0 ? parseFind(found.stdout) : null;
  const d = await exec("sh", ["-c", DISK, "sh", session?.cwd ?? ""], { on });
  const disk = parseDisk(d.code === 0 ? d.stdout : "");
  const l = await exec("sh", ["-c", LIMITS], { on });
  const limits = l.code === 0 ? l.stdout : "";
  if (!session) return { address, on, session: null, usage: null, disk, limits };
  const u = await exec("sh", ["-c", USAGE, "sh", session.path], { on });
  return { address, on, session, usage: u.code === 0 ? parseUsage(u.stdout) : null, disk, limits };
}

async function loadExtensions(on, cwd) {
  const list = await execTool("claude", ["plugin", "list", "--json"], { on, timeout: 60_000 });
  if (list.code !== 0) return { on, cwd, plugins: [], details: {}, latest: {}, error: errorOf(list, "claude plugin list") };
  const plugins = parseList(list.stdout, cwd);
  const c = await exec("sh", ["-c", COMPONENTS], { on });
  const details = c.code === 0 ? parseComponents(c.stdout) : {};
  const l = await exec("sh", ["-c", LATEST], { on });
  return { on, cwd, plugins, details, latest: l.code === 0 ? parseLatest(l.stdout) : {} };
}

const COLOURS = { blue: (t) => t.ansi4, orange: (t) => t.blocked, green: (t) => t.ansi2, amber: (t) => t.ansi3, grey: (t) => t.muted, dark: (t) => t.border };

export default class Context extends View {
  init(_props, cx) {
    this.address = null;
    this.ctx = null;
    this.ext = null;
    this.request = 0;
    this.loading = null;
    this.extLoading = false;
    this.tab = "plugins";
    this.lists = new Set();
    this.pending = { plugins: false, skills: false };
    this.busy = {};
    this.errors = {};
    this.flip = {};
    this.reloadError = null;
    this.last = 0;
    this.wasShown = false;
    if (!checking()) cx.timer.every(TICK, (cx) => this.tick(cx));
  }

  tick(cx) {
    const now = Date.now();
    const shown = panelShown(layout(), "context", window());
    const store = shared(KEY);
    if (pollDue({ now, last: this.last, shown, wasShown: this.wasShown, open: readSetting(store, MOD, REFRESH_OPEN), hidden: readSetting(store, MOD, REFRESH_HIDDEN) })) {
      this.last = now;
      this.refresh(cx, true);
    }
    if (shown && !this.wasShown) this.refreshExtensions(cx);
    this.wasShown = shown;
  }

  refresh(cx, tick = false) {
    if (!this.address) return;
    if (tick && this.loading === this.address) return;
    const request = ++this.request;
    const address = this.address;
    this.loading = address;
    cx.spawn(async (cx) => {
      try {
        const ctx = await loadContext(address);
        if (request !== this.request) return;
        this.ctx = ctx;
        if (!this.ext || this.ext.on !== ctx.on || this.ext.cwd !== (ctx.session?.cwd ?? null)) this.refreshExtensions(cx);
        cx.notify();
      } catch (e) {
        if (request === this.request) { this.ctx = { address, error: `${e.message ?? e}` }; cx.notify(); }
      } finally {
        if (request === this.request) this.loading = null;
      }
    });
  }

  refreshExtensions(cx) {
    if (!this.address || this.extLoading) return;
    const on = machineOf(this.address);
    const cwd = this.ctx?.address === this.address ? this.ctx.session?.cwd ?? null : null;
    this.extLoading = true;
    cx.spawn(async (cx) => {
      try {
        this.ext = await loadExtensions(on, cwd);
        this.flip = {};
      } catch (e) {
        this.ext = { on, cwd, plugins: [], details: {}, latest: {}, error: `${e.message ?? e}` };
      } finally {
        this.extLoading = false;
        cx.notify();
      }
    });
  }

  run(key, cx, work, after) {
    if (this.busy[key]) return;
    this.busy[key] = true;
    delete this.errors[key];
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await work();
        if (r.code !== 0) throw new Error(errorOf(r, "the command"));
        after(cx);
      } catch (e) {
        delete this.flip[key];
        this.errors[key] = `${e.message ?? e}`;
      } finally {
        delete this.busy[key];
        cx.notify();
      }
    });
  }

  togglePlugin(p, on, cx) {
    this.flip[p.id] = !on;
    this.run(p.id, cx, () => execTool("claude", pluginArgs(on ? "disable" : "enable", p.id, p.scope), this.pluginOptions(120_000)), (cx) => {
      this.pending.plugins = true;
      this.refreshExtensions(cx);
    });
  }

  updatePlugin(p, cx) {
    this.run(`update:${p.id}`, cx, () => execTool("claude", pluginArgs("update", p.id, p.scope), this.pluginOptions(300_000)), (cx) => {
      this.pending.plugins = true;
      this.refreshExtensions(cx);
    });
  }

  pluginOptions(timeout) {
    const cwd = this.ext?.cwd;
    return { on: this.ctx?.on ?? null, timeout, ...(cwd ? { cwd } : {}) };
  }

  details(p) {
    return this.ext?.details[`${p.id}#${p.version ?? ""}`] ?? this.ext?.details[p.id];
  }

  toggleSkill(key, on, cx) {
    const cwd = this.ctx?.session?.cwd;
    if (!cwd) return;
    this.flip[key] = !on;
    this.run(key, cx, () => exec("sh", ["-c", SET_OVERRIDE, "sh", cwd, key, on ? "off" : "on"], { on: this.ctx?.on ?? null }), (cx) => {
      this.pending.skills = true;
      this.refresh(cx);
    });
  }

  reload(cx) {
    if (!this.address || this.busy.reload) return;
    const steps = reloadSteps(this.pending, idOf(this.address));
    const on = machineOf(this.address);
    this.busy.reload = true;
    this.reloadError = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        for (const step of steps) {
          const r = await execTool("hc", step, { on });
          if (r.code !== 0) throw new Error(errorOf(r, `hc ${step[0]}`));
        }
        this.pending = { plugins: false, skills: false };
        this.refreshExtensions(cx);
        this.refresh(cx);
      } catch (e) {
        this.reloadError = `${e.message ?? e}`;
      } finally {
        delete this.busy.reload;
        cx.notify();
      }
    });
  }

  overrides() {
    return this.ctx?.disk?.overrides ?? {};
  }

  skillOn(key) {
    if (key in this.flip) return this.flip[key];
    return this.overrides()[key] !== "off";
  }

  pluginOn(p) {
    return p.id in this.flip ? this.flip[p.id] : p.enabled;
  }

  skills() {
    const out = [];
    for (const p of this.ext?.plugins ?? []) {
      const d = this.details(p);
      if (!p.enabled || !d) continue;
      for (const s of d.skills) out.push({ key: `${p.name}:${s}`, name: `${p.name}:${s}`, source: p.id, tokens: d.perComponent[s] ?? null, plugin: true });
    }
    for (const s of this.ctx?.disk?.skills ?? []) out.push({ key: s.name, name: s.name, source: s.scope, tokens: tokensOf(s.bytes), plugin: false });
    return out.sort((a, b) => (b.tokens ?? 0) - (a.tokens ?? 0));
  }

  plugins() {
    const cost = (p) => costOf(this.details(p)) ?? -1;
    return [...(this.ext?.plugins ?? [])].sort((a, b) => cost(b) - cost(a));
  }

  agents() {
    const out = [];
    for (const p of this.ext?.plugins ?? []) {
      const d = this.details(p);
      if (p.enabled && d) for (const a of d.agents) out.push({ name: `${p.name}:${a}`, tokens: d.perComponent[a] ?? 0 });
    }
    return out;
  }

  mcpServers() {
    const out = (this.ctx?.disk?.mcp ?? []).map((m) => ({ name: m.name, source: m.scope, on: m.on }));
    for (const p of this.ext?.plugins ?? []) for (const name of p.mcp) out.push({ name, source: p.id, on: p.enabled });
    return out;
  }

  numbers() {
    const u = this.ctx?.usage;
    if (!u || u.missing) return null;
    const memory = (this.ctx.disk?.memory ?? []).reduce((n, m) => n + tokensOf(m.bytes), 0);
    const skills = this.skills().filter((s) => s.plugin || this.overrides()[s.key] !== "off").reduce((n, s) => n + (s.tokens ?? 0), 0);
    const agents = this.agents().reduce((n, a) => n + a.tokens, 0);
    const choice = readSetting(shared(KEY), MOD, WINDOW);
    const hud = choice === "auto" ? hudWindow(this.ctx.limits ?? "", this.ctx.session?.path) : null;
    const window = hud ?? windowOf(u.model, u.used, choice, this.ctx.disk?.autoCompact);
    return { used: u.used, window, ...breakdown({ used: u.used, window, memory, skills, mcpTools: null, mcpInstructions: null, agents }) };
  }

  toggle(t, on, busy) {
    return h_flex().flex_none().w(28).h(16).p(2).rounded(8).items_center()
      .bg(on ? t.accent : t.border).when(on, (e) => e.justify_end()).when(busy, (e) => e.opacity(0.5))
      .child(div().size(12).rounded(6).bg(on ? t.accent_foreground : t.background));
  }

  list(t, id, label, items) {
    const open = this.lists.has(id);
    return v_flex().flex_none()
      .child(h_flex().id(`list-${id}`).h(24).gap(8).items_center().cursor_pointer().text_color(t.muted)
        .on_click((_e, cx) => { if (open) this.lists.delete(id); else this.lists.add(id); cx.notify(); })
        .child(div().w(12).child(open ? "⌄" : "›"))
        .child(div().flex_1().child(label))
        .child(div().child(`${items.length}`)))
      .when(open, (e) => e.children(items.map(([name, value], i) => h_flex().id(`list-${id}-${i}`).pl(20).h(20).gap(8).items_center().text_size(11.5)
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).tooltip(name).child(name))
        .child(div().flex_none().text_color(t.dim).child(value)))));
  }

  contextBlock(t) {
    const d = this.ctx;
    const n = this.numbers();
    const empty = !this.address ? "Focus a terminal"
      : !d ? "Loading…"
      : d.gone ? "The terminal is closed"
      : d.error ? d.error
      : !d.session ? "No Claude Code session in this terminal"
      : d.usage?.missing ? "The transcript is gone"
      : "No reply yet";
    const block = v_flex().flex_none().px(14).py(10).gap(6)
      .child(div().font_semibold().child("Context"));
    if (!n) return block.child(div().text_color(t.dim).child(empty));
    const inBar = n.rows.filter((r) => r.share !== null && r.key !== "free" && r.tokens);
    const memory = (d.disk?.memory ?? []).map((m) => [m.path, `≈${short(tokensOf(m.bytes))}`]);
    const agents = this.agents().map((a) => [a.name, `≈${short(a.tokens)}`]);
    const mcp = this.mcpServers().map((m) => [m.name, m.on ? m.source : `${m.source} · off`]);
    return block
      .child(h_flex().items_center()
        .child(div().flex_1().font_medium().child(`${n.percent}% used`))
        .child(div().text_color(t.muted).child(`${short(n.used)} / ${short(n.window)}`)))
      .child(h_flex().h(8).w_full().rounded(4).overflow_hidden().bg(t.raised)
        .children(inBar.map((r) => div().h_full().flex_grow(r.tokens).bg(COLOURS[r.colour](t))))
        .child(div().h_full().flex_grow(Math.max(1, n.window - inBar.reduce((s, r) => s + r.tokens, 0)))))
      .child(v_flex().pt(4).gap(2).children(n.rows.map((r, i) => h_flex().h(22).gap(8).items_center()
        .when(i === 8 || i === 10, (e) => e.mt(8))
        .child(div().flex_none().size(10).rounded(2).bg(COLOURS[r.colour](t)))
        .child(div().flex_1().min_w(0).truncate().child(r.label))
        .child(div().flex_none().text_color(t.muted).child(r.tokens === null ? "—" : `${r.estimate ? "≈" : ""}${short(r.tokens)}`))
        .child(div().flex_none().w(48).text_color(t.foreground).text_right().child(pct(r.share))))))
      .child(v_flex().pt(6)
        .child(this.list(t, "memory", "Memory files", memory))
        .child(this.list(t, "agents", "Custom agents", agents))
        .child(this.list(t, "mcp", "MCP servers", mcp)));
  }

  limitsBlock(t) {
    const now = Math.floor(Date.now() / 1000);
    const rows = parseLimits(this.ctx?.limits ?? "", now);
    if (!rows.length) return null;
    const colour = (pct) => (pct > 80 ? t.ansi1 : pct >= 50 ? t.ansi3 : t.ansi2);
    return v_flex().flex_none().px(14).py(10).gap(8).border_t(1).border_color(t.border)
      .child(div().font_semibold().child("Limits"))
      .children(rows.map((r) => v_flex().gap(4)
        .child(h_flex().items_center()
          .child(div().flex_1().child(r.label))
          .child(div().text_color(t.muted).child(left(r.resetsAt, now)))
          .child(div().w(48).text_right().text_color(colour(r.percent)).child(`${r.percent}%`)))
        .child(h_flex().h(6).w_full().rounded(3).overflow_hidden().bg(t.raised)
          .child(div().h_full().flex_grow(Math.max(r.percent, 0.1)).bg(colour(r.percent)))
          .child(div().h_full().flex_grow(Math.max(100 - r.percent, 0.1))))));
  }

  pluginRow(t, p) {
    const on = this.pluginOn(p);
    const d = this.details(p);
    const latest = this.ext.latest[p.id];
    const updating = Boolean(this.busy[`update:${p.id}`]);
    const error = this.errors[p.id] ?? this.errors[`update:${p.id}`];
    const cost = costOf(d);
    const adds = d && on ? [`${d.skills.length} ${d.skills.length === 1 ? "skill" : "skills"}`, ...(d.agents.length ? [`${d.agents.length} ${d.agents.length === 1 ? "agent" : "agents"}`] : [])] : [];
    return v_flex().id(`plugin-${p.id}`).flex_none().px(8).py(6).rounded(7).gap(2).hover((s) => s.bg(t.hover))
      .child(h_flex().gap(6).items_center().min_w(0)
        .child(div().flex_none().font_medium().text_color(on ? t.foreground : t.muted).child(p.name))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim)
          .child(p.builtin ? "builtin" : `${p.marketplace}${p.version ? ` · ${p.version}` : ""}`))
        .when(Boolean(latest) && !p.builtin, (e) => e.child(div().id(`update-${p.id}`).flex_none().px(4).rounded(4).cursor_pointer()
          .text_color(updating ? t.dim : t.accent).hover((s) => s.bg(t.selected)).tooltip(`Update to ${latest}`)
          .on_click((_e, cx) => this.updatePlugin(p, cx))
          .child(updating ? "…" : "↑")))
        .when(cost !== null, (e) => e.child(div().flex_none().text_size(11.5).text_color(t.muted).child(`≈${short(cost)}`)))
        .child(div().id(`toggle-${p.id}`).flex_none().cursor_pointer()
          .on_click((_e, cx) => this.togglePlugin(p, on, cx))
          .child(this.toggle(t, on, Boolean(this.busy[p.id])))))
      .when(adds.length > 0, (e) => e.child(div().text_size(11.5).text_color(t.dim).child(`Adds ${adds.join(", ")}`)))
      .when(p.builtin && Boolean(p.summary), (e) => e.child(div().text_size(11.5).text_color(t.dim).child(p.summary)))
      .when(Boolean(error), (e) => e.child(div().text_size(11.5).text_color(t.ansi1).child(error)));
  }

  skillRow(t, s, i) {
    const on = s.plugin || this.skillOn(s.key);
    const canSwitch = !s.plugin && Boolean(this.ctx?.session?.cwd);
    return v_flex().id(`skill-${i}`).flex_none().px(8).py(4).rounded(7).hover((st) => st.bg(t.hover))
      .child(h_flex().gap(6).items_center().min_w(0)
        .child(div().flex_1().min_w(0).truncate().text_color(on ? t.foreground : t.muted).child(s.name))
        .child(div().flex_none().max_w(140).truncate().text_size(11.5).text_color(t.dim).child(s.source))
        .when(s.tokens !== null, (e) => e.child(div().flex_none().w(44).text_right().text_size(11.5).text_color(t.muted).child(`≈${short(s.tokens)}`)))
        .when(canSwitch, (e) => e.child(div().id(`skill-toggle-${i}`).flex_none().cursor_pointer()
          .on_click((_e, cx) => this.toggleSkill(s.key, on, cx))
          .child(this.toggle(t, on, Boolean(this.busy[s.key]))))))
      .when(Boolean(this.errors[s.key]), (e) => e.child(div().text_size(11.5).text_color(t.ansi1).child(this.errors[s.key])));
  }

  extensionsBlock(t) {
    const plugins = this.ext ? this.plugins() : [];
    const skills = this.skills();
    const mcp = this.mcpServers();
    const counts = { skills: skills.length, plugins: plugins.length, mcp: mcp.length };
    const tab = (id, label) => div().id(`tab-${id}`).px(8).h(22).flex().items_center().rounded(5).cursor_pointer().text_size(12)
      .bg(this.tab === id ? t.selected : t.background).text_color(this.tab === id ? t.foreground : t.muted)
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { this.tab = id; cx.notify(); })
      .child(`${label} ${counts[id]}`);
    const pending = this.pending.plugins || this.pending.skills;
    const rows = !this.ext ? [div().px(8).text_color(t.dim).child(this.extLoading ? "Loading…" : "")]
      : this.tab === "plugins" ? plugins.map((p) => this.pluginRow(t, p))
      : this.tab === "skills" ? skills.map((s, i) => this.skillRow(t, s, i))
      : mcp.map((m, i) => h_flex().id(`mcp-${i}`).flex_none().px(8).h(26).gap(6).items_center()
        .child(div().flex_1().min_w(0).truncate().text_color(m.on ? t.foreground : t.muted).child(m.name))
        .child(div().flex_none().max_w(160).truncate().text_size(11.5).text_color(t.dim).child(m.on ? m.source : `${m.source} · off`)));
    return v_flex().flex_none().px(14).py(10).gap(6).border_t(1).border_color(t.border)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().font_semibold().child("Extensions"))
        .when(pending, (e) => e.child(div().id("reload").px(8).h(22).flex().items_center().rounded(5).cursor_pointer()
          .bg(t.accent).text_color(t.accent_foreground).text_size(12)
          .tooltip("Clears the prompt line, then sends /reload-plugins and /reload-skills as needed")
          .on_click((_e, cx) => this.reload(cx))
          .child(this.busy.reload ? "…" : "↻ Reload"))))
      .child(h_flex().gap(2).p(2).rounded(6).border_1().border_color(t.border)
        .child(tab("skills", "Skills")).child(tab("plugins", "Plugins")).child(tab("mcp", "MCP")))
      .when(Boolean(this.reloadError), (e) => e.child(div().text_size(11.5).text_color(t.ansi1).child(this.reloadError)))
      .when(Boolean(this.ext?.error), (e) => e.child(div().text_size(11.5).text_color(t.ansi1).child(this.ext.error)))
      .when(this.tab === "skills" && !this.ctx?.session?.cwd, (e) => e.child(div().text_size(11.5).text_color(t.dim).child("Switches need a Claude Code session in the focused terminal")))
      .child(v_flex().gap(2).children(rows));
  }

  render(cx) {
    const t = theme();
    const f = focused();
    if (f?.terminal && f.terminal !== this.address) {
      const machine = this.address === null ? undefined : machineOf(this.address);
      this.address = f.terminal;
      this.ctx = null;
      if (machine !== machineOf(this.address)) this.ext = null;
      this.refresh(cx);
    }
    const bare = props()?.bare === true;
    return v_flex().id("nr-context")
      .size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, (el) => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(v_flex().id("context-scroll").flex_1().min_h(0).overflow_y_scrollbar()
        .child(this.contextBlock(t))
        .when(Boolean(this.ctx?.limits), (e) => e.child(this.limitsBlock(t) ?? div()))
        .child(this.extensionsBlock(t)));
  }
}
