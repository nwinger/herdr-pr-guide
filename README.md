# PR guide for Herdr

A Herdr mod for code review: the pull requests that want you, and a guide through each one. `RECIPE.md` describes it.

![PR guide](preview.png)

## Install

Give your agent in Herdr this repository and say: "Add this mod." The agent follows the section "Layouts and mods other people made" in `~/.config/herdr-app/AGENTS.md`.

By hand:

1. Copy `mods/pr-guide/` to `~/.config/herdr-app/mods/pr-guide/`.
2. Run `herdr-app check ~/.config/herdr-app/mods/pr-guide`.
3. Open the command palette and run "Reviews: pull requests that want you".

## Update

Give your agent in Herdr this repository and say: "Update this mod."

By hand:

1. Run `git pull` in your clone of this repository.
2. Run `rsync -a --exclude config.json mods/pr-guide/ ~/.config/herdr-app/mods/pr-guide/`. This keeps your own `config.json`.
3. Run `herdr-app check ~/.config/herdr-app/mods/pr-guide`.

Herdr reloads the mod when its files change. You do not have to restart Herdr. Do not copy the folder with `cp -r`: that replaces your `config.json`.

## The guide view

The guide shows the points of a pull request without code. Code opens only when you ask for it.

- Two layouts: `Outline` shows all points in one column, `One point` shows one point in large type. The control in the top bar, or the key `v`, changes the layout.
- `j` and `k` select a point. `r` agrees with it. `enter` opens and closes its code.
- `g` starts an agent in a new tab with the selected point as its task. The agent reads the diff and does not change files.
- A point that you asked an agent about shows `?`. `u` takes the mark away. `r` agrees and also takes it away.

## Before you install

- The mod runs `gh` and `claude` (Claude Code). Both must be installed and logged in.
- The mod sends the title, the description and the diff of each pull request that you open to the model, also for private repositories.
- The mod writes to GitHub only when you send a review, a reply or a resolve. These writes are not tested yet.
- `config.json` selects the model (`haiku`) and the Claude Code profile. `"claude_config_dir": null` uses your normal profile.

## License

MIT. See `LICENSE`.
