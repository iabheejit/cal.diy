Run the current milestone as an orchestra: this session orchestrates, worker sessions build.
Argument: start | status | review <ws> | stop <ws>  (default status). Follow SKILL.md → Orchestrator Mode.

start:
1. Read the IN_PROGRESS milestone plan. Split it into 2-3 workstreams (max 4) with DISJOINT file ownership.
   Shared files (lockfiles, migrations, root config) stay with the orchestrator.
2. Write .claude/orchestra.md from the template. Show it; wait for the owner's go.
3. For each workstream: create branch ws/{N}-{k}-{slug} off milestone/{N}-{slug}, write its brief to
   .claude/orchestra/ws-{k}.md from the worker brief template, and launch with the chosen backend:
   - local:  git worktree add ../{repo}-ws{k} ws/{N}-{k}-{slug}   (ORCH = absolute path of this repo)
             interactive (recommended — the owner can step in): the owner opens a new tab and runs
             `cd ../{repo}-ws{k} && claude --model sonnet "$(cat $ORCH/.claude/orchestra/ws-{k}.md)"`
             headless (well-specified work only — it can't ask questions):
             `(cd ../{repo}-ws{k} && claude -p "$(cat $ORCH/.claude/orchestra/ws-{k}.md)" --model sonnet --permission-mode acceptEdits --output-format json) > $ORCH/.claude/orchestra/ws-{k}.out.json 2>&1 &`
   - cloud:  remote session tools — create_session (source repo, outcome_branch ws/{N}-{k}-{slug}, prompt = brief);
             monitor with get_session / list_events; steer with send_message
   - inline: Agent tool with isolation: "worktree" (subagents, not sessions — cheapest)
4. Record each session id and backend in .claude/orchestra.md (status RUNNING).

status: refresh each row from the inbox (`fox-voice.sh list`), `git log ws/...`, and session state. Flag BLOCKED rows.

review <ws>: judge pass — diff milestone/{N}-{slug}...ws/{N}-{k}-{slug}, assume it is wrong, one line per finding,
run tests. Pass → merge --no-ff into the milestone branch, mark MERGED, remove the worktree. Fail → send findings back to the worker.

stop <ws>: mark DROPPED, stop the worker (cloud: interrupt_session; headless: kill the job; interactive: ask the owner), keep the branch.

When every row is MERGED: run /mr-fox-milestone-complete (audits run once, on the merged result, at the current mode).
