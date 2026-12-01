# 6. Commits carry only the user's identity

## Status

Accepted (2026-12-01)

## Context

Agents add `Co-Authored-By: Claude ...` and "Generated with ..." lines to commits. The user wants
every commit, in every repo on the machine, to name only them: no Claude, Copilot or other bot.

## Decision

- `githooks/commit-msg` is one `sh` file (POSIX plus `env -u`, which macOS and GNU have). It rejects a commit when:
  - the author or committer is not the identity git builds from config (`git var
    GIT_AUTHOR_IDENT` / `GIT_COMMITTER_IDENT` with the env overrides unset), compared
    case-insensitively;
  - any `*-by:` trailer (`Co-authored-by`, `Signed-off-by`, `Assisted-by`, ...) is not exactly that `Name <email>`;
  - a line starts with an optional emoji and "Generated with/by" an AI tool.
  Lines starting with `#`, and the `git commit -v` diff below the scissors line, are ignored,
  as git's default editor cleanup strips them. With `-m`/`-F` or a custom `core.commentChar`
  such lines are kept unchecked; agent trailers never start with `#`, so that gap is accepted.
- It blocks every other identity, humans included, not just known bots: a list of bots is never
  complete, and "only my name" is the rule.
- `scripts/install-git-hooks.sh` registers it with git's config-based hooks
  (`git config --global hook.commit-authorship.{event,command}`, git >= 2.54), not
  `core.hooksPath`. `core.hooksPath` would turn off every repo's own `.git/hooks`; config hooks run
  next to them. The installer fails on older git instead of writing config git ignores.
- `scripts/install-claude-guards.mjs` sets `attribution: { commit: "", pr: "" }` in
  `~/.claude/settings.json`, so Claude Code stops adding the lines the hook would reject.

## Consequences

- `git commit --amend` on someone else's commit, and human co-author lines, are rejected.
  Bypass once with `git commit --no-verify`.
- The global config points at this checkout. Moving or deleting it breaks commits in every repo
  until `scripts/install-git-hooks.sh` is re-run from the new place.
