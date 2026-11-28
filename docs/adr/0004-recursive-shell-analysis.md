# 4. Shell analysis recurses into every nested command

## Status

Accepted (2026-11-28).

## Context

`policy/shell.ts` decided whether a shell command writes inside the repo. For `xargs` and
`find -exec` it only asked "is the inner command a shell, `git`, `rm`...?" and answered "unknown
write" for any shell. A read-only `find | xargs -I{} sh -c 'unzip -l ... | grep ...'` therefore
triggered the grill-me gate.

## Decision

- Every construct that runs another command analyzes that command with the same rules:
  - `sh -c` (also `-lc`, `-ec`), `bash -c`, `eval`, `watch` (its string is a script);
  - `xargs` and every `find -exec/-execdir/-ok/-okdir`;
  - `$(...)`, backticks, `<(...)` and `>(...)`.
- Prefix wrappers `timeout`, `nice`, `ionice`, `stdbuf` are stripped from a table
  (`COMMAND_WRAPPERS`) that says which options and leading operands to skip. `sudo`, `env`,
  `nohup` and `time` are stripped as before.
- Placeholders mean the real target is unknown: a target containing `{}` (or a custom `xargs -I`
  string) is "unknown write". Through `xargs`/`find`, only allow-listed read-only commands pass
  (`git` read subcommands, `sed` without `-i`, scripts without write patterns); known writers
  and `eval`/`watch` as xargs payloads are "unknown write".
- Through `xargs`/`find`, a command name that is dynamic, `{}` or a custom placeholder is
  "unknown write", and so is any `python`.
- `sed` is read-only only without `-i`, `-f`/`--file`, and without write or execute commands
  (`w`, `e`, `s///w`, `s///e`).
- `git` is read-only only for log, status, diff, show, ls-files, ls-tree, rev-parse, rev-list,
  blame, grep, describe, cat-file and shortlog, and without `-o`, `-O`, `--output`, `--open-files-in-pager`.
- `ksh`, `fish` and `ash` count as shells; `xargs -J` counts as a custom placeholder.
- Python inline code is checked for `subprocess` and `os.system`-style calls as well as file writes.
- Anything that can't be parsed (dynamic script, missing argument) stays "unknown write".

## Out of scope

Scripts fed on stdin (`echo 'rm x' | sh`), compound keywords (`if`, `for`, `{ }`), `find -fprint*`, and inline code in other interpreters (`node -e`, `ruby -e`, `perl -e`, `awk 'system()'`). Only
Python and `sed` have write-pattern checks.
