// Right-side panel: every docker and podman container on the machine of the focused
// terminal, grouped by engine and compose project, with logs (in a new tab),
// restart, stop and remove. Starting is left to the project's own scripts, so a
// stopped container only offers logs and remove. Both CLIs take the same ps format and commands; a missing one is skipped.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, focused, notify, props, run, shared, spaces, theme } from "herdr";
import { execTool, toolArgv } from "./exec-tool.js";
import { KEY, readSetting } from "./settings.js";
import { MOD, LOG_LINES, ACTION_TIMEOUT } from "./settings-spec.js";

// One JSON object per line. Built field by field rather than `{{json .}}`, which
// hands the labels over as one comma-joined string.
const PS_FORMAT = "{" + [
  `"id":{{json .ID}}`,
  `"name":{{json .Names}}`,
  `"image":{{json .Image}}`,
  `"state":{{json .State}}`,
  `"status":{{json .Status}}`,
  `"project":{{json (.Label "com.docker.compose.project")}}`,
].join(",") + "}";

const ENGINES = ["docker", "podman"];

const ACTIONS = {
  restart: (id) => ["restart", id],
  stop: (id) => ["stop", id],
  remove: (id) => ["rm", "-f", id],
};

// Mod settings: ACTION_TIMEOUT (stop and restart wait out the container's grace
// period first) and LOG_LINES (lines of history shown before the log follows).

// Herdr runs a terminal's argv and then an interactive shell in its place, so the
// tab outlives the log. This wrapper ends the terminal itself once the log ends:
// `hc kill` leaves it finished, where a signal to the shell gets it recovered (keep).
// The INT trap lets Ctrl+C stop the log but not the wrapper; exec resets it, so
// the CLI still dies on Ctrl+C. A stopped container's log ends at once: then the
// tab waits for Enter so it can be read ($1 = hold).
const CLOSE = `trap : INT
mode=$1; shift
"$@"
if [ "$mode" = hold ]; then printf '\\n[container stopped · Enter closes]'; read _; fi
hc kill "$HC_TERMINAL_ID" >/dev/null 2>&1`;

// A new tab with the container's log; Ctrl+C closes it.
function openLogs(container) {
  const follow = isUp(container);
  const argv = toolArgv(container.engine, ["logs", ...(follow ? ["-f"] : []), "--tail", String(readSetting(shared(KEY), MOD, LOG_LINES)), container.id]);
  run("terminal.open", {
    argv: ["sh", "-c", CLOSE, "sh", follow ? "follow" : "hold", ...argv],
    place: "tab",
    name: `logs ${container.name}`,
  }).catch((error) => notify({ title: `Could not open the logs of ${container.name}`, body: `${error}`, level: "error" }));
}

// The same machine the tabs mod's location() picks for the focused terminal.
function machine() {
  const f = focused(), space = spaces().find((s) => s.active);
  if (f?.pane === null) return f.terminal?.includes("/") ? f.terminal.split("/")[0] : null;
  return space?.machine ?? null;
}

function isUp(container) {
  return ["running", "restarting", "paused"].includes(container.state);
}

function stateColor(state, t) {
  if (state === "running") return t.ansi2;
  if (state === "restarting" || state === "paused") return t.ansi3;
  if (state === "dead") return t.ansi1;
  return t.dim;
}

// One engine's containers: compose projects by name, then whatever was started
// without compose. A group is [engine, project, containers].
function groupContainers(engine, containers) {
  const groups = new Map();
  for (const container of containers) {
    const group = container.project || "";
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(container);
  }
  for (const list of groups.values()) list.sort((a, b) => a.name.localeCompare(b.name));
  return [...groups.entries()].sort(([a], [b]) => {
    if (!a !== !b) return a ? -1 : 1;
    return a.localeCompare(b);
  }).map(([project, list]) => [engine, project, list]);
}

function parseContainers(engine, stdout) {
  return stdout.split("\n").filter((line) => line.trim())
    .map((line) => ({ ...JSON.parse(line), engine }));
}

// { groups } or { error }; { missing: true } when the CLI is not on that machine.
async function fetchEngine(engine, on) {
  let result;
  try {
    result = await execTool(engine, ["ps", "--all", "--no-trunc", "--format", PS_FORMAT], { on });
  } catch {
    return { missing: true };
  }
  if (result.code !== 0) return { error: `${engine}: ${result.stderr.trim() || `exited with ${result.code}`}` };
  try {
    return { groups: groupContainers(engine, parseContainers(engine, result.stdout)) };
  } catch (error) {
    return { error: `Unexpected ${engine} output: ${error}` };
  }
}

async function fetchContainers(on) {
  const answers = await Promise.all(ENGINES.map((engine) => fetchEngine(engine, on)));
  if (answers.every((a) => a.missing)) return { groups: [], error: "Neither docker nor podman is installed" };
  const errors = answers.filter((a) => a.error).map((a) => a.error);
  return {
    groups: answers.flatMap((a) => a.groups ?? []),
    engines: ENGINES.filter((_engine, i) => answers[i].groups),
    error: errors.length ? errors.join("\n") : null,
  };
}

const key = (container) => `${container.engine}-${container.id}`;

