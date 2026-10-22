#!/usr/bin/env bash
# Git Bash / MSYS: detached Vite + Electron, then exits.
set -e
cd "$(dirname "$0")/.."
node build/restart.js
