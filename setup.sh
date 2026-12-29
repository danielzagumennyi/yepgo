#!/bin/bash
# Puts a built board into ~/.yepgo and starts it at login. Called by get.sh and install.sh: setup.sh <folder with the build> <path to node>
# To use another port, set YEPGO_PORT; it is remembered for later updates.
set -euo pipefail
main() {
  local SRC="$1" NODE="$2" DIR="$HOME/.yepgo" LABEL="${YEPGO_LABEL:-local.yepgo}" OK="" ENVS=""
  local APP="$DIR/app" PLIST="$HOME/Library/LaunchAgents/$LABEL.plist" BIN="$HOME/.local/bin/yepgo"
  local PORT="${YEPGO_PORT:-$(/usr/libexec/PlistBuddy -c 'Print :EnvironmentVariables:YEPGO_PORT' "$PLIST" 2>/dev/null || true)}"
  PORT="${PORT:-4850}"
  [[ "$PORT" =~ ^[0-9]+$ ]] || { echo "YEPGO_PORT must be a number."; exit 1; }
  mkdir -p "$DIR" "$HOME/Library/LaunchAgents" "$HOME/.local/bin"; chmod 700 "$DIR"
  rm -rf "$HOME/.yepgo/app.new"; mkdir "$APP.new"
  cp -R "$SRC/public" "$SRC/server.js" "$SRC/cli.js" "$SRC/package.json" "$SRC/uninstall.sh" "$APP.new/"
  rm -rf "$HOME/.yepgo/app"; mv "$APP.new" "$APP"
  cat > "$PLIST" <<X
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>$LABEL</string>
<key>ProgramArguments</key><array><string>$NODE</string><string>--disable-warning=ExperimentalWarning</string><string>$APP/server.js</string></array>
<key>EnvironmentVariables</key><dict><key>YEPGO_DIR</key><string>$DIR</string><key>YEPGO_PORT</key><string>$PORT</string></dict>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>10</integer>
<key>StandardOutPath</key><string>$DIR/yepgo.log</string><key>StandardErrorPath</key><string>$DIR/yepgo.log</string>
</dict></plist>
X
  [ "$PORT" = 4850 ] || ENVS="export YEPGO_PORT=$PORT"
  printf '#!/bin/bash\n%s\nexec "%s" "%s/cli.js" "$@"\n' "$ENVS" "$NODE" "$APP" > "$BIN"; chmod +x "$BIN"
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  for _ in 1 2 3 4 5; do launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null && break; sleep 1; done
  for _ in $(seq 20); do
    if curl -fs --noproxy '*' "http://localhost:$PORT/api/state" 2>/dev/null | grep -q '"projects"'; then OK=1; break; fi; sleep 0.5
  done
  if [ -z "$OK" ]; then
    echo "The board did not start. Log: $DIR/yepgo.log"; tail -5 "$DIR/yepgo.log" 2>/dev/null || true
    echo "If port $PORT is taken by another program, install with another one: put YEPGO_PORT=4950 before “bash”."; exit 1
  fi
  echo "Ready: http://localhost:$PORT"
}
main "$@"
