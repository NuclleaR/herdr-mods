import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WEEKLY, weekOf, shiftWeek, weekKey, isCurrent, normalize, taskStats, resumeSession, taskDays, ranked, headline, hasPerDay, plainInline, withResumeLinks, resumeIdOf, analysisNote, scriptArgs,
  hm, cacheGet, cachePut, needsFetch, stamp, pollPending, doneFile, parseDone,
} from "./week.js";

test("doneFile / parseDone: the week's file of checked plan actions", () => {
  assert.equal(doneFile({ from: "2026-12-07", to: "2026-12-13" }), "2026-12-07_2026-12-13.done.json");
  assert.deepEqual([...parseDone('["Merge !1", 2, "Fix CI"]')], ["Merge !1", "Fix CI"]);
  assert.deepEqual([...parseDone("")], []);
  assert.deepEqual([...parseDone("{oops")], []);
  assert.deepEqual([...parseDone('{"a": 1}')], []);
});

const sample = () => ({
  version: 1,
  stub: false,
  generated_at: "2026-12-07T09:00:12+02:00",
  extra_top: { anything: [1, 2] },
  window: { from: "2026-11-30", to: "2026-12-06", tz: "+02:00" },
  summary: "A week.",
  totals: { sessions: 3, agent_ms: 9000000, prompts: 40, mrs_opened: 1, mrs_merged: 1, gitlab_error: null },
  days: [
    { date: "2026-11-30", weekday: "Mon", sessions: 1, agent_ms: 3600000, prompts: 9 },
    { date: "2026-12-02", weekday: "Wed", sessions: 2, agent_ms: 5400000 },
  ],
  tasks: [
    { key: "other", kind: "other", title: "Misc", status: "no_mr", agent_ms: 1, days: [], session_ids: ["s3"], mr_refs: [] },
    { key: "PV-1", title: "Export", status: "merged", session_ids: ["s1", "s2"], mr_refs: ["a/b!1"], next_step: null, resume_session_id: "s1" },
    { key: "PV-2", title: "Dash", status: "mr_open", session_ids: ["gone"], mr_refs: [] },
    { key: "PV-3", title: "Spike", status: "weird", session_ids: [] },
  ],
  sessions: [
    { id: "s1", title: "A", cwd: "/w/a", days: ["2026-11-30"], first_at: "x", last_at: "2026-11-30T10:00:00+02:00", agent_ms: 3600000, branches: [{ name: "b" }] },
    { id: "s2", title: "B", cwd: "/w/b", days: ["2026-12-02", "2026-11-30"], last_at: "2026-12-02T10:00:00+02:00", agent_ms: 1800000, stopped: { source: "recap", text: "Stopped." } },
    { id: "s3", title: "C", cwd: "/w/c", days: ["2026-12-02"], last_at: "2026-12-02T11:00:00+02:00", agent_ms: 3600000 },
  ],
  mrs: [{ ref: "a/b!1", title: "Export", state: "merged", url: "https://x/1", created_at: "y", merged_in_window: true }],
});

test("WEEKLY key", () => {
  assert.equal(WEEKLY, "nr.weekly");
});

test("weekOf: Monday to Sunday, local dates", () => {
  assert.deepEqual(weekOf(new Date(2026, 11, 7, 12)), { from: "2026-12-07", to: "2026-12-13" });
  assert.deepEqual(weekOf(new Date(2026, 11, 6, 23, 59)), { from: "2026-11-30", to: "2026-12-06" });
  assert.deepEqual(weekOf(new Date(2026, 11, 30)), { from: "2026-12-28", to: "2027-01-03" });
});

test("shiftWeek, weekKey, isCurrent", () => {
  const w = { from: "2026-11-30", to: "2026-12-06" };
  assert.deepEqual(shiftWeek(w, -1), { from: "2026-11-23", to: "2026-11-29" });
  assert.deepEqual(shiftWeek(w, 1), { from: "2026-12-07", to: "2026-12-13" });
  assert.equal(weekKey(w), "2026-11-30_2026-12-06");
  assert.equal(isCurrent(w, new Date(2026, 11, 3)), true);
  assert.equal(isCurrent(w, new Date(2026, 11, 7)), false);
});

test("normalize: keeps what the view reads, ignores extra fields, fills the week", () => {
  const d = normalize(sample(), { from: "2026-11-30", to: "2026-12-06" });
  assert.equal(d.stub, false);
  assert.equal(d.summary, "A week.");
  assert.deepEqual(d.totals, { sessions: 3, agent_ms: 9000000, mrs_opened: 1, mrs_merged: 1, gitlab_error: null });
  assert.equal(d.pending, false);
  assert.equal(d.analysis_error, null);
  assert.deepEqual(d.days.map((x) => [x.date, x.weekday, x.agent_ms]), [["2026-11-30", "Mon", 3600000], ["2026-12-02", "Wed", 5400000]]);
  assert.equal(d.tasks.length, 4);
  assert.equal(d.tasks[3].status, "no_mr");
  assert.equal(d.sessions.get("s2").stopped, "Stopped.");
  assert.equal(d.mrs.get("a/b!1").url, "https://x/1");
});

