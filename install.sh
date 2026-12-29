#!/bin/bash
# For development: builds the board from this folder and installs it into ~/.yepgo. Running it again updates the app and keeps your cards.
# Just want to use Yepgo? See get.sh.
set -euo pipefail
cd "$(dirname "$0")"
[ "$(uname)" = Darwin ] || { echo "This installer is for macOS."; exit 1; }
NODE="$(command -v node || true)"
[ -n "$NODE" ] || { echo "Node.js not found. Install version 22.13 or newer."; exit 1; }
"$NODE" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' || { echo "Node.js 22.13 or newer is required, found $("$NODE" -v)."; exit 1; }
echo "Building…"
npm ci --silent --no-audit --no-fund
bash pack.sh
bash setup.sh dist/app "$("$NODE" -p process.execPath)"
