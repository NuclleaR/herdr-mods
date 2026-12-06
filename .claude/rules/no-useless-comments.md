<!-- ai-brain: added=2026-12-07 -->

# No comments that restate the code

Do not write code comments that restate what the code does. Readers read the code; a comment that narrates it ("the first click arms the button", "only emoji drawn in colour") is noise. Write a comment only when the code cannot say it: a workaround for an external bug or API quirk, or a non-obvious constraint that would break things if changed. Decisions and the user's calls go in the plan's Deviations or the design doc, not in the code.

**Why:** the maintainer reads code fluently and found the explanatory comments added across nr-prs and nr-just useless.

**How to apply:** before adding a comment, ask whether a reader of the code would miss anything without it. If not, leave it out. Do not add "(the user's call)"-style attributions in code.
