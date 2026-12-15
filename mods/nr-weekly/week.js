export const WEEKLY = "nr.weekly";
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const STATUSES = ["merged", "mr_open", "no_mr"];
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
};
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);

export function weekOf(date) {
  const monday = addDays(date, -((date.getDay() + 6) % 7));
  return { from: ymd(monday), to: ymd(addDays(monday, 6)) };
}

export function shiftWeek(week, n) {
  const monday = addDays(parse(week.from), 7 * n);
  return { from: ymd(monday), to: ymd(addDays(monday, 6)) };
}

export const scriptArgs = (week, zone, refresh) =>
  ["--from", week.from, "--to", week.to, "--tz", zone, ...(refresh ? ["--refresh"] : [])];

export const weekKey =(week) => `${week.from}_${week.to}`;

export const isCurrent = (week, now) => weekOf(now).from === week.from;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const num = (v) => (Number.isFinite(v) ? v : 0);
const str = (v) => (typeof v === "string" && v.trim() ? v : null);
const strs = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);

function list(raw, key) {
  const v = raw[key];
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new Error(`"${key}" is not a list`);
  return v.map(obj).filter(Boolean);
}

export function normalize(raw) {
  if (!obj(raw)) throw new Error("The script's output is not a JSON object");
  const tasks = list(raw, "tasks"), sessions = list(raw, "sessions"), mrs = list(raw, "mrs"), days = list(raw, "days");
  const totals = obj(raw.totals) ?? {};
  const plan = Array.isArray(raw.plan) ? raw.plan.map(obj).filter((p) => p && str(p.action)) : [];
  const perDay = (v) => (Array.isArray(v)
    ? v.map(obj).filter((x) => x && DATE.test(x.date ?? "") && Number.isFinite(x.agent_ms)).map((x) => ({ date: x.date, agent_ms: x.agent_ms }))
    : null);
  return {
    report: str(raw.report),
    plan: plan.map((p) => ({ task_key: str(p.task_key), action: p.action, session_id: str(p.session_id) })),
    stub: raw.stub === true,
    pending: raw.pending === true,
    analysis_error: str(raw.analysis_error),
    analysis_generated_at: str(raw.analysis_generated_at),
    analysis_stale: raw.analysis_stale === true,
    summary: str(raw.summary),
    totals: {
      sessions: num(totals.sessions), agent_ms: num(totals.agent_ms),
      mrs_opened: num(totals.mrs_opened), mrs_merged: num(totals.mrs_merged),
      gitlab_error: str(totals.gitlab_error),
    },
    days: days.filter((d) => DATE.test(d.date ?? "")).map((d) => ({
      date: d.date,
      weekday: str(d.weekday) ?? WEEKDAYS[(parse(d.date).getDay() + 6) % 7],
      sessions: num(d.sessions),
      agent_ms: num(d.agent_ms),
    })),
    tasks: tasks.filter((t) => str(t.key)).map((t) => ({
      key: t.key,
      title: str(t.title) ?? t.key,
      status: STATUSES.includes(t.status) ? t.status : "no_mr",
      session_ids: strs(t.session_ids),
      mr_refs: strs(t.mr_refs),
      what_was_done: str(t.what_was_done),
      where_stopped: str(t.where_stopped),
      next_step: str(t.next_step),
      resume_session_id: str(t.resume_session_id),
    })),
    sessions: new Map(sessions.filter((s) => str(s.id)).map((s) => [s.id, {
      id: s.id,
      title: str(s.title) ?? "",
      cwd: str(s.cwd),
      days: strs(s.days),
      last_at: str(s.last_at),
      agent_ms: num(s.agent_ms),
      per_day: perDay(s.per_day),
      stopped: str(obj(s.stopped)?.text),
    }])),
    mrs: new Map(mrs.filter((m) => str(m.ref)).map((m) => [m.ref, {
      ref: m.ref, title: str(m.title) ?? m.ref, state: str(m.state) ?? "", url: str(m.url),
    }])),
  };
}

const own = (task, sessions) => task.session_ids.map((id) => sessions.get(id)).filter(Boolean);

export function taskStats(task, sessions, days) {
  const mine = own(task, sessions);
  const dates = new Set(mine.flatMap((s) => s.days));
  return { agent_ms: mine.reduce((sum, s) => sum + s.agent_ms, 0), active: days.map((d) => dates.has(d.date)) };
}

