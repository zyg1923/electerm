#!/usr/bin/env bash
# Fast start (reuse Vite/Electron if already up). Full restart: build/restart.sh
set -e
cd "$(dirname "$0")/.."
node build/start.js
