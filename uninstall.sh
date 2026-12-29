#!/bin/bash
# Stops the board and removes it from login items. Cards, files and backups stay in ~/.yepgo.
launchctl bootout "gui/$(id -u)/local.yepgo" 2>/dev/null
rm -f "$HOME/Library/LaunchAgents/local.yepgo.plist" "$HOME/.local/bin/yepgo"
echo "The board is off. Your data is still in ~/.yepgo."
