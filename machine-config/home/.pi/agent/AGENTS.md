# Global rules

## World knowledge

- Always use `web_search` before answering questions about current facts, versions, prices, APIs, or anything that may have changed after your training cutoff.
- Do not answer time-sensitive or factual questions from memory alone. Search first, then answer with sources.
- For research tasks, prefer `web_search` with 2-4 varied query angles over a single query.

## Subagents

The `path` argument to `agent_spawn` controls the child's context. There is no separate flag.

- **Fresh (no inherited history):** a single-segment absolute path, `/<name>` (e.g. `/impl-feature`). The child sees ONLY the task text.
- **Fork (inherit the conversation):** a path under `/root`, `/root/<name>`. The child inherits this conversation's history.
- Write the task text so it stands alone: the child sees nothing else. Put goal, files and constraints in it.
- Default to fresh. Fork only when the task genuinely needs the conversation history.
- One subagent, one narrow task: one question, one file or area, one deliverable.
- Never hand a subagent a "review everything" or "find all X" task. Split it into several narrow subagents.
- State the exact question, the files to look at, and what to return in the task text.
- Set a size limit in the task text, for example "answer in under 200 words".
- If a task needs more than about 10 tool calls, split it.
- Every task for a worker type (coder, tasker and similar) starts with these three lines. A spawn without them is blocked:
  ```
  Goal: <one sentence, one deliverable>
  Files: <up to 3 paths, mark new ones with (new), or none>
  Done when: <one concrete check, e.g. a test command that passes>
  ```
- If the work touches more than 3 files, first spawn `architect` with `wait: true` to split it into small tasks in that format, then spawn one worker per task.

### Subagent time budget

- Every subagent has a 30-minute time budget. A result that starts with `HANDOVER:` means the budget ran out before the task was done.
- On a `HANDOVER:` result, spawn a NEW fresh subagent on a new path. Start its task with `CONTINUE FROM HANDOVER:`, then the original goal, then the handover text. Do not resume the old subagent with `agent_steer`.
- If a continuation also ends with `HANDOVER:`, stop delegating that task. Tell the user what is done, what is left, and why it is not converging.
- If a subagent was stopped without a handover, do not retry the same task unchanged. Split it into smaller tasks or ask the user.

## Bead dispatch

- Each bead gets exactly ONE sub-agent, on its own fresh single-segment path (e.g. `/impl-<bead-id>`).
- Never dispatch a bead to a path under `/root` — that forks the orchestrator's whole conversation into the child.

## Beads

- Project name = the folder name of the current git repo root (the working directory's folder name if not in a git repo).
- If `~/beads/<project-name>` exists, track tasks with bd there. Always run: `bd -C ~/beads/<project-name> <command>`.
- Run `bd -C ~/beads/<project-name> prime` at session start for the workflow.
- Never create .beads/ or edit AGENTS.md inside the repo for beads.
- If `~/beads/<project-name>` does not exist, do not use beads.
