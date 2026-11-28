# 5. The model may not start a workflow on its own

## Status

Accepted (2026-11-28)

## Context

`@quintinshaw/pi-dynamic-workflows` registers a `workflow` tool the model can call. In one session
the model called it for a code review. The workflow agent used a different system prompt and
context on the same local server, which most likely evicted the 400K-token cached prefix of the main
session. Reviews should run in the main session; a workflow should start only when the user asks.

## Decision

- `extensions/no-auto-workflow.ts` blocks every `workflow` tool call unless the latest turn started
  from a `workflow-run` custom message. That message is what `/workflows run <prompt>` sends.
  The rule is `policy/no-auto-workflow.ts`.
- Built-in commands (`/deep-research`, `/code-review`, ...) run their workflow directly, not through
  the model, so they need no exception.
- The block is plain: no confirm prompt. The message tells the model to work in the main session.
- There is no Claude Code adapter: the `workflow` tool exists only in pi.
- It follows the same `/guards off` / `/guards on` switch as the other guards.
- The package's keyword trigger is turned off (`keywordTriggerEnabled: false` in
  `~/.pi/workflows/settings.json`), so typing "workflow" cannot arm the tool.

## Consequences

- A `workflow-result` turn (the finished run coming back) cannot start another workflow.
- If the package renames the `workflow-run` custom type, every workflow call is blocked until
  the rule is updated.
