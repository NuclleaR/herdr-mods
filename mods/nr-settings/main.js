// Mod settings: one dialog (palette: Mod settings) for the settings of every
// installed nr- mod. Each mod declares its settings in its mod-info.json; the
// values live in shared("nr.settings"), only those that differ from the
// default, and every mod reads them with its own fallback (lib/settings.js).
// The installed mods and their declarations are read when the dialog opens.

import { View, div } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { theme, props, closeOverlay, shared, setShared, appHome, run } from "herdr";
import * as fs from "fs/promises";
import { KEY, validate, readSetting } from "./settings.js";
import { setValue, resetValue, resetMod, isChanged, declaredMods } from "./values.js";
import { chord, normKey, boundTo, rebind, stateKeys } from "./keys.js";

async function readJson(path) {
  try {
    return JSON.parse(await fs.readFile(path, "utf8"));
  } catch {
    return null;
  }
}

// The dialog's spec for a declared setting: choice values, not {value, label}.
const specOf = (s) => (s.kind === "choice" ? { ...s, choices: s.choices.map((c) => c.value) } : s);

export default class ModSettings extends View {
  init(_props, cx) {
    this.mods = null; // null = reading
    this.sel = null;
    this.inputs = {}; // "<mod>.<key>" -> { state, focused }
    this.errors = {}; // "<mod>.<key>" -> text
    this.keys = {}; // keys.json, for the hotkey rows
    this.capturing = null; // the hotkey row waiting for a key press
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.spawn(async (cx) => {
      const home = appHome();
      const installed = (await readJson(`${home}/nr-mods.json`))?.installed;
      const names = Array.isArray(installed) ? installed.filter((n) => typeof n === "string") : [];
      const infos = {};
      for (const name of names) {
        const info = await readJson(`${home}/mods/${name}/mod-info.json`);
        if (info && typeof info === "object") infos[name] = info;
      }
      this.keys = await this.readKeys();
      this.mods = declaredMods(names, infos);
      this.sel = this.mods[0]?.name ?? null;
      for (const m of this.mods) for (const s of m.settings) if (s.kind === "number") this.makeInput(m.name, s);
      cx.notify();
    });
  }

  makeInput(mod, s) {
    const id = `${mod}.${s.key}`;
    const state = InputState.new({ placeholder: String(s.default) });
    state.set_value(String(readSetting(shared(KEY), mod, s)));
    const input = { state, focused: false };
    state.on("focus", (_e, cx) => { input.focused = true; cx.notify(); });
    state.on("blur", (_e, cx) => { input.focused = false; this.commit(mod, s, state.value(), cx); });
    state.on("submit", (_e, cx) => this.commit(mod, s, state.value(), cx));
    state.on("change", (_e, cx) => { delete this.errors[id]; cx.notify(); });
    this.inputs[id] = input;
  }

  store() {
    return shared(KEY);
  }

  save(next) {
    setShared(KEY, next);
  }

  // A typed or stepped value: saved when valid, else the reason under the row.
  commit(mod, s, raw, cx) {
    const id = `${mod}.${s.key}`;
    const r = validate(specOf(s), raw);
    if (!r.ok) {
      this.errors[id] = r.error;
      cx.notify();
      return;
    }
    delete this.errors[id];
    this.save(setValue(this.store(), mod, specOf(s), r.value));
    this.inputs[id]?.state.set_value(String(r.value));
    cx.notify();
  }

  reset(mod, s, cx) {
    const id = `${mod}.${s.key}`;
    delete this.errors[id];
    if (s.kind === "key") {
      this.setKey(mod, s, s.default, cx);
      return;
    }
    this.save(resetValue(this.store(), mod, s.key));
    this.inputs[id]?.state.set_value(String(s.default));
    cx.notify();
  }

