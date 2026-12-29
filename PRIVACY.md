# Privacy

This covers the Yepgo board and the Yepgo plugin for Claude Code.

Yepgo runs on your Mac. It has no accounts, no analytics and no server of ours. Nothing you put on the board is sent to the Yepgo developers.

## What is stored

The board keeps what you and your agent write on it: cards, comments, attached files, project names and folder paths, and your settings. If you write names or other personal details on a card, they are stored with it. The plugin itself stores nothing.

Everything is in `~/.yepgo` on your Mac and stays there until you delete it. A copy of the database is made every day and the last 14 are kept, so text you removed from the board can remain in those copies for a while. Uninstalling the board does not delete the folder; delete `~/.yepgo` yourself to remove everything.

## Who can see it

- **Your AI agent.** When an agent uses the board, it reads the cards it works on. With Claude, that text is handled by Anthropic under the terms and privacy policy of your Claude account. The "Open in Claude" buttons pass the card to the Claude app.
- **Devices on your network**, only if you turn on phone access. It is off by default. The connection is not encrypted, and if you turn the password off, anyone on that network can open and change the board.

## Downloads

The installer and `yepgo update` download files from GitHub, and Node.js from nodejs.org if your Mac needs it. Your cards are never part of that. The board does not check for updates by itself.

## Questions

Open an issue: https://github.com/danielzagumennyi/yepgo/issues. Issues are public, so leave private details out.
