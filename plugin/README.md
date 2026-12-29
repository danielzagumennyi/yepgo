# Yepgo plugin

Yepgo is a task board for you and your AI agent. Claude suggests tasks, asks questions and does the work. You decide what gets done, and only you close a card. This plugin teaches Claude Code how to use the board.

## Before you start

The plugin needs the free Yepgo board, which is a separate program. It runs on a Mac and installs with one command from the [main README](https://github.com/danielzagumennyi/yepgo#install). That command also adds this plugin to Claude Code.

To add only the plugin:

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

The plugin is one skill, a text file with instructions. It has no hooks and no MCP servers, and runs nothing in the background. When you ask Claude to work with the board, Claude runs the `yepgo` command on your Mac to read cards, take approved ones, ask you questions, attach files and hand work in. The command talks only to the board on the same Mac.

Your cards stay in `~/.yepgo`. Nothing is sent to the Yepgo developers. Claude reads the cards it works on, like anything else in your chat. More in the [privacy page](https://github.com/danielzagumennyi/yepgo/blob/main/PRIVACY.md).

## If something goes wrong

- **"Command not found":** the board is not installed, or `~/.local/bin` is not in your PATH. Claude also tries `~/.local/bin/yepgo`.
- **The board does not answer:** open http://localhost:4850. If the page does not load, run the install command again. Your cards stay.
- **"This folder does not belong to any project":** ask Claude to add this project to the board.

For anything else, [open an issue](https://github.com/danielzagumennyi/yepgo/issues).

Yepgo is an independent project, not affiliated with Anthropic.
