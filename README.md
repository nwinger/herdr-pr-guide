# PR guide for Herdr

A Herdr mod for code review: the pull requests that want you, and a guide through each one. `RECIPE.md` describes it.

![PR guide](preview.png)

## Install

Give your agent in Herdr this repository and say: "Add this mod." The agent follows the section "Layouts and mods other people made" in `~/.config/herdr-app/AGENTS.md`.

By hand:

1. Copy `mods/pr-guide/` to `~/.config/herdr-app/mods/pr-guide/`.
2. Run `herdr-app check ~/.config/herdr-app/mods/pr-guide`.
3. Open the command palette and run "Reviews: pull requests that want you".

## Before you install

- The mod runs `gh` and `claude` (Claude Code). Both must be installed and logged in.
- The mod sends the title, the description and the diff of each pull request that you open to the model, also for private repositories.
- The mod writes to GitHub only when you send a review, a reply or a resolve. These writes are not tested yet.
- `config.json` selects the model (`haiku`) and the Claude Code profile. `"claude_config_dir": null` uses your normal profile.
