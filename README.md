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

You need a Mac and Node.js 22.13 or newer.

```
git clone https://github.com/danielzagumennyi/yepgo.git
cd yepgo
bash install.sh
```

The board opens at http://localhost:4850 and starts at login. To update, run `git pull` and `bash install.sh` again; your cards stay. To remove it, run `bash uninstall.sh`; your data stays in `~/.yepgo`.

Then open Settings on the board and add a project: a name and the folder it lives in.

## Teach Claude to use it

Install the plugin in Claude Code:

```
claude plugin marketplace add danielzagumennyi/yepgo
claude plugin install yepgo@yepgo
```

Now tell Claude “take a task from the board”.

Other agents can use the board as well: tell them to run `yepgo help`. The “Open in Claude” buttons need the Claude desktop app.

## Where your data is

In `~/.yepgo`:

- `yepgo.db`: cards
- `images`: attached files (images up to 20 MB, everything else up to 1 GB)
- `backups`: a daily copy of the database, the last 14 are kept; attached files are not included
- `yepgo.log`: the log

## Phone access

Turn it on in Settings. The connection is not encrypted, so use it only on a network you trust. If you turn the password off, anyone on that network can open and change the board.

## Development

`npm ci`, `npm run build`, `npm test`. The server is in `server/`, the interface in `web/`, the command for agents in `cli/`, the Claude Code plugin in `plugin/`.

## License

[MIT](LICENSE). Icons by [Hugeicons](https://hugeicons.com) (MIT). Yepgo is an independent project, not affiliated with Anthropic.
