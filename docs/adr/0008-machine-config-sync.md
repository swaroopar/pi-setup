# 8. Machine config is synced by declared keys, from a public repo

## Status

Accepted (2026-12-12).

## Context

A second laptop should end up with the same pi setup after `npm run setup`. Besides packages, skills and hooks,
that means extension settings (pi-blackhole, pi-subagent-manager, pi-loop-police), a few pi files, and a fork of
pi-subagent-manager that is not published to npm yet. This repo is public. `~/.pi/agent/models.json` holds API keys
and an internal host, so it cannot live here.

## Decision

- `machine-config/home/` mirrors the home directory. `scripts/sync-machine-config.js` writes each file to the same
  path under `~/`, with `{{HOME}}` filled in.
- JSON files are merged: the repo wins only for the keys it declares, every other key stays. So the repo lists only the
  deliberate differences from a package's defaults, and settings that pi or its UIs write are not undone. Text files
  are overwritten whole.
- `models.json` is never committed. It is copied from `~/.pi-setup.local/models.json`, which sits outside the repo.
  `tests/no-secrets.test.ts` fails the test run when a tracked file holds an API key or token, or is named
  `models.json` or `auth.json`.
- pi-loop-police is configured through its `loop-police.json`. Its published code restarts the agent right inside the
  message handler, which pi 1.10 cancels, so the agent stays stopped after "Operation aborted". `machine-config/patches.json`
  lists text replacements that move the restart into an `agent_settled` handler and never cap the number of restarts.
  The script applies a patch again on every run, so a package update does not lose it. When the text is not found
  any more, it warns instead of failing.
- A fork is listed in `machine-config/forks.json`. The script clones it, moves a clean checkout to the remote branch (detached, so a rebased or force-pushed branch still works), builds it, and
  replaces the npm entry in `~/.pi/agent/settings.json` with the local path. A checkout with local changes is left alone.
  When the fork's change is released on npm, delete the entry and add the pinned package to the `packages` array of `machine-config/home/.pi/agent/settings.json`.

## Consequences

- The script is a deep module with one seam, `syncMachineConfig({ home, repoRoot, runCommand })`. Tests pass a temporary home and a
  recording `runCommand`.
- A key the repo declares cannot be changed locally for good: the next run sets it again.
- The other laptop needs `~/.pi-setup.local/models.json` copied over by hand.

## Update (2026-12-14)

The pi-subagent-manager fork was released upstream (1.19.0). `forks.json` is now empty and the package is listed in
`extensions/packages.json` as `npm:pi-subagent-manager`, so pi can show its updates.

The pi-loop-police patches are now code in the fork `swaroopar/pi-loop-police`, which pi loads as `git:github.com/swaroopar/pi-loop-police`
(`extensions/packages.json`), so pi can show its updates. `patches.json` is empty and `loop-police.json` is written into the git
package directory. A fork that needs no build is a git package; `forks.json` is only for forks that must be built.

`machine-config/retired-packages.json` lists sources that the script removes from `packages` in `~/.pi/agent/settings.json`, so a
machine set up before a move to a fork or back to npm does not load the same extension twice. It only edits the settings;
it does not run `pi remove` and does not delete files.

## Update (2026-12-16)

The package list lives in one place: the `packages` array of `machine-config/home/.pi/agent/settings.json`, in the same order
and with the same filters as on the machine. `extensions/packages.json` and `scripts/pi-package-filters.js` are gone; the sync
writes the array whole, so the filters come with it, and `scripts/install-packages.js` only installs the sources it lists.

Every remote source is pinned: `npm:<name>@<exact version>`, `git:<host/path>@<commit sha>`. pi does not move pinned packages
on update, so the harness changes only through a commit that changes a pin. Retired sources and fork replacements are matched
by package, ignoring the pinned version or ref, so `npm:a` also removes `npm:a@1.2.3`.

The subagent-manager settings use its `subagentExtensions: { allow, deny }` form with `$PI_CODING_AGENT_DIR` paths, as the
package writes them. The old array of absolute paths replaced that object on every sync.
