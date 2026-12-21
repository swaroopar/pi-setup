# Claude Code status line

Shows model, cost, context used and prompt-cache stats.

```bash
bash others/claude-statusline/install.sh
```

Installs `jq` (Homebrew) if missing, copies the script to `~/.claude/`, and sets `statusLine` in
`~/.claude/settings.json` (backup saved as `settings.json.bak`).
