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
- pi-loop-police is configured only through its `loop-police.json`. Its source is not patched, because the patch would
  be lost on every package update.
- A fork is listed in `machine-config/forks.json`. The script clones it, fast-forwards a clean checkout, builds it, and
  replaces the npm entry in `~/.pi/agent/settings.json` with the local path. A checkout with local changes is left alone.
  When the fork's change is released on npm, delete the entry and add the package to `extensions/packages.json`.

## Consequences

- The script is a deep module with one seam, `syncMachineConfig({ home, repoRoot, runCommand })`. Tests pass a temporary home and a
  recording `runCommand`.
- A key the repo declares cannot be changed locally for good: the next run sets it again.
- The other laptop needs `~/.pi-setup.local/models.json` copied over by hand.
