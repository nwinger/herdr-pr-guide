# PR guide

A Herdr mod for code review. It lists the GitHub pull requests that want you, and it opens one pull request as a guide: a model puts the hunks of the diff into points in the order the author reasoned, with a title, a short text and a check line for each point. You read the points without code. You open the code of a point only when you doubt it, or you ask an agent about it. You agree with each point, comment on lines, and send the review.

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

The screen has three views: `Guide`, `Diff` and `Activity`. The Guide view has two layouts, `Outline` and `One point`. A point is a section of the diff in the code (`guideSections`).

The Guide view, in both layouts:

- A bar, 44px: a back button, the views `Guide`, `Diff`, `Activity · n open`; the title of the pull request (Outline only, after a scroll of 90px); state dots for checks, review decision, conflicts and state; the progress; the layout control (`Outline | One point`); `More`; `Review`.
- The progress: one segment (20px wide) for each point and the text `n of m agreed · k asked`. A segment is 4px high, 8px for the selected point. An agreed point has the done color, an asked point has `ansi3`.
- The `More` row, 40px: `Guide: <length>`, `Theme: <name>`, `Threads only: on/off`, `GitHub`, `Regenerate`.
- The theme panel (open with the `Theme` button): one button for each of 36 themes. Each shows the theme background, four code colors as dots, and the name.
- A foot line, 30px, with the keys `j k`, `v`, `a`, `o`, `esc`.
- All code is closed when a pull request opens. Code text is 12.5px at most.

The layout `Outline`:

- One reading column, 880px at most, in the center.
- The head: `owner/repo#number · author · n files · +n −n` (12px), the title of the pull request (26px, line height 33px), the summary (16px, line height 25px, 640px at most).
- Each point: a number in a gutter of 36px, the title (17px, line height 26px), the text (14px, line height 22px, 640px at most), the check line (13px, opacity 0.7), and one chip (26px high) for each file with its name and counts. At the right end of the title row: the kind (`Core`, `Consequence`, `Supporting`).
- The selected point has a raised background, a border and a radius of 10px. Its title row shows the actions with their keys: `Ask agent g`, `Open code enter`, `Agree r`, and `Unmark u` on an asked point.
- Open code shows under the point, one card for each file. A second action row (`Close code`, `Agree`) shows under the code.
- An agreed point is one row: `✓`, the title (muted), the file count and the counts. An asked point that is not selected is one row: `?`, the title and the state of the agent.
- The end: `n points left`, or a bar "You agreed with every point." with the action `Review a`.

The layout `One point`:

- A rail, 300px: `owner/repo#number`, author, file count and counts; the title of the pull request (15px); the summary (13px, muted); one row (30px) for each point with its number, `✓` or `?`, and its title.
- The selected point fills the rest, in a column of 1200px at most with 32px padding. The text block is 696px at most: a meta row (`02 / 03 · kind · counts`, and the length dropdown `Concise ▾` at its right end), the title (26px, line height 33px), the text (17px, line height 27px), the check line (15px, line height 23px), and the actions `Agree r` (solid), `Open code enter`, `Ask agent g`, and `Unmark u` on an asked point.
- "Files changed": one row (30px) for each file with a triangle, the status letter, the name, the folder and the counts. The rows and their code use the full column.
- The code of a file opens in the place of its row, as an accordion. The head of the code card closes it.

The views `Diff` and `Activity`:

- A bar, 48px: a back button, the title of the pull request, `owner/repo#number`, the counts `+n −n` of code files, and chips for checks, review decision, conflicts and state.
- A second bar, 40px: the views; then `Threads only`, `Tests`, `Guide: <length>`, `Theme: <name>`, `GitHub`, `Regenerate`, `Review`.
- Diff: a head block (author, branches, file count), then one section for each kind of file. Each section has two columns on a window of 980px or more: left (380px) the title and the counts, right the code cards. Diffs are open from the top until the row budget is used.
- Activity: the reviewers, the checks, and the conversation with a button "Comment on the pull request".
- A foot line, 28px, with the keys.

A code card, in all views: a head (34px) with a triangle, the status letter, the file name, the folder, the thread count, the kind of file and the counts. Under it the diff lines in a mono font: a 3px bar, the line number, then the code with syntax colors. Added and deleted lines have a background band. Hunk heads have their own band. Review threads show under their line as a card with the comments, `Reply` and `Resolve`.

All chrome colors come from `theme()`. The code cards use the selected code theme from `themes.js`: `card`, `header`, `line`, `hunk`, `text`, `number`, the token colors, and the add and delete colors.

