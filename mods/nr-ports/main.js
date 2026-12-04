// Right-side panel: the dev servers and containers listening on the machine of the
// focused terminal. A server is a runtime (node, bun, deno, python, ruby, java,
// php) listening on TCP; it goes under the space whose folder it runs in, found
// from its working folder. Other processes (Claude Code, VS Code, adb, sshd) are
// not shown: they run in project folders too, so the folder alone can't tell them
// apart. Containers come from docker/podman's published ports.
//
// ↗ opens http://<machine>:<port> (localhost for this computer) in the browser
// nr-links.json picks; 📋 copies that URL; 🛑 stops the server (SIGTERM), after a
// confirmation in the row. A server that listens on 127.0.0.1 only can't be
// reached by the machine's address: on another machine it is marked
// "localhost only" and has no ↗.
//
// Linux lists through `ss`, macOS through `lsof`.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, exec, focused, props, spaces, theme } from "herdr";
import { execTool } from "./exec-tool.js";
import { openUrl } from "./open-link.js";

const RUNTIME = /^(node|bun|deno|python|ruby|java|php)/i;
const ENGINES = ["docker", "podman"];

// Each pid's working folder, one "pid<TAB>folder" line each.
const CWDS = `for p; do
  if [ -e "/proc/$p/cwd" ]; then d=$(readlink "/proc/$p/cwd")
  else d=$(lsof -a -d cwd -p "$p" -Fn 2>/dev/null | sed -n 's/^n//p')
  fi
  printf '%s\\t%s\\n' "$p" "$d"
done`;

// The same machine the tabs mod's location() picks for the focused terminal.
function machine() {
  const f = focused(), space = spaces().find((s) => s.active);
  if (f?.pane === null) return f.terminal?.includes("/") ? f.terminal.split("/")[0] : null;
  return space?.machine ?? null;
}

const loopback = (addr) => /^(127\.|\[?::1\]?$|localhost$)/.test(addr);

// "127.0.0.1:5173", "[::1]:5173", "*:5173" -> { addr, port }
function splitAddress(text) {
  const at = text.lastIndexOf(":");
  return { addr: text.slice(0, at).replace(/%.*$/, ""), port: Number(text.slice(at + 1)) };
}

// `ss -ltnpH`: only sockets whose process we may see carry users:(("name",pid=N,…)).
function parseSs(stdout) {
  const out = [];
  for (const line of stdout.split("\n")) {
    const m = line.match(/users:\(\("([^"]+)",pid=(\d+)/);
    if (!m) continue;
    const local = line.trim().split(/\s+/)[3];
    if (!local) continue;
    out.push({ name: m[1], pid: Number(m[2]), ...splitAddress(local) });
  }
  return out;
}

// `lsof -nP -iTCP -sTCP:LISTEN -Fpcn`: p<pid>, c<command>, then n<address> per socket.
function parseLsof(stdout) {
  const out = [];
  let pid = 0, name = "";
  for (const line of stdout.split("\n")) {
    if (line[0] === "p") pid = Number(line.slice(1));
    else if (line[0] === "c") name = line.slice(1);
    else if (line[0] === "n") out.push({ name, pid, ...splitAddress(line.slice(1)) });
  }
  return out;
}

async function listSockets(on) {
  try {
    const r = await execTool("ss", ["-ltnpH"], { on });
    if (r.code === 0) return parseSs(r.stdout);
  } catch {
    // no ss: macOS
  }
  const r = await execTool("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-Fpcn"], { on });
  // lsof exits 1 when nothing matched
  if (r.code !== 0 && r.stdout.trim()) throw new Error(r.stderr.trim() || `lsof exited with ${r.code}`);
  return parseLsof(r.stdout);
}

// One row per server process and port: IPv4 and IPv6 sockets of the same port
// are one row, reachable when any of them is.
function servers(sockets) {
  const rows = new Map();
  for (const s of sockets) {
    if (!RUNTIME.test(s.name) || !s.port) continue;
    const key = `${s.pid}:${s.port}`;
    const row = rows.get(key) ?? { kind: "server", name: s.name, pid: s.pid, port: s.port, local: true };
    if (!loopback(s.addr)) row.local = false;
    rows.set(key, row);
  }
  return [...rows.values()];
}

