#!/bin/bash
# Stops the board and removes the program. Cards, files and backups stay in ~/.yepgo.
main() {
  local LABEL="${YEPGO_LABEL:-local.yepgo}"
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
  rm -f "$HOME/Library/LaunchAgents/$LABEL.plist" "$HOME/.local/bin/yepgo"
  rm -rf "$HOME/.yepgo/app" "$HOME/.yepgo/node"
  echo "The board is removed. Your data is still in ~/.yepgo."
  echo "To remove the Claude Code plugin: claude plugin uninstall yepgo@yepgo"
}
main; exit
