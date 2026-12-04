// Side panel: the prompts of the Claude Code session in the focused terminal,
// newest first. A click opens the prompt's card: the whole prompt and the agent's
// reply as Markdown, selectable, so an old answer is read here instead of turning
// the mouse wheel through the chat. The transcript is found from the terminal's
// foreground process (FIND, no hook) and read on the agent's machine, only the
// bytes added since the last read (reader.js).
import { View, div } from "gpui-kit";
import { h_flex, v_flex, TextView } from "gpui-base";
import { props, theme, focused, terminals, exec, checking, layout, window, shared } from "herdr";
import { addRecords, clock } from "./prompts.js";
import { READ, FIND, parseRead } from "./reader.js";
import { KEY, readSetting } from "./settings.js";
import { TICK, pollDue, panelShown } from "./poll.js";
import { MOD, REFRESH_OPEN, REFRESH_HIDDEN } from "./settings-spec.js";

const machineOf = (address) => (address.includes("/") ? address.slice(0, address.lastIndexOf("/")) : null);

// At most 2 lines and 140 characters of a prompt.
function short(text) {
  const lines = text.split("\n").filter((l) => l.trim());
  const two = lines.slice(0, 2).join("\n");
  const more = lines.length > 2 || two.length > 140;
  return more ? `${two.slice(0, 140).trimEnd()}…` : two;
}

// `known`: the last answer for this terminal. The same transcript is read on from
// where the last read stopped; another one, or a shorter file, from the start.
async function load(address, known) {
  const t = terminals().find((x) => x.address === address);
  if (!t) return { address, gone: true, prompts: [] };
  const status = t.status ?? null;
  const on = machineOf(address);
  const id = on ? address.slice(on.length + 1) : address;
  const found = await exec("sh", ["-c", FIND, "sh", id], { on });
  const path = found.code === 0 ? found.stdout.trim() || null : null;
  if (!path) return { address, path: null, status, prompts: [] };
  let size = known?.path === path ? known.size : 0;
  let prompts = known?.path === path ? known.prompts : [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await exec("sh", ["-c", READ, "sh", path, `${size}`], { on });
    if (r.code !== 0) return { address, path, status, size, prompts, error: r.stderr.trim() || `read exited with ${r.code}` };
    const got = parseRead(r.stdout);
    if (got.missing) return { address, path, status, size: 0, prompts: [], missing: true };
    if (got.reset) { size = 0; prompts = []; continue; }
    return { address, path, status, size: got.size ?? size, prompts: got.records.length ? addRecords(prompts, got.records) : prompts };
  }
  return { address, path, status, size: 0, prompts: [] };
}

export default class Timeline extends View {
  init(_props, cx) {
    this.address = null;
    this.data = null;
    this.request = 0;
    this.loading = null;
    this.open = null; // the prompt whose card is open (0 = oldest)
    this.handle = cx.focus_handle();
    // One refresh interval while the panel is shown, another while hidden
    // (0 = none); opening it refreshes at once, over the prompts it already has.
    this.last = 0;
    this.wasShown = false;
    if (!checking()) cx.timer.every(TICK, (cx) => this.tick(cx));
  }

  tick(cx) {
    const now = Date.now();
    const shown = panelShown(layout(), "timeline", window());
    const store = shared(KEY);
    if (pollDue({ now, last: this.last, shown, wasShown: this.wasShown, open: readSetting(store, MOD, REFRESH_OPEN), hidden: readSetting(store, MOD, REFRESH_HIDDEN) })) {
      this.last = now;
      this.refresh(cx, true);
    }
    this.wasShown = shown;
  }

