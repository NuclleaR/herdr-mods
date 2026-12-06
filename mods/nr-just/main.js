// Right-side panel: the recipes of the justfile above the focused terminal, which
// the nr-tabs mod shares as "nr.just". ▶ runs one (below, or in a tab: Mod
// settings); a click on a row only unfolds it; 📌 pins it to the top, per project.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { props, run, shared, setShared, theme } from "herdr";
import { PINS, pinKey, pinsOf, togglePin, splitPinned, filterGroups, groupRecipes } from "./pins.js";
import { execTool } from "./exec-tool.js";
import { KEY, readSetting } from "./settings.js";
import { MOD, RUN_IN } from "./settings-spec.js";

// terminal.open runs its argv directly: without an interactive shell mise is not
// active, and the pane would close with the recipe. So the recipe runs inside one,
// and that shell stays for what comes after. The trap keeps this wrapper alive
// through Ctrl-C; the child shell gets the default back.
const RUN_IN_SHELL = 'trap : INT; "${SHELL:-sh}" -ic "$1"; exec "${SHELL:-sh}" -i';

const PARAM_PREFIX = { star: "*", plus: "+", singular: "" };

function paramLabel(param) {
  const label = `${PARAM_PREFIX[param.kind] ?? ""}${param.name}`;
  return param.default === null ? label : `${label}=${param.default}`;
}

// A `|` outside any brackets separates alternatives.
function splitAlternatives(usage) {
  const parts = [""];
  let depth = 0;
  for (const char of usage) {
    if ("[<(".includes(char)) depth++;
    if ("]>)".includes(char)) depth--;
    if (char === "|" && depth === 0) parts.push("");
    else parts[parts.length - 1] += char;
  }
  return parts.map((part) => part.trim());
}

// Just has no notion of subcommands, so they are read from the usage in a recipe's
// doc: `just proxy [up|down]` or `just user gen [OPTIONS] | del USER_ID`. Without a
// `|` it is only an example, as in `just web test src/components`.
function subcommands(recipe) {
  const usage = recipe.doc?.match(new RegExp("`just\\s+" + recipe.name + "\\s+([^`]*)`"))?.[1].trim();
  if (!usage?.includes("|")) return [];
  const inner = usage.match(/^\[([^\]]*)\]$/)?.[1] ?? usage;
  const found = splitAlternatives(inner).map((alternative) => {
    const [name, ...rest] = alternative.split(/\s+/);
    const required = rest.join(" ").replace(/\[[^\]]*\]/g, "").trim();
    return { name, hint: alternative, needsInput: required.length > 0 };
  });
  return found.every((sub) => /^[a-z][\w:-]*$/.test(sub.name)) ? found : [];
}

async function fetchRecipes({ root, on }) {
  let result, summary;
  try {
    [result, summary] = await Promise.all([
      execTool("just", ["--dump", "--dump-format", "json"], { cwd: root, on }),
      // --dump sorts by name; this is the justfile's order
      execTool("just", ["--summary", "--unsorted"], { cwd: root, on }),
    ]);
  } catch (error) {
    return { error: error.message ?? `${error}` };
  }
  if (result.code !== 0) return { error: result.stderr.trim() || `just exited with ${result.code}` };
  const order = summary.code === 0 ? summary.stdout.trim().split(/\s+/) : [];
  try {
    return { groups: groupRecipes(JSON.parse(result.stdout).recipes, order), error: null };
  } catch (error) {
    return { error: `Unexpected just output: ${error}` };
  }
}

export default class MyJust extends View {
  init(_props, cx) {
    this.groups = [];
    this.error = null;
    this.loading = false;
    this.request = 0;
    this.asking = null;
    this.handle = cx.focus_handle();
    this.search = InputState.new({ placeholder: "Search the recipes" });
    this.search.on("change", (_e, cx) => cx.notify());
  }

  refresh(cx) {
    const just = shared("nr.just");
    if (!just) return;
    const request = ++this.request;
    this.loading = true;
    cx.spawn(async (cx) => {
      const { groups, error } = await fetchRecipes(just);
      // Another project was picked meanwhile: its answer is the one to show.
      if (request !== this.request) return;
      if (groups) this.groups = groups;
      this.error = error;
      this.loading = false;
      cx.notify();
    });
  }

  // The shell parses the typed arguments, so `--grep "a b"` works as usual.
  start(name, args) {
    this.asking = null;
    run("terminal.open", {
      argv: ["sh", "-c", RUN_IN_SHELL, "just", `just ${name} ${args}`.trim()],
      folder: shared("nr.just").root,
      place: readSetting(shared(KEY), MOD, RUN_IN),
      name: `just ${name}`,
    });
  }

