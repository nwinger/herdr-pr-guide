// The two layouts of the guide view. Both serve a reviewer who reads the guide first and opens code only on a doubt.
// Reading order of that reviewer: PR title, summary, point title, point text, files changed.
// The shared value `pr-guide.layout` selects one. The control in the top bar, or the key `v`, changes it.
//   outline   one reading column; code opens in place under a point
//   focus     a rail of titles; one point in large type
import { div } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { run, shared, setShared, spaces, agents, home } from "herdr";
import { lengthOf } from "./guide.js";

export const LAYOUTS = [["outline", "Outline"], ["focus", "One point"]];
const KIND = { core: "Core", consequence: "Consequence", supporting: "Supporting" };
const pad2 = (n) => String(n).padStart(2, "0");

export const layoutOf = () => { const v = shared("pr-guide.layout"); return LAYOUTS.some(x => x[0] === v) ? v : "outline"; };
export const stepLayout = () => setShared("pr-guide.layout", layoutOf() === "outline" ? "focus" : "outline");

/** Opens or closes the code of all files of one point. */
export function toggleCode(view, si) {
  const ids = (view.guideSections[si]?.groups ?? []).map((_g, gi) => `guide:${si}:${gi}`);
  const any = ids.some(id => view.open[id]);
  for (const id of ids) view.open[id] = !any;
}

const agentTabName = (view, si) => `#${view.pr.number} point ${si + 1}`;

/** The tab of the agent that got this point, with the status of that agent, or null. */
export function agentTab(view, si) {
  const name = agentTabName(view, si), tab = spaces().flatMap(sp => sp.tabs ?? []).find(x => x.name === name);
  if (!tab) return null;
  return { id: tab.id, status: agents().find(a => a.tab === tab.id)?.status ?? null };
}

/** A doubted point: the reviewer asked an agent about it. It stays marked until the reviewer agrees. */
function markDoubt(view, si) { view.doubted[si] = true; localStorage.setItem(`doubted:${view.stateKey}`, JSON.stringify(view.doubted)); }

/** Takes the doubt mark of a point away. The tab of the agent stays. */
export function clearDoubt(view, si) {
  if (!view.doubted[si]) return;
  delete view.doubted[si]; localStorage.setItem(`doubted:${view.stateKey}`, JSON.stringify(view.doubted));
}

/** Starts an agent in a new tab with one point as its task. The agent reads; it does not write. */
export function askAgent(view, si) {
  const s = view.guideSections[si], pr = view.pr;
  if (!s || !pr) return;
  const task = [
    `Pull request ${view.prRepo}#${pr.number}: ${pr.title}`,
    `A review guide says this about one part of it.`,
    `Point ${si + 1}: ${s.title}`,
    `Claim: ${s.explanation}`,
    s.check ? `Check: ${s.check}` : null,
    `Files: ${s.groups.map(g => g.file.path).join(", ")}`,
    ``,
    `I doubt this point. Read these files in \`gh pr diff ${pr.number} -R ${view.prRepo}\` and tell me in a few sentences if the claim is correct and what the author intended. Do not change files.`,
  ].filter(x => x !== null).join("\n");
  const tab = agentTab(view, si);
  if (tab) { run("tab.select", { id: tab.id }); return; }
  markDoubt(view, si);
  // The agent uses the Claude Code profile of config.json, as the guide does. `env` also starts the program itself where `claude` is a shell function.
  const profile = (view.config?.claude_config_dir || "").replace(/^~(?=\/|$)/, home());
  const claude = view.config?.claude || "claude";
  run("tab.new", { name: agentTabName(view, si), argv: profile ? ["env", `CLAUDE_CONFIG_DIR=${profile}`, claude] : [claude], task });
}

// ---- parts that the layouts share ----

const prose = (id, text, size, line, color) => div().w_full().text_size(size).line_height(`${line}px`).text_color(color)
  .child(TextView.markdown(id, text).raw_html(false).selectable(true));

// The check line: what the reviewer must verify, as a quieter sentence under the text of the point.
const checkLine = (id, s, t, size, line) => div().w_full().opacity(0.7).child(prose(id, s.check, size, line, t.foreground));

