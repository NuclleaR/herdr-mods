# nr-weekly: how to give the mod its data

For an agent writing or changing the collector script behind the Weekly tab. The mod only
draws; your script collects, analyses and prints one JSON document.

## The command

- Path: `~/.local/bin/herdr-weekly` on the machine of the shown space (local or remote over SSH).
- Call: `herdr-weekly --from YYYY-MM-DD --to YYYY-MM-DD --tz <zone> [--refresh]` —
  inclusive, Monday to Sunday. Without dates, use the previous Monday–Sunday.
- `--tz` is the IANA zone of the machine Herdr runs on (e.g. `Europe/Warsaw`); the script
  may run on a remote machine in another zone. Read the dates, days and times in that zone.
  The mod computes the week it asks for in the same zone. An unknown zone: exit 2 with
  "unknown time zone" on stderr; the mod shows it like any error.
- `--refresh` comes only from the mod's ↻ (and the `r` key): make the analysis again.
  Every other call goes without it: opening the tab, ‹ › week switch, the `pending` polling
  and the "Refresh this week every" auto-refresh (current week only). The script may still start an analysis on its own;
  any call may then answer `pending: true`. Accept `--refresh` even if you ignore it.
- Exit 0 and the JSON on stdout. Any other exit is an error: the mod shows the last line of
  stderr. Print nothing else on stdout.
- The mod runs it through the login shell with `~/.local/bin`, mise shims, `~/.cargo/bin`,
  `/usr/local/bin`, `/opt/homebrew/bin` and the folders of `glab` and `claude` on PATH.
- Answer fast (a few seconds). Do slow work (a model run) in the background, detached in its
  own session (`setsid`), and answer with `"pending": true` meanwhile (see below).
- Keep `~/.local/bin/herdr-weekly` a thin wrapper around a collector kept elsewhere: the
  mod's **Reinstall** replaces only this file (and backs it up as `herdr-weekly.bak-<time>`).

## The JSON

Every field except `days`, `tasks`, `sessions` is optional; a missing list is an empty one.
Fields the mod does not know are ignored, so extra data is fine. A field of the wrong type
is treated as missing; `tasks`, `sessions`, `mrs`, `days` that are not lists are an error.

```json
{
  "version": 1,
  "stub": false,
  "pending": false,
  "analysis_error": null,
  "analysis_generated_at": "2026-12-07T14:05:00+02:00",
  "analysis_stale": false,
  "window": { "from": "2026-11-30", "to": "2026-12-06" },
  "summary": "2–4 sentences about the week. Inline `code` and **bold** allowed.",
  "report": "## Підсумок\n- …\n## По задачах\n### PV-1001 …",
  "totals": { "sessions": 13, "agent_ms": 21600000, "mrs_opened": 7, "mrs_merged": 6,
              "gitlab_error": null },
  "days": [
    { "date": "2026-11-30", "weekday": "Mon", "sessions": 3, "agent_ms": 4260000 }
  ],
  "tasks": [
    { "key": "PV-1001", "title": "Export of user reports", "status": "merged",
      "session_ids": ["11111111-aaaa-4bbb-8ccc-000000000001"],
      "mr_refs": ["acme/app!101"],
      "what_was_done": "Several sentences, up to ~1500 chars.",
      "where_stopped": "Where the work stopped.",
      "next_step": "One line, or null when nothing is left.",
      "resume_session_id": "11111111-aaaa-4bbb-8ccc-000000000001" }
  ],
  "plan": [
    { "task_key": "PV-1001", "action": "Push the commit and add a reviewer.",
      "session_id": "11111111-aaaa-4bbb-8ccc-000000000001" }
  ],
  "sessions": [
    { "id": "11111111-aaaa-4bbb-8ccc-000000000001", "title": "Reports export",
      "cwd": "/home/dev/app", "days": ["2026-11-30", "2026-12-02"],
      "last_at": "2026-12-02T19:10:00+02:00", "agent_ms": 6300000,
      "per_day": [ { "date": "2026-11-30", "agent_ms": 4000000 },
                   { "date": "2026-12-02", "agent_ms": 2300000 } ],
      "stopped": { "text": "Merged. Nothing left." } }
  ],
  "mrs": [
    { "ref": "acme/app!101", "title": "Export of user reports", "state": "merged",
      "url": "https://git.example.com/acme/app/-/merge_requests/101" }
  ]
}
```

### Numbers (always from raw data, never from a model)

- `totals`: the week's sessions, agent time in ms, MRs opened and merged in the window. Set
  `gitlab_error` to a short text when GitLab could not be read; the MR numbers then show n/a.
- `days`: one entry per day of the window, zeros included. `weekday` may be left out.
- `sessions[].agent_ms`: the session's agent time in the window.
- `sessions[].per_day`: the session's agent time per date. The per-day chart is stacked by
  task from it; the stack of a day must add up to `days[].agent_ms` of that day. Without
  `per_day` on any session the chart shows plain bars from `days[]`. Never split a
  session's time evenly over its days.
- A task's time comes from its sessions (`session_ids`), not from the task.

### Tasks and sessions

- Every session id is in exactly one task's `session_ids`.
- `status` is one of `merged`, `mr_open`, `no_mr` (anything else counts as `no_mr`).
- Key `other` is the bucket for work without a ticket or branch; it is drawn last and dimmed.
- `resume_session_id` is one of the task's own sessions; without it Resume takes the session
  with the latest `last_at`. Resume shows the open Herdr space in the session's `cwd`
  (shown only when that folder still exists).
- The view keeps the plan items the user checked in `~/.cache/herdr-weekly/<from>_<to>.done.json`
  (a JSON array of `plan[].action` texts). The script must not write that file; it may read it,
  for example to leave done items out of the next week's plan.
- Task keys and `session_ids` stay the same between a `pending` answer and the final one.

### Analysis (model-written, optional)

- `summary`, `what_was_done`, `where_stopped`, `next_step`, `plan[].action`: plain text with
  inline `code` and **bold** only.
- `plan`: the next steps, most important first. `task_key` selects the task when clicked;
  `session_id` (or null) gives a Resume button.
- `report`: the full weekly report in Markdown (headings, bullets, numbered lists, bold,
  inline code, bare URLs), up to ~30k chars. The header's **Report** button shows it. A
  `claude --resume <id>` in it becomes a Resume link.
- Use no numbers in these texts that the raw data does not hold.

### Pending and errors

- `pending: true`: the numbers are final, the analysis is being made. Return at once with
  the previous analysis if you have one. The mod calls again every 15 s for up to 10 min and
  shows a spinner with "updating".
- `analysis_error`: the analysis failed; the header shows it in one line. Exit stays 0.
- `analysis_generated_at` (ISO time or null): when the analysis was made. The header shows
  "analysis from <day HH:MM>", or "no analysis — ↻" when it is null.
- `analysis_stale` (bool): the data changed after the analysis; the header adds
  "data changed — ↻ to update".
- `stub: true` marks sample data; a real collector leaves it out.

## Check your output

```sh
herdr-weekly --from 2026-11-30 --to 2026-12-06 --tz Europe/Warsaw | jq '{stub, pending, analysis_error,
  tasks: [.tasks[] | {key, status, session_ids}], plan: (.plan | length)}'
```

Then press ↻ in the Weekly tab. The mod caches each week per machine; ↻ replaces the cache.
