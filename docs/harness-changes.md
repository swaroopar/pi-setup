# Harness changes

One entry per harness change (AHE decision observability): what changed, why,
the predicted effect, and the observed effect once enough new sessions exist.
Evidence comes from `pi-distill` (`~/repositories/pi-distill`).

## 2026-12-16 — Compact at a fixed 64k tokens

**Change:** `pi-blackhole-config.json`: `compactAfterTokens: 64000` (was the
window-scaled preset curve).

**Why:** distill of 405 sessions (2026-08-10 → 2026-12-15):

- Loop events per 100 model turns by context size: <32k 0.4–0.8, 32–64k 5.9,
  64–96k 11.0, 96–128k 12.4, >128k 13.9.
- Compaction fired at a median of 113k tokens (p90 247k): the preset scales with
  the advertised window (Qwen4: 1M → ~40%), far past where the model degrades.
- Compaction itself is neutral: loop events in the 30 tool calls before vs after
  a compaction are equal (945 vs 920).

**Prediction:**

- Loop events per 100 turns in new sessions drop from ~12 to ≤6.
- Compactions per long session roughly double.
- Loop events right after a compaction stay flat (no new failures from more summaries).

**Check:** after ~20 new sessions, `node distill.ts --since 2026-12-16` and the
per-context-size loop rate.

**Caveat:** large contexts also mean long, hard tasks; part of the signal may be
task difficulty.

**Observed (interim, 2026-12-16, 15 sessions on local/Qwen4 vs 164 before; small sample, mostly read-only work):**
loop events per 100 turns 14.6 → 3.2 (shared with prompt diet and presence_penalty). Compaction
fired 10×, but median peak context is still 71k: blackhole compacts only at the end of a run, so a
long run passes 64k first. Not yet attributable to this change alone.

## 2026-12-16 — Back to pi's built-in edit tool

**Change:** `settings.json`, agent-stuff package: `-extensions/unified-edit.ts`
(was loaded). pi's built-in `edit` (`{path, edits:[{oldText,newText}]}`) is used again.

**Why:** distill of sessions with each edit tool:

| edit tool | calls | errors |
|---|---|---|
| unified-edit row script | 794 | 39.5% |
| pi built-in | 1154 | 2.3% |

Top tool errors were the row-script format (`invalid row script line`, `row
appears before an operation`). The format is custom; the model is not trained on it.
It also costs ~3.6k chars of tool description in every prompt.

**Prediction:**

- Edit error rate drops from ~40% to ≤5%.
- `malformed_tool_call` sessions drop from 14% to ≤5%.
- Starting prompt shrinks by ~0.6k tokens.

**Check:** after ~20 new sessions, edit error rate in `sessions.jsonl` / the top-errors table.

**Observed (interim, 2026-12-16, 15 sessions on local/Qwen4 vs 164 before; small sample, mostly read-only work):**
only 4 edit calls (0 errors) — today's work was read-only (424 bash calls). Not judgeable yet;
malformed-call sessions 10% → 0%.

## 2026-12-16 — Prompt diet: drop unused packages and skills

**Change:** removed packages `pi-dynamic-workflows`, `pi-background-monitor`,
`ponytail`; agent-stuff skills set to none; top-level `skills` excludes unused
`~/.agents/skills` entries (code-mate-*, find-skills, herdr-*, office-transform,
reverse-engineer-anything, skill-creator).

**Why:** sessions started at ~19.6k tokens (p90 29k) before any work, and loops
rise from ~1 to ~6 per 100 turns once context passes 32k. In the last 30 days
(229 sessions): bgmon tools 6 calls in 1 session, workflow 19 calls (no longer
used), ponytail and 22 of 36 skills never read. Probe after the change: 11.1k
tokens (24 tools, 13 skills).

**Prediction:**

- First-turn context drops from ~19.6k to ~12k tokens in project sessions.
- Loop events per 100 turns drop (shared with the 64k compaction change;
  compare the <32k and 32–64k buckets).
- No task needs a removed skill/tool (watch for the model asking for them).

**Observed (interim, 2026-12-16, 15 sessions on local/Qwen4 vs 164 before; small sample, mostly read-only work):**
start context median 18.6k → 12.9k tokens (predicted ~12k ✓). No sign of the model missing a
removed tool or skill. Loop effect shared with the other changes.

## 2026-12-16 — loop-police: escalate ignored tool-loop warnings

**Change:** loop-police pinned to `6621a44`: when the model re-sends the same
blocked call twice in a row, the block result becomes the stronger
`⚠️ TOOL CALL LOOP ({count}x, IGNORED)` message (`TOOL_LOOP_ESCALATE=2`).

**Why:** after a tool-loop block the model re-sent the exact same call 55% of the
time; block streaks reached 290.

**Prediction:** re-send rate after a block drops from 55% to ≤25%; no streak > 5.

