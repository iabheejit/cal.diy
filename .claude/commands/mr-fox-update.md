Update Mr Fox from GitHub now (instead of waiting for the next session start / 30-day check).
1. Run `echo '{}' | FOX_UPDATE_HOURS=0 .claude/hooks/fox-boot.sh` (installs the skill if missing, pulls, syncs hook scripts)
2. Carry out any ACTION line it prints (re-sync agents/commands/settings, write .claude/.fox-version)
3. Report in one line: "Mr Fox v{old} → v{new}: {what changed}" or "Already on v{version}."
Other open sessions pick the update up at their next start, /clear or compact.