/** The open threads and pending comments on the lines of one file in one point: a reason to look at the code. */
function talk(view, g) {
  let n = 0;
  for (const r of g.rows) if (r.number !== undefined) {
    const key = `${g.file.path}|${r.kind === "-" ? "LEFT" : "RIGHT"}|${r.number}`;
    n += (view.threadMap.get(key)?.filter(x => !x.resolved).length ?? 0) + (view.pendingMap.get(key)?.length ?? 0);
  }
  return n;
}

const threads = (n) => `${n} ${n === 1 ? "thread" : "threads"}`;

const statusColor = (f, t) => f.status === "A" ? t.ansi2 : f.status === "D" ? t.ansi1 : t.dim;

/** The line counts. A zero is dim, so that red and green mean a real change. */
const cnt = (add, del, t) => h_flex().flex_none().gap(6).text_size(11)
  .child(div().text_color(add ? t.ansi2 : t.dim).child(`+${add}`)).child(div().text_color(del ? t.ansi1 : t.dim).child(`−${del}`));

function fileChip(view, si, g, gi, t, bright) {
  const id = `guide:${si}:${gi}`, open = Boolean(view.open[id]), parts = g.file.path.split("/"), name = parts.pop();
  const twice = view.files.filter(f => f.path.split("/").pop() === name).length > 1;
  return h_flex().id(`pp-f-${id}`).h(26).flex_none().pl(7).pr(9).gap(6).items_center().rounded(6).border_1().border_color(open ? t.accent : t.border).cursor_pointer()
    .when(open, el => el.bg(t.selected)).hover(s => s.bg(t.hover).border_color(open ? t.accent : t.input))
    .on_click((_e, cx) => { view.open[id] = !open; view.sel = si; cx.notify(); })
    .child(div().w(8).flex_none().text_size(9).text_color(open ? t.accent : t.dim).child(open ? "▾" : "▸"))
    .child(div().flex_none().text_size(12).text_color(bright ? t.foreground : t.muted).child(name))
    .when(twice && parts.length > 0, el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(parts.at(-1))))
    .when(g.file.status !== "M", el => el.child(div().flex_none().text_size(10).text_color(statusColor(g.file, t)).child(g.file.status === "A" ? "new" : g.file.status === "D" ? "deleted" : "renamed")))
    .when(talk(view, g) > 0, el => el.child(div().flex_none().text_size(11).text_color(t.ansi3).child(threads(talk(view, g)))))
    .child(cnt(g.add, g.del, t));
}

function fileRow(view, si, g, gi, t) {
  const id = `guide:${si}:${gi}`, open = Boolean(view.open[id]), parts = g.file.path.split("/"), name = parts.pop();
  return h_flex().id(`pp-fr-${id}`).h(30).px(13).gap(8) // 13: the padding and the border of the code card, so a row does not move when it opens
   .items_center().rounded(6).cursor_pointer()
    .when(open, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
    .on_click((_e, cx) => { view.open[id] = !open; cx.notify(); })
    .child(div().w(10).flex_none().text_size(10).text_color(t.dim).child(open ? "▾" : "▸"))
    .child(div().w(10).flex_none().text_size(11).text_color(statusColor(g.file, t)).child(g.file.status))
    .child(div().flex_none().max_w(320).truncate().text_size(13).child(name))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(parts.join("/")))
    .child(cnt(g.add, g.del, t));
}

const openGroups = (view, s, si, t, x) => s.groups.map((g, gi) => view.open[`guide:${si}:${gi}`] ? view.group(g, si, gi, t, x.c, x.size) : null).filter(Boolean);

const meta = (view, t) => {
  const pr = view.pr, add = view.files.reduce((n, f) => n + f.add, 0), del = view.files.reduce((n, f) => n + f.del, 0);
  return h_flex().flex_wrap().gap(8).items_center().text_size(12).text_color(t.muted)
    .child(`${view.prRepo}#${pr.number}`).child("·").child(pr.author?.login ?? "").child("·").child(`${view.files.length} files`).child(cnt(add, del, t));
};

const notes = (view, t) => v_flex().gap(4)
  .when(Boolean(view.guide?.cut), e => e.child(div().w_full().text_size(12).line_height("17px").text_color(t.muted)
    .child("The model read only the start of each long hunk. Open the code for the full change.")))
  .when(Boolean(view.note), e => e.child(div().text_size(12).text_color(t.ansi1).child(view.note)));

const lengthMenu = (view, s, si, t) => Boolean(s.source) && Boolean(view.guide?.model) ? view.lengthControl(s, si, t) : null;