  // A click on a row only unfolds it (the whole doc, the subcommands, the
  // parameters field and ▶ Run): nothing runs by accident. Again folds it.
  unfold(recipe, cx) {
    if (this.asking === recipe.name) this.asking = null;
    else this.ask(recipe, "", null, false);
    cx.notify();
  }

  ask(recipe, value, hint, focus = true) {
    this.asking = recipe.name;
    this.hint = hint;
    this.input = recipe.parameters.length || value ? InputState.new({ value }) : null;
    this.input?.on("submit", (_e, cx) => { this.start(recipe.name, this.input.value()); cx.notify(); });
    if (focus) this.input?.focus();
  }

  // ▶: a recipe without parameters runs; one with parameters unfolds and
  // takes the arguments first, unless it is unfolded already.
  runRecipe(recipe, cx) {
    if (this.asking === recipe.name) this.start(recipe.name, this.input?.value() ?? "");
    else if (recipe.parameters.length) this.ask(recipe, "", null);
    else this.start(recipe.name, "");
    cx.notify();
  }

  clickSub(recipe, sub, cx) {
    if (sub.needsInput) this.ask(recipe, `${sub.name} `, sub.hint);
    else this.start(recipe.name, sub.name);
    cx.notify();
  }

  pin(recipe, cx) {
    const key = pinKey(shared("nr.just"));
    if (!key) return;
    setShared(PINS, togglePin(shared(PINS), key, recipe.name));
    cx.notify();
  }

  // A small chip under a recipe's name: its parameters, its subcommands.
  chip(t, text) {
    return div().flex_none().h(20).px(6).flex().items_center().rounded(5).border_1().border_color(t.border).bg(t.background)
      .text_size(10.5).text_color(t.muted).child(text);
  }

