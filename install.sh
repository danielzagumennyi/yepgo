#!/bin/bash
# Installs the board into ~/.nodboard and starts it at login. Running it again updates the app and keeps your cards.
set -euo pipefail
cd "$(dirname "$0")"
[ "$(uname)" = Darwin ] || { echo "This installer is for macOS."; exit 1; }
NODE="$(command -v node || true)"
[ -n "$NODE" ] || { echo "Node.js not found. Install version 22.13 or newer."; exit 1; }
"$NODE" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' || { echo "Node.js 22.13 or newer is required, found $("$NODE" -v)."; exit 1; }
NODE="$("$NODE" -p process.execPath)"
echo "Building…"
npm ci --silent --no-audit --no-fund
npm run build --silent >/dev/null
HOME_DIR="$HOME/.nodboard"; APP="$HOME_DIR/app"; LABEL=local.nodboard; PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
mkdir -p "$APP" "$HOME/Library/LaunchAgents" "$HOME/.local/bin"; chmod 700 "$HOME_DIR"
rm -rf "${APP:?}/public"
cp -R dist/public dist/server.js dist/cli.js "$APP/"; echo '{"type":"module"}' > "$APP/package.json"
cat > "$PLIST" <<X
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>$LABEL</string>
<key>ProgramArguments</key><array><string>$NODE</string><string>--disable-warning=ExperimentalWarning</string><string>$APP/server.js</string></array>
<key>EnvironmentVariables</key><dict><key>NODBOARD_DIR</key><string>$HOME_DIR</string></dict>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>10</integer>
<key>StandardOutPath</key><string>$HOME_DIR/nodboard.log</string><key>StandardErrorPath</key><string>$HOME_DIR/nodboard.log</string>
</dict></plist>
X
printf '#!/bin/bash\nexec "%s" "%s/cli.js" "$@"\n' "$NODE" "$APP" > "$HOME/.local/bin/nodboard"; chmod +x "$HOME/.local/bin/nodboard"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
for _ in 1 2 3 4 5; do launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null && break; sleep 1; done
for _ in $(seq 20); do curl -fs --noproxy '*' http://localhost:4850/api/state >/dev/null && OK=1 && break; sleep 0.5; done
[ -n "${OK:-}" ] || { echo "The board did not start. Log: $HOME_DIR/nodboard.log"; tail -5 "$HOME_DIR/nodboard.log" 2>/dev/null; exit 1; }
echo "Ready: http://localhost:4850"
case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) echo "To use the nodboard command, run: echo 'export PATH=\"\$HOME/.local/bin:\$PATH\"' >> ~/.zshrc and open a new terminal.";; esac
if [ -t 1 ]; then open http://localhost:4850; fi
