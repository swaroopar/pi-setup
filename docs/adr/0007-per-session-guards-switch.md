# 7. The guards switch is per session

## Status

Accepted (2026-12-01). Supersedes [0003](0003-per-tool-guards-switch.md).

## Context

ADR 0003 kept one flag file per tool, so `/guards off` turned the guards off in every session of
that tool until `/guards on`. The user wants `/guards off` to affect only the session it runs in.

## Decision

- The state lives in the session's own history, not in a file:
  - Claude Code: `runHook` (`hooks/lib/claude-io.ts`) reads the `/guards on|no-grill|off` slash commands
    from the hook's `transcript_path`, through `hooks/lib/transcript.ts`;
  - pi: `/guards` appends a `guards-switch` custom entry (`pi.appendEntry`); `whenPiGuardsOn`
    (`extensions/lib/pi-gate.ts`) reads those entries from `ctx.sessionManager.getBranch()`.
- `policy/guards-switch.ts` holds the rule: the last switch in the session wins, default on.
- If the session can't be read, the guards stay on.
- A new session asks the user first:
  - pi: on `session_start`, if the branch has no `guards-switch` entry and there is a UI, a select
    pop-up asks on/off, then a second one asks whether `grill-me` is required; cancel means the
    strict choice. No UI (print mode) means on, no question;
  - Claude Code can't ask at session start, so `hooks/guards-question.ts` (UserPromptSubmit) blocks
    the first message until the transcript has a `/guards on|no-grill|off`. Only a `/guards ...` prompt
    passes. It asks only when `CLAUDE_CODE_ENTRYPOINT` is `cli` (interactive), so `claude -p` and
    SDK runs are never held. If the hook crashes, or fails to load (it is registered without
    `|| exit 2`), it lets the message through: the guards are on
    by default, so nothing is lost, and the user is never locked out.
- The switch has three values: `on`, `no-grill` and `off`. `no-grill` keeps the guards on but drops
  `grill-me`: edits never ask, and the commit gate and Stop push-back need the other four skills.
  `policy/require-skills.ts` gets this as `SessionInputs.requireGrill`.
- Only typed slash commands count: `isMeta` transcript entries are skipped, and `/guards` has
  `disable-model-invocation: true`, so the agent can't switch the guards through the Skill tool.
- The flag files `~/.config/agent-guards/off-claude` / `off-pi` are no longer read.
- `/guards` with no argument shows the usage: the Claude Code command runs a script outside the
  session, so it can't report the session's state.

## Consequences

- A resumed session keeps its setting. Claude Code sub-agents follow the main session's transcript.
- A new session starts with the guards on unless the user answers "off".
- The transcript file sits outside the repo, so the write guards don't protect it: an agent could
  append a fake `/guards off` line. The old flag file had the same gap.
- An unloadable module under `policy/` or `hooks/lib/` crashes every hooked tool call and the Stop
  hook. Change them by adding new exports first and removing old ones last.
