# Context panel — design

Status: approved 2026-12-07, implemented; changes made during the build are in the plan's Deviations (`docs/superpowers/plans/2026-12-07-context.md`).

## Intent

The user wants to see from Herdr how full the context of the Claude Code session
in the focused terminal is, and which skills, plugins and MCP servers that
session carries — the same two views the Claude desktop app has (its Context
popover and its Extensions popover, screenshots shown on 2026-12-04 and
2026-12-07). Plugins and skills can be switched on and off from the panel, so
cutting what fills the context is one click away from seeing it.

## Goals

- A side panel following the focused terminal, like Timeline, in two blocks one
  under the other (user): **Context** on top, **Extensions** below.
- **Context** block, as the desktop app draws it:
  - `32% used` and `318.5K / 1M` on one line, a bar split into category colours
    under it;
  - one row per category: colour square, name, tokens, share of the window —
    Messages, System tools, Memory files, Skills, System prompt, MCP tools,
    MCP server instructions, Custom agents; then Autocompact buffer and Free
    space; then deferred MCP tools and deferred System tools with `—` as share;
  - collapsible lists under it with counts: MCP tools, Memory files, Custom
    agents, deferred MCP tools — each opens to the names (and tokens where known).
- **Extensions** block with three sub-tabs and counts: `Skills 12`, `Plugins 4`,
  `MCP 8`. No search field (user).
  - **Plugins**: one row per installed plugin — name, marketplace, version, an
    update button (↑) when a newer version exists, a switch. The switch runs
    `claude plugin enable|disable <id> --scope user`; ↑ runs
    `claude plugin update <id> --scope user` — one state per machine, as in
    the desktop app (user).
    Under an enabled plugin: `Adds N skills, M commands`.
  - **Skills**: one row per skill — name, source (plugin id, user, project), a
    switch for user and project skills. The switch writes
    `skillOverrides: { "<name>": "off" }` (or removes the key) in
    `.claude/settings.local.json` of the focused terminal's project — the same
    file and key Claude Code's `/skills` menu writes (user).
  - **MCP**: one row per server — name, source, disabled or not. Read-only
    (user): switching is done in `/mcp`.
- **↻ Reload** button (user): appears once any switch or update was made since
  the last reload; a click sends `/reload-plugins` and/or `/reload-skills`
  (whichever the changes need) to the focused terminal with `hc send`, then
  hides. Several changes, one reload. Before the command the panel clears
  the prompt line (Ctrl+U) so half-typed text is not mixed in (user). Both
  commands exist in Claude Code ("Activate pending plugin changes in the
  current session", "Pick up skills added or changed on disk during this
  session", screenshot 2026-12-07).

## Non-goals

- Search in Extensions (user).
- Switches for MCP servers (user): `~/.claude.json` `disabledMcpServers` is an
  undocumented internal file Claude Code rewrites all the time.
- The Codex tab, Browse, adding marketplaces, installing or uninstalling plugins.
- Running `/context` inside the session (approach C below).

## Anti-goals

- A number shown as exact that is a guess: every estimated category carries `≈`.
- Writing anything to the session or the user's settings without a click.
- A refresh that rereads a whole 10–50 MB transcript, or that makes Herdr's
  render run long.
- A dependency on another mod: each mod stands alone (user, Timeline design).

## Constraints

- The transcript and `~/.claude` live on the agent's machine (`on`), read with
  `exec` there; `readTextFile` stops at 1 MiB.
- No host calls per row in render (the Worktrees crash, v0.8.1).
- Linux and macOS: `sh`, BSD-safe tools, `jq`, `hc` and `claude` on the agent's
  machine.
- `hc send` types text and presses Enter. If the agent is busy, Claude Code
  queues the command.
- The per-category breakdown exists only inside Claude Code's `/context`; it is
  not written to the transcript or to disk.

## Approaches

Context breakdown:

- **A. Exact total + estimated categories — picked by the user.** The total is
  the last main-chain assistant record's `usage` (`input_tokens +
  cache_read_input_tokens + cache_creation_input_tokens`). Memory files are
  estimated from the size of the CLAUDE.md, rules and MEMORY.md files the
  session loads; Skills, MCP tools and agents from `claude plugin details`
  ("projected token cost") and the skill descriptions on disk; System prompt,
  System tools, deferred System tools and Autocompact buffer are fixed numbers
  taken from one `/context` run (desktop screenshot 2026-12-07: 8.9K, 26.8K,
  25.9K, 33K of 1M) and kept in one place in the code, since they change with
  Claude Code versions (user); Messages is the total minus the other
  categories. Estimates carry `≈`.
- B. Exact total only: one-colour bar and Free space, no breakdown. Exact but
  not what the desktop app shows.
- C. Send `/context` into the session and read the output: dropped — it adds
  to the conversation, waits while the agent works, and Claude Code's alternate
  screen leaves Herdr no history to read.

Plugin and skill switches: CLI (`claude plugin …`) for plugins, `skillOverrides`
for skills — the only documented ways (code.claude.com/docs/en/skills.md,
settings-reference.md). Plugin skills: the docs say `skillOverrides` does not
apply to them, yet `/skills` wrote `"anthropic-skills:built-in-browser": "off"`;
the build checks which is true and shows a switch on plugin skills only if it
works.

## Finding the session

As Timeline: `hc get <terminal>` gives the foreground pid,
`~/.claude/sessions/<pid>.json` (or `$CLAUDE_CONFIG_DIR`) the session id, the
transcript is `projects/*/<session id>.jsonl`. Only the transcript's new tail is
read. The project directory for `.claude/settings.local.json` and project skills
is the session's `cwd` from the transcript. No session: "No Claude Code session
in this terminal" in the Context block; Extensions still shows user-level data.

## Calls made by Claude (correct any)

- **A new mod `nr-context`**, its own tab-bar button with an emoji icon and its
  own panel.
- **Refresh**: Context every 3 s while the panel is open and at once on
  opening, as Timeline; Extensions on opening and after each switch, update or
  reload (`claude plugin list --json` is slow-ish). Intervals in Mod settings.
- **Plugin rows**: from `claude plugin list --json`; builtin plugins
  (`@builtin`) are listed too, with `builtin` in place of the marketplace, as in
  the screenshot (`code-simplifier builtin`).
- **Update check**: once on opening, not on every refresh. The source of the
  newest version is found in the build: `claude plugin list --available --json`
  lists only plugins not installed and carries no version (2026-12-07).
- **Reload target**: the terminal focused at the click, not the one where the
  switch was made. Pending changes are one flag for the panel, cleared by a
  reload. A plugin change at user scope reaches other sessions only when each
  is reloaded; the panel does not track that.
- **Clearing the prompt**: `hc keys <t> ctrl+u`, then `hc send <t> <command>`
  (`hc send` waits while the person is still typing a draft — `draft_wait`).
- **Colours**: Messages blue, System tools orange, Memory files green, Skills
  amber, the rest grey, buffer and free space darker grey — as the screenshot.

## Left to the builder

- Which files count as "Memory files" and how to estimate tokens from bytes.
- Where the window size (200K or 1M) comes from.
- How skill counts per plugin are read (`claude plugin details`).