**Observed (interim, 2026-12-16, 15 sessions on local/Qwen4 vs 164 before; small sample, mostly read-only work):**
only 1 tool-loop block since the change (0 re-sends; before: 53% of 1,074). Tool loops nearly
gone (1 of 15 loop events); not judgeable yet.

## 2026-12-16 — Subagent time budget (30 min) with elapsed-time signal

**Change:** new `extensions/time-budget.ts`, loaded in subagents (`subagentExtensions.allow`).
In subagent sessions every tool result ends with `[time budget] elapsed Ns of 1800s`; at 80%
it adds "finish the current step, then reply with a handover"; after 30 min tool calls are
blocked with a handover request, and the run is stopped after 3 more calls. Config:
`~/.pi/agent/time-budget.json`. Main sessions: off (`mainMinutes: 0`).

**Why:** subagent loop rate rises sharply with runtime — loop events per 100 turns:
<10 min 0.7, 10–30 min 1.1, 30–60 min 13.3, >60 min 15.1 (153 subagent sessions; one ran 12 h).
Anthropic reports Claude Opus 5.5 is "highly responsive to information about elapsed time"
(Prompting Claude Opus 5.5 → Time signals for multiagent harnesses; DRACO: −47% time, −60%
cost, −4.1 score points). Untested on Qwen — this entry is that test.

**Prediction:**

- No subagent runs past ~35 min.
- ≥70% of subagents that hit the limit reply with a handover (not aborted).
- Subagent median duration drops; loop events per 100 turns in subagents drop below 3.
- Watch: tasks cut short with worse results (check handover quality by hand on a few).

**Buffer (same change):** after 30 min the subagent gets up to 5 more tool calls or 3 min to
finish the step it is in (each result says how much buffer is left); only then are calls
blocked with the `HANDOVER:` request. Hard stop therefore ≈ 33 min plus 3 blocked calls.
pi-distill counts "finished in buffer" — if that is large, the budget is too tight.

**Handover protocol (same change):** the subagent's handover reply starts with `HANDOVER:`.
`AGENTS.md` tells the orchestrator to continue in a NEW fresh subagent whose task starts with
`CONTINUE FROM HANDOVER:` (never `agent_steer`-resume the old one, which would restart its clock
with its full long context), to stop and report to the user if a continuation hands over again,
and not to retry unchanged after a stop without handover. pi-distill's "Handovers" table counts
each step.

**Observed (interim, 2026-12-16, 15 sessions on local/Qwen4 vs 164 before; small sample, mostly read-only work):**
3 budgeted subagents, all under 17 min — warning, buffer and limit never fired. Longest subagent
today 32 min (before the budget was live; before: up to 727 min). Not judgeable yet.
Update (later, f890931c9a): first real test passed. A subagent got the warning at 24 min, wrote
`HANDOVER:` at 30 min without hitting the limit; the orchestrator spawned a continuation that
finished in 4 min. Limit, buffer and abort never fired.

## Queued — Status meter on every tool result (all sessions)

**Status:** not applied. Start after the changes above have ~20 stamped sessions, so its
effect gets its own harness version.

**Change:** extend the `time-budget.ts` line into a status meter, appended to every tool result:

- Subagents: `[status] turn 42 · context 48k/128k · elapsed 340s of 1800s` (warning, buffer
  and handover text unchanged).
- Main sessions (no budget): `[status] turn 42 · context 48k/128k · elapsed 12 min` — information
  only, no limits or instructions.
- Context fill from `ctx.getContextUsage()`.

**Why:** loops rise once context passes 32k (0.8 → 5.9 → 11–14 loop events per 100 turns).
Freehand (Microsoft, arXiv 2612.02442) shows a one-line per-turn meter (context size, tokens,
cost, elapsed time) instead of rules; the paper has no ablation of the meter alone, and its
harness advantage reverses on lower-tier models, so this is unproven for Qwen.

**Prediction:**

- Loop events per 100 turns in the 32–64k and >64k context buckets drop (vs. the version before).
- Main-session start context unchanged (the line adds ~15 tokens per tool result).
- Watch: the model commenting on the meter instead of working, or pruning/rushing work.

**Observed:** _pending_

## 2026-12-16 — presence_penalty 0.5 (Splash, set by hand)

**Change:** Splash launch flag `--sampling-default=presence_penalty=0.5` for
`local/Qwen4-35B-A3B-4bit` (was 0). Recorded in the harness stamp (`server` component).

**Why:** Qwen's model card: "adjust the presence_penalty parameter between 0 and 2 to reduce
endless repetition" (thinking-mode default is 0.0; higher values may cause language mixing).

**Prediction:** fewer `SEMANTIC LOOP` / `THINKING LOOP` events; no language mixing.

**Observed (interim, 2026-12-16):** 13 of 15 loop events today are still `SEMANTIC LOOP`
(thinking loops) — the remaining loop type. Watch this rate; raise to ~1.0 if it does not fall.

## 2026-12-16 — Mid-run compaction (`midRunCompaction: "resume"`)

