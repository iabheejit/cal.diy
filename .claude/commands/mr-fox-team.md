Team mode — for when more than one person works on the product. Argument: on | off | status (default status).

on:
1. Ask for anything missing in the `## Team` block of .claude/team.md: product owner, members, sprint length,
   where reports go (file | slack:#channel | notion:<page>). Set `## Team Mode: on`.
2. If .github/workflows/ has no CI: copy references/ci/ci.yml from the skill to .github/workflows/ci.yml and tell
   the owner what it runs. Never overwrite an existing workflow.
3. If AGENTS.md doesn't exist, create it from the AGENTS.md template (teammates on other AI tools read it).
4. Recommend `/mr-fox-mode normal` or higher if the mode is `min` (team work benefits from Kavitha and Rajan).
5. Confirm in one line what changed.

off: set `## Team Mode: off`. Leave CI, AGENTS.md and reports in place.
status: one line — team mode, product owner, report destination, CI present or not.

What team mode changes: plans carry a Sprint section (goal, dates, backlog) so one milestone = one sprint;
Sanjay checks the release path (CI, preview, rollback, flags); milestone completion writes a sprint report for
the product owner. Inbox and voice stay personal to each machine.
