# extensions

Two kinds of extension live here:

- **Ported source** -- custom extension code vendored directly into this folder, declared via
  `package.json`'s `"pi.extensions"` field (same mechanism as `skills/`). Currently: `require-skills.ts`, `no-comments.ts`, `no-auto-workflow.ts` (thin adapters; the rules live in `../policy/`), `time-budget.ts` (subagents only by default: appends `[time budget] elapsed Ns of 1800s` to every tool result, warns at 80% to finish and hand over; after the budget a buffer (`bufferCalls` calls or `bufferMinutes`) lets it finish the current step, then tool calls are blocked with a `HANDOVER:` request and the run stops after `graceCalls` more; settings in `~/.pi/agent/time-budget.json`, events logged as hidden `time-budget` entries), `spawn-gate.ts` (main session only: blocks `agent_spawn` for worker types in `gatedTypes` unless the task has `Goal:`, `Files:` (max 3) and `Done when:` lines and is under `maxChars`; too-big tasks get a hint to split via `architect`; settings in `~/.pi/agent/spawn-gate.json`, `/spawn-gate on|off`), and `harness-stamp.ts` (writes a hidden `harness-stamp` session entry at session start and on model change: a hash of the harness config, pi-setup/loop-police code, model settings and the Splash server flags, so pi-distill can compare sessions per harness version).
- **Installed as-is** -- extensions pulled straight from npm/GitHub, listed in the `packages` array of
  `../machine-config/home/.pi/agent/settings.json`, each pinned to an exact npm version or git commit
  (`npm:<name>@<version>`, `git:<host/path>@<sha>`), and bulk-installed via
  `../scripts/install-packages.js` (`pi install <source>` per entry).

## Partial packages: only using some resources from a package

`pi` doesn't support installing a package partially -- the whole checkout is what `pi update`
keeps in sync -- but `packages` entries can carry `extensions`/`skills`/`prompts`/`themes`
filter arrays, matching the "Package Filtering" object form for a `packages` entry documented in
pi's own `docs/packages.md`. `scripts/sync-machine-config.js` writes the whole declared `packages`
array, filters included, into `~/.pi/agent/settings.json` -- no `pi config` TUI needed.

Rules, from pi's docs:
- Omit a key to load all of that type; use `[]` to load none.
- Array entries are glob patterns (exact paths work too) that narrow the manifest's resources.
- `!pattern` excludes a match; `+path`/`-path` force include/exclude an exact path.

### `git:github.com/mitsuhiko/agent-stuff`

Sourced via `git:`, not `npm:mitsupi` -- the last npm publish (`mitsupi@1.6.0`, 2026-04-17) lags
behind the repo's `main` branch (missing `no-sleep.ts`, `continue.ts`, `goal.ts`, `subagent.ts`,
`trust-github-repos.ts`, `unified-edit.ts`, and a `dayowl`/`modern-dark` theme; still has the
older `loop.ts`/`multi-edit.ts` names that `main` renamed to `continue.ts`/`unified-edit.ts`).
Tracking git gets upstream changes without waiting on the next npm release.

Installed in full at its pinned commit, but filtered via its `packages` entry
to only these resources -- each key (`extensions`, `skills`, `themes`) is filtered independently; everything
else of that type from the package is disabled:

Extensions (8 of 18):
- `answer.ts` -- interactive TUI for answering questions one by one
- `continue.ts` -- prompt loop for rapid iterative coding with optional auto-continue
- `no-sleep.ts` -- prevents macOS from sleeping (via `caffeinate`) while the agent is running
- `unified-edit.ts` -- replaces the built-in edit tool with batch/patch support
- `notify.ts` -- native desktop notifications when the agent finishes
- `prompt-editor.ts` -- in-editor prompt mode selector
- `uv.ts` -- helpers for uv-based Python workflows
- `files.ts` -- `/files` picker for git-tree and session files (reveal, open, edit, diff); force-enabled via a `+` entry (`-extensions/subagent.ts` is excluded to avoid clashing with the subagent package)

Skills (4 of 19):
- `github` -- interact with GitHub using the `gh` CLI (issues, PRs, runs, APIs)
- `native-web-search` -- trigger native web search with concise summaries and source URLs
- `uv` -- use `uv` for Python dependency management and script execution
- `web-browser` -- browser automation via Chrome/Chromium CDP

Themes: `-themes/nightowl.json` excludes upstream `nightowl` so it doesn't clash with this repo's
`nightowl-local`; other themes still load. Prompts are unfiltered (all load).