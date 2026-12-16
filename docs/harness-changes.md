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

**Observed:** _pending_
