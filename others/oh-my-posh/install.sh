#!/usr/bin/env bash
set -euo pipefail

THEME_URL="https://raw.githubusercontent.com/JanDeDobbeleer/oh-my-posh/refs/heads/main/themes/atomic.omp.json"
ZSHRC="$HOME/.zshrc"
MARKER="oh-my-posh init zsh"

command -v brew >/dev/null || /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

brew list --formula oh-my-posh >/dev/null 2>&1 || brew install oh-my-posh
brew list --cask ghostty >/dev/null 2>&1 || brew install --cask ghostty
brew list --cask font-meslo-lg-nerd-font >/dev/null 2>&1 || brew install --cask font-meslo-lg-nerd-font

touch "$ZSHRC"
if ! grep -q "$MARKER" "$ZSHRC"; then
	cat >>"$ZSHRC" <<EOF

if [ "\$TERM_PROGRAM" != "Apple_Terminal" ]; then
	eval "\$(oh-my-posh init zsh --config $THEME_URL)"
fi
EOF
fi

echo "Done. Open a new Ghostty window."
