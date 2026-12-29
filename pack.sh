#!/bin/bash
# Builds dist/app (what gets installed) and dist/release (what goes to a GitHub release).
set -euo pipefail
cd "$(dirname "$0")"
npm run build --silent >/dev/null
rm -rf dist/app dist/release; mkdir -p dist/app dist/release
cp -R dist/public dist/server.js dist/cli.js setup.sh uninstall.sh LICENSE dist/app/
node -p 'JSON.stringify({ type: "module", version: require("./package.json").version })' > dist/app/package.json
COPYFILE_DISABLE=1 tar --no-xattrs -czf dist/release/yepgo.tar.gz -C dist/app .
cp get.sh dist/release/
(cd dist/release && shasum -a 256 yepgo.tar.gz > yepgo.tar.gz.sha256)
