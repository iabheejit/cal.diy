Complete the current milestone:
1. Verify all acceptance criteria in the plan are met — read the code and tests, not developer claims
2. CI gate (any mode, if the project has CI): CI must be green on the milestone branch — check the PR's checks
   (GitHub tools or `gh pr checks`), or run the same commands locally. Red CI = stop: report what failed. No exceptions.
3. Update milestone status to COMPLETED in .claude/milestones.md
4. Read .claude/team.md — spawn only the listed audit agents in parallel (auto-fix agents with `isolation: "worktree"`)
5. After audits complete, write CTO Consolidated to .claude/audit-trail.md (include Auto-Fixed and Escalations Requiring Decision)
6. If auto-fix branches exist, prompt: "Run /mr-fox-apply-fixes to review and merge them before proceeding."
7. Generate/update docs: .claude/docs/api/, .claude/docs/architecture/, .claude/docs/changelog.md
8. Log version bump in .claude/versions.md
9. Append session summary to .claude/session-log.md
10. Team mode only: write .claude/reports/sprint-{N}.md from the sprint report template and deliver it per
    `Report to` in team.md (slack/notion via the connected tool if available; otherwise the file, and say so)
11. If no escalations: confirm clear to merge. If escalations exist: list them and wait for the owner's decision.