const keycap = (key, t, onSolid) => div().flex_none().h(16).px(4).flex().items_center().rounded(3).text_size(10)
  .when(onSolid, el => el.bg("#00000026")).when(!onSolid, el => el.border_1().border_color(t.border).text_color(t.muted)).child(key);

/** A button with its key: the action and the way to do it without the mouse. Looks: "solid", "soft" or a ghost. */
function action(view, id, label, key, t, on, look) {
  const solid = look === "solid", soft = look === "soft";
  return h_flex().id(id).h(26).flex_none().pl(9).pr(5).gap(7).items_center().rounded(6).text_size(12).cursor_pointer()
    .when(solid, el => el.bg(t.solid).text_color(t.solid_foreground).hover(s => s.opacity(0.9)))
    .when(soft, el => el.bg(t.selected).text_color(t.foreground).hover(s => s.bg(t.hover)))
    .when(!solid && !soft, el => el.text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => on(cx)).child(label).child(keycap(key, t, solid));
}

const hint = (key, label, t) => h_flex().flex_none().gap(6).items_center().child(keycap(key, t)).child(div().text_color(t.muted).child(label));

const stateDot = (label, color, t, id, on) => h_flex().flex_none().gap(6).items_center().text_size(12).text_color(t.muted)
  .when(Boolean(on), el => el.id(id).h(26).px(8).rounded(6).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => on(cx)))
  .child(div().size(6).flex_none().rounded_full().bg(color)).child(label);