## How it behaves

- **Lists:** the mod reads the lists every 30 seconds while a PR guide tab exists. A new review request gives a notification; a click on it opens the pull request. More than 3 new requests give one notification. The Dock badge shows the count.
- **Repository dropdown:** a focus on the field (`/`, a click, or a click on the active repository tab) opens the list. The list has the recent repositories first, then the repository of the space, the repositories in the review lists, and your 100 repositories with the most recent push. Typing filters the list: name starts with the text, then contains it, then has its letters in order. With fewer than 5 matches the mod also searches GitHub (`owner/part` searches the repositories of that owner). `↑`/`↓` select, `enter` or a click opens the repository, `esc` closes. A PR number or a PR URL in the field gives no list, and `enter` opens that pull request.
- **List keys:** `j`/`k` or arrows select, `enter` opens, `s` snoozes until the next change, `o` opens GitHub, `1 2 3` change the tab, `shift-r` refreshes, `/` goes to the field.
- **Open a pull request:** the mod reads `gh pr view` and `gh pr diff`, then reads the guide from the cache or asks the model. Without a model answer it shows a plain guide (one section for each kind of file) and a note.
- **Guide keys:** `j`/`k` point, `v` layout, `enter` or `space` open and close the code of the point, `r` agree (and go to the next point; `r` again takes it back), `g` ask an agent, `u` unmark, `1 2 3` views, `f` threads only, `a` review panel, `o` GitHub, `shift-r` regenerate, `esc` back to the list.
- **Layout:** the control in the bar or `v` selects `Outline` or `One point` for all PR guide tabs.
- **Code:** `enter` or the action `Open code` opens the code of all files of the point. A click on a file chip (Outline) or a file row (One point) opens that file only. More than one file can be open.
- **Agree:** an agreed point shows `✓`, closes its code and loses a `?`. The mod writes nothing to GitHub. The state is kept in `localStorage` for the head commit. When each point is agreed or asked, `Review` becomes the solid button.
- **Ask agent:** the action starts Claude Code in a new tab with the name `#<number> point <n>`. The task has the title of the pull request, the title, the text and the check line of the point, and its files. It tells the agent to read `gh pr diff` and to change no files. The point gets `?` and counts as asked. On an asked point the action is `Go to agent` and selects that tab. The state of the agent shows as "Agent works", "Agent answered" or "Agent waits for you". `Unmark` or `Agree` takes the `?` away; the tab stays.
- **Regenerate** deletes the agreed marks and the `?` marks of the pull request.
- **Comments:** a click on a diff line opens a composer under it. `cmd-enter` adds the comment to the pending review. The `Review` panel sends the pending comments with a text as Comment, Approve or Request changes. `Reply` and `Resolve` act on a thread at once.
- **Guide length:** `Guide: <length>` selects the next of Concise (default), Short, Detailed for the whole guide. Each length has its own cache file. Without a cache file the model writes a new guide.
- **Section length:** the dropdown on a section selects a length for that section only. The model writes the text of this one section again from its hunks. The level marked "default" brings the first text back. The mod keeps each text in the cache file.
- **Theme:** a click in the theme panel selects the code theme for all PR guide tabs. Without a choice the theme is Linear Dark, or Linear Light in a light appearance.
- **Commands** (for `keys.json` and `herdr-app do pr-guide.<command>`; they reach a shown copy only): `next`, `prev`, `guide`, `diff`, `activity`, `review`, `threads`, `refresh`, `length`, `section-menu`, `section-length`, `theme`, `theme-next`, `theme-prev`, `layout`, `code`, `agree` (no step to the next point), `agent`, `unmark`, `back`; on the list screen `repo` (opens the repository dropdown), `list-next`, `list-prev`, `list-open`, `list-review`, `list-created`.

## Built from

