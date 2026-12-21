Set the audit depth. Argument: min | normal | full (no argument: show current mode and its agents).

1. Rewrite `## Current Profile:` in .claude/team.md to the chosen mode
2. Rewrite only the list under `## Active Agents` (leave Owner, Team Mode and the `## Team` block untouched) to match the mode table in the comment block (min: plan-reviewer, security-auditor, software-engineer · normal: + project-manager, system-architect · full: all 8)
3. Confirm in one line: "Mode: {mode} — {agent names}. Est. cost: {3|5|8} agents per audit."
Vikram (plan-reviewer) is always active in every mode.