/** One slim bar. `More` shows the rare options. */
function chrome(view, t, scrolled) {
  const pr = view.pr, d = view.details, n = view.guideSections.length;
  const reviewed = view.guideSections.filter((_s, i) => view.reviewed[i]).length, all = n > 0 && reviewed === n;
  const doubts = view.guideSections.filter((_s, i) => view.doubted[i] && !view.reviewed[i]).length;
  const openThreads = d ? d.threads.filter(x => !x.resolved).length : 0;
  const setView = (name) => (cx) => { view.view = name; view.sel = 0; cx.notify(); };
  const openReview = (cx) => { view.reviewOpen = !view.reviewOpen; view.postError = null; if (view.reviewOpen) view.reviewBody.focus(); cx.notify(); };
  // One segment for each point: the progress, and a way to go to a point.
  const progress = h_flex().flex_none().gap(8).items_center()
    .child(h_flex().gap(1).items_center().children(view.guideSections.map((_s, si) => div().id(`pp-seg-${si}`).h(28).px(1).flex().items_center().rounded(4).cursor_pointer().hover(st => st.bg(t.hover))
      .on_click((_e, cx) => view.select(si, cx))
      .child(div().w(20).h(si === view.sel ? 8 : 4).rounded(2).bg(view.reviewed[si] ? t.done : view.doubted[si] ? t.ansi3 : si === view.sel ? t.muted : t.input)))))
    .child(div().flex_none().text_size(12).text_color(all ? t.done : t.muted).child(`${reviewed} of ${n} agreed${doubts ? ` · ${doubts} asked` : ""}`));
  const bar = h_flex().h(44).flex_none().px(16).gap(12).items_center().border_b(1).border_color(t.border)
    .child(h_flex().flex_none().gap(4).items_center()
      .child(view.button("pg-back", "←", t, cx => view.backToList(cx)))
      .child(view.tabButton("pg-v-guide", "Guide", true, t, setView("guide")))
      .child(view.tabButton("pg-v-diff", "Diff", false, t, setView("diff")))
      .child(view.tabButton("pg-v-activity", `Activity${openThreads ? ` · ${openThreads} open` : ""}`, false, t, setView("activity"))))
    // The title of the pull request, once the large title has left the screen.
    .child(h_flex().flex_1().min_w(0).gap(12).items_center()
      .child(div().flex_1().min_w(0).pl(20).truncate().text_size(13).text_color(t.foreground).child(scrolled ? pr.title : "")))
    .when(Boolean(d), el => el
      .when(Boolean(d.checkState), e => e.child(stateDot(d.checkState === "SUCCESS" ? "Checks pass" : d.checkState === "FAILURE" || d.checkState === "ERROR" ? "Checks fail" : "Checks run", view.checkColor(d.checkState, t), t, "pp-checks", setView("activity"))))
      .when(d.decision === "APPROVED", e => e.child(stateDot("Approved", t.ansi2, t)))
      .when(d.decision === "CHANGES_REQUESTED", e => e.child(stateDot("Changes requested", t.ansi1, t)))
      .when(d.mergeable === "CONFLICTING", e => e.child(stateDot("Conflicts", t.ansi1, t)))
      .when(d.state !== "OPEN", e => e.child(stateDot(d.state === "MERGED" ? "Merged" : "Closed", t.dim, t))))
    .child(progress)
    .child(h_flex().flex_none().h(26).p(2).gap(2).items_center().rounded(7).border_1().border_color(t.border)
      .children(LAYOUTS.map(([key, name]) => div().id(`pp-l-${key}`).h(20).px(8).flex().items_center().rounded(5).text_size(11).cursor_pointer()
        .when(key === layoutOf(), el => el.bg(t.selected).text_color(t.foreground)).when(key !== layoutOf(), el => el.text_color(t.muted).hover(st => st.text_color(t.foreground)))
        .on_click((_e, cx) => { setShared("pr-guide.layout", key); cx.notify(); }).child(name))))
    .child(h_flex().flex_none().gap(6).items_center()
      .child(div().id("pp-more").h(26).px(10).flex().flex_none().items_center().rounded(6).text_size(12).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { view.moreOpen = !view.moreOpen; cx.notify(); }).child(view.moreOpen ? "Less" : "More"))
      // The review button is the main action only when no point is left.
      .child(view.button("pg-review", view.pending.length ? `Review · ${view.pending.length} pending` : "Review", t, openReview, n > 0 && reviewed + doubts === n ? { bg: t.solid, fg: t.solid_foreground } : { fg: t.foreground })));
  const more = h_flex().h(40).flex_none().px(16).gap(6).items_center().border_b(1).border_color(t.border).bg(t.surface)
    .child(view.button("pg-length", `Guide: ${lengthOf(shared("pr-guide.length"))}`, t, cx => view.stepLength(cx)))
    .child(view.button("pg-theme", `Theme: ${view.themeName()}`, t, cx => { view.themeOpen = !view.themeOpen; cx.notify(); }))
    .child(view.button("pg-threads", view.onlyThreads ? "Threads only: on" : "Threads only: off", t, cx => { view.onlyThreads = !view.onlyThreads; cx.notify(); }))
    .child(view.button("pg-open", "GitHub", t, () => view.openInBrowser(pr.url)))
    .child(view.button("pg-regen", "Regenerate", t, cx => cx.spawn(cx => view.openPr(pr.number, cx, true))));
  return [bar, view.moreOpen ? more : null, view.reviewOpen ? view.reviewPanel(t) : null, view.themeOpen ? view.themePanel(t) : null].filter(Boolean);
}

// ---- Outline ----
// One reading column. A point is a title, a text, a check line and its files as chips.
// Code opens in place under the point: `enter` for all files, a click on a chip for one.
// The selected point shows its three actions as buttons with their keys.

const TEXT_W = 640;
// Titles ask for semibold. On this Linux machine no weight renders, for any font: only size separates the levels here.
const heading = (el) => el.font_weight(600);

