# 9. Each subagent loads its own pi-checklist

## Status

Accepted (2026-12-13).

## Context

pi-checklist keeps one checklist per session, in the state of the extension instance. By default a subagent has no
extensions of its own: pi-subagent-manager hands it the root's tools. A call to `checklist_create` from a subagent runs
in the root's instance, so it replaces the main agent's checklist. The call also carries the root's context, not the
caller's, so no patch inside pi-checklist can tell which agent is calling.

## Decision

- `pi-checklist` is listed in `subagentExtensions` in `machine-config/home/.pi/agent/subagent-manager/settings.json`.
- Every subagent then loads its own pi-checklist instance with its own state, and its own tools win over the root's.
- A list belongs to the agent that created it. Other agents cannot reach it, so only the owner can update it.
- The list ends with the subagent: nothing is kept or cleaned up.

## Consequences

- The main agent cannot read, update or clear a subagent's list. A `/root` override would need pi-subagent-manager to
  pass the caller's thread path to inherited tools.
- Each subagent's list shows in its own session, not in the root's widget.
- A subagent pays the start-up cost of one more extension.
