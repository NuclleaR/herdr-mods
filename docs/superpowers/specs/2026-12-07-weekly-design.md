# nr-weekly — design

Status: **approved 2026-12-07**.

## Goal

A view that shows what I did in a week: KPIs, agent time per day, tasks by status, and per
task what was done, where it stopped and the next step. The mod only shows data. A script on
the machine collects it; the mod never parses transcripts or calls GitLab itself.

## Decisions (the user's)

- A new mod `nr-weekly`, separate from `nr-board`. It shares code only through `lib/` copies.
- The data comes from a script on the shown space's machine, local or remote, because the
  Claude Code transcripts live there.
- The mod installs a stub script with an **Install** button. The user then has a model teach
  the script to collect the real data in the mod's format.
- **Reinstall** puts the mod's current stub over the script and backs the old one up first.

## Approaches

- **Mod does everything** (the first draft: refresh script, lock, `claude -p`, validator in the
  mod). Rejected: the analysis is slow and machine-specific, and it ties the mod to one
  collector.
- **Script behind a JSON contract** (chosen). The mod runs one command and renders its JSON;
  how the script collects and analyses is its own business.

## Where it shows

In its own tab (the user's call; not Board's stack). The Weekly button in the tab bar (a
Panels switch) and the palette's "Weekly" show the space's Weekly tab, or open one when the
space has none.

## The script contract

The current, complete format for whoever writes the script is `docs/weekly-data.md`; this
section records how it began.

- Path: `~/.local/bin/herdr-weekly` on the machine.
- Call: `herdr-weekly --from YYYY-MM-DD --to YYYY-MM-DD` (inclusive, local time). Exit 0 and
  the JSON below on stdout; anything else is an error, shown with its stderr.
- The script owns its speed, locks, caching and any model runs. The mod waits for it.
- The mod runs it through the login shell, with `~/.local/bin`, mise shims, `~/.cargo/bin`,
  `/usr/local/bin` and `/opt/homebrew/bin` on PATH, plus the folders of `glab` and `claude`
  found by `command -v` or `mise which`: Herdr's own PATH is plain, and the collector calls them.

### JSON

The user's collector already writes more fields than the view draws (`prompts`, `branches`,
`first_at`, MR dates, …). The view ignores what it does not draw; extra fields, in the
script's output or in the cache, never break it. The example lists the fields it reads.

```json
{
  "version": 1,
  "stub": false,
  "generated_at": "2026-12-07T09:00:12+02:00",
  "window": { "from": "2026-11-30", "to": "2026-12-06" },
  "summary": "Optional. 2–4 sentences about the week.",
  "totals": { "sessions": 5, "agent_ms": 14520000, "mrs_opened": 3, "mrs_merged": 2,
              "gitlab_error": null },
  "days": [
    { "date": "2026-11-30", "weekday": "Mon", "sessions": 2, "agent_ms": 3100000 }
  ],
  "tasks": [
    { "key": "PV-1001", "title": "Export of user reports", "status": "merged",
      "session_ids": ["11111111-aaaa-4bbb-8ccc-000000000001"], "mr_refs": ["acme/app!101"],
      "what_was_done": "Optional.", "next_step": "Optional, or null.",
      "resume_session_id": "Optional, one of session_ids." }
  ],
  "sessions": [
    { "id": "11111111-aaaa-4bbb-8ccc-000000000001", "title": "Reports export",
      "cwd": "/home/dev/app", "days": ["2026-11-30"],
      "last_at": "2026-11-30T19:10:00+02:00", "agent_ms": 6300000,
      "stopped": { "text": "Merged. Nothing left." } }
  ],
  "mrs": [
    { "ref": "acme/app!101", "title": "Export of user reports", "state": "merged",
      "url": "https://git.example.com/acme/app/-/merge_requests/101" }
  ]
}
```

- `days`: one entry per day of the asked window (7 for Mon–Sun). The view draws what it gets.
- `pending` (optional, default false): the numbers are final but the analysis fields are still
  being made or are stale. The script returns at once and analyses in the background. While it
  is true the view says "updating…" and runs the script again every 15 s for this week, for up
  to 10 min from the first pending answer, updating the cache each time.
- `analysis_error` (optional): the analysis failed; the header shows it in one line. Exit is still 0.
- Every session id is in exactly one task's `session_ids`; the script guarantees it, the view
  does not dedupe. Task keys and `session_ids` do not change between a pending and a final
  answer, so the selected card stays selected.
- `status` ∈ `merged` | `mr_open` | `no_mr`. A task with key `other` goes last in No MR, dimmed.
- `summary`, `what_was_done`, `next_step`, `resume_session_id`, `stopped` are optional; the
  view is complete without them.
- A task's agent time and active days come from its sessions (`session_ids`), not from the task.
- `stub: true` marks sample data: the view says "Sample data: replace ~/.local/bin/herdr-weekly".

## Install and Reinstall

- No script on the machine: the view shows only **Install**, which writes the stub
  (Python 3, `chmod +x`). The stub prints the sample JSON above for the asked week, with
  `stub: true`.
- A script there: **Reinstall** in the header. Two clicks, like Remove worktree. It copies the
  old script to `~/.local/bin/herdr-weekly.bak-YYYYMMDD-HHMMSS` (every backup kept), then
  writes the stub. The notice gives the restore command: `mv <backup> ~/.local/bin/herdr-weekly`.
  The real script is expected to be a thin wrapper around a collector kept elsewhere, so only
  the wrapper is replaced.
