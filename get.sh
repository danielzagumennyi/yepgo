#!/bin/bash
# Installs or updates Yepgo: curl -fsSL https://raw.githubusercontent.com/danielzagumennyi/yepgo/main/get.sh | bash
# Everything goes into ~/.yepgo. No admin rights needed. Cards stay when you run it again.
# Options: “| bash -s -- --no-plugin” leaves Claude Code alone, “| YEPGO_PORT=4950 bash” picks another port.
set -euo pipefail
NODE_VERSION=v24.24.0
NODE_ARM64=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14
NODE_X64=584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272
REPO=danielzagumennyi/yepgo
FROM="${YEPGO_FROM:-https://github.com/$REPO/releases/latest/download}"
TMP=""
say() { echo "$*"; }
die() { echo "$*" >&2; exit 1; }
# node:sqlite works without a flag since 22.13
good() { [ -x "$1" ] && "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' </dev/null >/dev/null 2>&1; }
check() { echo "$2  $1" | shasum -a 256 -c - >/dev/null 2>&1 || die "The download is damaged: $(basename "$1"). Try again."; }

find_node() {
  local own="$HOME/.yepgo/node/bin/node" sys arch sum name
  if good "$own"; then NODE="$own"; return; fi
  sys="$(command -v node || true)"
  if [ -n "$sys" ] && good "$sys"; then NODE="$("$sys" -p process.execPath </dev/null)"; return; fi
  case "$(uname -m)" in arm64) arch=arm64 sum=$NODE_ARM64;; x86_64) arch=x64 sum=$NODE_X64;; *) die "This Mac is not supported: $(uname -m).";; esac
  name="node-$NODE_VERSION-darwin-$arch"
  say "Downloading Node.js, about 50 MB. It is only for Yepgo and stays in ~/.yepgo…"
  curl -fL --progress-bar "https://nodejs.org/dist/$NODE_VERSION/$name.tar.gz" -o "$TMP/node.tar.gz" || die "Could not download Node.js. Check the connection and try again."
  check "$TMP/node.tar.gz" "$sum"
  mkdir -p "$TMP/node" "$HOME/.yepgo"; chmod 700 "$HOME/.yepgo"
  tar -xzf "$TMP/node.tar.gz" -C "$TMP/node" --strip-components 1 "$name/bin/node" "$name/LICENSE"
  good "$TMP/node/bin/node" || die "Node.js does not run on this version of macOS. macOS 13.5 or newer is needed."
  rm -rf "$HOME/.yepgo/node"; mv "$TMP/node" "$HOME/.yepgo/node"
  NODE="$own"
}

# The plugin is a nice extra: the board works without it, so nothing here stops the installation.
plugin() {
  local claude list
  claude="$(command -v claude || true)"; [ -n "$claude" ] || { [ -x "$HOME/.local/bin/claude" ] && claude="$HOME/.local/bin/claude"; } || true
  if [ -z "$claude" ]; then say "Claude Code was not found. To add the plugin later, run: claude plugin install yepgo --marketplace $REPO"; return 0; fi
  list="$("$claude" plugin list --json </dev/null 2>/dev/null || true)"
  if echo "$list" | grep -q '"yepgo@yepgo"'; then
    { "$claude" plugin marketplace update yepgo && "$claude" plugin update yepgo@yepgo; } </dev/null >/dev/null 2>&1 && say "The Claude Code plugin is up to date." || say "Could not update the Claude Code plugin. The board itself is fine."
  elif echo "$list" | grep -q '"yepgo@'; then say "The Claude Code plugin is already installed."
  elif { "$claude" plugin marketplace add "$REPO" && "$claude" plugin install yepgo@yepgo; } </dev/null >/dev/null 2>&1; then say "Added the plugin to Claude Code."
  else say "Could not add the Claude Code plugin. To try again: claude plugin install yepgo --marketplace $REPO"; fi
}

main() {
  local PLUGIN=1 NODE="" NEW=1 out url a
  for a in "$@"; do case "$a" in --no-plugin) PLUGIN="";; *) die "Unknown option: $a";; esac; done
  [ "$(uname)" = Darwin ] || die "Yepgo works only on a Mac for now."
  [ "$(id -u)" != 0 ] || die "Run this without sudo."
  [ ! -e "$HOME/.yepgo/yepgo.db" ] || NEW=""
  TMP="$(mktemp -d "${TMPDIR:-/tmp}/yepgo.XXXXXX")"; trap 'rm -rf "${TMP:?}"' EXIT
  say "Downloading Yepgo…"
  curl -fsSL "$FROM/yepgo.tar.gz" -o "$TMP/yepgo.tar.gz" && curl -fsSL "$FROM/yepgo.tar.gz.sha256" -o "$TMP/sum" || die "Could not download Yepgo. Check the connection and try again."
  check "$TMP/yepgo.tar.gz" "$(cut -d' ' -f1 "$TMP/sum")"
  mkdir "$TMP/app"; tar -xzf "$TMP/yepgo.tar.gz" -C "$TMP/app"
  find_node
  out="$(bash "$TMP/app/setup.sh" "$TMP/app" "$NODE" </dev/null)" || die "$out"
  [ -z "$PLUGIN" ] || plugin
  say ""; say "$out"
  if [ -n "$NEW" ]; then
    say "Next: open Claude Code in your project and say “add this project to the board”."
    url="${out##*Ready: }"
    if [ -t 1 ]; then open "$url" || true; fi
  fi
  case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) say "To type yepgo in the terminal yourself, run this once: echo 'export PATH=\"\$HOME/.local/bin:\$PATH\"' >> ~/.zshrc";; esac
}
main "$@"