test("normalize: missing optional parts are fine, a broken shape is an error", () => {
  const d = normalize({ window: { from: "2026-11-30", to: "2026-12-06" } }, { from: "2026-11-30", to: "2026-12-06" });
  assert.equal(d.summary, null);
  assert.equal(d.tasks.length, 0);
  assert.equal(d.days.length, 0);
  const p = normalize({ pending: true, analysis_error: "claude timed out", days: [{ date: "2026-12-01", agent_ms: 5 }, { agent_ms: 1 }] });
  assert.equal(p.pending, true);
  assert.equal(p.analysis_error, "claude timed out");
  assert.deepEqual(p.days, [{ date: "2026-12-01", weekday: "Tue", sessions: 0, agent_ms: 5 }]);
  assert.deepEqual(d.totals, { sessions: 0, agent_ms: 0, mrs_opened: 0, mrs_merged: 0, gitlab_error: null });
  assert.throws(() => normalize(null, { from: "2026-11-30", to: "2026-12-06" }), /not a JSON object/);
  assert.throws(() => normalize([], { from: "2026-11-30", to: "2026-12-06" }), /not a JSON object/);
  assert.throws(() => normalize({ tasks: "x" }, { from: "2026-11-30", to: "2026-12-06" }), /tasks/);
});

test("taskStats: agent time and active days from the task's sessions only", () => {
  const d = normalize(sample(), { from: "2026-11-30", to: "2026-12-06" });
  const [, pv1, pv2] = d.tasks;
  assert.deepEqual(taskStats(pv1, d.sessions, d.days), { agent_ms: 5400000, active: [true, true] });
  assert.deepEqual(taskStats(pv2, d.sessions, d.days), { agent_ms: 0, active: [false, false] });
});

test("pollPending: every 15 s while pending, for 10 min from the first pending answer", () => {
  const s = 1000;
  assert.equal(pollPending({ pending: false, since: 0, last: 0, now: 99 * s }), false);
  assert.equal(pollPending({ pending: true, since: 0, last: 0, now: 14 * s }), false);
  assert.equal(pollPending({ pending: true, since: 0, last: 0, now: 15 * s }), true);
  assert.equal(pollPending({ pending: true, since: 0, last: 590 * s, now: 605 * s }), false);
  assert.equal(pollPending({ pending: true, since: 0, last: 580 * s, now: 595 * s }), true);
});

test("normalize: the report, the plan, where_stopped and per_day", () => {
  const d = normalize({
    ...sample(),
    report: "## Підсумок\n- 13",
    plan: [{ task_key: "PV-1", action: "Push", session_id: "s1" }, { task_key: "PV-2", action: "Ask", session_id: null }, { action: "" }, "x"],
    tasks: sample().tasks.map((t) => (t.key === "PV-1" ? { ...t, where_stopped: "At review." } : t)),
    sessions: sample().sessions.map((s) => (s.id === "s2" ? { ...s, per_day: [{ date: "2026-12-02", agent_ms: 1500000 }, { date: "bad", agent_ms: 1 }, { date: "2026-11-30", agent_ms: "x" }] } : s)),
  });
  assert.equal(d.report, "## Підсумок\n- 13");
  assert.deepEqual(d.plan, [{ task_key: "PV-1", action: "Push", session_id: "s1" }, { task_key: "PV-2", action: "Ask", session_id: null }]);
  assert.equal(d.tasks[1].where_stopped, "At review.");
  assert.deepEqual(d.sessions.get("s2").per_day, [{ date: "2026-12-02", agent_ms: 1500000 }]);
  assert.equal(d.sessions.get("s1").per_day, null);
  const bare = normalize({});
  assert.equal(bare.report, null);
  assert.deepEqual(bare.plan, []);
});

test("scriptArgs: the week, herdr's zone, --refresh only when asked", () => {
  const week = { from: "2026-12-07", to: "2026-12-13" };
  assert.deepEqual(scriptArgs(week, "Europe/Warsaw", false), ["--from", "2026-12-07", "--to", "2026-12-13", "--tz", "Europe/Warsaw"]);
  assert.deepEqual(scriptArgs(week, "Europe/Warsaw", true), ["--from", "2026-12-07", "--to", "2026-12-13", "--tz", "Europe/Warsaw", "--refresh"]);});

test("analysisNote: when the analysis was made, stale, or missing", () => {
  const d = normalize({ ...sample(), analysis_generated_at: "2026-12-07T14:05:00+02:00", analysis_stale: true });
  assert.equal(d.analysis_generated_at, "2026-12-07T14:05:00+02:00");
  assert.equal(d.analysis_stale, true);
  const clock = () => "Mon 14:05";
  assert.equal(analysisNote(d, clock), "analysis from Mon 14:05 · data changed — ↻ to update");
  assert.equal(analysisNote(normalize({ ...sample(), analysis_generated_at: "2026-12-07T14:05:00+02:00" }), clock), "analysis from Mon 14:05");
  assert.equal(analysisNote(normalize(sample()), clock), "no analysis — ↻");
});