function outline(view, t, x) {
  const pr = view.pr, n = view.guideSections.length, d = view.details;
  const left = view.guideSections.filter((_s, i) => !view.reviewed[i]).length;
  const SLOT = 300; // the right end of a title row: the kind of the point, or the actions of the selected point
  const GUTTER = 36; // the numbers hang left of the text, so all titles share one left edge
  const column = (el) => h_flex().w_full().flex_none().justify_center().child(div().w_full().max_w(880).px(24).child(el));
  const head = column(v_flex().pl(16 + GUTTER).pr(16).pt(32).pb(20).gap(12)
    .child(meta(view, t))
    .child(heading(div().w_full().text_size(26).line_height("33px")).child(pr.title))
    .when(Boolean(view.guide?.summary), e => e.child(div().max_w(TEXT_W).child(prose("pp-a-sum", view.guide.summary, 16, 25, t.foreground))))
    .child(notes(view, t)));
  const point = (s, si) => {
    const done = Boolean(view.reviewed[si]), current = si === view.sel, code = openGroups(view, s, si, t, x);
    const doubt = !done && Boolean(view.doubted[si]), all = left === 0, small = done || (doubt && !current); // an asked point waits as one row, like an agreed one
    // The number is also the place of the agreement: a click on it agrees, a click on the check mark takes it back.
    const gutter = div().w(GUTTER).flex_none().pt(small ? 0 : 3).child(div().id(`pp-a-n-${si}`).w(24).h(20).ml(-5).flex().items_center().justify_center().rounded(5).border_1().border_color("#00000000").text_size(12).cursor_pointer()
      .hover(st => st.border_color(t.input).bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { view.sel = si; view.toggleReviewed(si, cx); })
      .text_color(done ? t.done : doubt ? t.ansi3 : current ? t.accent : t.muted).child(done ? "✓" : doubt ? "?" : pad2(si + 1)));
    // The actions sit in the title row: no point changes its height when the selection moves, and they stay in view above a long diff.
    const agent = doubt || current ? agentTab(view, si) : null, open = s.groups.reduce((n, g) => n + talk(view, g), 0);
    const asked = agent ? (agent.status === "done" || agent.status === "idle" ? "Agent answered" : agent.status === "blocked" ? "Agent waits for you" : "Agent works") : "Asked an agent";
    const actions = h_flex().w(doubt ? SLOT + 90 : SLOT).flex_none().gap(2).items_center().justify_end()
      .when(doubt, el => el.child(action(view, "pp-a-unmark", "Unmark", "u", t, cx => { clearDoubt(view, si); cx.notify(); })))
      .child(action(view, "pp-a-agent", agent ? "Go to agent" : "Ask agent", "g", t, (cx) => { askAgent(view, si); cx.notify(); }))
      .child(action(view, "pp-a-code", code.length ? "Close code" : "Open code", "enter", t, cx => { toggleCode(view, si); cx.notify(); }))
      .child(div().w(6))
      .child(action(view, "pp-a-ok", "Agree", "r", t, cx => { view.toggleReviewed(si, cx); view.select(si + 1, cx); }, "soft"));
    const body = v_flex().flex_1().min_w(0).gap(8)
      .child(h_flex().gap(12).items_start().when(!small, el => el.pb(2))
        .child(div().flex_1().min_w(0).when(small, el => el.truncate().text_size(14).line_height("20px").text_color(done ? t.muted : t.foreground)).when(!small, el => heading(el.text_size(17).line_height("26px").text_color(t.foreground))).child(s.title))
        .when(!done && current, el => el.child(actions))
        .when(done, el => el.child(h_flex().flex_none().h(20).gap(10).items_center()
          .when(current, e => e.child(h_flex().id(`pp-a-undo-${si}`).gap(6).pr(6).items_center().cursor_pointer().text_size(11).text_color(t.muted).hover(st => st.text_color(t.foreground))
            .on_click((_e, cx) => view.toggleReviewed(si, cx)).child("Undo").child(keycap("r", t))))
          .when(open > 0, e => e.child(div().flex_none().text_size(11).text_color(t.ansi3).child(threads(open))))
          .child(div().w(48).text_right().text_size(12).text_color(t.muted).child(`${s.groups.length} ${s.groups.length === 1 ? "file" : "files"}`))
          .child(div().w(70).flex().justify_end().child(cnt(s.add, s.del, t)))))
        .when(!done && !current, el => el.child(div().w(SLOT).flex_none().h(small ? 20 : 26).flex().items_center().justify_end().text_size(12).text_color(doubt ? t.ansi3 : t.muted)
          .when(doubt, e => e.child(div().id(`pp-a-go-${si}`).h(24).px(8).flex().items_center().rounded(6).cursor_pointer().hover(st => st.bg(t.hover))
            .on_click((_e, cx) => { askAgent(view, si); cx.notify(); }).child(asked)))
          .when(!doubt, e => e.child(s.auto ? "Not placed" : KIND[s.kind])))))
      .when(!small && Boolean(s.explanation), el => el.child(div().max_w(TEXT_W).opacity(current ? 1 : 0.72).child(prose(`pp-a-md-${si}-${s.source?.length ?? ""}`, s.explanation, 14, 22, t.foreground))))
      .when(!small && Boolean(s.check), el => el.child(div().max_w(TEXT_W).child(checkLine(`pp-a-ck-${si}`, s, t, 13, 20))))
      .when(!small && code.length < s.groups.length, el => el.child(h_flex().flex_wrap().gap(6).pt(2)
        .children(s.groups.map((g, gi) => view.open[`guide:${si}:${gi}`] ? null : fileChip(view, si, g, gi, t, current)).filter(Boolean))))
      .when(code.length > 0, el => el.child(v_flex().gap(8).pt(2).children(code)))
      // The end of a long diff: the two ways on, without a scroll back to the title.
      .when(code.length > 0 && current && !done, el => el.child(h_flex().gap(2).items_center().justify_end().pt(2)
        .child(action(view, "pp-a-code2", "Close code", "enter", t, cx => { toggleCode(view, si); view.select(si, cx); }))
        .child(div().w(6))
        .child(action(view, "pp-a-ok2", "Agree", "r", t, cx => { view.toggleReviewed(si, cx); view.select(si + 1, cx); }, "soft"))));
    const lit = current;
    return column(h_flex().id(`pp-a-${si}`).items_start().px(16).py(small ? 7 : 16).rounded(10).border_1()
      .when(lit, el => el.bg(t.raised).border_color(t.border)).when(!lit, el => el.border_color("#00000000").hover(st => st.bg(t.surface)))
      .on_mouse_down("left", (_e, cx) => { if (view.sel !== si) { view.sel = si; cx.notify(); } })
      .child(gutter).child(body));
  };
  const openThreads = d ? d.threads.filter(x => !x.resolved).length : 0;
  const failing = Boolean(d?.checkState) && d.checkState !== "SUCCESS";
  const end = left === 0 && n > 0
    ? column(h_flex().mt(24).pl(16 + GUTTER).pr(16).py(14).gap(12).items_center().rounded(10).bg(t.surface)
        .child(div().flex_none().text_size(14).child("You agreed with every point."))
        .when(failing, el => el.child(stateDot(d.checkState === "FAILURE" || d.checkState === "ERROR" ? "Checks fail" : "Checks still run", view.checkColor(d.checkState, t), t)))
        .when(openThreads > 0, el => el.child(stateDot(`${threads(openThreads)} open`, t.ansi3, t, "pp-a-end-threads", cx => { view.view = "activity"; view.sel = 0; cx.notify(); })))
        .child(div().flex_1())
        .child(action(view, "pp-a-send", "Review", "a", t, cx => { view.reviewOpen = true; view.reviewBody.focus(); cx.notify(); })))
    : column(div().pl(16 + GUTTER).pt(12).text_size(12).text_color(t.dim).child(`${left} ${left === 1 ? "point" : "points"} left`));
  return v_flex().id("pp-a").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(view.scroll)
    .on_scroll_wheel((_e, cx) => { if ((view.scroll.offset().y > 90) !== Boolean(view.wasScrolled)) cx.notify(); })
    .child(head).children(view.guideSections.map(point))
    .child(end)
    .child(div().h(96).flex_none());
}

