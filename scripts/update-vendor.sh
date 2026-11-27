#!/usr/bin/env bash
# SQLite-wasm を web/vendor/ にコピーする(配信物は自己完結させ、CDN には依存しない)
set -euo pipefail
cd "$(dirname "$0")/.."
npm install --no-audit --no-fund
mkdir -p web/vendor/sqlite
cp node_modules/@sqlite.org/sqlite-wasm/dist/index.mjs node_modules/@sqlite.org/sqlite-wasm/dist/sqlite3.wasm web/vendor/sqlite/
echo "vendor を更新しました: $(grep '"version"' node_modules/@sqlite.org/sqlite-wasm/package.json)"