export function taskDays(task, sessions, days) {
  const at = new Map(days.map((d, i) => [d.date, i]));
  const out = days.map(() => 0);
  for (const s of own(task, sessions)) {
    for (const { date, agent_ms } of s.per_day ?? []) if (at.has(date)) out[at.get(date)] += agent_ms;
  }
  return out;
}

export function analysisNote(data, clock) {
  if (!data.analysis_generated_at) return "no analysis — ↻";
  const from = `analysis from ${clock(data.analysis_generated_at)}`;
  return data.analysis_stale ? `${from} · data changed — ↻ to update` : from;
}

export const hasPerDay = (data) => [...data.sessions.values()].some((s) => s.per_day);

export const plainInline = (text) => text.replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`]*)`/g, "$1");

const RESUME = "herdr-resume:";

export const withResumeLinks = (md) =>
  md.replace(/`?claude --resume ([\w-]+)`?/g, (_m, id) => `[Resume ▶](${RESUME}${id})`);

export const resumeIdOf = (url) => (url.startsWith(RESUME) ? url.slice(RESUME.length) : null);

export function ranked(data) {
  const rows = data.tasks.map((task) => ({ task, ms: taskStats(task, data.sessions, data.days).agent_ms, perDay: taskDays(task, data.sessions, data.days) }));
  const total = rows.reduce((sum, r) => sum + r.ms, 0);
  const other = (r) => r.task.key === "other";
  let slot = 0;
  return rows
    .map((r, i) => ({ ...r, i }))
    .sort((a, b) => other(a) - other(b) || b.ms - a.ms || a.i - b.i)
    .map(({ i, ...r }) => ({ ...r, share: total ? r.ms / total : 0, slot: other(r) ? null : slot++ }));
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function headline(data, rows) {
  const { totals, days } = data;
  const busiest = days.reduce((best, d) => (d.agent_ms > (best?.agent_ms ?? 0) ? d : best), null);
  const open = rows.filter((r) => r.task.key !== "other" && r.task.status !== "merged").length;
  return {
    main: !totals.agent_ms ? "No agent time this week."
      : totals.gitlab_error ? `${hm(totals.agent_ms)} of agent time.`
      : `${hm(totals.agent_ms)} of agent time, ${plural(totals.mrs_merged, "MR")} merged.`,
    sub: [busiest ? `Busiest ${busiest.weekday}, ${hm(busiest.agent_ms)}.` : "", totals.sessions ? `${plural(totals.sessions, "session")}.` : ""].filter(Boolean).join(" "),
    side: rows.length ? `${plural(rows.length, "task")}, ${open} still open.` : "No tasks.",
  };
}

export function resumeSession(task, sessions) {
  const mine = own(task, sessions);
  const chosen = mine.find((s) => s.id === task.resume_session_id);
  if (chosen) return chosen;
  return mine.reduce((best, s) => (!best || Date.parse(s.last_at ?? "") > Date.parse(best.last_at ?? "") ? s : best), null);
}

export function hm(ms) {
  const minutes = Math.floor(ms / 60000);
  return `${Math.floor(minutes / 60)}:${pad(minutes % 60)}`;
}

const machineKey = (machine) => machine ?? "";

export function cacheGet(store, machine, key) {
  const entry = obj(obj(store)?.[machineKey(machine)])?.[key];
  return obj(entry) && "data" in entry ? { data: entry.data, at: entry.at } : null;
}

export const doneFile = (w) => `${w.from}_${w.to}.done.json`;

export function parseDone(text) {
  let list = [];
  try {
    list = JSON.parse(text || "[]");
  } catch {
    list = [];
  }
  return new Set(Array.isArray(list) ? list.filter((x) => typeof x === "string") : []);
}

export function cachePut(store, machine, key, data, at) {
  const all = obj(store) ? { ...store } : {};
  all[machineKey(machine)] = { ...(obj(all[machineKey(machine)]) ?? {}), [key]: { data, at } };
  return all;
}

export function needsFetch(entry, now, hours, current) {
  if (!entry) return true;
  if (!current || hours <= 0) return false;
  return now - entry.at >= hours * 3600000;
}

const POLL_MS = 15000;
const POLL_FOR_MS = 600000;

export const pollPending = ({ pending, since, last, now }) =>
  pending && now - last >= POLL_MS && now - since < POLL_FOR_MS;

export const stamp =(d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