- `mod.json`: `place: "none"`, `focusable: true`, one palette entry "Reviews: pull requests that want you" that runs `tab.new {mod: "pr-guide", name: "Reviews"}`. Props: `{repo, pr}` opens one pull request directly.
- `main.js`: the view. One `View` class with the list screen, the Diff and Activity views, the diff rows, the composer, the review panel, the keys and the commands.
- `layouts.js`: the Guide view. `renderLayout` draws the bar and one of the two layouts (`outline`, `focus`). It also has `toggleCode`, `askAgent`, `clearDoubt` and `stepLayout`.
- `guide.js`: the diff parser (`parseDiff`, each hunk gets an ID `H1`, `H2`, ...), the model prompt, the model call, the check of the answer (`reconcile`: an unknown hunk ID is dropped, a hunk in two sections stays in the first, a hunk in no section goes to "Other changes"), and the cache.
- `github.js`: `gh api graphql` and REST for the review lists, your repositories (`user/repos`), the repository search (`search/repositories`), the pull request details, the threads, submit review, reply, resolve.
- `syntax.js`: a regex tokenizer for one line. It gives parts with a color name: `text`, `comment`, `keyword`, `string`, `numeric`, `property`, `fn`, `type`, `constant`.
- `themes.js`: one palette for each theme. `tools/build_themes.py` makes it from VS Code theme files (see below).
- `config.json`: `model` (default `haiku`), `claude` (the program name), `claude_config_dir` (`null`: the normal Claude Code profile; a path selects another profile). The guide and the agent of `Ask agent` use the same profile. With a path, the agent starts as `env CLAUDE_CONFIG_DIR=<path> <claude>`.
- **Programs it runs:** `gh` (must be logged in) and `claude` (Claude Code, must be logged in). The model call is `claude -p --model <model> --tools "" --strict-mcp-config --disable-slash-commands --no-session-persistence --setting-sources "" --output-format json --system-prompt <...> --json-schema <...>`. The model has no tools and the call writes no session and reads no settings files.
- **`herdr` functions:** `exec`, `theme`, `settings`, `props`, `notify`, `setBadge`, `nextCommand`, `checking`, `shared`/`setShared` (keys `pr-guide.theme`, `pr-guide.length`, `pr-guide.layout`, `pr-guide.recent`: the last 8 repositories), `run` (`tab.new`, `tab.select` for the agent), `spaces`, `agents`, `panes`, `focused`, `window`, `appHome`, `home`.
- **Controls:** `Input`, `Textarea`, `TextView.markdown`, `ScrollHandle`, `Popover` (the section length dropdown), `Popup` (the repository dropdown) from `gpui-base`.
- **Data:** guides in `~/.config/herdr-app/data/pr-guide/<owner>__<repo>-<number>-<head sha>[-concise|-short].json`.
- **Data in `localStorage`:** `reviewed:<key>` (agreed points) and `doubted:<key>` (asked points) for each pull request and head commit.
- **Network and privacy:** the mod sends the title, the description and the diff of each pull request that you open to the model, also for private repositories. `Ask agent` starts an agent that reads the diff with `gh`. The mod writes to GitHub only when you send a review, a reply or a resolve.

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
- A code line longer than its card is cut. There is no wrap and no scroll.
- The tab of `Ask agent` starts in the home folder. Claude Code then asks "trust this folder" before the agent starts.
- `t` and the button `Tests` do nothing useful in the Guide view: code is closed there by default, and `t` closes all open code. They work in the Diff view.
- `herdr-app do pr-guide.agree` does not select the next point; the key `r` and the action `Agree` do.
- Font weight for titles did not render on one Linux machine. Size separates the heading levels there.
- Not tested: typing, arrow keys, `enter` and clicks in the repository dropdown, the writes to GitHub (comment, reply, resolve, approve, request changes), keys in the Guide view (`v`, `enter`, `g`, `u`; the same actions were run as commands), an agent of `Ask agent` to its answer, the "From bots" group, the notification, the Dock badge, draw speed on a very large pull request.
- The mod has no merge, no split view, no commit filter and no light theme menu.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/pr-guide` passes and `herdr-app status` shows no errors.
- The palette entry "Reviews: pull requests that want you" opens the list, and the list shows your review requests in groups.
- `herdr-app do tab.new '{"mod":"pr-guide","name":"test","props":{"repo":"cli/cli","pr":14922}}'` shows a guide with points: each has a title, a text and its files, and no code is open.
- `herdr-app do pr-guide.layout` changes between `Outline` and `One point`.
- `herdr-app do pr-guide.code` opens the code of the selected point as colored diff cards. In `One point` each card is in the place of its file row.
- `herdr-app do pr-guide.agree` shows `✓` on the point and adds one to `n of m agreed`.
- `herdr-app do pr-guide.agent` opens a tab `#14922 point 1` and shows `?` on the point. `herdr-app do pr-guide.unmark` takes the `?` away.
- `herdr-app do pr-guide.repo` on the list screen shows the repository dropdown under the field.
- `herdr-app do pr-guide.theme-next` changes the code colors, and the `Theme` button shows the new name.
- `herdr-app do pr-guide.length` changes the guide length; a Short guide has one sentence for each section.
- `herdr-app do pr-guide.section-length` changes the text of the selected point only.
- A second open of the same pull request reads the guide from the cache and makes no model call.
