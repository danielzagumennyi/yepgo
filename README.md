# Yepgo

A task board for you and your AI agent. The agent suggests tasks, asks questions and does the work. You decide what gets done, and only you can close a card.

![The board](docs/board.png)

## How it works

1. The agent puts an idea or a question on the board, with options if there are several.
2. You pick an option, write your own answer, or drop the card.
3. The agent takes only approved cards and works on them.
4. It hands the result in with a short report. You mark it done or send it back with a comment.

If the agent needs you to do something yourself, it creates a card in “My tasks”. When you finish, its own card becomes available again.

![A question with options](docs/card.png)

## What it can do

- Separate boards for the AI and for you, several projects in one place
- One click opens Claude with a card, or a batch of cards, ready to start or to discuss
- Images, videos and any other files on cards
- Reading and searching the project's Markdown files
- Access from a phone on your home network, off by default
- Two agents never take the same card
- Light and dark theme

Everything runs on your Mac. Yepgo has no accounts and sends no data anywhere. When you use it with an AI agent, the agent reads the cards it works on. More in [PRIVACY.md](PRIVACY.md).

## Install

You need a Mac with macOS 13.5 or newer. Paste this into Terminal:

```
curl -fsSL https://raw.githubusercontent.com/danielzagumennyi/yepgo/main/get.sh | bash
```

It installs the board, adds the plugin to Claude Code if you have it, and opens the board in your browser. The board starts at login. If your Mac has no suitable Node.js, the installer downloads a copy just for Yepgo. No admin password is needed.

Then open Claude Code in your project and say “add this project to the board”. After that, “take a task from the board”.

- **Update:** `yepgo update`. Your cards stay.
- **Remove:** `yepgo uninstall`. Your cards stay in `~/.yepgo`.
- **Without the plugin:** end the command with `bash -s -- --no-plugin`.
- **Another port:** end it with `YEPGO_PORT=4950 bash`.

If the terminal does not know the `yepgo` command, use `~/.local/bin/yepgo`.

## Other agents

Other agents can use the board as well: tell them to run `yepgo help`. The “Open in Claude” buttons need the Claude desktop app.

To add the Claude Code plugin by hand:

```
claude plugin marketplace add danielzagumennyi/yepgo
claude plugin install yepgo@yepgo
```

## Where your data is

In `~/.yepgo`:

- `yepgo.db`: cards
- `images`: attached files (images up to 20 MB, everything else up to 1 GB)
- `backups`: a daily copy of the database, the last 14 are kept; attached files are not included
- `yepgo.log`: the log

## Phone access

Turn it on in Settings. The connection is not encrypted, so use it only on a network you trust. If you turn the password off, anyone on that network can open and change the board.

## Development

You need Node.js 22.13 or newer. `npm ci`, `npm run build`, `npm test`. `bash install.sh` builds this folder and installs it. `bash pack.sh` makes the files for a release: `gh release create v1.2.3 dist/release/*`. The server is in `server/`, the interface in `web/`, the command for agents in `cli/`, the Claude Code plugin in `plugin/`.

## License

[MIT](LICENSE). Icons by [Hugeicons](https://hugeicons.com) (MIT). Yepgo is an independent project, not affiliated with Anthropic.
