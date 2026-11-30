# PR guide

A Herdr mod for code review. It lists the GitHub pull requests that want you, and it opens one pull request as a guide: a model puts the hunks of the diff into sections in the order the author reasoned, with a short text for each section. You read section by section, mark each one as reviewed, comment on lines, and send the review.

![PR guide](preview.png)

## What you see

The mod is a tab (`tab.new {mod: "pr-guide"}`). It has two screens.

**The list screen**

- A bar, 48px: the title "Reviews", three tab buttons (`To review <n>`, `Created <n>`, `<repository> ▾`), then the buttons `Team requests: on/off`, `Bots: on/off`, `Drafts: on/off`, `Snoozed: <n>`, a field (280px) for `owner/repo` or a pull request number, and `Refresh`.
- The repository dropdown: while the field has the keyboard, a list (280px, up to 12 rows) shows under it. Each row has the repository name, the owner (dim) and a check mark on the shown repository.
- A scroll list of pull requests in groups. Each group has a small head (11px, dim) with its name and count.
  - To review: asked by name, asked through a team, from bots, waiting for the author, approved by you.
  - Created: approved, changes requested, checks fail, waiting, draft.
- A foot line, 28px, with the keys.

**The guide screen**

- A bar, 48px: a back button, the title of the pull request, `owner/repo#number`, the counts `+n −n` of code files, and chips for checks, review decision, conflicts and state.
- A second bar, 40px: the views `Guide`, `Diff`, `Activity · n open`; then `n / m reviewed`, `Threads only`, `Tests`, `Guide: <length>`, `Theme: <name>`, `GitHub`, `Regenerate`, `Review`.
- The theme panel (open with the `Theme` button): one button for each of 36 themes. Each shows the theme background, four code colors as dots, and the name.
- A head block: author, branches, file count, "guide by <model>", then the summary (14px).
- The sections. Each section has a top border and two columns on a window of 980px or more (one column below that).
  - Left, 380px: an accent bar and the title (15px, semibold); a meta row with `01 / 06`, the kind (`Core`, `Consequence`, `Supporting`), a `Reviewed` check box, the counts, and the length dropdown (`Concise ▾`); the text of the section (13px, line height 20px); a list "Files to review".
  - Right: one card for each file. The card has a head (34px) with status letter, file name, folder, thread count and counts. Under it the diff lines in a mono font: a 3px bar, the line number, then the code with syntax colors. Added and deleted lines have a background band. Hunk heads have their own band.
  - Review threads show under their line as a card with the comments, `Reply` and `Resolve`.
- A foot line, 28px, with the keys.

All chrome colors come from `theme()`. The code cards use the selected code theme from `themes.js`: `card`, `header`, `line`, `hunk`, `text`, `number`, the token colors, and the add and delete colors.

## How it behaves

- **Lists:** the mod reads the lists every 30 seconds while a PR guide tab exists. A new review request gives a notification; a click on it opens the pull request. More than 3 new requests give one notification. The Dock badge shows the count.
- **Repository dropdown:** a focus on the field (`/`, a click, or a click on the active repository tab) opens the list. The list has the recent repositories first, then the repository of the space, the repositories in the review lists, and your 100 repositories with the most recent push. Typing filters the list: name starts with the text, then contains it, then has its letters in order. With fewer than 5 matches the mod also searches GitHub (`owner/part` searches the repositories of that owner). `↑`/`↓` select, `enter` or a click opens the repository, `esc` closes. A PR number or a PR URL in the field gives no list, and `enter` opens that pull request.
- **List keys:** `j`/`k` or arrows select, `enter` opens, `s` snoozes until the next change, `o` opens GitHub, `1 2 3` change the tab, `shift-r` refreshes, `/` goes to the field.
- **Open a pull request:** the mod reads `gh pr view` and `gh pr diff`, then reads the guide from the cache or asks the model. Without a model answer it shows a plain guide (one section for each kind of file) and a note.
- **Guide keys:** `j`/`k` section, `r` reviewed (and go to the next), `1 2 3` views, `f` threads only, `t` tests, `a` review panel, `o` GitHub, `shift-r` regenerate, `esc` back to the list.
- **Reviewed:** a reviewed section hides its text and turns its title muted. The state is kept for the head commit.
- **Comments:** a click on a diff line opens a composer under it. `cmd-enter` adds the comment to the pending review. The `Review` panel sends the pending comments with a text as Comment, Approve or Request changes. `Reply` and `Resolve` act on a thread at once.
- **Guide length:** `Guide: <length>` selects the next of Concise (default), Short, Detailed for the whole guide. Each length has its own cache file. Without a cache file the model writes a new guide.
- **Section length:** the dropdown on a section selects a length for that section only. The model writes the text of this one section again from its hunks. The level marked "default" brings the first text back. The mod keeps each text in the cache file.
- **Theme:** a click in the theme panel selects the code theme for all PR guide tabs. Without a choice the theme is Linear Dark, or Linear Light in a light appearance.
- **Commands** (for `keys.json` and `herdr-app do pr-guide.<command>`; they reach a shown copy only): `next`, `prev`, `guide`, `diff`, `activity`, `review`, `threads`, `refresh`, `length`, `section-menu`, `section-length`, `theme`, `theme-next`, `theme-prev`, `repo` (opens the repository dropdown on the list screen).

