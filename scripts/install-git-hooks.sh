#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
hook="$root/githooks/commit-msg"
required_version="2.54"

installed_version="$(git version | sed -n 's/^git version \([0-9]*\.[0-9]*\).*/\1/p')"
if [ "$(printf '%s\n%s\n' "$required_version" "$installed_version" | sort -t. -k1,1n -k2,2n | head -1)" != "$required_version" ]; then
	echo "git $installed_version is too old: config-based hooks need git >= $required_version" >&2
	exit 1
fi

chmod +x "$hook"
git config --global hook.commit-authorship.event commit-msg
git config --global hook.commit-authorship.command "\"$hook\""
echo "registered $hook as a global commit-msg hook"