test("taskDays: per_day of the task's sessions; none without per_day, never split evenly", () => {
  const d = normalize(sample());
  assert.equal(hasPerDay(d), false);
  assert.deepEqual(taskDays(d.tasks[1], d.sessions, d.days), [0, 0]);
  const p = normalize({ ...sample(), sessions: sample().sessions.map((s) => ({ ...s, per_day: s.id === "s2" ? [{ date: "2026-12-02", agent_ms: 1500000 }, { date: "2026-11-30", agent_ms: 300000 }] : [{ date: s.days[0], agent_ms: s.agent_ms }] })) });
  assert.equal(hasPerDay(p), true);
  assert.deepEqual(taskDays(p.tasks[1], p.sessions, p.days), [3600000 + 300000, 1500000]);
});

test("plainInline: no backticks or bold marks", () => {
  assert.equal(plainInline("Run `pnpm install` and **check** CI"), "Run pnpm install and check CI");
});

test("withResumeLinks: claude --resume lines become Resume links", () => {
  assert.equal(
    withResumeLinks("Сесія: `claude --resume 5732214f-46a2-4dbd-9662-faf471d1e5d7`"),
    "Сесія: [Resume ▶](herdr-resume:5732214f-46a2-4dbd-9662-faf471d1e5d7)",
  );
  assert.equal(withResumeLinks("Сесія: claude --resume abc-1"), "Сесія: [Resume ▶](herdr-resume:abc-1)");
  assert.equal(resumeIdOf("herdr-resume:abc-1"), "abc-1");
  assert.equal(resumeIdOf("https://x"), null);
});

test("ranked: by agent time, other last, with share and a colour slot", () => {
  const r = ranked(normalize(sample()));
  assert.deepEqual(r.map((x) => x.task.key), ["PV-1", "PV-2", "PV-3", "other"]);
  assert.deepEqual(r.map((x) => x.share), [0.6, 0, 0, 0.4]);
  assert.deepEqual(r.map((x) => x.slot), [0, 1, 2, null]);
});

test("headline: sentences from the numbers", () => {
  const d = normalize(sample());
  assert.deepEqual(headline(d, ranked(d)), {
    main: "2:30 of agent time, 1 MR merged.",
    sub: "Busiest Wed, 1:30. 3 sessions.",
    side: "4 tasks, 2 still open.",
  });
  const g = normalize({ ...sample(), totals: { ...sample().totals, gitlab_error: "no glab" } });
  assert.equal(headline(g, ranked(g)).main, "2:30 of agent time.");
  const empty = normalize({});
  assert.deepEqual(headline(empty, ranked(empty)), { main: "No agent time this week.", sub: "", side: "No tasks." });
});

test("resumeSession: the task's resume id, else its latest session", () => {
  const d = normalize(sample(), { from: "2026-11-30", to: "2026-12-06" });
  const [other, pv1, pv2] = d.tasks;
  assert.equal(resumeSession(pv1, d.sessions).id, "s1");
  assert.equal(resumeSession({ ...pv1, resume_session_id: "s3" }, d.sessions).id, "s2");
  assert.equal(resumeSession({ ...pv1, resume_session_id: null }, d.sessions).id, "s2");
  assert.equal(resumeSession(other, d.sessions).id, "s3");
  assert.equal(resumeSession(pv2, d.sessions), null);
});

test("hm", () => {
  assert.equal(hm(0), "0:00");
  assert.equal(hm(14520000), "4:02");
  assert.equal(hm(36000000 + 59 * 60000), "10:59");
});

test("cache per machine and week", () => {
  let store = cachePut(undefined, null, "w1", { a: 1 }, 10);
  store = cachePut(store, "box", "w1", { a: 2 }, 20);
  assert.deepEqual(cacheGet(store, null, "w1"), { data: { a: 1 }, at: 10 });
  assert.deepEqual(cacheGet(store, "box", "w1"), { data: { a: 2 }, at: 20 });
  assert.equal(cacheGet(store, "box", "w2"), null);
  assert.equal(cacheGet("broken", null, "w1"), null);
});

test("needsFetch: the current week by the hours setting, past weeks only when missing", () => {
  const h = 3600000;
  assert.equal(needsFetch(null, 0, 3, true), true);
  assert.equal(needsFetch(null, 0, 3, false), true);
  assert.equal(needsFetch({ at: 0 }, 2 * h, 3, true), false);
  assert.equal(needsFetch({ at: 0 }, 3 * h, 3, true), true);
  assert.equal(needsFetch({ at: 0 }, 99 * h, 0, true), false);
  assert.equal(needsFetch({ at: 0 }, 99 * h, 3, false), false);
});

test("stamp: local YYYYMMDD-HHMMSS", () => {
  assert.equal(stamp(new Date(2026, 11, 7, 9, 5, 3)), "20261207-090503");
});