// ---- One point ----
// A rail with the title, the summary and the titles of all points. The selected point fills the rest
// in large type, with its files as rows and the three actions as buttons. The code of a file opens in place of its row.

const FOCUS_TEXT_W = 696; // the measure of the text of a point
const FOCUS_CODE_W = 1200; // room for a code line of 120 characters, with the padding of the column

function focus(view, t, x) {
  const pr = view.pr, sel = view.sel, s = view.guideSections[sel], n = view.guideSections.length;
  const rail = v_flex().id("pp-c-rail").w(300).h_full().flex_none().overflow_y_scrollbar().border_r(1).border_color(t.border).bg(t.chrome ?? t.surface)
    .child(v_flex().w_full().flex_none().px(18).pt(20).pb(14).gap(8)
      .child(meta(view, t))
      .child(div().w_full().text_size(15).line_height("21px").font_semibold().child(pr.title))
      .when(Boolean(view.guide?.summary), e => e.child(prose("pp-c-sum", view.guide.summary, 13, 19, t.muted)))
      .child(notes(view, t)))
    .child(v_flex().w_full().flex_none().px(8).gap(1).children(view.guideSections.map((p, si) => {
      const done = Boolean(view.reviewed[si]), current = si === sel, doubt = !done && Boolean(view.doubted[si]);
      return h_flex().id(`pp-c-r-${si}`).h(30).px(10).gap(10).items_center().rounded(6).cursor_pointer()
        .when(current, el => el.bg(t.selected)).when(!current, el => el.hover(st => st.bg(t.hover)))
        .on_click((_e, cx) => { view.sel = si; cx.notify(); })
        .child(div().w(16).flex_none().text_size(11).text_color(done ? t.done : doubt ? t.ansi3 : current ? t.accent : t.dim).child(done ? "✓" : doubt ? "?" : pad2(si + 1)))
        .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(done ? t.dim : current ? t.foreground : t.muted).child(p.title));
    })));
  if (!s) return h_flex().flex_1().min_h(0).child(rail);
  const done = Boolean(view.reviewed[sel]), code = s.groups.filter((_g, gi) => view.open[`guide:${sel}:${gi}`]);
  const column = (el, max) => h_flex().w_full().flex_none().justify_center().child(el.w_full().max_w(max).px(32));
  const main = v_flex().id(`pp-c-main-${sel}`).flex_1().min_w(0).h_full().overflow_y_scrollbar()
    .child(column(v_flex().pt(44).gap(16)
      // Two widths with one left edge: the text keeps a reading measure, the files and their code take the full column.
      .child(v_flex().w_full().max_w(FOCUS_TEXT_W).gap(16)
      .child(h_flex().gap(10).items_center().text_size(12).text_color(t.dim)
        .child(`${pad2(sel + 1)} / ${pad2(n)}`).child("·").child(s.auto ? "Not placed" : KIND[s.kind]).child(view.counts(s.add, s.del, t))
        .child(div().flex_1()).child(lengthMenu(view, s, sel, t)))
      .child(div().w_full().text_size(26).line_height("33px").font_semibold().text_color(done ? t.muted : t.foreground).child(s.title))
      .when(Boolean(s.explanation), el => el.child(prose(`pp-c-md-${sel}-${s.source?.length ?? ""}`, s.explanation, 17, 27, t.foreground)))
      .when(Boolean(s.check), el => el.child(checkLine(`pp-c-ck-${sel}`, s, t, 15, 23)))
      .child(h_flex().gap(8).items_center().pt(4)
        .child(action(view, "pp-c-ok", done ? "Agreed ✓" : "Agree", "r", t, cx => { view.toggleReviewed(sel, cx); if (!done) view.select(sel + 1, cx); }, done ? undefined : "solid"))
        .child(action(view, "pp-c-code", code.length ? "Close code" : "Open code", "enter", t, cx => { toggleCode(view, sel); cx.notify(); }))
        .child(action(view, "pp-c-agent", agentTab(view, sel) ? "Go to agent" : "Ask agent", "g", t, cx => { askAgent(view, sel); cx.notify(); }))
        .when(!done && Boolean(view.doubted[sel]), el => el.child(action(view, "pp-c-unmark", "Unmark", "u", t, cx => { clearDoubt(view, sel); cx.notify(); })))))
      .child(v_flex().pt(8).gap(1)
        .child(div().pb(4).text_size(11).text_color(t.dim).child("Files changed"))
        // An accordion: the code of a file opens in the place of its row. The head of the code card closes it again.
        .children(s.groups.map((g, gi) => {
          const card = view.open[`guide:${sel}:${gi}`] ? view.group(g, sel, gi, t, x.c, x.size) : null;
          return card ? div().w_full().py(4).child(card) : fileRow(view, sel, g, gi, t);
        }))), FOCUS_CODE_W))
    .child(div().h(140).flex_none());
  return h_flex().flex_1().min_h(0).items_start().child(rail).child(main);
}

/** The whole guide screen. */
export function renderLayout(view, t, x) {
  const v = layoutOf(), scrolled = v === "outline" && view.scroll.offset().y > 90;
  view.wasScrolled = scrolled;
  const code = { ...x, size: Math.min(x.size, 12.5) }; // code is smaller than the text that explains it
  return v_flex().size_full().min_h(0)
    .children(chrome(view, t, scrolled))
    .child(v === "focus" ? focus(view, t, code) : outline(view, t, code))
    .child(h_flex().h(30).flex_none().px(16).gap(18).items_center().border_t(1).border_color(t.border).text_size(12)
      .child(hint("j k", "next and previous point", t))
      .child(hint("v", "change layout", t)).child(hint("a", "review", t)).child(hint("o", "open on GitHub", t)).child(hint("esc", "back to all pull requests", t)));
}
