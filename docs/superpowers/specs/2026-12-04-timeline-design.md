# Timeline panel — design

Status: approved 2026-12-04, implemented; changed during the build (below).

## Intent

A Claude Code session in a terminal grows long, and finding an earlier answer
means turning the mouse wheel for a long time. The Timeline panel lists the
prompts of the agent in the focused terminal; a click on one opens its card
with the whole prompt and the agent's reply, so the old answer is read in the
panel.

## Goals

- A side panel, **Timeline**, following the focused terminal, like Tasks.
- One row per prompt the person typed in the session, newest first:
  `#<n> <HH:MM>` and the prompt text (at most 2 lines / 140 characters, then `…`).
- The newest prompt is marked `working` (●, `working` colour, `raised`
  background) while the terminal's status is `working` or `blocked`; every
  other prompt shows `done`. The header shows the count: `6 prompts`.
- A click on a row's head opens or closes its card: the whole prompt when the row
  cut it, then the agent's reply, both Markdown, selectable. Esc closes it.

## Non-goals

- Duration, output tokens, files touched, context %: dropped by the user.
- Sub-agent prompts and replies, tool calls and results, system and meta messages.
- Scrolling the terminal to the prompt (see Changed during the build).

## Anti-goals

- A refresh that reads a whole 10–50 MB transcript every few seconds, or that
  makes Herdr's render run long ("interrupted").
- A dependency on another mod: each mod stands alone (user).

## Constraints

- The transcript lives on the agent's machine (`on`), read with `exec` there.
  `readTextFile` stops at 1 MiB, too small.
- No host calls per row in render (the Worktrees crash, v0.8.1).
- Linux and macOS: `sh`, BSD-safe tools, `jq` and `hc` on the agent's machine.

## Approaches

Data source: the screen only (text, no time; gone with the history) or the
transcript — **the transcript, picked by the user.**

Reading it:

1. `jq` over the whole file on every refresh: seconds per refresh on a large file.
2. **Only the new tail** — **picked**: keep the byte count read so far, read
   `tail -c +<n+1>` up to the last complete line through `jq`; from 0 on the
   first load, a new transcript, or a shorter file. A 48 MB transcript reads
   in 0.45 s the first time.
3. A hook keeps a summary file: new events in `settings.json` and a Set up on
   every machine; old sessions have no history.

## Finding the transcript

No hook: `hc get <terminal>` names the terminal's foreground pid; Claude Code
keeps `~/.claude/sessions/<pid>.json` (or under `$CLAUDE_CONFIG_DIR`) with
the session id; the transcript is `projects/*/<session id>.jsonl`. A new
session, `--resume` and `/clear` all follow, since the file is asked again on
every refresh. No such process: "No Claude Code session in this terminal".

## Calls made by Claude (correct any)

- **A new mod `nr-timeline`**, its own tab-bar button (SVG) and panel.
- **What counts as a prompt**: a `type: "user"` record, not `isSidechain`, whose
  content is text the person typed: not a `tool_result`, not `isMeta`, not
  `<local-command-…>` / `<command-message>` output, not `<system-reminder>`,
  not an interrupt note, not the compaction summary. A slash command shows as
  `/name args`.
- **The reply**: every text part the agent wrote after the prompt and before
  the next one, a blank line apart, as the chat shows them.
- **Number**: position among the prompts, from 1, oldest first.
- **One transcript at a time**: a new one (/clear, another session) starts the
  list again and closes the open card.
- **Refresh**: every 3 s, as Tasks. Since 2026-12-04 only while the panel is
  open, and at once on opening; both intervals in Mod settings
  (`2026-12-04-mod-settings-design.md`).

## Changed during the build

- The first design took the transcript from the `nr.transcript` label of the
  Tasks hook. The user rejected the dependency on another mod; FIND above
  replaced it.
- The first design scrolled the terminal to the prompt (`terminalRows`,
  `terminal.scroll`). Claude Code runs on the alternate screen: `panes().scroll`
  is null and the history holds only the screen's rows, so Herdr has nothing to
  scroll. Pressing Claude Code's own scroll keys from the panel was rejected by
  the user. The card replaced the scroll, after `herunan/herdr-over9k`'s
  Timeline, which also opens a card instead of scrolling.