async function workingFolders(pids, on) {
  if (!pids.length) return new Map();
  const r = await exec("sh", ["-c", CWDS, "sh", ...pids.map(String)], { on });
  return new Map(r.stdout.split("\n").filter(Boolean).map((line) => {
    const [pid, dir] = line.split("\t");
    return [Number(pid), dir];
  }));
}

// "0.0.0.0:27017->27017/tcp, :::27017->27017/tcp" -> one entry per host port.
function publishedPorts(text) {
  const rows = new Map();
  for (const m of (text ?? "").matchAll(/(?:(\[[^\]]*\]|[^\s,]*):)?(\d+)->\d+\/tcp/g)) {
    const port = Number(m[2]);
    const row = rows.get(port) ?? { port, local: true };
    if (!loopback((m[1] ?? "").replace(/^\[|\]$/g, ""))) row.local = false;
    rows.set(port, row);
  }
  return [...rows.values()];
}

async function containers(on) {
  const lists = await Promise.all(ENGINES.map(async (engine) => {
    try {
      const r = await execTool(engine, ["ps", "--format", "{{.Names}}\t{{.Ports}}"], { on });
      if (r.code !== 0) return [];
      return r.stdout.split("\n").filter(Boolean).flatMap((line) => {
        const [name, ports] = line.split("\t");
        return publishedPorts(ports).map((p) => ({ kind: "container", name, engine, ...p }));
      });
    } catch {
      return [];
    }
  }));
  return lists.flat();
}

// The space a folder belongs to: the deepest space folder that holds it.
function spaceOf(dir, on) {
  if (!dir) return null;
  const inside = (folder) => folder && (dir === folder || dir.startsWith(`${folder}/`));
  return spaces().filter((s) => (s.machine ?? null) === on && inside(s.folder))
    .sort((a, b) => b.folder.length - a.folder.length)[0] ?? null;
}

// [title, rows]: spaces in their order, then servers in no space, then containers.
async function fetchPorts(on) {
  const [sockets, boxes] = await Promise.all([listSockets(on), containers(on)]);
  const rows = servers(sockets);
  const dirs = await workingFolders([...new Set(rows.map((r) => r.pid))], on);
  const bySpace = new Map(), elsewhere = [];
  for (const row of rows) {
    row.dir = dirs.get(row.pid) || null;
    const space = spaceOf(row.dir, on);
    if (!space) { elsewhere.push(row); continue; }
    if (!bySpace.has(space.id)) bySpace.set(space.id, []);
    bySpace.get(space.id).push(row);
  }
  const byPort = (a, b) => a.port - b.port;
  const groups = spaces().filter((s) => bySpace.has(s.id)).map((s) => [s.name, bySpace.get(s.id).sort(byPort)]);
  if (elsewhere.length) groups.push(["other folders", elsewhere.sort(byPort)]);
  if (boxes.length) groups.push(["containers", boxes.sort(byPort)]);
  return groups;
}

const key = (row) => `${row.kind}-${row.pid ?? row.name}-${row.port}`;

export default class Ports extends View {
  init() {
    this.groups = [];
    this.error = null;
    this.loading = false;
    this.request = 0;
    // The machine shown; undefined until the first render picks one.
    this.on = undefined;
    this.confirm = null; // key of the row asking "stop?"
    this.stopping = new Set();
    this.copied = null;
  }

  refresh(cx) {
    // `herdr-app check` would run ss for real and strand the task
    if (checking()) return;
    const on = this.on;
    const request = ++this.request;
    this.loading = true;
    cx.spawn(async (cx) => {
      let groups = [], error = null;
      try {
        groups = await fetchPorts(on);
      } catch (e) {
        error = `Could not list ports: ${e.message ?? e}`;
      }
      // Another machine was picked meanwhile: its answer is the one to show.
      if (request !== this.request) return;
      this.groups = groups;
      this.error = error;
      this.loading = false;
      cx.notify();
    });
  }

  url(row) {
    return `http://${this.on ?? "localhost"}:${row.port}`;
  }

  // Reachable by the machine's address, or this computer's own server.
  reachable(row) {
    return !row.local || this.on === null;
  }

  stop(row, cx) {
    const id = key(row), on = this.on;
    this.confirm = null;
    this.stopping.add(id);
    cx.spawn(async (cx) => {
      let error = null;
      try {
        const r = await exec("kill", [String(row.pid)], { on });
        if (r.code !== 0) error = r.stderr.trim() || `kill exited with ${r.code}`;
      } catch (e) {
        error = `${e.message ?? e}`;
      }
      this.stopping.delete(id);
      if (on !== this.on) return;
      this.error = error && `Could not stop ${row.name} (${row.pid}): ${error}`;
      this.refresh(cx);
      cx.notify();
    });
  }