## Built from

- `mod.json`: `place: "none"`, `focusable: true`, one palette entry "Reviews: pull requests that want you" that runs `tab.new {mod: "pr-guide", name: "Reviews"}`. Props: `{repo, pr}` opens one pull request directly.
- `main.js`: the view. One `View` class with the list screen, the guide screen, the diff rows, the activity view, the composer, the review panel, the keys and the commands.
- `guide.js`: the diff parser (`parseDiff`, each hunk gets an ID `H1`, `H2`, ...), the model prompt, the model call, the check of the answer (`reconcile`: an unknown hunk ID is dropped, a hunk in two sections stays in the first, a hunk in no section goes to "Other changes"), and the cache.
- `github.js`: `gh api graphql` and REST for the review lists, your repositories (`user/repos`), the repository search (`search/repositories`), the pull request details, the threads, submit review, reply, resolve.
- `syntax.js`: a regex tokenizer for one line. It gives parts with a color name: `text`, `comment`, `keyword`, `string`, `numeric`, `property`, `fn`, `type`, `constant`.
- `themes.js`: one palette for each theme. `tools/build_themes.py` makes it from VS Code theme files (see below).
- `config.json`: `model` (default `haiku`), `claude` (the program name), `claude_config_dir` (`null`: the normal Claude Code profile; a path selects another profile).
- **Programs it runs:** `gh` (must be logged in) and `claude` (Claude Code, must be logged in). The model call is `claude -p --model <model> --tools "" --strict-mcp-config --disable-slash-commands --no-session-persistence --setting-sources "" --output-format json --system-prompt <...> --json-schema <...>`. The model has no tools and the call writes no session and reads no settings files.
- **`herdr` functions:** `exec`, `theme`, `settings`, `props`, `notify`, `setBadge`, `nextCommand`, `checking`, `shared`/`setShared` (keys `pr-guide.theme`, `pr-guide.length`, `pr-guide.recent`: the last 8 repositories), `spaces`, `panes`, `focused`, `window`, `appHome`, `home`.
- **Controls:** `Input`, `Textarea`, `TextView.markdown`, `ScrollHandle`, `Popover` (the section length dropdown), `Popup` (the repository dropdown) from `gpui-base`.
- **Data:** guides in `~/.config/herdr-app/data/pr-guide/<owner>__<repo>-<number>-<head sha>[-concise|-short].json`.
- **Network and privacy:** the mod sends the title, the description and the diff of each pull request that you open to the model, also for private repositories. It writes to GitHub only when you send a review, a reply or a resolve.

**Themes.** `python3 -I tools/build_themes.py <shiki dist dir> theme-sources/extra theme-sources/linear mods/pr-guide/themes.js` makes `themes.js`. The Shiki folder comes from `npm pack @shikijs/themes` (4.6.0), folder `package/dist`. The header of the script lists the source repository of each file in `theme-sources/extra` (all MIT). The files in `theme-sources/linear` have the values of Linear's own code themes for the standard app themes at default contrast.

## Watch out

- gpui-kit has no styled text runs. A colored code line is an `h_flex` with one `div` for each token part. Many parts cost draw time: after 30 parts the rest of a line is one plain part, and `ROW_BUDGET` (700) and `GROUP_LIMIT` (500) limit the rows.
- The tokenizer sees one line. A line in the middle of a long comment or string gets code colors.
- An absolute element draws under later content. Use `Popover` for a menu.
- A row of the repository dropdown opens on the mouse press, not on the click. The press takes the keyboard from the field, and the blur closes the list before the click arrives.
- `localStorage` is shared by mod and props, so a value there applies to one pull request tab only. Settings for all tabs must use `setShared`.
- A mod cannot write to stdin. The prompt and the POST bodies go through a file in the data folder.
- A `<mod>.<command>` reaches a shown copy only.
- The model can give a hunk ID that the diff does not have, or miss one. Keep `reconcile`.
- The text of the pull request is data for the model. The system prompt says so. Keep `--tools ""`.
- Notifications arrive only while a PR guide tab exists.
- Not tested: typing, arrow keys, `enter` and clicks in the repository dropdown, the writes to GitHub (comment, reply, resolve, approve, request changes), keys and clicks, the "From bots" group, the notification, the Dock badge, draw speed on a very large pull request.
- The mod has no merge, no split view, no commit filter and no light theme menu.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/pr-guide` passes and `herdr-app status` shows no errors.
- The palette entry "Reviews: pull requests that want you" opens the list, and the list shows your review requests in groups.
- `herdr-app do tab.new '{"mod":"pr-guide","name":"test","props":{"repo":"cli/cli","pr":14922}}'` shows a guide with sections, each with a text on the left and colored diff cards on the right.
- `herdr-app do pr-guide.repo` on the list screen shows the repository dropdown under the field.
- `herdr-app do pr-guide.theme-next` changes the code colors, and the `Theme` button shows the new name.
- `herdr-app do pr-guide.length` changes the guide length; a Short guide has one sentence for each section.
- `herdr-app do pr-guide.section-length` changes the text of the selected section only.
- A second open of the same pull request reads the guide from the cache and makes no model call.
