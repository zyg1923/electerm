#!/usr/bin/env bash
# Start / hard restart: stop then start Vite + Electron (detached).
# Usage: bash build/restart.sh
set -e
cd "$(dirname "$0")/.."
node build/restart.js