  resetAll(m, cx) {
    this.save(resetMod(this.store(), m.name));
    for (const s of m.settings) {
      delete this.errors[`${m.name}.${s.key}`];
      if (s.kind === "number") this.inputs[`${m.name}.${s.key}`]?.state.set_value(String(s.default));
      if (s.kind === "key" && this.changed(m.name, s)) this.setKey(m.name, s, s.default, cx);
    }
    cx.notify();
  }

  // keys.json as Herdr has it; {} when missing. null when broken: then the
  // hotkey rows say so and never write over it.
  async readKeys() {
    try {
      const text = await fs.readFile(`${appHome()}/keys.json`, "utf8");
      const keys = JSON.parse(text);
      return keys && typeof keys === "object" && !Array.isArray(keys) ? keys : null;
    } catch (e) {
      return e?.code === "ENOENT" ? {} : null;
    }
  }

  changed(mod, s) {
    if (s.kind === "action") return false;
    if (s.kind === "key") {
      const now = boundTo(this.keys, s.section, s.binds);
      return !(now.length === 1 && normKey(now[0]) === normKey(s.default));
    }
    return isChanged(this.store(), mod, specOf(s));
  }

  // Binds the mod's action to `key` (null = no key) in keys.json, which Herdr
  // reads live, and in nr-mods.json, so hm rm unbinds that key and hm add
  // keeps it. keys.json is read again first, not to lose an edit made meanwhile.
  setKey(mod, s, key, cx) {
    const id = `${mod}.${s.key}`;
    cx.spawn(async (cx) => {
      let error = null;
      try {
        const keys = await this.readKeys();
        if (keys === null) throw new Error("keys.json is not valid JSON: fix it first");
        const r = rebind(keys, s.section, s.binds, key);
        if (!r.ok) error = r.error;
        else {
          const home = appHome();
          await fs.writeFile(`${home}/keys.json`, JSON.stringify(r.keys, null, 2) + "\n");
          const state = await readJson(`${home}/nr-mods.json`);
          if (state) await fs.writeFile(`${home}/nr-mods.json`, JSON.stringify(stateKeys(state, mod, s.section, s.binds, key), null, 2) + "\n");
          this.keys = r.keys;
        }
      } catch (e) {
        error = `${e?.message ?? e}`;
      }
      if (error) this.errors[id] = error;
      else delete this.errors[id];
      cx.notify();
    });
  }

  close() {
    closeOverlay(props().overlay);
  }

  key(e, cx) {
    if (this.capturing) {
      const { mod, s } = this.capturing;
      const id = `${mod}.${s.key}`;
      cx.stop_propagation();
      if (e.key === "escape") {
        this.capturing = null;
        cx.notify();
        return;
      }
      const c = chord(e);
      if (c.wait) return;
      this.capturing = null;
      if (!c.ok) this.errors[id] = c.error;
      else this.setKey(mod, s, c.key, cx);
      cx.notify();
      return;
    }
    if (e.key === "escape") {
      this.close();
      cx.stop_propagation();
    }
  }

