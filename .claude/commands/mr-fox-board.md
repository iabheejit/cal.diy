On-demand Kanban of the orchestra. Argument: (none) | live | stop | text
- none: `.claude/hooks/fox-board.sh open` — render .claude/fox-board.html and open it in the browser
- live: `.claude/hooks/fox-board.sh watch` — re-render every 10s in the background; the page auto-refreshes
- stop: `.claude/hooks/fox-board.sh stop`
- text: `.claude/hooks/fox-board.sh text` — print the board in the terminal
Columns: QUEUED · RUNNING · BLOCKED · REVIEW · MERGED · DROPPED (from .claude/orchestra.md).
Cards show goal, owned files, branch, commits ahead of the milestone branch, last commit, session, latest inbox flag.
Run /mr-fox-orchestrate status first if orchestra.md may be stale.
No local browser (cloud session): run `render`, then send the HTML file to the owner to open.