  // One recipe as a card, after Herdr's Quick Actions: an icon tile, the name
  // with its doc and chips, then ▷ Run and 📌. A click on the card unfolds it.
  row(recipe, t, pinned) {
    const open = this.asking === recipe.name;
    const subs = subcommands(recipe);
    const stop = (fn) => (_e, cx) => { cx.stop_propagation(); fn(cx); };
    return v_flex().id(`just-${recipe.name}`).flex_none().rounded(10).border_1()
      .border_color(open ? t.input : t.border).bg(open ? t.raised : t.surface)
      .hover((s) => s.border_color(t.input))
      .child(h_flex().id(`just-head-${recipe.name}`).p(8).gap(10).items_center().min_w(0).cursor_pointer()
        .on_click((_e, cx) => this.unfold(recipe, cx))
        .child(div().flex_none().size(32).flex().items_center().justify_center().rounded(8).bg(t.raised)
          .border_1().border_color(t.border).text_size(13).text_color(t.muted).child(recipe.parameters.length ? "›_" : "▷"))
        .child(v_flex().flex_1().min_w(0).gap(4)
          .child(div().truncate().text_size(13).font_medium().text_color(t.foreground).child(recipe.name))
          .when(Boolean(recipe.doc) && !open, (e) => e.child(div().truncate().text_size(11).text_color(t.dim).child(recipe.doc)))
          .when(recipe.parameters.length > 0 || subs.length > 0, (e) => e.child(h_flex().gap(4).min_w(0).overflow_hidden()
            .when(recipe.parameters.length > 0, (e) => e.child(this.chip(t, `‹› ${recipe.parameters.map(paramLabel).join(" ")}`)))
            .when(subs.length > 0, (e) => e.child(this.chip(t, `${subs.length} subcommands`))))))
        .child(h_flex().flex_none().gap(2).items_center()
          .child(div().id(`just-run-${recipe.name}`).h(28).px(10).flex().items_center().gap(4).rounded(7).cursor_pointer()
            .bg(t.raised).border_1().border_color(t.border).text_size(12).text_color(t.accent)
            .hover((s) => s.bg(t.hover))
            .tooltip(recipe.parameters.length && !open ? "Run (asks for its parameters first)" : "Run")
            .on_click(stop((cx) => this.runRecipe(recipe, cx)))
            .child("▷ Run"))
          // Pinned: 📌 in a lit box; not pinned: a faint 📌 with no box. A dim emoji
          // alone was too close to the lit one (the user's complaint)
          .child(div().id(`just-pin-${recipe.name}`).size(28).flex().items_center().justify_center().rounded(7).cursor_pointer()
            .text_size(12).border_1()
            .when(pinned, (e) => e.bg(t.raised).border_color(t.accent))
            .when(!pinned, (e) => e.border_color(t.surface).opacity(0.15))
            .hover((s) => s.bg(t.hover).opacity(1))
            .tooltip(pinned ? "Unpin" : "Pin to the top")
            .on_click(stop((cx) => this.pin(recipe, cx)))
            .child("📌"))))
      .when(open, (e) => e.child(v_flex().gap(6).pl(50).pr(10).pb(10)
        .when(Boolean(recipe.doc), (e) => e.child(div().text_size(11.5).line_height("16px").text_color(t.muted).child(recipe.doc)))
        .when(subs.length > 0, (e) => e.child(h_flex().flex_wrap().gap(4).children(subs.map((sub) =>
          div().id(`just-${recipe.name}-${sub.name}`).px(6).py(2).rounded(5).border_1().border_color(t.border).cursor_pointer()
            .text_size(11).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => this.clickSub(recipe, sub, cx))
            .child(`▶ ${sub.name}`)))))
        .when(Boolean(this.input), (e) => e.child(Input.new(this.input).h(30).px(8).rounded(6).border_1().border_color(t.accent).bg(t.background).text_size(12).text_color(t.foreground)))
        .when(Boolean(this.hint), (e) => e.child(div().truncate().text_size(11).text_color(t.dim).child(this.hint)))));
  }

  render(cx) {
    const t = theme();
    const key = JSON.stringify(shared("nr.just"));
    if (key !== this.key) {
      this.key = key;
      this.groups = [];
      this.error = null;
      this.asking = null;
      this.refresh(cx);
    }
    const count = this.groups.reduce((n, [, recipes]) => n + recipes.length, 0);
    const pins = pinsOf(shared(PINS), pinKey(shared("nr.just")));
    const { pinned, rest } = splitPinned(filterGroups(this.groups, this.search.value()), pins);
    const sections = [...(pinned.length ? [["📌 Pinned", pinned, true]] : []), ...rest.map(([g, rs]) => [g, rs, false])];
    // bare: drawn flat on the sheet, as Herdr's own panels since 0.1.20
    const bare = props()?.bare === true;
    return v_flex().id("nr-just").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape" && this.asking) { this.asking = null; cx.stop_propagation(); cx.notify(); }
      })
      .size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, (el) => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, (el) => el.text_size(12.5))
        .when(!bare, (el) => el.border_b(1).border_color(t.border))
        .child((bare ? div().font_medium() : div().font_semibold()).child("Just"))
        .child(div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(`${count} recipes`))
        .child(div().flex_1())
        .child(div().id("just-refresh").size(22).flex().items_center().justify_center().rounded(5).cursor_pointer().text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { this.refresh(cx); cx.notify(); })
          .child(this.loading ? svg("mods/workspace-chrome/spinner.svg").size(14).text_color(t.accent).spin(900) : "↻")))
      .when(Boolean(this.error), (e) => e.child(div().px(14).py(10).text_color(t.ansi1).child(this.error)))
      .when(count > 0, (e) => e.child(h_flex().flex_none().mx(10).mt(6).h(32).px(10).gap(6).items_center().rounded(8)
        .border_1().border_color(t.border).bg(t.surface)
        .child(div().flex_none().text_size(12).child("🔍"))
        .child(Input.new(this.search).flex_1().h_full().text_size(12.5).text_color(t.foreground))))
      .child(v_flex().id("just-list").flex_1().min_h(0).overflow_y_scrollbar().px(10).py(8).gap(6)
        // A line between sections, above all between pinned and not pinned: recipes
        // without a group have no heading and ran on from "📌 Pinned" (the user's call)
        .children(sections.map(([group, recipes, isPinned], i) => v_flex().flex_none().gap(6).pb(4)
          .when(i > 0, (e) => e.pt(8).child(div().h(sections[i - 1][2] ? 2 : 1).mb(6).bg(sections[i - 1][2] ? t.input : t.border)))
          .when(Boolean(group), (e) => e.child(div().px(2).pt(2).text_size(13.5).font_semibold().text_color(t.foreground).child(group)))
          .children(recipes.map((recipe) => this.row(recipe, t, isPinned)))))
        .when(count > 0 && !sections.length, (e) => e.child(div().p(8).text_color(t.dim).child("No recipe matches")))
        .when(!count && !this.error, (e) => e.child(div().p(8).text_color(t.dim).child(this.loading ? "Loading recipes…" : "No recipes"))));
  }
}