  copy(row, cx) {
    const id = key(row);
    cx.write_to_clipboard(this.url(row));
    this.copied = id;
    cx.timer.after(1500, (cx) => {
      if (this.copied !== id) return;
      this.copied = null;
      cx.notify();
    });
  }

  action(id, label, t, onClick, danger = false) {
    return div().id(id).px(6).py(2).rounded(5).border_1().border_color(t.border)
      .cursor_pointer().text_size(11).text_color(t.muted)
      .hover((s) => s.bg(t.hover).text_color(danger ? t.ansi1 : t.foreground))
      .on_click((_e, cx) => { onClick(cx); cx.notify(); })
      .child(label);
  }

  row(row, t) {
    const id = key(row);
    const chip = (text) => div().flex_none().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.dim).child(text);
    const detail = row.kind === "server" ? `${row.name} · pid ${row.pid}${row.dir ? ` · ${row.dir}` : ""}` : `${row.name} · ${row.engine}`;

    let actions;
    if (this.stopping.has(id)) {
      actions = [svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.accent).spin(900),
        div().text_size(11).text_color(t.dim).child("stopping…")];
    } else if (this.confirm === id) {
      actions = [div().text_size(11).text_color(t.ansi1).child(`Stop ${row.name}?`),
        this.action(`${id}-yes`, "stop", t, (cx) => this.stop(row, cx), true),
        this.action(`${id}-no`, "cancel", t, () => { this.confirm = null; })];
    } else {
      actions = [
        ...(this.reachable(row) ? [this.action(`${id}-open`, "↗ open", t, () => openUrl(this.url(row)))] : []),
        this.action(`${id}-copy`, this.copied === id ? "✅ copied" : "📋 copy", t, (cx) => this.copy(row, cx)),
        ...(row.kind === "server" ? [this.action(`${id}-kill`, "🛑 stop", t, () => { this.confirm = id; }, true)] : []),
      ];
    }

    return v_flex().id(`port-${id}`).flex_none().px(8).py(5).gap(3).rounded(7)
      .child(h_flex().gap(6).items_center().min_w(0)
        .child(div().flex_none().font_semibold().child(`:${row.port}`))
        .when(row.local && this.on !== null, (e) => e.child(chip("localhost only")))
        .child(div().flex_1()))
      .child(div().truncate().text_size(11).text_color(t.dim).child(detail))
      .child(h_flex().gap(4).items_center().children(actions));
  }

  render(cx) {
    const t = theme();
    const on = machine();
    if (on !== this.on) {
      this.on = on;
      this.groups = [];
      this.error = null;
      this.confirm = null;
      this.refresh(cx);
    }
    const count = this.groups.reduce((n, [, rows]) => n + rows.length, 0);
    // bare: drawn flat on the sheet, as Herdr's own panels since 0.1.20
    const bare = props()?.bare === true;
    return v_flex().id("nr-ports")
      .size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, (el) => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, (el) => el.text_size(12.5))
        .when(!bare, (el) => el.border_b(1).border_color(t.border))
        .child((bare ? div().font_medium() : div().font_semibold()).child("Ports"))
        .child(div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(`${count}`))
        .child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(on ?? "this computer"))
        .child(div().flex_1())
        .child(div().id("ports-refresh").size(22).flex().items_center().justify_center().rounded(5).cursor_pointer().text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { this.error = null; this.refresh(cx); cx.notify(); })
          .child(this.loading ? svg("mods/workspace-chrome/spinner.svg").size(14).text_color(t.accent).spin(900) : "↻")))
      .when(Boolean(this.error), (e) => e.child(div().px(14).py(10).text_color(t.ansi1).child(this.error)))
      .child(v_flex().id("ports-list").flex_1().min_h(0).overflow_y_scrollbar().p(6)
        .children(this.groups.map(([title, rows]) => v_flex().flex_none().pb(6)
          .child(div().px(8).pt(4).pb(2).text_size(11).text_color(t.muted).child(title))
          .children(rows.map((row) => this.row(row, t)))))
        .when(!count && !this.error, (e) => e.child(div().p(8).text_color(t.dim).child(this.loading ? "Listing ports…" : "No dev servers or containers listening"))));
  }
}