  refresh(cx, tick = false) {
    if (!this.address) return;
    if (tick && this.loading === this.address) return;
    const request = ++this.request;
    const address = this.address;
    const known = this.data?.address === address ? this.data : null;
    this.loading = address;
    cx.spawn(async (cx) => {
      try {
        const data = await load(address, known);
        if (request !== this.request) return;
        // A new transcript (/clear, another session) has other prompts.
        if (data.path !== known?.path) this.open = null;
        this.data = data;
        cx.notify();
      } catch (e) {
        if (request === this.request) { this.data = { ...(known ?? { address, prompts: [] }), error: `${e.message ?? e}` }; cx.notify(); }
      } finally {
        if (request === this.request) this.loading = null;
      }
    });
  }

  card(p, i, working, t) {
    const whole = short(p.text) !== p.text.trim();
    return v_flex().gap(8).pt(6).mt(4).border_t(1).border_color(t.border)
      .when(whole, (e) => e.child(div().min_w(0).child(TextView.markdown(`timeline-prompt-${i}`, p.text).selectable(true).raw_html(false))))
      .when(whole, (e) => e.child(div().h(1).bg(t.border)))
      .child(p.reply
        ? div().min_w(0).text_color(t.foreground).child(TextView.markdown(`timeline-reply-${i}`, p.reply).selectable(true).raw_html(false))
        : div().text_size(12).text_color(t.dim).child(working ? "Working…" : "No reply"));
  }

  row(p, i, newest, t) {
    const working = newest && (this.data?.status === "working" || this.data?.status === "blocked");
    const open = this.open === i;
    return v_flex().flex_none().mx(6).px(8).py(6).rounded(7)
      .when(working || open, (e) => e.bg(t.raised))
      // Only the head opens and closes the card: a click in the card selects text.
      .child(h_flex().id(`timeline-${i}`).gap(8).items_start().min_w(0).cursor_pointer()
        .on_click((_e, cx) => { this.open = open ? null : i; this.handle.focus(); cx.notify(); })
        .child(div().flex_none().w(12).text_size(11).text_color(working ? t.working : t.dim).child(working ? "●" : "○"))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(h_flex().gap(6).text_size(11).text_color(t.dim)
            .child(div().child(`#${i + 1} ${clock(p.at)}`))
            .child(div().flex_1())
            .child(div().child(open ? "▾" : "▸")))
          .child(div().min_w(0).child(short(p.text)))
          .child(div().text_size(11).text_color(working ? t.working : t.muted).child(working ? "working" : "done"))))
      .when(open, (e) => e.child(div().pl(20).child(this.card(p, i, working, t))));
  }

  render(cx) {
    const t = theme();
    const f = focused();
    if (f?.terminal && f.terminal !== this.address) {
      this.address = f.terminal;
      this.data = null;
      this.open = null;
      this.refresh(cx);
    }
    const d = this.data;
    const prompts = d?.prompts ?? [];
    const bare = props()?.bare === true;
    const empty = !this.address ? "Focus a terminal"
      : !d ? "Loading…"
      : d.gone ? "The terminal is closed"
      : !d.path ? "No Claude Code session in this terminal"
      : d.missing ? "The transcript is gone"
      : "No prompts yet";
    return v_flex().id("nr-timeline").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape" && this.open !== null) { this.open = null; cx.stop_propagation(); cx.notify(); }
      })
      .size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, (el) => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, (el) => el.text_size(12.5))
        .when(!bare, (el) => el.border_b(1).border_color(t.border))
        .child((bare ? div().font_medium() : div().font_semibold()).child("Timeline"))
        .when(prompts.length > 0, (e) => e.child(div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted)
          .child(`${prompts.length} ${prompts.length === 1 ? "prompt" : "prompts"}`))))
      .when(Boolean(d?.error), (e) => e.child(div().px(14).py(6).text_color(t.ansi1).child(d.error)))
      .child(v_flex().id("timeline-list").flex_1().min_h(0).overflow_y_scrollbar().py(6).gap(2)
        .children(prompts.map((p, i) => ({ p, i })).reverse().map(({ p, i }) => this.row(p, i, i === prompts.length - 1, t)))
        .when(!prompts.length, (e) => e.child(div().p(14).text_color(t.dim).child(empty))));
  }
}
