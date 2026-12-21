Review and merge the auto-fix branches from the last audit. For each milestone {N}:

1. List all audit/fix-*-m{N} branches that exist
2. For each branch:
   - Run git diff milestone/{N}-{slug}..audit/fix-{name}-m{N} to show only the specialist's changes (diffing against main would include the whole milestone)
   - Present the diff with specialist name and a one-line summary
   - Ask: "Merge this? (yes/no/show more)"
3. For approved branches: merge into the current milestone branch with git merge --no-ff
4. For rejected branches: note the rejection and ask if the escalation should be added to the backlog
5. After all branches reviewed: summarise what was merged and what was escalated, update .claude/audit-trail.md with merge status
