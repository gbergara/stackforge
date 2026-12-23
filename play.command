#!/bin/bash
# Stackforge for Mac: double-click this file. It updates the game, then opens it at http://localhost:4173
cd "$(dirname "$0")" || exit 1
if ! command -v npm >/dev/null 2>&1; then
  echo "Node.js isn't installed yet. Get it from https://nodejs.org (the LTS button), then double-click this file again."
  open "https://nodejs.org"; read -r -p "Press Enter to close."; exit 1
fi
if command -v git >/dev/null 2>&1 && [ -d .git ]; then echo "Checking for a new version…"; git checkout -q -- package.json package-lock.json 2>/dev/null; git pull --ff-only || echo "Couldn't update (playing the version you have)."; fi
echo "Getting the game ready (the first time takes a minute)…"
npm install --no-audit --no-fund --loglevel=error && npm run play
read -r -p "The game has stopped. Press Enter to close."