  button(t, id, label, onClick, { primary = false, small = false } = {}) {
    return div()
      .id(id)
      .h(small ? 24 : 28)
      .px(small ? 8 : 12)
      .flex()
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(7)
      .border_1()
      .border_color(primary ? t.solid : t.input)
      .bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground)
      .text_size(12)
      .font_medium()
      .cursor_pointer()
      .hover((s) => s.bg(primary ? t.solid : t.hover))
      .on_click((_e, cx) => onClick(cx))
      .child(label);
  }

  numberControl(t, m, s) {
    const id = `${m.name}.${s.key}`;
    const input = this.inputs[id];
    // − and + step from the typed text when it is a valid value, so a typed
    // number is not lost; else from the stored one.
    const step = (by, cx) => {
      const typed = input ? validate(specOf(s), input.state.value()) : { ok: false };
      const from = typed.ok ? typed.value : readSetting(this.store(), m.name, specOf(s));
      const next = Math.min(s.max, Math.max(s.min, from + by));
      this.commit(m.name, s, next, cx);
    };
    return h_flex()
      .gap(4)
      .items_center()
      .child(this.button(t, `ns-minus-${id}`, "−", (cx) => step(-1, cx), { small: true }))
      .when(Boolean(input), (el) =>
        el.child(
          Input.new(input.state)
            .w(72)
            .h(28)
            .px(8)
            .items_center()
            .rounded(7)
            .border_1()
            .border_color(this.errors[id] ? t.blocked : input.focused ? t.accent : t.input)
            .bg(t.background)
            .text_size(12.5)
            .text_color(t.foreground),
        ),
      )
      .child(this.button(t, `ns-plus-${id}`, "+", (cx) => step(1, cx), { small: true }))
      .when(Boolean(s.unit), (el) => el.child(div().pl(2).text_size(12).text_color(t.muted).child(s.unit)));
  }

  choiceControl(t, m, s) {
    const cur = readSetting(this.store(), m.name, specOf(s));
    return h_flex()
      .p(2)
      .gap(2)
      .rounded(8)
      .bg(t.background)
      .border_1()
      .border_color(t.input)
      .children(
        s.choices.map((c) =>
          div()
            .id(`ns-choice-${m.name}.${s.key}.${c.value}`)
            .h(24)
            .px(10)
            .flex()
            .items_center()
            .rounded(6)
            .text_size(12)
            .cursor_pointer()
            .when(c.value === cur, (el) => el.bg(t.selected).text_color(t.foreground).font_medium())
            .when(c.value !== cur, (el) => el.text_color(t.muted).hover((st) => st.bg(t.hover)))
            .on_click((_e, cx) => this.commit(m.name, s, c.value, cx))
            .child(c.label),
        ),
      );
  }

  keyControl(t, m, s) {
    const id = `${m.name}.${s.key}`;
    const now = boundTo(this.keys, s.section, s.binds);
    const waiting = this.capturing?.mod === m.name && this.capturing?.s.key === s.key;
    const chip = (text, muted) => div().h(24).px(8).flex().items_center().rounded(6).border_1().border_color(t.input).bg(t.background)
      .text_size(12).font_family("monospace").text_color(muted ? t.dim : t.foreground).child(text);
    if (this.keys === null) return chip("keys.json is broken", true);
    return h_flex()
      .gap(6)
      .items_center()
      .when(waiting, (el) => el.child(chip("Press a key… Esc cancels", true)))
      .when(!waiting, (el) => el.children(now.length ? now.map((k) => chip(k, false)) : [chip("None", true)]))
      .when(!waiting, (el) => el.child(this.button(t, `ns-key-change-${id}`, "Change", (cx) => {
        delete this.errors[id];
        this.capturing = { mod: m.name, s };
        this.handle.focus();
        cx.notify();
      }, { small: true })))
      .when(!waiting && now.length > 0, (el) => el.child(this.button(t, `ns-key-remove-${id}`, "Remove", (cx) => this.setKey(m.name, s, null, cx), { small: true })));
  }

  actionControl(t, m, s) {
    return this.button(t, `ns-action-${m.name}.${s.key}`, s.button, () => {
      this.close();
      run(s.action.command, s.action.args ?? {});
    });
  }

  row(t, m, s) {
    const id = `${m.name}.${s.key}`;
    const changed = this.changed(m.name, s);
    const control = s.kind === "number" ? this.numberControl(t, m, s)
      : s.kind === "choice" ? this.choiceControl(t, m, s)
        : s.kind === "key" ? this.keyControl(t, m, s)
          : this.actionControl(t, m, s);
    return v_flex()
      .id(`ns-row-${id}`)
      .flex_none()
      .py(10)
      .gap(4)
      .border_b_1()
      .border_color(t.border)
      .child(
        h_flex()
          .gap(12)
          .items_center()
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .gap(2)
              .child(
                h_flex()
                  .gap(6)
                  .items_center()
                  .child(div().text_size(13).font_medium().text_color(t.foreground).child(s.label))
                  .when(changed, (el) => el.child(div().size(6).rounded(3).bg(t.accent))),
              )
              .child(div().text_size(12).line_height("17px").text_color(t.muted).child(s.description))
              .child(div().text_size(11).font_family("monospace").text_color(t.dim).child(id)),
          )
          .child(control)
          .child(
            div()
              .w(48)
              .flex_none()
              .flex()
              .justify_end()
              .when(changed, (el) =>
                el.child(
                  div()
                    .id(`ns-reset-${id}`)
                    .px(6)
                    .py(2)
                    .rounded(5)
                    .text_size(11.5)
                    .text_color(t.muted)
                    .cursor_pointer()
                    .hover((st) => st.bg(t.hover).text_color(t.foreground))
                    .on_click((_e, cx) => this.reset(m.name, s, cx))
                    .child("Reset"),
                ),
              ),
          ),
      )
      .when(Boolean(this.errors[id]), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.errors[id])));
  }

  render() {
    const t = theme();
    const mods = this.mods ?? [];
    const m = mods.find((x) => x.name === this.sel);
    const anyChanged = m ? m.settings.some((s) => this.changed(m.name, s)) : false;
    const header = h_flex()
      .flex_none()
      .items_center()
      .px(18)
      .pt(16)
      .pb(12)
      .child(div().flex_1().text_size(15).font_semibold().child("Mod settings"))
      .child(
        div()
          .id("ns-esc")
          .px(6)
          .py(2)
          .rounded(5)
          .text_size(11)
          .text_color(t.dim)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => this.close())
          .child("Esc"),
      );
    const empty = (text) => div().flex_1().flex().items_center().justify_center().text_size(13).text_color(t.dim).child(text);
    const body =
      this.mods === null
        ? empty("Reading the mods…")
        : !mods.length
          ? empty("No installed mod has settings")
          : h_flex()
              .flex_1()
              .min_h(0)
              .items_start()
              .child(
                v_flex()
                  .id("ns-mods")
                  .w(170)
                  .flex_none()
                  .h_full()
                  .px(10)
                  .gap(2)
                  .overflow_y_scroll()
                  .border_r_1()
                  .border_color(t.border)
                  .children(
                    mods.map((x) =>
                      h_flex()
                        .id(`ns-mod-${x.name}`)
                        .h(30)
                        .px(10)
                        .gap(6)
                        .items_center()
                        .rounded(7)
                        .text_size(13)
                        .cursor_pointer()
                        .when(x.name === this.sel, (el) => el.bg(t.selected).text_color(t.foreground).font_medium())
                        .when(x.name !== this.sel, (el) => el.text_color(t.muted).hover((st) => st.bg(t.hover)))
                        .on_click((_e, cx) => { this.sel = x.name; cx.notify(); })
                        .child(div().flex_1().truncate().child(x.title))
                        .when(x.settings.some((s) => this.changed(x.name, s)), (el) => el.child(div().size(6).rounded(3).bg(t.accent))),
                    ),
                  ),
              )
              .child(
                v_flex()
                  .id("ns-settings")
                  .flex_1()
                  .min_w(0)
                  .h_full()
                  .px(18)
                  .overflow_y_scroll()
                  .child(
                    h_flex()
                      .flex_none()
                      .items_center()
                      .pb(4)
                      .child(div().flex_1().text_size(13.5).font_semibold().child(m?.title ?? ""))
                      .when(anyChanged, (el) => el.child(this.button(t, "ns-reset-all", "Reset all", (cx) => this.resetAll(m, cx), { small: true }))),
                  )
                  .children(m ? m.settings.map((s) => this.row(t, m, s)) : []),
              );
    return v_flex()
      .id("nr-settings")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .pb(16)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(header)
      .child(body);
  }
}
