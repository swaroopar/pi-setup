#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLAUDE_DIR="$HOME/.claude"
SETTINGS="$CLAUDE_DIR/settings.json"
STATUSLINE_TARGET="$CLAUDE_DIR/statusline-command.sh"

command -v jq >/dev/null || brew install jq

mkdir -p "$CLAUDE_DIR"
install -m 755 "$SCRIPT_DIR/statusline-command.sh" "$STATUSLINE_TARGET"

[ -f "$SETTINGS" ] || echo '{}' >"$SETTINGS"
[ -f "$SETTINGS.bak" ] || cp "$SETTINGS" "$SETTINGS.bak"

merged_settings="$(mktemp)"
jq '.statusLine = {"type": "command", "command": "bash ~/.claude/statusline-command.sh"}' "$SETTINGS" >"$merged_settings"
mv "$merged_settings" "$SETTINGS"

echo "Done. Restart Claude Code. Backup: $SETTINGS.bak"