- The empty state names what a real collector needs on the machine: `python3`, the Claude
  Code transcripts in `~/.claude/projects/`, and a signed-in `glab` (without it the MR tiles
  say n/a).
- Install never overwrites a script.
- The empty state and the sample-data warning show the link to `docs/weekly-data.md`
  ("Data format for the script:"), so an agent looking at the tab finds the format.

## The view

A simple infographic that fits the window: no vertical scroll, it follows the window's size.
The model's analysis sits under and beside it. Each task keeps one colour everywhere; `other`
is grey and last. The data format is the contract above, unchanged.

1. Header: ‹ week range ›, state (a spinner and "updating" while running or `pending`,
   the same spinner on ↻ and Install while they run; the error in one
   line, `analysis_error` when set; else "analysis from <day HH:MM>" from
   `analysis_generated_at`, "· data changed — ↻ to update" when `analysis_stale`, "no
   analysis — ↻" without one), Report, ↻, Reinstall. Only ↻ and `r` call the script with
   `--refresh`; opening, week switch, polling and auto-refresh call it without. Every call
   passes `--tz <zone>`, the IANA zone of Herdr's own machine (`$TZ`, else where
   `/etc/localtime` links to; Herdr's QuickJS has no `Intl`), and the week range is computed
   in that zone, so a remote script in another zone reads the same week. No zone found: the
   error line says so and the script is not run.
2. Two headline sentences side by side: "6:00 of agent time, 6 MRs merged." / "Busiest Thu,
   2:30. 13 sessions." and "8 tasks, 4 still open.". A warning line for sample data or
   `gitlab_error`.
3. Week by task: one bar split into the tasks' shares, labelled where wide enough.
4. Bottom row, three columns 30 / 30 / 40 % (since 2026-12-15, the user's call), each
   scrolling on its own:
   - `summary`;
   - "План на понеділок" from `plan[]` as a checklist: a checkbox, the action, the task key
     that selects the task, Resume ▶ when `session_id` is set. A checked item looks the same
     otherwise (no strike-through, it stays in place); the header counts done / all. Marks
     live on the shown space's machine in `~/.cache/herdr-weekly/<from>_<to>.done.json`, a
     JSON array of the checked actions' texts. Only the view writes it (whole file, through a
     temp file and `mv`, one write at a time); the analysis never does, so a re-run keeps
     the marks of items whose text did not change, and the script may read it;
   - every task (dot, key, title, time, share, mini bar, MR state, `next_step`
     as one line), scrolling when they do not fit; never hidden behind "+N more". Under it
     the per-day columns: stacked by task from `sessions[].per_day` (`[{date, agent_ms}]`,
     summed per task via `session_ids`), or, without `per_day`, plain bars from
     `days[].agent_ms`. A session's time is never split evenly.
   A selected task's detail pane takes the summary column and scrolls: ЗРОБЛЕНО
   (`what_was_done`), ДЕ ЗУПИНИВСЯ (`where_stopped`), ДАЛІ (`next_step`), Resume, the
   sessions with `last_at` and `stopped.text`, the MRs with state and ↗.
5. Report: when `report` (Markdown) is present, a "Report" toggle in the header replaces the
   bottom row with the rendered report, scrolling. URLs open by the link rules; every
   `claude --resume <id>` becomes a Resume ▶ link with the same folder check.

`summary`, `next_step`, `what_was_done`, `where_stopped` and plan actions may hold inline
`code` and **bold**; they render as Markdown (a task row's one-line `next_step` drops the
marks). All of `report`, `plan`, `where_stopped` and `per_day` are optional.

## Actions

- ‹ › previous / next week: cached data first, the script only when the week has none.
- A card click selects it. Resume selects the open space (same machine) whose folder is the
  session's `cwd` or that has a pane there; with none it shows the error "No open space in <cwd>"
  (the user's call, 2026-12-14: no split, no new space). The session is `resume_session_id`,
  else the one with the latest `last_at`.
  The view first checks that `cwd` exists on the machine; when it does not, Resume is hidden
  and the hint says "worktree removed: <cwd>" (no fallback folder).
- Long `stopped.text` and `next_step` are cut to the pane's width.
- ↗ on an MR opens its URL (the link rules, as everywhere).
- ↻ runs the script for the shown week again.
- Keys (←/→, Enter, o, r) only if Herdr lets a mod take them; buttons do it all.

## Cache

`shared("nr.weekly")`, per machine and week: the JSON and when it came. The current week is
fetched again when its data is older than the Mod settings value "Refresh this week every" (current week only; numbers, not the analysis; hours,
default 3, 0 = only ↻); past weeks only on ↻.

## Builder's calls

- The Weekly button is a Panels switch like the others; a new switch starts off, so it is
  switched on once in Panels. No hotkey (none was asked).
- Keys work once the view has focus (a click in it): ← → week, Enter Resume, o the first MR,
  r ↻, Esc closes the detail.
- The cache keeps the script's whole JSON, extra fields included, and reads it through the
  same normalising step as a fresh answer.

## Left to the builder

The stub's sample values, the exact spacing and widths (the board's style), and how the
detail pane sits beside the columns.
