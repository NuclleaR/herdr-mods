// Popup with one switch per tab-bar button of the installed nr- mods (Herdr's Files
// and Changes are left to Herdr). "This space" sets them for the shown space only;
// "Default" for every space that did not choose otherwise. Opened by the sliders
// button in the tab bar, or by `mod.open:nr-panels`. Applies at once, persisted.
// Which switches exist is what nr-tabs was built with: it shares them as "nr.switches".
import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { setShared, shared, spaces, theme } from "herdr";
import { KEY, isOn, overridden, readStore, resetSpace, setSwitch } from "./switches.js";

export default class NrPanels extends View {
  init() {
    this.scope = "space";
  }

  render() {
    const t = theme();
    const store = readStore(shared);
    const SWITCHES = shared("nr.switches") ?? [];
    const space = spaces().find((s) => s.active) ?? null;
    const inSpace = Boolean(space) && this.scope === "space";
    const scope = inSpace ? space.id : "default";
    const own = inSpace && SWITCHES.some((s) => overridden(store, scope, s.id));

    const tab = (id, label) => div().id(`scope-${id}`).flex_1().h(24).flex().items_center().justify_center()
      .rounded(5).cursor_pointer().text_size(12)
      .bg((inSpace ? "space" : "default") === id ? t.selected : t.popover)
      .text_color((inSpace ? "space" : "default") === id ? t.foreground : t.muted)
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { this.scope = id; cx.notify(); })
      .child(label);
    const toggle = (on) => h_flex().flex_none().w(28).h(16).p(2).rounded(8).items_center()
      .bg(on ? t.accent : t.border).when(on, (e) => e.justify_end())
      .child(div().size(12).rounded(6).bg(on ? t.accent_foreground : t.background));

    // Rows never shrink: when they don't fit the popup, the list scrolls, so both
    // scopes keep the same row height and spacing.
    return v_flex().size_full().min_h(0).p(6).gap(2).bg(t.popover).text_color(t.foreground).text_size(13)
      .child(h_flex().flex_none().gap(2).p(2).rounded(6).border_1().border_color(t.border)
        .when(Boolean(space), (e) => e.child(tab("space", "This space")))
        .child(tab("default", "Default")))
      .child(div().flex_none().px(8).pt(6).pb(4).truncate().text_size(11).text_color(t.muted)
        .child(inSpace ? `Space "${space.name}"` : "Spaces that did not choose"))
      .child(v_flex().id("switches").flex_1().min_h(0).gap(2).overflow_y_scrollbar()
      .children(SWITCHES.map((s) => {
        const on = isOn(store, inSpace ? scope : null, s.id);
        return h_flex().id(`switch-${s.id}`).flex_none().h(30).px(8).gap(8).items_center().rounded(6).cursor_pointer()
          .hover((st) => st.bg(t.hover))
          .on_click(() => setShared(KEY, setSwitch(store, scope, s.id, !on)))
          .child(div().flex_1().child(s.label))
          // A dot: this space chose it, the default does not apply.
          .when(inSpace && overridden(store, scope, s.id), (e) => e.child(div().flex_none().size(6).rounded(3).bg(t.accent)))
          .child(toggle(on));
      })))
      // Always laid out, so the popup doesn't jump when a space gets its own
      // choice or the scope changes; shown and clickable only then.
      .child(div().id("reset-space").flex_none().mt(4).px(8).py(4).rounded(6).text_size(12).text_color(t.muted)
        .when(!own, (e) => e.invisible())
        .when(own, (e) => e.cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => setShared(KEY, resetSpace(store, scope))))
        .child("Reset this space to default"));
  }
}
