# herdr-mods

Mods for the [Herdr](https://herdr.dev) desktop app, installed one by one with
the `hm` CLI.

```bash
curl -fsSL https://github.com/NuclleaR/herdr-mods/releases/latest/download/install.sh | bash
hm add quick-open preview
```

Or both at once: `… | bash -s -- quick-open preview`. Linux and macOS only. Needs
`curl`, `jq`, `tar` and `herdr-app`; `hm` goes to `~/.local/bin`.

Files open in your text editor: `$VISUAL` or `$EDITOR` (from your login shell
if Herdr was not started from one), in a split or tab. With neither set, the
system's default app for text files opens them (`open -t` on macOS, `xdg-open`
on Linux); a file in a remote space opens in the first of `micro`, `nano`,
`vim`, `vi` on that machine.

Ctrl+click on a file path in a terminal (`preview`) does not edit: it opens the
file read-only in a new tab, in Herdr's own code view (syntax colours, line
numbers, selection, Ctrl+C). `file:12` puts the cursor on line 12. Markdown
opens as a document; **Code** shows its source, **Doc** goes back. In the
header:

- **Find** (Ctrl+F): matches as you type, Enter and Shift+Enter go to the next
  and previous one; lower case finds any case. In a document the matches are
  lit, and Enter goes to the match in the source.
- **Copy**: the selection as `path:12-20` and a fenced block (the path alone
  when nothing is selected), for a team chat.
- **→ Agent**: the same, pasted into the terminal the path was clicked in,
  without Enter, so you can add your question. It goes through the clipboard,
  which keeps it.
- **Edit**: your text editor, in a new tab.

A file on another machine is read there; nothing needs installing. A full
stop, comma, bracket or quote right after the path (the end of a sentence) is
dropped when the path without it is a file. A local file that is not text goes
to Herdr's usual opener.

## Mods

