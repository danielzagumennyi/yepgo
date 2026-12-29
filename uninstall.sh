#!/bin/bash
# Stops the board and removes it from login items. Cards, files and backups stay in ~/.nodboard.
launchctl bootout "gui/$(id -u)/local.nodboard" 2>/dev/null
rm -f "$HOME/Library/LaunchAgents/local.nodboard.plist" "$HOME/.local/bin/nodboard"
echo "The board is off. Your data is still in ~/.nodboard."
