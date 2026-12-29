# Yepgo plugin

Yepgo is a task board for you and your AI agent. Claude suggests tasks, asks questions and does the work. You decide what gets done, and only you close a card. This plugin teaches Claude Code how to use the board.

## Before you start

The plugin works with the Yepgo board, a free open-source program that runs on your Mac. You install the board yourself; the plugin never installs anything. The code and the instructions are in the [Yepgo repository](https://github.com/danielzagumennyi/yepgo). Without the board, the plugin only tells you that it is missing.

To install the plugin:

```
/plugin install yepgo --marketplace danielzagumennyi/yepgo
```

## Try it

- "Add this project to the board."
- "Take a task from the board."
- "Put this idea on the board with two options so I can choose."
- "Finish card 12 and hand it in with a short report."
- "What is waiting for me on the board?"

## What it does

The plugin is one skill: a text file with instructions, all of them in this folder. It has no hooks, no scripts and no MCP servers, and runs nothing in the background.

When you ask Claude to work with the board, Claude runs the `yepgo` command to:

- read your cards and take the ones you approved;
- suggest tasks, ask you questions and add comments;
- attach files and hand work in for your review;
- add a project folder to the board, when you ask for it.

The command talks only to the board on the same Mac, at `127.0.0.1`. It uses no API keys and no accounts.

## Your data

Your cards stay in `~/.yepgo` on your Mac. Nothing is sent to the Yepgo developers. Claude reads the cards it works on, like anything else in your chat. More in the [privacy page](https://github.com/danielzagumennyi/yepgo/blob/main/PRIVACY.md).

## If something goes wrong

- **"Command not found":** the board is not installed, or `~/.local/bin` is not in your PATH. Claude also tries `~/.local/bin/yepgo`.
- **The board does not answer:** open http://localhost:4850 and see if the page loads. If not, reinstall the board. Your cards stay.
- **"This folder does not belong to any project":** ask Claude to add this project to the board.

For anything else, [open an issue](https://github.com/danielzagumennyi/yepgo/issues).

Yepgo is an independent project, not affiliated with Anthropic.
