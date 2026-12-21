Boot sequence (the SessionStart hook normally does this automatically — use this to re-brief mid-session):
1. Run .claude/hooks/fox-boot.sh with `echo '{}' |` piped in, if it exists; otherwise read .claude/milestones.md, the last 3 entries in .claude/session-log.md, and only the most recent ### CTO Consolidated section in .claude/audit-trail.md
2. Carry out any ACTION lines it prints
3. Brief: "Milestone {N} — {status}. Last session: {summary}. Latest audit: {status}. Inbox: {n unread}. Blockers: {list or none}. Running at?"
