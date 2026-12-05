#!/usr/bin/env bash
# Package Windows build (compile + prepare + electron-builder dir).
# Usage: bash build/build.sh
set -e
cd "$(dirname "$0")/.."

echo "[build] npm run b (clean + compile + prepare-file)…"
npm run b

echo "[build] electron-builder --win dir --x64 (skip native rebuild)…"
npx electron-builder --win dir --x64 --config.npmRebuild=false

echo "[build] done. Output: dist/win-unpacked/"