**Change:** `pi-blackhole-config.json`: `midRunCompaction: "resume"` (was `"off"`). Blackhole
now checks the 64k threshold at every `turn_end` and compacts inline, then continues the run.

**Why:** with `"off"`, blackhole compacts only at `agent_end`. A subagent's whole task is one
run, so today's compactions fired at 73k–118k (not 64k) and subagent loops happened at 98k,
103k and 108k context. The 64k change therefore only helped main sessions between user messages.

**Risk:** blackhole marks `resume` as an experimental opt-in that patches pi host internals and
"can silently deactivate on host drift". Its old version aborted subagent runs; since blackhole
#50 it compacts inline without aborting. Revert to `"off"` if subagents stall or end early.

**Prediction:**

- Compaction `tokensBefore` p50 drops from ~94k to ≤70k; subagent peak context ≤ ~75k.
- Loop events in subagents drop (today 19 of 23 events are thinking loops at 31–108k).
- Watch: subagents stalling, ending without a result, or losing track after a mid-run compaction
  (repeat_same_result right after compaction).

**Observed (interim, 2026-12-16, 7 subagents on f890931c9a):** works as predicted.
8 compactions, all at 64–68k (before: 73–118k). Subagent peak context ≤ 64k (before: up to 118k).
No stalls or early ends. Thinking loops in subagents: 0 (before: 19 of 23 events). One
`REDUNDANT RE-READ` right after a compaction (the model re-read a file the summary dropped).

## 2026-12-16 — presence_penalty 0.5 → 1.0 (Splash, set by hand)

**Change:** Splash `--sampling-default=presence_penalty=1.0` for `local/Qwen4-35B-A3B-4bit`
(verified in the running server's flags; recorded in the harness stamp `server` component).

**Why:** after 0.5, 19 of 23 loop events today were still thinking loops (`SEMANTIC LOOP`).
Main-session loops happened at 46–50k context — below the 64k compaction threshold — e.g. right
after subagent reports arrived, and three in two minutes during one bash investigation.

**How to separate it from mid-run compaction (applied the same day):** main-session loops below
64k context are untouched by mid-run compaction, so their rate measures this change; subagent
peak context and compaction points measure mid-run compaction.

**Prediction:**

- Thinking loops (`SEMANTIC LOOP`) per 100 turns in main sessions below 64k drop by half.
- No language mixing or degraded answers (check a few sessions by hand). If they appear, go back
  to 0.5 and try thinking effort `low` instead.

**Observed (interim, 2026-12-16, 1 main session, 79 min, peak 58k):** 0 thinking loops in
the main session (before: several at 46–50k). 0 CJK characters in any thinking or answer since
the switch, so no language mixing. Only 2 loop events in main, both false positives:
`agent_steer` waiting on a running subagent was blocked as `TOOL CALL LOOP`. Small sample.

## 2026-12-16 — Fix: time budget clock no longer resets when a run restarts

**Change:** `extensions/time-budget.ts` starts the clock once per session (first `agent_start`)
and restores it, and the warning state, from the session's `time-budget` entries. A later
`agent_start` records `resume` instead of restarting the clock.

**Why:** loop-police restarts the run to deliver its warning. Each restart reset the clock to 0,
so a looping subagent (the case the budget is for) never reached its limit. Seen in 3 subagents
on 2026-12-16 (e.g. starts at 11:38, 11:41, 11:42).

**Prediction:** subagents over 30 min wall-clock now always get `warn`; none run past
30 min + 3 min buffer without `limit`. No `start` event more than once per session.

**Observed:** _pending_

## 2026-12-16 — Spawn gate: worker tasks must be small and structured

**Change:** new `extensions/spawn-gate.ts` (main session only; not in `subagentExtensions.allow`).
On `agent_spawn` with a type in `gatedTypes` (coder, tasker and the custom worker types), the
task text must contain `Goal:`, `Files:` and `Done when:` lines. Missing lines always block.
More than 3 files or more than 2500 characters blocks with a hint to spawn `architect` first and
split; after 2 size blocks in a row the spawn goes through (`allow-oversize`). Read-only types
(reviewer, researcher, architect, scout, ...) are not gated. Settings in
`~/.pi/agent/spawn-gate.json`; `/spawn-gate on|off` toggles it. Events are logged as hidden
`spawn-gate` entries; the config is a harness-stamp component. AGENTS.md gets the format.

**Why:** the prose rule "one subagent, one narrow task" did not work. Baseline from past
sessions: 236 `coder` spawns, median task 2918 characters, none in a fixed format. Big tasks
lead to handovers, loops and runs over 30 min.

**Prediction:**

- Most worker spawns pass on the first or second try (blocks per spawn under 1).
- Median `coder` task length drops below 2500 characters.
- Fewer `HANDOVER:` results and fewer subagent runs over 30 min per worker spawn.
- Risk: the orchestrator just pads the three lines onto a big task. Check `allow-oversize`
  count and a few tasks by hand.

**Observed:** _pending_