| mod | what it does | needs |
|---|---|---|
| `preview` | Ctrl+click a file path in a terminal: it opens read-only in a new tab, Markdown as a document; find, copy, send the selection to the agent; ⇥ Split right moves it beside the clicked terminal, at the selected line, and closes the tab (Herdr gives link handlers Ctrl+click only, so there is no Ctrl+Shift+click). VS Code opens the file at the cursor's line in its folder (`code --remote ssh-remote+<machine>` for a remote one). Pictures (PNG, JPEG, GIF, WebP, BMP, SVG; a picture is copied into Herdr's folder to be drawn, and the copy is deleted 30 s later) are shown as pictures: **Fit** in the tab or full **Width** with scrolling; an SVG has its Code too. Focusing the tab reads the file from disk again, keeping the cursor | |
| `tasks` | Side panel with the task list of the agent in the focused terminal (`doc/<task>/TODO*.md` or SpecKit's `specs/<feature>/tasks.md`), grouped by heading with progress; see below | `jq` and `hc` where the agents run, for Set up |
| `timeline` | Side panel with your prompts in the Claude Code session of the focused terminal, newest first (number, time, `working`/`done`); a click opens the prompt's card with the whole prompt and the agent's reply as selectable Markdown, Esc closes it. Finds the session by itself, no hook; reads only what the transcript gained | `jq` and `hc` where the agent runs |
| `context` | Side panel for the Claude Code session in the focused terminal. **Context**: `32% used`, `318.5K / 1M`, a bar and one row per category (Messages, System tools, Memory files, Skills, …), with the memory files, agents and MCP servers listed. **Limits**: the claude.ai 5-hour and weekly limits with the time to reset, when [claude-hud](https://github.com/NuclleaR/claude-hud) is the status line (it saves them in `~/.cache/claude-hud/limits.json`). **Extensions**: Skills, Plugins and MCP tabs; each plugin and skill shows its estimated always-on cost (`≈`), highest first; plugins are the ones this session loads (user, plus the project's and local installs for its folder); a plugin's switch enables or disables it in its own scope (`claude plugin … --scope user|project|local`), ↑ updates it when its marketplace has another version, your own or the project's skill has a switch that turns it off in this project (`skillOverrides` in `.claude/settings.local.json`, as `/skills` does); a plugin's skills go only with the plugin; MCP servers are only listed. After a change ↻ Reload clears the session's prompt line and sends `/reload-plugins` and/or `/reload-skills`; see below | `jq`, `hc` and `claude` where the agent runs |
| `quick-open` | Alt+F: VS Code-style Go to file popup with a preview; Enter shows the file read-only in `preview`'s viewer (your text editor when `preview` is not installed), the Edit button over the preview opens your text editor, Ctrl+Enter VS Code | `rg` |
| `search` | Ctrl+Shift+F (in place of Herdr's find in the terminal, given back on `hm rm`): find a text in every file of the focused repo (else the pane's folder; from a `preview` tab, the folder it was opened in) in a Search tab, one per space; matches by file on the left, the file at the match on the right. `Aa` case, `.*` regex, `ab` whole word, **Branches** searches every local and `origin/*` branch (only what the last `git fetch` brought) and lists the branches holding each line. Skips what `.gitignore` lists, hidden folders and nested folders with their own `.git` (worktrees, other repos). ↑↓ move, Alt+←/→ fold a file, Enter or a double click opens the file in `preview`'s viewer at the line. Pressing the key from another repo or machine moves the tab there, keeping the query | `rg`, `git` |
| `branches` | Alt+S or "Switch branch" in the command palette: fuzzy-find a local or origin branch; Enter goes to the space of its worktree, or makes a new worktree and space | `git` |
| `files-edit` | Files panel: a click on a file opens it in `preview`'s viewer tab (the panel's own preview when `preview` is not installed); an Edit button in that preview opens the file in your text editor | |
| `changes` | Herdr's Changes panel plus, on hover, stage `+`, unstage `−` and discard `↺` (confirmed in the row); `?` marks untracked files; Commit takes what is staged and every tracked change, never untracked files; an Edit button over the diff opens the file in your text editor in a new tab | `git` |
| `vscode` | Tab-bar button: open the focused folder in VS Code (Remote-SSH for remote spaces) | `code` |
| `links` | Ctrl+click a link in a terminal: it opens in the browser `nr-links.json` names for its host; a Links tab-bar button and "Edit link rules" in the command palette open that file | |
| `prs` | Side panel for GitLab MRs / GitHub PRs. **Branch** (first, the default): the MR/PR of the focused terminal's branch with Overview (reviewers, description), Comments (author filter, unresolved toggle; Send to agent pastes a comment into the terminal without Enter, through the clipboard) and Checks grouped by stage (when a GitHub workflow ran more than once on the commit, each job shows `run #n`, oldest run first); labels under the title, ✕ removes one, + Label adds one of the repo's labels (filtered as you type); on GitLab ▶ Run pipeline starts a new pipeline for the MR, and Checks has one icon button per job, as GitLab does: ▶ starts a manual or scheduled job, ■ stops a waiting or running one, ↻ retries a finished one, at one click (GitHub Actions: only ↻, it cannot start or stop a single job) and ■ Stop pipeline while the MR's pipeline is running or waiting (click twice within 3 s: it cancels the pipeline); Merge (two clicks) when GitLab or GitHub says it can be merged and you may merge it; on GitHub ▾ picks the method (merge commit, squash, rebase), kept per repo, and the branch is deleted on the remote after the merge. **Mine**: your open MRs/PRs; ↗ opens one in the browser `nr-links.json` picks. ▦ opens the MR board | `glab` or `gh` |
| `board` | Project board for the shown space's repo: your open MRs/PRs and the repo's worktrees without one, as cards in columns. Columns come from rules set per repo with ⚙ (the first matching rule wins: label, approved, draft, CI, MR or worktree); the default is In work, Ready, Open question, Approved. The board takes the terminals' place, one for the whole window: Board in the tab bar, Alt+B (Mod settings), ▦ in PRs or the palette's "Project board" show it, and Board, Alt+B or a click on a tab show the terminals again. It follows the shown space's repo, so switching between a repo's worktrees keeps it. A search field finds cards by title or branch; All · MRs · Worktrees keeps one kind. It is called "Project board"; ⚙ gives each repo its own name. Each column has a colour (⚙). "→ Ready" on a card moves it by changing its labels; the board never creates a label. A card that has sat in its column longer than "Stale after" days turns red. An approved MR the forge can merge has Merge (two clicks; on GitHub ▾ picks the method, shared with PRs). A worktree whose branch was merged has Remove worktree, which does what Delete in Worktrees does; one with commits after the merge offers Create MR ↗ instead. Open space, ↗ for an MR. A strip at the bottom counts the cards per column and the stale ones | `glab` or `gh`, `git` |
| `weekly` | What you did in a week, in its own tab (Weekly in the tab bar, switch it on in Panels, or "Weekly" in the palette; when the space has the tab already, they show it): a one-screen infographic (the week in two sentences, agent time by task, per-day columns stacked by task) with the model's analysis in three columns: the week's summary, the Monday plan as a checklist (marks kept on the machine in `~/.cache/herdr-weekly/<from>_<to>.done.json`), and the tasks with each task's next step in the task list, and what was done, its sessions and MRs when you pick a task. Resume shows the open space in the session's folder (its folder, or a pane there), or says no space is open (hidden when the worktree is gone). ‹ › or ← → change the week. The data comes from `~/.local/bin/herdr-weekly --from … --to …` on the shown space's machine, which prints JSON (format, for the agent writing the script: `docs/weekly-data.md`). Install puts a stub there that prints sample data; Reinstall replaces the script and keeps the old one as `herdr-weekly.bak-<time>` | `python3` on the machine |
| `worktrees` | Side panel with the git worktrees of the focused repo | `git` |
| `just` | Side panel with the just recipes of the focused folder, as cards with a search field; ▷ Run runs one (split below or a new tab, Mod settings; it asks first only when a parameter is required: `+args`, or one without a default; `*args` and defaults run at once), a click on a row only unfolds it (whole doc, subcommands, parameters field, ▶ Run); 📌 pins a recipe to the top, per project | `just` |
| `docker` | Side panel with docker and podman containers (titled after the engines found); logs opens `logs -f --tail 200` in a new tab, Ctrl+C closes it; when the logs end on their own (the container stopped, or one restarting in a loop died again) the tab stays with what it printed until Enter | `docker` or `podman` |
| `ports` | Side panel with the dev servers (node, bun, deno, python, ruby, java, php) and containers listening on the space's machine, grouped by the space each runs in; ↗ opens `http://<machine>:<port>`, 📋 copies it, 🛑 stops the server (confirmed in the row); a server on 127.0.0.1 only is marked "localhost only" on another machine | `ss` (Linux) or `lsof` (macOS) |
| `panels` | Tab-bar sliders button: switch the nr- buttons per space; the button of a newly installed mod starts off in Default, turn it on here | |

## Mod settings

**Mod settings** in the command palette opens one dialog with the settings of
every installed mod that has some: how often a panel refreshes, how many lines
or rows it shows, where a recipe runs. A change applies at once; a value that
differs from the default is marked with a dot and has **Reset**, each mod has
**Reset all**. A typed value out of range is not saved and the dialog says
why. `settings` (`nr-settings`) comes with every mod: `hm add` installs it,
`hm rm` of the last other mod removes it, `hm list` does not show it. The
values live in Herdr's `shared.json` (key `nr.settings`), only those that
differ from the default. Every mod works the same without the dialog: it keeps
its own defaults, and a broken value counts as the default.

| mod | setting | default | range |
|---|---|---|---|
| Tasks | Refresh while open | 3 s | 0–60 |
| Tasks | Refresh while hidden | 0 | 0–600 |
| Timeline | Refresh while open | 3 s | 0–60 |
| Timeline | Refresh while hidden | 0 | 0–600 |
| Context | Refresh while open | 3 s | 0–60 |
| Context | Refresh while hidden | 0 | 0–600 |
| Context | Context window | Auto | Auto / 200K / 1M |
| PRs, Board | MR list refresh (one value, shown under both) | 120 s | 0–3600 |
| Board | Stale after | 5 days | 0–90 |
| Weekly | Refresh this week every (the current week only; numbers, not the analysis; 0 = only ↻) | 3 h | 0–168 |
| Worktrees | Refresh | 120 s | 0–3600 |
| Worktrees | `git fetch` timeout | 30 s | 5–300 |
| Just | Run a recipe in | Split below | Split below / New tab |
| Just | Look for a new justfile every | 60 s | 0–600 |
| Docker | Log lines shown | 200 | 10–10000 |
| Docker | Action timeout | 120 s | 10–600 |
| Quick open | Hotkey | Alt+F | any key with Ctrl, Alt or Cmd, F1–F24, or none |
| Quick open | Files listed | 200 | 50–2000 |
| Search | Hotkey | Ctrl+Shift+F | as above |
| Search | Matches listed | 400 | 50–5000 |
| Branches | Hotkey | Alt+S | as above |
| Branches | Branches listed | 200 | 50–2000 |
| Links | Link rules | button: Edit link rules | |

A hotkey: **Change**, then press the new key (Esc cancels); **Remove** leaves
the mod without one (the command palette still opens it). It is written to
Herdr's `keys.json` at once; a key something else already uses is refused and
the dialog says by what. `hm` keeps the changed key when it installs the mod
again and unbinds it on `hm rm`.

In every interval 0 turns the timer off. Without a timer, a panel hidden because
its folder had no justfile, remote or git repo (Just, MRs / PRs, Worktrees) is
looked for again when the file appears in a local folder, and when you come back
to the folder or switch the panel on. Tasks and Timeline do not refresh
while their panel is hidden (unless you set it), and refresh at once when you
open it, over the list they already show, even with both timers off.

## How exact the Context panel is

The total is exact: the token count of the session's last reply in its
transcript. The split by category is an estimate, marked `≈`, because only
Claude Code's own `/context` knows it and it writes it nowhere. Memory files
and skills and agents, your own and plugins', are counted from their size
(bytes / 4) on disk; the system prompt, system tools and the
autocompact buffer are fixed numbers taken from one `/context` run; Messages
is what is left. MCP tool sizes are unknown outside the session and show `—`.
The window is the auto-compact window, as `/context` counts it: the session's own
from claude-hud's `limits.json` when it has it, else 400K for a 1M
model (`[1m]` or the 5 family on) on `auto`, the `autoCompactWindow` number from
Claude Code's settings when one is set, else 200K; **Context window** in Mod
settings fixes it.

## Which task the Tasks panel shows

The panel follows the focused terminal. In a SpecKit project (a `.specify`
folder here or above) its task is SpecKit's current feature, the
`feature_directory` in `.specify/feature.json`: no hook needed, however the
agent writes the file, and a new feature shows at the next refresh. There is one
current feature per working copy, so agents in the same folder show the same
one. A `doc/<task>/TODO*.md` or a superpowers plan the session wrote last still
wins. Otherwise its task is, first, the task list the
Claude Code session in it last wrote or edited (`doc/<task>/TODO*.md`,
`specs/<feature>/tasks.md` from SpecKit, or a superpowers plan
`docs/superpowers/plans/<name>.md`, shown alone and grouped by its
`### Task N: …` headings; subagents count, reads don't); else
the folder named as the branch (`2026-11-27-model-api-migration` →
`doc/2026-11-27-model-api-migration`), or whose number starts the branch
(`PV-6809-…` → `doc/PV-6809-*`, `001-albums` → `specs/001-albums`; a date is
not a number); else "No task yet". Steps are grouped by
their `## ` heading (a SpecKit phase or user story), each with its progress; a
group with every step done is folded. Several agents in one worktree each show
their own task. The files are read on the agent's machine every 3 seconds
while the panel is open, not while it is hidden, and at once when you open it
(Mod settings changes both).

The rule about what the session wrote needs a hook on each machine where agents run: **Set up** in the
panel writes `~/.claude/hooks/nr-task.sh` there and adds it to
`~/.claude/settings.json` (`SessionStart`, and `PostToolUse` on
Write/Edit/MultiEdit), keeping the hooks already there. After that the panel
keeps the hook file current by itself: when a new version of the mod changes
it, the copy on the machine is replaced (settings stay as they are). The hook writes the
task on the terminal as Herdr labels (`nr.todo`, `nr.task`, `nr.session`,
`nr.transcript`), so every Herdr client sees it. It never blocks the agent.
Without the hook the panel still goes by the branch.

## Commands

```
hm list               the mods, ● installed
hm add <mod>… | all   install (also brings installed ones to the latest release)
hm rm <mod>…          remove
hm update             newer release: reinstall what is installed, and hm itself
hm upgrade            hm itself only, the mods stay as they are
hm rebuild            rebuild the files: nr-tabs, nr-files, nr-layout
hm apply              show them: switch the Herdr window to nr-layout
hm links              edit which browser opens which host (nr-links.json)
hm dev <clone>        use a local clone of this repo: symlinks, no downloads
```

The side panels, the tab-bar buttons, `files-edit` and the link handlers live in
clones of Herdr's own `sheet-tabs` (the tab row of the main layout), `files`
and `main` layout: `hm` builds them as
`nr-tabs`, `nr-files` and `nr-layout` from what the installed Herdr ships, with
only the installed mods in them. `changes` is a fork of Herdr's Changes panel
kept in this repo; `nr-layout` shows it in place of the shipped one, and a
Herdr update does not change it. `hm rebuild` writes these files; `hm apply`
only switches the window to `nr-layout` and builds nothing (when it shows already,
it switches away and back, which loads the mods again). Run `hm apply` when
the window shows another layout, e.g. after the first `hm add` (it says so).
`hm add`, `rm`, `update` and `dev` rebuild by themselves. After a Herdr update run
`hm rebuild` (the tab bar says so when Herdr's files changed); if a patch no
longer applies, the previous build stays.

`hm upgrade` touches nothing but `hm`: it downloads the latest release's `hm`,
checks it against that release's `index.json` and puts it in place of its own
file. When `hm` is a link into a clone (`hm dev`), it runs
`git pull --ff-only` there instead, on the branch the clone is on.

## Which browser opens a link

The rules live in `~/.config/herdr-app/nr-links.json`. `links` creates it from
`mods/nr-links/links.example.json` on install and never overwrites it. They
apply to Ctrl+click on a URL in a terminal (`links`) and to the ↗ button of the
MRs/PRs panel (`prs`, with or without `links`). A link whose host no rule names,
or any link when the file is missing, opens in the system's default browser.

To edit the rules, any of:

- the **Links** button in the tab bar (`links`; Panels can hide it);
- **Edit link rules** in the command palette (`links`);
- `hm links` in a terminal (your `$VISUAL` or `$EDITOR`).

The first two open your text editor in a new tab; from a remote space, the system's text
editor, since the file is on this computer.

```json
{
  "rules": [
    { "hosts": ["gitlab.mycompany.com", "*.atlassian.net"], "open": ["brave"] },
    { "hosts": ["github.com"], "open": ["firefox", "--new-window"] }
  ]
}
```

- `hosts`: exact host names; `*.x` matches every subdomain of `x`, not `x` itself.
- `open`: the browser command and its arguments; the URL is added last.
- The first rule that matches wins.
- The file is read on every click: an edit applies at once, no restart.
- A broken file or rule is reported once in a notification; a browser that is
  not installed falls back to the default one, with a warning.

## Layout of this repo

```
mods/<name>/          one mod: its files and mod-info.json
lib/                  files several mods share, copied into each (Herdr refuses
                      imports from outside a mod's folder)
patches/tabs/         what hm adds to the nr-tabs clone
cli/hm                the CLI
install.sh            the bootstrap
scripts/package.sh    builds the release assets
```

`mod-info.json`: `description`, `title` (its name in Mod settings),
`settings` (what Mod settings shows: `key`, `label`, `description`, `kind`
`number` with `default`, `min`, `max`, `unit` / `choice` with `default` and
`choices` `{value, label}` / `action` with `button` and `action {command,
args}` / `key` with `section`, `default` and `binds`, one of the mod's `keys`;
the mod's `settings-spec.js` holds the same values for its code, and
`just test` checks that both agree), `auto` (comes with every mod, not listed),
`was` (the old `my-` name, whose key binding it
takes over), `lib`, `programs` (`a|b` for either), `keys` (merged into
`keys.json`; a key already used for something else is left alone), `takes`
(Herdr bindings the mod replaces, taken only while one of the mod's keys is
that key; `hm rm` or moving the hotkey gives each back unless the key was bound
to something else meanwhile), `panel`
(`id`, `label`, `github_label`, `icon`, `when`: `repo`/`git`/`just`/null),
`button` (`id`, `label` or icon only, `icon`, `tooltip` for an icon-only one,
`switch`), `link_handler`,
`order` (tab bar and link handlers), `icons` (served from `nr-tabs`: Herdr does
not draw SVGs through a symlinked folder), `config` (a per-machine file made
from an example), `patch` (`files`: no folder of its own), `replaces` (the
shipped mod whose block in `nr-layout` this one takes).

## Developing

```bash
hm dev ~/dev/herdr-mods     # symlinks the mods, links ~/.local/bin/hm to cli/hm
hm upgrade                  # git pull --ff-only in the clone, nothing else
```

A change to a mod reaches Herdr after a layout switch and back (`hm apply`, or
`just reload`, which also shows Herdr's errors), or a restart. A change to `patches/` or a `mod-info.json` needs `hm rebuild`
(`just rebuild` also reloads).

Tests: `just test` (`node --test mods/*/*.test.mjs`, the parts that import
nothing from Herdr), then `just check <mod>` (`herdr-app check`).

## Releasing

Push a `v*` tag. The release workflow runs `scripts/package.sh`, which makes one
`<mod>.tar.gz` per mod, `patches.tar.gz`, and `index.json` with every
`mod-info.json` and asset checksum; `hm` checks each download against it.
