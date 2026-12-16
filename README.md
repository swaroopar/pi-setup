# pi-setup

Personal [pi](https://buildwithpi.ai/) coding agent setup: skills, extensions, workflows, and
project instructions, structured so a vanilla pi install can pick them all up in one shot.

Modeled on [mitsuhiko/agent-stuff](https://github.com/mitsuhiko/agent-stuff) (published as the
`mitsupi` npm package), which uses the same `package.json` `"pi"` field convention.

## Layout

- `skills/` — slash-command skills (`SKILL.md` + supporting files), copied to `~/.claude/skills/` and
  `~/.agents/skills/` by `scripts/install-skills.sh` (pi loads them from the latter). Currently: `planner`, `beader`, `shipper`, `dependabot`, `delete-comments`, `naming-analyzer` (vendored from softaworks/agent-toolkit), `grill-me`,
  `grilling`, `improve-codebase-architecture` (vendored from mattpocock/skills, see each `SOURCE.md`; `shipper` and `dependabot` share
  `skills/lib/monitor-mr-github.sh`/`monitor-mr-gitlab.sh` for watching MR/PR CI status — see
  `skills/lib/README.md`). See `scripts/README.md`.
- `policy/` — the agent guard rules, written once in TypeScript and shared by both harnesses:
  - `require-skills.ts` — stops `git commit`, pushes back on finishing a turn until the required
    skills (listed in `AGENTS.md`) ran on the current branch, and stops changes before `grill-me`
    (see below). A stopped call asks the user, who can allow it once;
  - `no-comments.ts` — refuses (no prompt) edits that add new code comments (existing ones stay; tool
    directives like `eslint-disable` are allowed);
  - `no-auto-workflow.ts` — refuses (no prompt) any `workflow` tool call unless the turn started from
    `/workflows run`;
  - `workspace.ts` — the git facts the rules need (branch window start, newest change, repo root);
  - `files.ts` — reading the current file content for comparisons.
- `extensions/` — custom extension **source ported into this repo**, also declared via the `"pi"`
  field (`./extensions/*.ts`). Currently: `time-budget.ts` (30-minute time budget with elapsed-time signal and handover for subagents), `spawn-gate.ts` (blocks worker subagent spawns whose task is not small and structured), `harness-stamp.ts` (records the harness version in each session for pi-distill), and `require-skills.ts`, `no-comments.ts`, `no-auto-workflow.ts` — thin pi adapters over
  `policy/`; `extensions/lib/` holds their shared edit-input parsing and the confirm gate, and is not loaded as
  an extension.
- `hooks/` — thin Claude Code adapters over `policy/` (`require-skills.ts`, `no-comments.ts`), run as
  `node hooks/<name>.ts` (Node >= 23.6 runs TypeScript directly; `hooks/lib/` holds the shared
  Claude hook I/O). Registered **globally** in `~/.claude/settings.json` by
  `scripts/install-claude-guards.mjs` (part of `npm run setup`), pointing at this checkout and pinned
  to the Node binary that ran the installer. A hook that crashes on a tool call asks the user
  with the error; a crash elsewhere (or a hook that fails to load) blocks, except
  `guards-question.ts`, which lets the message through so you are never locked out.
- `policy/guards-switch.ts` + `scripts/guards.ts` + `extensions/guards.ts` — one on/off switch per
  session for all guards: `/guards on`, `/guards no-grill` (guards on, `grill-me` not required),
  `/guards off`, no restart. It only affects the session it
  runs in. A new session asks first: pi shows two pop-ups at start (guards on/off, then grill-me yes/no); Claude Code holds your
  first message (`hooks/guards-question.ts`, a UserPromptSubmit hook) until you type `/guards on`,
  `/guards no-grill` or `/guards off`. Non-interactive runs (pi print mode, `claude -p`) aren't asked; the guards
  are on. Claude Code reads the `/guards` commands from the session transcript; pi stores them as
  `guards-switch` session entries. See
  `docs/adr/0007-per-session-guards-switch.md`.
- `tests/` — `npm test` (`node --test`): rule tests as case tables, plus adapter tests against
  temporary git repos.
- `machine-config/home/.pi/agent/settings.json` `packages` / `scripts/install-packages.js` — the one
  list of pi packages (npm/GitHub packages **installed as-is**, plus this repo), each pinned to an exact
  version or commit, bulk-installed via `pi install <source>`.
- `themes/` — pi themes, also declared via the `"pi"` field. Currently: `nightowl-local` (a renamed copy of
  [mitsuhiko/agent-stuff](https://github.com/mitsuhiko/agent-stuff/blob/main/themes/nightowl.json)).
- `workflows/` — `Workflow` tool scripts. **Not** part of the `"pi"` package field — pi loads saved
  workflows from `~/.pi/workflows/saved/*.json` at the user level, so these are materialized there
  by `scripts/generate-workflow-json.js` instead of being declared in `package.json`.
- `AGENTS.md` — project-level instructions pi auto-loads (`CLAUDE.md` imports it for Claude Code).
  Holds the required-skills order.
- `machine-config/` — config that `scripts/sync-machine-config.js` writes under `~/`: `home/` mirrors the home
  directory (`{{HOME}}` is filled in), `patches.json` lists package text patches, `forks.json` lists forked packages to clone and build. `models.json` holds
  API keys, is never committed, and is copied from `~/.pi-setup.local/models.json` if present.
- `docs/adr/` — architecture decision records.

### How `require-skills` decides

- Window start: where the branch split from the remote default branch (`git merge-base HEAD
  origin/HEAD`, then `origin/main`, `origin/master`; else HEAD's commit time). Commits and amends
  inside the task keep the history; a new branch or a push to the default branch resets it.
- "Changed" = tracked files with uncommitted changes, untracked files modified after the window
  start (old `.DS_Store`-style leftovers are ignored), or edit-tool calls on files inside the repo
  (edits elsewhere, like `~/.pi/agent/settings.json`, don't count).
- Last edit time = newest mtime of those files / last edit-tool call.
- Skill calls that errored or were refused don't count.
- A workflow or sub-agent named after a required skill counts as that skill
  (`code-review-session-diff` → `code-review`).
- Pass when every required skill ran inside the window **and** `code-review` ran after the
  last edit.
- Blocks `git commit` (also `rtk git commit`) and pushes back once per prompt when finishing.
- A blocked tool call asks you first (Claude Code permission prompt, pi confirm dialog). One allow
  lets that one call through. Where nobody would see a prompt (pi without a UI, Claude Code in
  `bypassPermissions` mode) it denies. A no-comments or no-auto-workflow rule hit never asks; a crash of require-skills or no-comments does.
- Finishing is **not** pushed back when a skill that asks the user (`grill-me`, `grilling`,
  `codebase-design`, `improve-codebase-architecture`) ran in that turn: it may be waiting on the
  user's answers. `naming-analyzer` and `code-review` don't count, so a skipped `naming-analyzer`
  is still pushed back.
- Before any change: edit tools on files inside the repo, and shell commands that write inside the
  repo, are blocked until `grill-me` ran **and** the user replied after it. `policy/shell.ts` works
  out each command's targets (redirects, `tee`, `mv`, `cp`, `rm`, `touch`, `mkdir`, `ln`, `sed -i`,
  `perl -i`, git write commands), following `cd <dir> &&`, `git -C <dir>`, `~` and `$HOME`. Writes
  that only touch paths outside the repo are allowed. When targets can't be known (other
  variables, `patch`, inline Python with write calls), the command counts as writing the repo.
  `python3 script.py` is not inspected.
- Commits are gated only when they target this repo; `cd ../other && git commit` is not.
- Any uncommitted tracked file counts, including your own unrelated work in progress.
- Why it works this way: `docs/adr/0001-require-skills-window.md`.

## Install on a vanilla pi setup

Clone this repo, then run the one command:

```bash
npm run setup
```

That's `package.json`'s `scripts.setup`, which chains all seven underlying steps:

```bash
# 1. Register this repo as a pi package (its extensions; step 3 filters its skills out)
pi install .

# 2. Bulk-install the pinned npm/GitHub packages declared in machine-config/home/.pi/agent/settings.json
node scripts/install-packages.js

# 3. Write the machine config (extension settings, global rules) into ~/.pi/
#    -- see machine-config/ and docs/adr/0008-machine-config-sync.md
node scripts/sync-machine-config.js

# 4. Materialize the saved workflows (separate mechanism, see workflows/README.md)
node scripts/generate-workflow-json.js

# 5. Copy skills/ into the flat skill directories Claude Code / pi load from directly
scripts/install-skills.sh

# 6. Register the Claude Code hooks, turn off Claude's commit/PR attribution, install /guards (global)
node scripts/install-claude-guards.mjs

# 7. Register githooks/commit-msg as a global git hook (all repos, needs git >= 2.54)
scripts/install-git-hooks.sh
```

Step 7 blocks any commit whose author or committer is not your `git config user.name` and
`user.email`, or whose message has a `*-by:` trailer (`Co-authored-by`, `Signed-off-by`,
`Assisted-by`, ...) that isn't exactly your name and email, or a "Generated with
Claude/Copilot/..." line. It uses git's config-based hooks (`hook.<name>.command`), so each
repo's own `.git/hooks/commit-msg` still runs too; `core.hooksPath` is left alone.

Step 1 registers this checkout's path in the `packages` array in `~/.pi/agent/settings.json` —
the same way `git:github.com/mitsuhiko/agent-stuff` shows up there today (use `pi install
git:github.com/<your-github-user>/pi-setup` instead if you'd rather pi manage its own clone under
`~/.pi/agent/git/` than point at this working copy). From then on, every pi session loads
`extensions/` from this repo automatically. Its `skills/` are filtered out of the package entry
(`"skills": []`, written by step 3), because step 5 already gives pi the same skills through
`~/.agents/skills/`, and loading both makes pi warn about duplicate skills. Re-running setup
resets that entry's filters, so don't hand-edit them with `pi config`. `pi update` pulls future
changes; `pi remove <source>` uninstalls it. Filters of the other packages are set in the repo too:
a `pi config` change lasts only until the next setup.

Step 2 reads the `packages` array of `machine-config/home/.pi/agent/settings.json` — the only
package list, in the same order and with the same resource filters as `~/.pi/agent/settings.json` —
and runs `pi install <source>` for each npm:/git: source that `pi list` does not show exactly. Every
source is pinned: `npm:<name>@<version>` or `git:<host/path>@<commit sha>`. pi does not move pinned
packages on `pi update`, so a package changes only when a commit changes its pin. To upgrade one,
change its version or sha there and re-run setup. Step 3 then writes the whole array, filters
included (e.g. `git:github.com/mitsuhiko/agent-stuff` filtered down to some of its extensions and
skills, this repo's own entry set to `"skills": []`), into `~/.pi/agent/settings.json` — see
`extensions/README.md`. No `pi config` TUI step needed.

Step 3 writes the machine config: `machine-config/home/` mirrors the home directory (`{{HOME}}` is filled in) and holds
the extension settings, global rules and a few pi files, merged so the repo wins only for the keys it declares;
`machine-config/patches.json` lists text replacements applied to installed package files;
`machine-config/forks.json` lists forked packages to clone, build and put in `~/.pi/agent/settings.json`;
`machine-config/retired-packages.json` lists package sources to remove from it. API keys are
never in the repo: `models.json` is copied from `~/.pi-setup.local/`. See `docs/adr/0008-machine-config-sync.md`.

Step 4 is separate because saved `Workflow` definitions aren't a `"pi"`-field resource type — no
installed package declares a `"workflows"` key; `~/.pi/workflows/saved/` is user state, not
package content. See `scripts/README.md` for details.

Step 5 is how both harnesses get the skills: pi through `~/.agents/skills/` (`package.json` still
lists them under `"pi"`, but its `packages` entry filters them out), and Claude Code, which has no
package mechanism at all, through `~/.claude/skills/`. `scripts/install-skills.sh` copies every entry under `skills/` (including
the non-skill `lib/` helper directory) into `~/.claude/skills/` and `~/.agents/skills/` — the latter
a cross-harness convention `pi` live-loads unconditionally every session alongside its own package
mechanism, and one that's also managed by a separate skill-installer tool on this machine (it has
its own `~/.agents/.skill-lock.json`); this script writes plain directories there rather than going
through that tool, so these entries won't show up in its lock file. See `scripts/README.md` for
details.

`npm run setup` is idempotent — re-run it any time to pick up new skills, new or re-pinned
packages, or new/changed workflow files.

## Status

- [x] Workflows (`bead_shipper`, `bead_shipper_batch`)
- [x] Skills (`planner`, `beader`, `shipper`, `dependabot`, `delete-comments`, `naming-analyzer`, `grill-me`, `grilling`, `improve-codebase-architecture`)
- [x] Extensions installed from npm/GitHub (pinned in `machine-config/home/.pi/agent/settings.json` + `install-packages.js`)
- [x] Extensions ported into this repo (`require-skills.ts`, `no-comments.ts`, `no-auto-workflow.ts`)
- [x] Theme (`nightowl-local`)
- [x] `AGENTS.md` (required-skills order)