export default class MyDocker extends View {
  init() {
    this.groups = [];
    // The engines that answered: they name the panel, and group headers name the
    // engine when both did.
    this.engines = [];
    this.error = null;
    this.actionError = null;
    this.loading = false;
    this.request = 0;
    // The machine shown; undefined until the first render picks one.
    this.on = undefined;
    // Engine and container id -> the action running on it.
    this.busy = new Map();
  }

  refresh(cx) {
    // `herdr-app check` would run docker and podman for real and strand the task
    if (checking()) return;
    const on = this.on;
    const request = ++this.request;
    this.loading = true;
    cx.spawn(async (cx) => {
      const { groups, engines, error } = await fetchContainers(on);
      // Another machine was picked meanwhile: its answer is the one to show.
      if (request !== this.request) return;
      this.groups = groups;
      this.engines = engines ?? [];
      this.error = error;
      this.loading = false;
      cx.notify();
    });
  }

  act(container, action, cx) {
    const id = key(container);
    if (this.busy.has(id)) return;
    const on = this.on;
    this.busy.set(id, action);
    cx.spawn(async (cx) => {
      let error = null;
      try {
        const result = await execTool(container.engine, ACTIONS[action](container.id), { on, timeout: readSetting(shared(KEY), MOD, ACTION_TIMEOUT) * 1000 });
        if (result.code !== 0) error = result.stderr.trim() || `${container.engine} ${action} exited with ${result.code}`;
      } catch (e) {
        error = `${e}`;
      }
      this.busy.delete(id);
      if (on !== this.on) return;
      this.actionError = error && `${action} ${container.name}: ${error}`;
      this.refresh(cx);
      cx.notify();
    });
  }

  button(container, action, t) {
    return div().id(`docker-${key(container)}-${action}`).px(6).py(2).rounded(5).border_1().border_color(t.border)
      .cursor_pointer().text_size(11).text_color(t.muted)
      .hover((s) => s.bg(t.hover).text_color(action === "remove" ? t.ansi1 : t.foreground))
      .on_click((_e, cx) => {
        if (action === "logs") openLogs(container);
        else this.act(container, action, cx);
        cx.notify();
      })
      .child(action);
  }

  row(container, t) {
    const busy = this.busy.get(key(container));
    const actions = isUp(container) ? ["logs", "restart", "stop", "remove"] : ["logs", "remove"];
    return v_flex().id(`docker-${key(container)}`).flex_none().px(8).py(5).gap(3).rounded(7)
      .child(h_flex().gap(6).items_center().min_w(0)
        .child(div().size(7).flex_none().rounded(4).bg(stateColor(container.state, t)))
        .child(div().flex_1().min_w(0).truncate().child(container.name)))
      .child(div().truncate().text_size(11).text_color(t.dim).child(`${container.image} · ${container.status}`))
      .child(h_flex().gap(4).items_center()
        .when(Boolean(busy), (e) => e
          .child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.accent).spin(900))
          .child(div().text_size(11).text_color(t.dim).child(`${busy}…`)))
        .when(!busy, (e) => e.children(actions.map((action) => this.button(container, action, t)))));
  }

  render(cx) {
    const t = theme();
    const on = machine();
    if (on !== this.on) {
      this.on = on;
      this.groups = [];
      this.engines = [];
      this.error = null;
      this.actionError = null;
      this.refresh(cx);
    }
    const all = this.groups.flatMap(([, , containers]) => containers);
    const running = all.filter((c) => c.state === "running").length;
    const error = this.actionError || this.error;
    // bare: drawn flat on the sheet, as Herdr's own panels since 0.1.20
    const bare = props()?.bare === true;
    return v_flex().id("nr-docker")
      .size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, (el) => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, (el) => el.text_size(12.5))
        .when(!bare, (el) => el.border_b(1).border_color(t.border))
        .child((bare ? div().font_medium() : div().font_semibold()).child(this.engines.length
          ? this.engines.map((e) => e[0].toUpperCase() + e.slice(1)).join(" + ")
          : "Containers"))
        .child(div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted)
          .child(`${running}/${all.length} running`))
        .when(Boolean(on), (e) => e.child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(on)))
        .child(div().flex_1())
        .child(div().id("docker-refresh").size(22).flex().items_center().justify_center().rounded(5).cursor_pointer().text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { this.actionError = null; this.refresh(cx); cx.notify(); })
          .child(this.loading ? svg("mods/workspace-chrome/spinner.svg").size(14).text_color(t.accent).spin(900) : "↻")))
      .when(Boolean(error), (e) => e.child(div().px(14).py(10).text_color(t.ansi1).child(error)))
      .child(v_flex().id("docker-list").flex_1().min_h(0).overflow_y_scrollbar().p(6)
        .children(this.groups.map(([engine, group, containers]) => v_flex().flex_none().pb(6)
          .child(div().px(8).pt(4).pb(2).text_size(11).text_color(t.muted)
            .child(`${group || "without compose"}${this.engines.length > 1 ? ` · ${engine}` : ""}`))
          .children(containers.map((container) => this.row(container, t)))))
        .when(!all.length && !this.error, (e) => e.child(div().p(8).text_color(t.dim).child(this.loading ? "Loading containers…" : "No containers"))));
  }
}
