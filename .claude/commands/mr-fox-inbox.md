Cross-session inbox. Argument: (none) | all | here | mark <id> | mark here | mark all
- none: `.claude/hooks/fox-voice.sh list` — unread flags from every session
- all:  `.claude/hooks/fox-voice.sh list --all` — include seen
- here: `.claude/hooks/fox-voice.sh list --here` — only this project directory
- mark: `.claude/hooks/fox-voice.sh mark <id|--here|--all>`
Show each flag as: id · time · level · project @ branch · session · message.
For a flag from another session, say how to jump back: `cd {project} && claude --resume {session}`
(cloud sessions: open it from claude.ai/code). In that session, `/mr-fox-inbox mark here` clears it.
