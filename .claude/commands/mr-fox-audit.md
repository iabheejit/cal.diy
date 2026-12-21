Read .claude/team.md to get the active team profile. Spawn only the listed agents in parallel from .claude/agents/. Each reads the current milestone plan and changed files, appends findings to .claude/audit-trail.md.

Six agents (all except system-architect and founder-strategist) auto-fix lower-severity issues on their own branches (audit/fix-{name}-m{N}) and escalate blocking issues. Spawn each of these six with `isolation: "worktree"` — they create branches and commit, and six agents doing `git checkout -b` in one shared working tree will clobber each other. system-architect and founder-strategist are read-only and need no isolation.

After all complete, write the CTO Consolidated entry to .claude/audit-trail.md, including Auto-Fixed and Escalations Requiring Decision sections.
