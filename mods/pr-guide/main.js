// PR guide: the pull requests that want you, and each one as sections of related changes
// with an explanation, line comments and a review.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea, ScrollHandle, TextView, Popover, Popup } from "gpui-base";
import { exec, spaces, panes, focused, theme, settings, window, nextCommand, checking, props, notify, setBadge, shared, setShared } from "herdr";
import { gh, loadConfig, parseDiff, generate, plainGuide, reconcile, cachePath, rewrite, readCache, writeCache, LENGTHS, lengthOf } from "./guide.js";
import { loadReviews, loadDetails, submitReview, replyToThread, commentOnPr, setResolved, listRepos, searchRepos } from "./github.js";
import { palette, THEME_NAMES, language, tokenize } from "./syntax.js";
import { stepLayout, toggleCode, askAgent, clearDoubt, renderLayout } from "./layouts.js";

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const ROW_BUDGET = 700;      // diff rows open at the start, over all sections
const GROUP_LIMIT = 500;     // diff rows drawn for one file in one section
const POLL_MS = 180000;      // how often the review lists are read again
const QUICK = 60;            // changed lines up to which a pull request is a quick review
const SUGGEST = 12;          // repositories in the dropdown of the field
const RECENT = 8;            // repositories kept as recent
const KIND_LABEL = { core: "Core", consequence: "Consequence", supporting: "Supporting" };
const REVIEW_GROUPS = [["you", "Wants your review"], ["team", "Wants your team"], ["bots", "From bots"], ["waiting", "You reviewed · waits for the author"], ["approved", "Approved by you"]];
const CREATED_GROUPS = [["approved", "Approved · ready to merge"], ["changes", "Changes requested"], ["failing", "Checks fail"], ["waiting", "Waits for review"], ["draft", "Draft"]];
const STATE_LABEL = { APPROVED: "Approved", CHANGES_REQUESTED: "Changes requested", COMMENTED: "Commented", DISMISSED: "Dismissed", PENDING: "Pending", REQUESTED: "Requested" };
const pad2 = (n) => String(n).padStart(2, "0");

// The review lists are one set of data for all copies of the mod. One copy reads them, all copies draw them.
const G = globalThis[Symbol.for("pr-guide.v1")] ??= { data: null, error: null, loading: false, at: 0, version: 0, known: null, repos: null, reposAt: 0 };

function age(iso) {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return min < 60 ? `${min}m` : min < 1440 ? `${Math.round(min / 60)}h` : `${Math.round(min / 1440)}d`;
}

/** "owner/repo", "#12", "12", "owner/repo#12" or a pull request URL. */
function parseTarget(text) {
  const s = text.trim();
  let m = /(?:github\.com|linear\.review)\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/.exec(s);
  if (m) return { repo: m[1], pr: +m[2] };
  m = /^([\w.-]+\/[\w.-]+)#(\d+)$/.exec(s);
  if (m) return { repo: m[1], pr: +m[2] };
  m = /^#?(\d+)$/.exec(s);
  if (m) return { pr: +m[1] };
  m = /^(?:https?:\/\/github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(s);
  if (m) return { repo: m[1] };
  return null;
}

/** A comment body from GitHub: HTML comments and <picture> blocks are noise in a text view. */
const clean = (body) => (body || "").replace(/<!--[\s\S]*?-->/g, "").replace(/<picture>[\s\S]*?<\/picture>/g, "").trim() || " ";

/** True when a section has a thread, a pending comment or the open composer on one of its lines. */
function right_has(s, view) {
  return s.groups.some(g => g.rows.some(r => {
    if (r.number === undefined) return false;
    const key = `${g.file.path}|${r.kind === "-" ? "LEFT" : "RIGHT"}|${r.number}`;
    return view.threadMap.has(key) || view.pendingMap.has(key) || view.composer?.key === key;
  }));
}

const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback; } catch { return fallback; } };
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));

export default class PrGuide extends View {
  init(_p, cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.listScroll = ScrollHandle.new();
    this.screen = "list"; this.tab = load("tab", "review"); this.listSel = 0; this.nav = [];
    this.showTeam = load("team", true); this.showBots = load("bots", true); this.showDrafts = load("drafts", false); this.showSnoozed = false; this.snoozed = load("snoozed", {});
    this.repo = null; this.prs = []; this.repoBusy = false; this.repoError = null;
    this.busy = null; this.error = null; this.note = null; this.token = 0;
    this.pr = null; this.files = []; this.guideSections = []; this.diffSections = []; this.view = "guide";
    this.sel = 0; this.open = {}; this.reviewed = {}; this.doubted = {}; this.hideTests = false; this.onlyThreads = false;
    this.details = null; this.threadMap = new Map(); this.unplaced = []; this.openThreads = {};
    this.pending = []; this.composer = null; this.reviewOpen = false; this.posting = null; this.postError = null;
    this.focusCount = 0;
    const track = (state) => {
      state.on("focus", (_e, cx) => { this.focusCount++; cx.notify(); });
      state.on("blur", (_e, cx) => { this.focusCount = Math.max(0, this.focusCount - 1); cx.notify(); });
      return state;
    };
    this.input = track(InputState.new({ placeholder: "owner/repo, PR number or PR URL" }));
    this.inputOpen = false; this.sugAt = 0; this.found = { text: "", repos: [] }; this.searchToken = 0;
    this.input.on("focus", (_e, cx) => { this.inputOpen = true; this.sugAt = 0; cx.spawn(cx => this.loadRepoList(cx)); cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputOpen = false; cx.notify(); });
    this.input.on("change", (_e, cx) => { this.sugAt = 0; this.searchLater(cx); cx.notify(); });
    this.input.on("submit", (_e, cx) => {
      const text = this.input.value(), target = parseTarget(text), pick = this.suggestions()[this.sugAt];
      this.go(target?.pr || !pick ? text : pick, cx);
    });
    this.draft = track(TextareaState.new({ placeholder: "Write a comment", rows: 3 }));
    this.reviewBody = track(TextareaState.new({ placeholder: "A text for the review (optional for an approval)", rows: 3 }));
    cx.spawn(async (cx) => {
      // Commands for keys.json ("pr-guide:next") and for `herdr-app do pr-guide.next`.
      for (;;) {
        const command = await nextCommand(), guide = this.screen === "guide" && this.pr && !this.busy;
        if (command === "focus") this.handle.focus();
        else if (command === "refresh") cx.spawn(cx => this.poll(cx, true));
        else if (command === "repo" && this.screen === "list") this.input.focus();
        // The list screen: the same actions as its keys j, k and enter.
        else if (command === "list-next" || command === "list-prev") { if (this.screen === "list") { this.listSel = Math.max(0, Math.min(this.nav.length - 1, this.listSel + (command === "list-next" ? 1 : -1))); this.listScroll.scroll_to_item(this.navAt?.[this.listSel] ?? 0); } }
        else if (command === "list-open") { const pr = this.screen === "list" ? this.nav[this.listSel] : null; if (pr) { this.repo = pr.repo; cx.spawn(cx => this.openPr(pr.number, cx)); } }
        else if (command === "list-review" || command === "list-created") { if (this.screen === "list") this.setTab(command.slice(5), cx); }
        else if (!guide) continue;
        else if (command === "back") this.backToList(cx);
        else if (command === "agent") { if (this.view === "guide") askAgent(this, this.sel); }
        else if (command === "unmark") { if (this.view === "guide") clearDoubt(this, this.sel); }
        else if (command === "next") this.select(this.sel + 1, cx);
        else if (command === "prev") this.select(this.sel - 1, cx);
        else if (command === "guide" || command === "diff" || command === "activity") { this.view = command; this.sel = 0; }
        else if (command === "review") this.reviewOpen = !this.reviewOpen;
        else if (command === "threads") this.onlyThreads = !this.onlyThreads;
        else if (command === "theme") this.themeOpen = !this.themeOpen;
        else if (command === "length") this.stepLength(cx);
        else if (command === "section-menu") this.lengthMenu = this.lengthMenu === this.sel ? null : this.sel;
        else if (command === "section-length") {
          const s = this.guideSections[this.sel], now = s?.source?.length ?? lengthOf(shared("pr-guide.length"));
          if (this.view === "guide" && s?.source) cx.spawn(cx => this.setSectionLength(this.sel, LENGTHS[(LENGTHS.indexOf(now) + 1) % LENGTHS.length], cx));
        }
        else if (command === "layout") stepLayout();
        else if (command === "code") { if (this.view === "guide") toggleCode(this, this.sel); }
        else if (command === "agree") { if (this.view === "guide") this.toggleReviewed(this.sel, cx); }
        else if (command === "theme-next" || command === "theme-prev") this.stepTheme(command === "theme-next" ? 1 : -1);
        cx.notify();
      }
    });
    if (checking()) return;
    cx.timer.every(30000, (cx) => {
      cx.spawn(cx => this.poll(cx, false));
      if (this.sawVersion !== G.version) cx.notify();
    });
    cx.spawn(async (cx) => {
      this.config = await loadConfig();
      const p = props() ?? {};
      cx.spawn(cx => this.poll(cx, !G.data));
      if (p.repo) this.repo = p.repo;
      if (p.repo && p.pr) return this.openPr(p.pr, cx);
      await this.findRepo(cx);
    });
  }

  // ---- the lists ----

  isSnoozed(p) { return this.snoozed[p.key] === p.updatedAt; }

  /** Reads the pull requests that want this person. Tells about each new review request. */
  async poll(cx, force) {
    if (G.loading || (!force && Date.now() - G.at < POLL_MS - 5000)) return;
    G.loading = true; G.at = Date.now(); cx.notify();
    try {
      const data = await loadReviews();
      const counts = (p) => !p.draft && (p.direct || this.showTeam) && !this.isSnoozed(p);
      const wanted = [...data.toReview.you, ...data.toReview.team];
      const known = G.known ?? (load("known", null) ? new Set(load("known", [])) : null);
      if (known) {
        const fresh = wanted.filter(p => !known.has(p.key) && counts(p));
        if (fresh.length > 3) notify({ title: `${fresh.length} pull requests want your review`, level: "info" });
        else for (const p of fresh) notify({
          title: p.direct ? "Review requested from you" : `Review requested from ${p.team ?? "your team"}`,
          body: `${p.repo}#${p.number} · ${p.title} · ${p.author}`, level: "info", timeout: 20000,
          action: { name: "tab.new", args: { mod: "pr-guide", name: `#${p.number}`, props: { repo: p.repo, pr: p.number } } },
        });
      }
      G.known = new Set(wanted.map(p => p.key)); save("known", [...G.known]);
      G.data = data; G.error = null;
      const count = wanted.filter(counts).length;
      setBadge(count ? String(count) : null);
    } catch (e) { G.error = String(e.message ?? e); }
    G.loading = false; G.version++; cx.notify();
  }

  /** The folders the person works in now: the focused pane first, then the space. */
  folders() {
    const space = spaces().find(s => s.active), tabs = new Set(space?.tabs.map(t => t.id) ?? []);
    const list = [focused()?.cwd, ...panes().filter(p => tabs.has(p.tab)).map(p => p.cwd), space?.machine ? null : space?.folder];
    return [...new Set(list.filter(Boolean))].slice(0, 5);
  }

  async findRepo(cx) {
    if (!this.repo) {
      for (const cwd of this.folders()) {
        try {
          const r = await exec("gh", ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"], { cwd, timeout: 20000 });
          if (r.code === 0 && r.stdout.trim()) { this.repo = r.stdout.trim(); break; }
        } catch {}
      }
    }
    if (!this.repo) this.repo = load("repo", null);
    cx.notify();
  }

  /** The repositories of this person, read once an hour for all copies of the mod. */
  async loadRepoList(cx) {
    if (G.repos && Date.now() - G.reposAt < 3600000) return;
    G.reposAt = Date.now();
    try { G.repos = await listRepos(); cx.notify(); } catch { G.repos ??= []; }
  }

  /** Searches GitHub for the typed text when the known repositories give few matches. */
  searchLater(cx) {
    const token = ++this.searchToken;
    cx.timer.after(350, (cx) => {
      const text = this.input.value().trim();
      if (token !== this.searchToken || text.length < 2 || parseTarget(text)?.pr || this.matches(text).length >= 5) return;
      cx.spawn(async (cx) => {
        try {
          const repos = await searchRepos(text);
          if (token === this.searchToken) { this.found = { text, repos }; cx.notify(); }
        } catch {}
      });
    });
  }

  /** The repositories the person knows: recent, the one of this space, the review lists, their own. */
  knownRepos() {
    const d = G.data, fromLists = d ? [...Object.values(d.toReview), ...Object.values(d.created)].flat().map(p => p.repo) : [];
    const recent = Array.isArray(shared("pr-guide.recent")) ? shared("pr-guide.recent") : [];
    return [...new Set([...recent, this.repo, ...fromLists, ...(G.repos ?? []), ...this.found.repos].filter(Boolean))];
  }

  /** The known repositories that match a text, best match first: name starts with it, then contains it, then has its letters in order. */
  matches(text) {
    const q = text.trim().toLowerCase(), all = this.knownRepos();
    if (!q) return all;
    const rank = (full) => {
      const f = full.toLowerCase(), name = f.split("/")[1] ?? f;
      if (name.startsWith(q) || f.startsWith(q)) return 0;
      if (f.includes(q)) return 1;
      let i = 0; for (const ch of f) if (ch === q[i]) i++;
      return i === q.length ? 2 : -1;
    };
    return all.map((r, i) => ({ r, i, k: rank(r) })).filter(x => x.k >= 0).sort((a, b) => a.k - b.k || a.i - b.i).map(x => x.r);
  }

  /** The rows of the dropdown under the field. A PR number or URL gives no rows. */
  suggestions() {
    const text = this.input.value();
    if (parseTarget(text)?.pr) return [];
    return this.matches(text).slice(0, SUGGEST);
  }

  remember(repo) {
    const recent = Array.isArray(shared("pr-guide.recent")) ? shared("pr-guide.recent") : [];
    setShared("pr-guide.recent", [repo, ...recent.filter(r => r !== repo)].slice(0, RECENT));
  }

  async loadRepo(cx) {
    const repo = this.repo;
    if (!repo || this.repoBusy) return;
    this.repoBusy = true; this.repoError = null; cx.notify();
    try {
      const out = JSON.parse(await gh(["pr", "list", "-R", repo, "--limit", "40", "--json", "number,title,author,additions,deletions,changedFiles,isDraft,updatedAt,url,reviewDecision"]));
      this.prs = out.map(n => ({ key: `${repo}#${n.number}`, repo, number: n.number, title: n.title, url: n.url, author: n.author?.login ?? "", draft: n.isDraft,
        updatedAt: n.updatedAt, add: n.additions, del: n.deletions, files: n.changedFiles, decision: n.reviewDecision, checks: null, direct: false, team: null, myReview: null }));
      this.prsOf = repo; save("repo", repo); this.remember(repo);
    } catch (e) { this.prs = []; this.repoError = String(e.message ?? e); }
    this.repoBusy = false; cx.notify();
  }

  setTab(tab, cx) {
    this.tab = tab; this.listSel = 0; save("tab", tab);
    if (tab === "repo" && this.prsOf !== this.repo) cx.spawn(cx => this.loadRepo(cx));
    cx.notify();
  }

  backToList(cx) {
    this.token++; this.screen = "list"; this.busy = null; this.error = null; this.composer = null; this.reviewOpen = false;
    cx.spawn(cx => this.poll(cx, Date.now() - G.at > 20000));
    cx.notify();
  }

  go(text, cx) {
    const target = parseTarget(text);
    if (!target) { this.repoError = "Give owner/repo, a PR number or a PR URL."; this.tab = "repo"; cx.notify(); return; }
    if (target.repo) this.repo = target.repo;
    if (!this.repo) { this.repoError = "Give owner/repo first."; this.tab = "repo"; cx.notify(); return; }
    this.input.set_value(""); this.handle.focus();
    if (target.pr) cx.spawn(cx => this.openPr(target.pr, cx));
    else { this.prsOf = null; this.setTab("repo", cx); }
  }

  /** The rows of the shown tab: group heads and pull requests. */
  listItems() {
    const items = [], hidden = [];
    const add = (label, prs) => {
      const shown = prs.filter(p => { if (this.isSnoozed(p)) { hidden.push(p); return false; } return true; });
      if (!shown.length) return;
      items.push({ head: label, count: shown.length });
      for (const p of shown) items.push({ pr: p });
    };
    if (this.tab === "repo") add(this.repo ?? "Repository", this.prs);
    else if (G.data) {
      const groups = this.tab === "review" ? REVIEW_GROUPS : CREATED_GROUPS, data = this.tab === "review" ? G.data.toReview : G.data.created;
      for (const [id, label] of groups) {
        if (id === "team" && !this.showTeam) continue;
        if (id === "bots" && !this.showBots) continue;
        add(label, data[id].filter(p => this.tab !== "review" || this.showDrafts || !p.draft));
      }
    }
    if (this.showSnoozed && hidden.length) { items.push({ head: "Snoozed until the next change", count: hidden.length }); for (const p of hidden) items.push({ pr: p }); }
    this.hiddenCount = hidden.length;
    return items;
  }

  snooze(p, cx) {
    if (this.isSnoozed(p)) delete this.snoozed[p.key]; else this.snoozed[p.key] = p.updatedAt;
    save("snoozed", this.snoozed); G.at = Math.min(G.at, Date.now() - POLL_MS + 15000); cx.notify();
  }

  // ---- one pull request ----

  get sections() { return this.view === "diff" ? this.diffSections : this.guideSections; }

  async openPr(number, cx, fresh = false) {
    const token = ++this.token, repo = this.repo;
    this.screen = "guide"; this.error = null; this.note = null; this.composer = null; this.reviewOpen = false; this.postError = null;
    if (this.pr?.number !== number || this.prRepo !== repo) { this.pr = null; this.guideSections = []; this.diffSections = []; this.files = []; this.details = null; this.view = "guide"; }
    this.busy = `Reading pull request #${number}…`; cx.notify();
    try {
      const details = loadDetails(repo, number).catch(e => ({ error: String(e.message ?? e) }));
      const [view, diff] = await Promise.all([
        gh(["pr", "view", String(number), "-R", repo, "--json", "number,title,body,url,author,baseRefName,headRefName,headRefOid,additions,deletions,changedFiles,state,isDraft"]),
        gh(["pr", "diff", String(number), "-R", repo]),
      ]);
      if (token !== this.token) return;
      const pr = JSON.parse(view), files = parseDiff(diff);
      const length = lengthOf(shared("pr-guide.length"));
      const path = cachePath(repo, pr.number, pr.headRefOid, length);
      let guide = fresh ? null : await readCache(path);
      if (!guide) {
        const hunks = files.reduce((n, f) => n + f.hunks.length, 0);
        this.pr = pr; this.prRepo = repo;
        this.busy = `${this.config.model} writes the ${length.toLowerCase()} guide for ${hunks} hunks in ${files.length} files…${hunks > 40 ? " A large pull request can take more than a minute." : ""}`; cx.notify();
        try {
          guide = await generate(pr, files, this.config, length);
          await writeCache(path, guide);
        } catch (e) {
          if (token !== this.token) return;
          guide = plainGuide(files);
          this.note = `No guide from the model: ${String(e.message ?? e)}`;
        }
      }
      const loaded = await details;
      if (token !== this.token) return;
      this.pr = pr; this.prRepo = repo; this.files = files; this.guide = guide;
      this.guideSections = reconcile(guide, files);
      this.guidePath = path; this.lengthMenu = null; this.rewriting = null;
      this.diffSections = reconcile(plainGuide(files), files);
      this.stateKey = `${repo}#${pr.number}@${pr.headRefOid}`;
      if (fresh) { localStorage.removeItem(`reviewed:${this.stateKey}`); localStorage.removeItem(`doubted:${this.stateKey}`); }
      this.reviewed = load(`reviewed:${this.stateKey}`, {});
      this.doubted = load(`doubted:${this.stateKey}`, {});
      this.pending = load(`pending:${this.stateKey}`, []);
      this.sel = Math.max(0, this.guideSections.findIndex((_s, i) => !this.reviewed[i]));
      this.setDetails(loaded);
      this.setDefaultOpen();
    } catch (e) {
      if (token !== this.token) return;
      this.error = String(e.message ?? e);
    }
    this.busy = null; cx.notify();
    // A copy made by a reload or a new tab has no keyboard until Herdr sends "focus": take it when the guide shows.
    if (this.focusCount === 0 && !checking()) this.handle.focus();
  }

  /** Puts each review thread on its diff line. A thread on a line that the diff does not show goes to Activity. */
  setDetails(details) {
    if (details?.error) { this.note = `No review data: ${details.error}`; details = null; }
    this.details = details; this.threadMap = new Map(); this.unplaced = [];
    if (!details) return;
    const lines = new Set();
    for (const f of this.files) for (const s of this.diffSections) for (const g of s.groups) if (g.file === f)
      for (const r of g.rows) if (r.number !== undefined) lines.add(`${f.path}|${r.kind === "-" ? "LEFT" : "RIGHT"}|${r.number}`);
    for (const t of details.threads) {
      const key = `${t.path}|${t.side}|${t.line}`;
      if (t.line != null && lines.has(key)) this.threadMap.set(key, [...(this.threadMap.get(key) ?? []), t]);
      else this.unplaced.push(t);
    }
  }

  async reloadDetails(cx) {
    const token = this.token;
    const details = await loadDetails(this.prRepo, this.pr.number).catch(e => ({ error: String(e.message ?? e) }));
    if (token !== this.token) return;
    this.setDetails(details); cx.notify();
  }

  /** The guide starts with all code closed. The diff view opens diffs from the top until the row budget is used. Generated files stay closed. */
  setDefaultOpen() {
    this.open = {};
    const talk = new Set([...this.threadMap.entries()].filter(([, list]) => list.some(t => !t.resolved)).map(([key]) => key.split("|")[0]));
    for (const p of this.pending) talk.add(p.path);
    let used = 0;
    this.diffSections.forEach((s, si) => s.groups.forEach((g, gi) => {
      const rows = Math.min(g.rows.length, GROUP_LIMIT);
      const fits = g.file.kind !== "generated" && !(this.hideTests && g.file.kind === "test") && used + rows <= ROW_BUDGET;
      const show = fits || talk.has(g.file.path);
      if (show) used += rows;
      this.open[`diff:${si}:${gi}`] = show;
    }));
  }

  toggleReviewed(si, cx) {
    if (this.reviewed[si]) delete this.reviewed[si]; else this.reviewed[si] = true;
    save(`reviewed:${this.stateKey}`, this.reviewed);
    if (this.reviewed[si]) { delete this.doubted[si]; save(`doubted:${this.stateKey}`, this.doubted); }
    this.guideSections[si].groups.forEach((_g, gi) => { this.open[`guide:${si}:${gi}`] = false; });
    cx.notify();
  }

  select(si, cx) {
    const from = this.sel;
    this.sel = Math.max(0, Math.min(this.sections.length - 1, si));
    let item = this.sel + 1; // child 0 is the summary
    // Also show the neighbor in the direction of travel, so the selection does not stick to the edge.
    if (this.view === "guide" && this.sel !== from) {
      const next = this.sel + (this.sel > from ? 1 : -1), s = this.sections[next];
      if (!s || !s.groups.some((_g, gi) => this.open[`guide:${next}:${gi}`])) item = next + 1;
    }
    this.scroll.scroll_to_item(item);
    cx.timer?.after?.(60, (cx) => cx.notify()); // the top bar shows the title once the scroll has run
    cx.notify();
  }

  openInBrowser(url) {
    if (url) exec(window()?.platform === "macos" ? "open" : "xdg-open", [url]).catch(() => {});
  }

  // ---- comments and the review ----

  compose(composer, cx) {
    this.composer = composer; this.postError = null;
    this.draft.set_value(""); this.draft.focus();
    cx.notify();
  }

  closeComposer(cx) { this.composer = null; this.postError = null; this.handle.focus(); cx.notify(); }

  addPending(cx) {
    const body = this.draft.value().trim(), c = this.composer;
    if (!body || c?.kind !== "line") return;
    this.pending.push({ key: c.key, path: c.path, side: c.side, line: c.line, body });
    save(`pending:${this.stateKey}`, this.pending);
    this.closeComposer(cx);
  }

  removePending(p, cx) {
    this.pending = this.pending.filter(x => x !== p);
    save(`pending:${this.stateKey}`, this.pending); cx.notify();
  }

  /** Sends what the composer holds now: one line comment, a reply in a thread, or a comment on the pull request. */
  sendNow(cx) {
    const body = this.draft.value().trim(), c = this.composer, repo = this.prRepo, pr = this.pr;
    if (!body || !c || this.posting) return;
    this.posting = "comment"; this.postError = null; cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (c.kind === "line") await submitReview(repo, pr.number, pr.headRefOid, "COMMENT", "", [{ path: c.path, side: c.side, line: c.line, body }]);
        else if (c.kind === "reply") await replyToThread(repo, pr.number, c.commentId, body);
        else await commentOnPr(repo, pr.number, body);
        this.composer = null; this.draft.set_value(""); this.handle.focus();
        await this.reloadDetails(cx);
      } catch (e) { this.postError = String(e.message ?? e); }
      this.posting = null; cx.notify();
    });
  }

  resolve(t, cx) {
    if (this.posting) return;
    this.posting = "resolve"; cx.notify();
    cx.spawn(async (cx) => {
      try { await setResolved(t.id, !t.resolved); t.resolved = !t.resolved; delete this.openThreads[t.id]; }
      catch (e) { this.note = `The thread did not change: ${String(e.message ?? e)}`; }
      this.posting = null; cx.notify();
    });
  }

  /** Sends the review: the verdict, the text and all pending line comments in one request. */
  sendReview(event, cx) {
    const body = this.reviewBody.value().trim(), repo = this.prRepo, pr = this.pr;
    if (this.posting) return;
    if (event !== "APPROVE" && !body && !this.pending.length) { this.postError = "Write a text or add a line comment first."; cx.notify(); return; }
    this.posting = event; this.postError = null; cx.notify();
    cx.spawn(async (cx) => {
      try {
        await submitReview(repo, pr.number, pr.headRefOid, event, body, this.pending);
        this.pending = []; save(`pending:${this.stateKey}`, []);
        this.reviewBody.set_value(""); this.reviewOpen = false; this.handle.focus();
        notify({ title: event === "APPROVE" ? "Approved" : event === "REQUEST_CHANGES" ? "Changes requested" : "Review sent", body: `${repo}#${pr.number}`, level: "success" });
        G.at = 0;
        await this.reloadDetails(cx);
      } catch (e) { this.postError = String(e.message ?? e); }
      this.posting = null; cx.notify();
    });
  }

  // ---- keys ----

  key(e, cx) {
    const k = e.keystroke;
    if (this.focusCount > 0) {
      if (k === "escape") {
        if (this.composer) this.closeComposer(cx); else this.handle.focus();
        cx.stop_propagation(); cx.notify();
      } else if (k === "cmd-enter" && this.composer) { if (this.composer.kind === "line") this.addPending(cx); else this.sendNow(cx); cx.stop_propagation(); }
      else if ((k === "down" || k === "up") && this.inputOpen) {
        const n = this.suggestions().length;
        if (n) this.sugAt = (this.sugAt + (k === "down" ? 1 : n - 1)) % n;
        cx.stop_propagation(); cx.notify();
      }
      return;
    }
    if (this.screen === "list") {
      const pr = this.nav[this.listSel];
      if (k === "j" || k === "down") { this.listSel = Math.min(this.nav.length - 1, this.listSel + 1); this.listScroll.scroll_to_item(this.navAt?.[this.listSel] ?? 0); }
      else if (k === "k" || k === "up") { this.listSel = Math.max(0, this.listSel - 1); this.listScroll.scroll_to_item(this.navAt?.[this.listSel] ?? 0); }
      else if (k === "enter" && pr) { this.repo = pr.repo; cx.spawn(cx => this.openPr(pr.number, cx)); }
      else if (k === "s" && pr) this.snooze(pr, cx);
      else if (k === "o" && pr) this.openInBrowser(pr.url);
      else if (k === "1") this.setTab("review", cx);
      else if (k === "2") this.setTab("created", cx);
      else if (k === "3") this.setTab("repo", cx);
      else if (k === "shift-r") cx.spawn(cx => this.tab === "repo" ? this.loadRepo(cx) : this.poll(cx, true));
      else if (k === "/") this.input.focus();
      else return;
    } else {
      if (k === "escape" && this.composer) this.closeComposer(cx);
      else if (k === "escape" && this.reviewOpen) this.reviewOpen = false;
      else if (k === "escape" || k === "backspace") this.backToList(cx);
      else if (!this.pr || this.busy) return;
      else if (k === "j" || k === "down") this.select(this.sel + 1, cx);
      else if (k === "k" || k === "up") this.select(this.sel - 1, cx);
      else if (k === "r" && this.view === "guide" && this.sections.length) { const was = this.reviewed[this.sel]; this.toggleReviewed(this.sel, cx); if (!was) this.select(this.sel + 1, cx); }
      else if (k === "v" && this.view === "guide") stepLayout();
      else if ((k === "enter" || k === "space") && this.view === "guide") toggleCode(this, this.sel);
      else if (k === "g" && this.view === "guide") askAgent(this, this.sel);
      else if (k === "u" && this.view === "guide") clearDoubt(this, this.sel);
      else if (k === "o") this.openInBrowser(this.pr.url);
      else if (k === "a") { this.reviewOpen = !this.reviewOpen; if (this.reviewOpen) this.reviewBody.focus(); }
      else if (k === "t") { this.hideTests = !this.hideTests; this.setDefaultOpen(); }
      else if (k === "f") this.onlyThreads = !this.onlyThreads;
      else if (k === "1" || k === "2" || k === "3") { this.view = ["guide", "diff", "activity"][+k - 1]; this.sel = 0; }
      else if (k === "shift-r") { const n = this.pr.number; cx.spawn(cx => this.openPr(n, cx, true)); }
      else return;
    }
    cx.stop_propagation(); cx.notify();
  }

  // ---- drawing: shared parts ----

  button(id, label, t, on, look = {}) {
    const off = Boolean(look.off);
    return div().id(id).h(26).px(10).flex().flex_none().items_center().rounded(6).border_1().text_size(12)
      .border_color(look.bg ?? t.border).when(Boolean(look.bg), el => el.bg(look.bg)).text_color(look.fg ?? t.muted)
      .when(off, el => el.opacity(0.45)).when(!off, el => el.cursor_pointer().hover(s => s.opacity(0.85).text_color(look.fg ?? t.foreground)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { if (!off) on(cx); }).child(label);
  }

  chip(label, t, color) {
    return div().flex_none().px(6).py(1).rounded(4).border_1().border_color(t.border).text_size(11).text_color(color ?? t.muted).child(label);
  }

  counts(add, del, t) {
    return h_flex().flex_none().gap(6).text_size(11)
      .child(div().text_color(t.ansi2).child(`+${add}`)).child(div().text_color(t.ansi1).child(`−${del}`));
  }

  status(text, t) {
    return h_flex().px(24).py(16).gap(10).items_center().text_color(t.muted)
      .child(div().text_color(t.accent).frames(SPINNER, 90)).child(text);
  }

  tabButton(id, label, active, t, on) {
    return div().id(id).h(28).px(10).flex().flex_none().items_center().rounded(6).text_size(12).cursor_pointer()
      .when(active, el => el.bg(t.selected).text_color(t.foreground)).when(!active, el => el.text_color(t.muted).hover(s => s.bg(t.hover)))
      .on_click((_e, cx) => on(cx)).child(label);
  }

  checkColor(state, t) {
    return state === "SUCCESS" ? t.ansi2 : state === "FAILURE" || state === "ERROR" ? t.ansi1 : state === "PENDING" || state === "EXPECTED" ? t.blocked : t.dim;
  }

  // ---- drawing: the lists ----

  prRow(p, i, t) {
    const lines = p.add + p.del;
    return h_flex().id(`pg-pr-${p.key}`).h(38).flex_none().px(10).gap(10).items_center().rounded(7).cursor_pointer()
      .when(i === this.listSel, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
      .on_click((_e, cx) => { this.listSel = i; this.repo = p.repo; cx.spawn(cx => this.openPr(p.number, cx)); })
      .child(div().w(8).flex_none().text_size(9).text_color(this.checkColor(p.checks, t)).child("●"))
      .child(div().w(150).flex_none().truncate().text_size(12).text_color(t.dim).child(p.repo.split("/")[1] ?? p.repo))
      .child(div().w(48).flex_none().text_color(t.dim).child(`#${p.number}`))
      .child(div().flex_1().min_w(0).truncate().child(p.title))
      .when(p.myReview !== null && (p.direct || p.team !== null), el => el.child(this.chip("Review again", t, t.accent)))
      .when(lines <= QUICK && !p.draft, el => el.child(this.chip("Quick", t, t.ansi2)))
      .when(p.draft, el => el.child(this.chip("Draft", t)))
      .when(p.decision === "CHANGES_REQUESTED", el => el.child(this.chip("Changes requested", t, t.ansi1)))
      .when(p.decision === "APPROVED", el => el.child(this.chip("Approved", t, t.ansi2)))
      .when(this.isSnoozed(p), el => el.child(this.chip("Snoozed", t)))
      .child(div().w(110).flex_none().truncate().text_size(12).text_color(t.dim).child(p.author))
      .child(div().w(86).flex_none().flex().justify_end().child(this.counts(p.add, p.del, t)))
      .child(div().w(30).flex_none().text_right().text_size(11).text_color(t.dim).child(age(p.updatedAt)));
  }

  renderList(t) {
    this.sawVersion = G.version;
    const items = this.listItems(), d = G.data;
    this.nav = items.filter(it => it.pr).map(it => it.pr);
    this.navAt = []; items.forEach((it, at) => { if (it.pr) this.navAt.push(at); });
    this.listSel = Math.max(0, Math.min(this.nav.length - 1, this.listSel));
    const active = (p) => !this.isSnoozed(p) && (this.showDrafts || !p.draft);
    const wants = d ? d.toReview.you.filter(active).length + (this.showTeam ? d.toReview.team.filter(active).length : 0) : 0;
    const mine = d ? Object.values(d.created).flat().length : 0;
    const busy = this.tab === "repo" ? this.repoBusy : G.loading && !d, error = this.tab === "repo" ? this.repoError : G.error;
    let n = -1;
    return v_flex().size_full().min_h(0)
      .child(h_flex().h(48).flex_none().px(16).gap(6).items_center().border_b(1).border_color(t.border)
        .child(div().px(8).font_semibold().text_size(14).child("Reviews"))
        .child(this.tabButton("pg-t-review", `To review${d ? ` ${wants}` : ""}`, this.tab === "review", t, cx => this.setTab("review", cx)))
        .child(this.tabButton("pg-t-created", `Created${d ? ` ${mine}` : ""}`, this.tab === "created", t, cx => this.setTab("created", cx)))
        .child(this.tabButton("pg-t-repo", `${this.repo ? this.repo.split("/")[1] : "Repository"} ▾`, this.tab === "repo", t, cx => { if (this.tab === "repo") this.input.focus(); else this.setTab("repo", cx); }))
        .child(div().flex_1())
        .when(this.tab === "review", el => el
          .child(this.button("pg-o-team", this.showTeam ? "Team requests: on" : "Team requests: off", t, cx => { this.showTeam = !this.showTeam; save("team", this.showTeam); G.at = 0; cx.spawn(cx => this.poll(cx, true)); }))
          .child(this.button("pg-o-bots", this.showBots ? "Bots: on" : "Bots: off", t, cx => { this.showBots = !this.showBots; save("bots", this.showBots); cx.notify(); }))
          .child(this.button("pg-o-draft", this.showDrafts ? "Drafts: on" : "Drafts: off", t, cx => { this.showDrafts = !this.showDrafts; save("drafts", this.showDrafts); cx.notify(); })))
        .when(this.hiddenCount > 0 || this.showSnoozed, el => el.child(this.button("pg-o-snooze", this.showSnoozed ? "Hide snoozed" : `Snoozed: ${this.hiddenCount}`, t, cx => { this.showSnoozed = !this.showSnoozed; cx.notify(); })))
        .child(this.repoField(t))
        .child(this.button("pg-refresh", G.loading ? "Reading…" : "Refresh", t, cx => cx.spawn(cx => this.tab === "repo" ? this.loadRepo(cx) : this.poll(cx, true)))))
      .when(Boolean(busy), el => el.child(this.status("Reading the pull requests…", t)))
      .when(Boolean(error), el => el.child(div().px(24).py(12).text_color(t.ansi1).child(error)))
      .when(!busy && !error && !items.length, el => el.child(div().px(24).py(16).text_color(t.muted).child(
        this.tab === "review" ? "No pull request wants your review." : this.tab === "created" ? "You have no open pull requests."
          : this.repo ? "No open pull requests." : "No GitHub repository in the folder of this space. Type owner/repo in the field.")))
      .child(v_flex().id("pg-list").flex_1().min_h(0).px(16).py(8).overflow_y_scrollbar().track_scroll(this.listScroll).children(items.map((it) => {
        if (it.head) return h_flex().h(34).flex_none().px(10).pt(8).gap(8).items_center().text_size(11).text_color(t.dim).child(it.head).child(String(it.count));
        n++;
        return this.prRow(it.pr, n, t);
      })))
      .child(h_flex().h(28).flex_none().px(24).gap(16).items_center().border_t(1).border_color(t.border).text_size(11).text_color(t.dim)
        .child("↑↓ select").child("enter open").child("s snooze until the next change").child("o GitHub").child("1 2 3 tabs").child("shift-r refresh").child("/ repository or PR"));
  }

  /** The field for owner/repo, a PR number or a PR URL, with a dropdown of repositories while it has the keyboard. */
  repoField(t) {
    const rows = this.inputOpen ? this.suggestions() : [];
    this.sugAt = Math.max(0, Math.min(rows.length - 1, this.sugAt));
    const field = div().id("pg-input").w(280).h(30).px(10).flex().items_center().rounded(7).border_1()
      .border_color(this.inputOpen ? t.input : t.border).cursor_text()
      .child(Input.new(this.input).h_full().text_size(12).text_color(t.foreground));
    const list = v_flex().w(280).mt(4).p(3).rounded(7).border_1().border_color(t.border).bg(t.popover)
      .children(rows.map((r, i) => {
        const [owner, name] = r.includes("/") ? r.split("/", 2) : ["", r];
        return h_flex().id(`pg-sug-${r}`).h(26).px(8).gap(6).items_center().rounded(5).cursor_pointer().text_size(12)
          .when(i === this.sugAt, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
          // A press, not a click: the press takes the keyboard from the field, and the blur closes the list before a click.
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.go(r, cx); })
          .child(div().flex_none().text_color(r === this.repo ? t.foreground : t.muted).child(name))
          .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(owner))
          .when(r === this.repo, el => el.child(div().flex_none().text_size(11).text_color(t.accent).child("✓")));
      }))
      .child(div().px(8).pt(4).pb(2).text_size(10).text_color(t.dim).child(rows.length ? "↑↓ select · enter open · esc close" : G.repos ? "No repository matches. Enter opens owner/repo as typed." : "Reading your repositories…"));
    return Popup.new("pg-input-list", field).anchor("top_left").when(this.inputOpen, el => el.content(list));
  }

  // ---- drawing: threads and composers ----

  composerBlock(t, id) {
    const c = this.composer, sending = this.posting === "comment";
    return v_flex().id(`pg-compose-${id}`).mx(12).my(8).max_w(760).gap(8).text_size(13)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(div().w_full().p(8).rounded(8).border_1().border_color(t.accent).bg(t.background).child(Textarea.new(this.draft).w_full().text_size(13).text_color(t.foreground)))
      .child(h_flex().gap(8).items_center()
        .when(c.kind === "line", el => el.child(this.button("pg-c-add", "Add to review", t, cx => this.addPending(cx), { bg: t.solid, fg: t.solid_foreground })))
        .child(this.button("pg-c-now", sending ? "Sending…" : c.kind === "line" ? "Comment now" : c.kind === "reply" ? "Reply" : "Comment", t, cx => this.sendNow(cx),
          c.kind === "line" ? { off: sending } : { bg: t.solid, fg: t.solid_foreground, off: sending }))
        .child(this.button("pg-c-cancel", "Cancel", t, cx => this.closeComposer(cx)))
        .child(div().text_size(11).text_color(t.dim).child(c.kind === "line" ? "cmd-enter adds to the review" : "cmd-enter sends")))
      .when(Boolean(this.postError), el => el.child(div().text_size(12).text_color(t.ansi1).child(this.postError)));
  }

  comment(cm, t, id) {
    return v_flex().px(12).py(8).gap(4)
      .child(h_flex().gap(8).items_center().child(div().font_semibold().text_size(12).child(cm.author)).child(div().text_size(11).text_color(t.dim).child(age(cm.at))))
      .child(div().w_full().text_size(13).line_height("19px").child(TextView.markdown(id, clean(cm.body)).selectable(true)));
  }

  thread(th, t, label) {
    const open = !th.resolved || this.openThreads[th.id], first = th.comments[0];
    const box = v_flex().mx(12).my(8).max_w(760).rounded(8).border_1().border_color(t.border).bg(t.surface).text_color(t.foreground)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation());
    if (!open) return box.child(h_flex().id(`pg-th-${th.id}`).h(32).px(12).gap(8).items_center().text_size(12).text_color(t.dim).cursor_pointer()
      .on_click((_e, cx) => { this.openThreads[th.id] = true; cx.notify(); })
      .child("Resolved").child(`${first.author} · ${th.comments.length} ${th.comments.length === 1 ? "comment" : "comments"}`).child(div().flex_1()).child("Show"));
    return box
      .when(Boolean(label), el => el.child(div().px(12).pt(8).text_size(11).text_color(t.dim).child(label)))
      .children(th.comments.map(cm => this.comment(cm, t, `pg-cm-${cm.id}`)))
      .when(this.composer?.kind === "reply" && this.composer.thread === th.id, el => el.child(this.composerBlock(t, th.id)))
      .child(h_flex().px(12).py(8).gap(8).border_t(1).border_color(t.border)
        .child(this.button(`pg-th-reply-${th.id}`, "Reply", t, cx => this.compose({ kind: "reply", thread: th.id, commentId: first.id }, cx)))
        .child(this.button(`pg-th-res-${th.id}`, th.resolved ? "Unresolve" : "Resolve", t, cx => this.resolve(th, cx), { off: this.posting === "resolve" }))
        .when(th.resolved, el => el.child(this.button(`pg-th-hide-${th.id}`, "Hide", t, cx => { delete this.openThreads[th.id]; cx.notify(); }))));
  }

  pendingBlock(p, i, t) {
    return v_flex().mx(12).my(8).max_w(760).rounded(8).border_1().border_color(t.blocked).bg(t.surface).text_color(t.foreground)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(h_flex().px(12).pt(8).gap(8).items_center().text_size(11).text_color(t.blocked).child("Pending · not sent").child(div().flex_1())
        .child(div().id(`pg-pend-x-${i}`).px(4).text_color(t.dim).cursor_pointer().hover(s => s.text_color(t.foreground)).on_click((_e, cx) => this.removePending(p, cx)).child("Remove")))
      .child(div().px(12).py(8).text_size(13).line_height("19px").child(TextView.markdown(`pg-pend-${i}`, p.body).raw_html(false)));
  }

  reviewPanel(t) {
    const own = Boolean(this.details?.own), n = this.pending.length, sending = this.posting;
    return v_flex().flex_none().px(24).py(14).gap(10).border_b(1).border_color(t.border).bg(t.surface)
      .child(h_flex().gap(10).items_center()
        .child(div().font_semibold().child("Submit review"))
        .child(div().text_size(12).text_color(t.dim).child(n ? `${n} pending line ${n === 1 ? "comment" : "comments"} go with it` : "No pending line comments. Click a diff line to add one.")))
      .child(div().max_w(820).p(8).rounded(8).border_1().border_color(t.input).bg(t.background).child(Textarea.new(this.reviewBody).w_full().text_size(13).text_color(t.foreground)))
      .child(h_flex().gap(8).items_center()
        .child(this.button("pg-rv-approve", sending === "APPROVE" ? "Sending…" : "Approve", t, cx => this.sendReview("APPROVE", cx), { bg: "#2f9e5a", fg: "#ffffff", off: own || Boolean(sending) }))
        .child(this.button("pg-rv-changes", sending === "REQUEST_CHANGES" ? "Sending…" : "Request changes", t, cx => this.sendReview("REQUEST_CHANGES", cx), { bg: "#b5484a", fg: "#ffffff", off: own || Boolean(sending) }))
        .child(this.button("pg-rv-comment", sending === "COMMENT" ? "Sending…" : "Comment", t, cx => this.sendReview("COMMENT", cx), { off: Boolean(sending) }))
        .child(this.button("pg-rv-cancel", "Cancel", t, cx => { this.reviewOpen = false; this.postError = null; this.handle.focus(); cx.notify(); }))
        .when(own, el => el.child(div().text_size(12).text_color(t.dim).child("This is your pull request. GitHub lets you only comment."))))
      .when(Boolean(this.postError) && !this.composer, el => el.child(div().text_size(12).text_color(t.ansi1).child(this.postError)));
  }

  /** Selects the next guide length. Reads the guide of that length from the cache, or asks the model for it. */
  stepLength(cx) {
    const i = LENGTHS.indexOf(lengthOf(shared("pr-guide.length")));
    setShared("pr-guide.length", LENGTHS[(i + 1) % LENGTHS.length]);
    if (this.pr) cx.spawn(cx => this.openPr(this.pr.number, cx));
  }

  /** Gives one section its own length. Uses a text that exists, or asks the model for the text of this section only. */
  async setSectionLength(si, name, cx) {
    const s = this.guideSections[si], src = s?.source, token = this.token;
    this.lengthMenu = null;
    if (!src || this.rewriting !== null) return cx.notify();
    if (name === lengthOf(shared("pr-guide.length"))) delete src.length;
    else {
      if (typeof src.texts?.[name] !== "string") {
        this.rewriting = si; this.note = null; cx.notify();
        try { src.texts = { ...src.texts, [name]: await rewrite(this.pr, src, this.files, this.config, name) }; }
        catch (e) { if (token === this.token) { this.rewriting = null; this.note = `No ${name.toLowerCase()} text from the model: ${String(e.message ?? e)}`; cx.notify(); } return; }
        if (token !== this.token) return;
        this.rewriting = null;
      }
      src.length = name;
    }
    s.explanation = src.length ? src.texts[src.length] : String(src.explanation ?? "");
    await writeCache(this.guidePath, this.guide);
    cx.notify();
  }

  /** The length control of one section: a small button, and under it the three lengths while it is open. */
  lengthControl(s, si, t) {
    const all = lengthOf(shared("pr-guide.length")), now = s.source.length ?? all, open = this.lengthMenu === si;
    if (this.rewriting === si) return div().flex_none().text_color(t.muted).frames(["Writing ·", "Writing ··", "Writing ···"], 300);
    const trigger = h_flex().gap(4).px(5).rounded(4).border_1().border_color(open ? t.input : t.border).text_size(10).cursor_pointer()
      .text_color(s.source.length ? t.foreground : t.dim).hover(st => st.text_color(t.foreground))
      .child(now).child(open ? "▴" : "▾");
    const menu = v_flex().w(140).mt(4).p(3).rounded(6).border_1().border_color(t.border).bg(t.popover)
      .children(LENGTHS.map(name => h_flex().id(`pg-len-${si}-${name}`).h(24).px(6).gap(6).items_center().rounded(4).cursor_pointer().text_size(12)
        .text_color(name === now ? t.foreground : t.muted).hover(st => st.bg(t.hover))
        .on_click((_e, cx) => cx.spawn(cx => this.setSectionLength(si, name, cx)))
        .child(div().w(10).flex_none().child(name === now ? "✓" : ""))
        .child(div().flex_1().child(name))
        .when(name === all, e => e.child(div().flex_none().text_size(10).text_color(t.dim).child("default")))));
    // A Popover draws its content in a layer above the window, and closes on Escape or a press outside.
    return Popover.new(`pg-len-${si}`).anchor("top_left").open(open)
      .on_open_change((value, cx) => { this.lengthMenu = value ? si : null; cx.notify(); })
      .trigger(trigger).content(menu);
  }

  // ---- the code theme ----

  /** The name of the theme in use. Without a choice, the appearance decides. */
  themeName() {
    const name = shared("pr-guide.theme");
    return THEME_NAMES.includes(name) ? name : settings().dark !== false ? "Linear Dark" : "Linear Light";
  }

  stepTheme(step) {
    const i = THEME_NAMES.indexOf(this.themeName()), n = THEME_NAMES.length;
    setShared("pr-guide.theme", THEME_NAMES[((i < 0 ? 0 : i + step) % n + n) % n]);
  }

  /** All themes as buttons. Each shows its own background and four of its code colors. */
  themePanel(t) {
    const now = this.themeName();
    return h_flex().flex_none().flex_wrap().px(16).py(10).gap(6).border_b(1).border_color(t.border).bg(t.surface)
      .children(THEME_NAMES.map((name, i) => {
        const p = palette(true, name);
        return h_flex().id(`pg-theme-${i}`).h(26).flex_none().px(8).gap(6).items_center().rounded(6).cursor_pointer()
          .bg(p.card).border_1().border_color(name === now ? t.accent : p.line)
          .on_click((_e, cx) => { setShared("pr-guide.theme", name); cx.notify(); })
          .child(h_flex().flex_none().gap(2).children([p.keyword, p.string, p.fn, p.type].map(color => div().w(6).h(6).rounded(3).bg(color))))
          .child(div().flex_none().text_size(11).text_color(p.text).child(name));
      }));
  }

  // ---- drawing: the diff ----

  diffRow(r, c, size, gutter, lang, id, onClick) {
    const h = Math.ceil(size * 1.7), mono = settings().font_family ?? "JetBrains Mono";
    if (r.kind === "@") return div().w_full().h(h).flex_none().px(12).truncate().bg(c.hunk).text_color(c.number).font_family(mono).text_size(size).child(r.text);
    if (r.number === undefined) return div().w_full().h(h).flex_none().px(12).truncate().text_color(c.comment).font_family(mono).text_size(size).child(r.text);
    r.parts ??= tokenize(r.text, lang);
    const add = r.kind === "+", del = r.kind === "-";
    return h_flex().id(id).w_full().h(h).flex_none().font_family(mono).text_size(size).cursor_pointer()
      .when(add, el => el.bg(c.addBg)).when(del, el => el.bg(c.delBg))
      .on_click(onClick)
      .child(div().w(3).h_full().flex_none().when(add, el => el.bg(c.addBar)).when(del, el => el.bg(c.delBar)))
      .child(div().w(gutter).flex_none().text_right().text_color(add ? c.addNumber : del ? c.delNumber : c.number).child(String(r.number)))
      .child(h_flex().flex_1().min_w(0).h_full().pl(14).items_center().overflow_hidden().whitespace_nowrap()
        .children(r.parts.map(p => div().flex_none().text_color(c[p.c]).child(p.t))));
  }

  group(g, si, gi, t, c, size) {
    const id = `${this.view}:${si}:${gi}`, open = Boolean(this.open[id]), f = g.file;
    const parts = f.path.split("/"), name = parts.pop(), lang = language(f.path);
    const gutter = Math.ceil(Math.max(4, String(Math.max(0, ...g.rows.map(r => r.number ?? 0))).length) * size * 0.64) + 6;
    const color = f.status === "A" ? t.ansi2 : f.status === "D" ? t.ansi1 : t.dim;
    let talk = 0;
    for (const r of g.rows) if (r.number !== undefined) {
      const key = `${f.path}|${r.kind === "-" ? "LEFT" : "RIGHT"}|${r.number}`;
      talk += (this.threadMap.get(key)?.filter(x => !x.resolved).length ?? 0) + (this.pendingMap.get(key)?.length ?? 0);
    }
    // "Threads only" keeps the lines near a thread, a pending comment or the open composer.
    if (this.onlyThreads && !talk && !(this.composer?.kind === "line" && this.composer.path === f.path)) return null;
    let near = null;
    if (this.onlyThreads) {
      near = new Set();
      g.rows.forEach((r, ri) => {
        if (r.number === undefined) return;
        const key = `${f.path}|${r.kind === "-" ? "LEFT" : "RIGHT"}|${r.number}`;
        if (this.threadMap.has(key) || this.pendingMap.has(key) || this.composer?.key === key) for (let i = ri - 4; i <= ri + 2; i++) near.add(i);
      });
    }
    const body = [];
    if (open || near) g.rows.slice(0, near ? g.rows.length : GROUP_LIMIT).forEach((r, ri) => {
      if (near && !near.has(ri)) return;
      const side = r.kind === "-" ? "LEFT" : "RIGHT", key = `${f.path}|${side}|${r.number}`;
      body.push(this.diffRow(r, c, size, gutter, lang, `pg-r-${id}-${ri}`, (_e, cx) => { this.sel = si; this.compose({ kind: "line", key, path: f.path, side, line: r.number }, cx); }));
      if (r.number === undefined) return;
      for (const th of this.threadMap.get(key) ?? []) body.push(this.thread(th, t));
      for (const p of this.pendingMap.get(key) ?? []) body.push(this.pendingBlock(p, this.pending.indexOf(p), t));
      if (this.composer?.kind === "line" && this.composer.key === key) body.push(this.composerBlock(t, "line"));
    });
    return v_flex().w_full().rounded(8).border_1().border_color(c.line).overflow_hidden().bg(c.card)
      .child(h_flex().id(`pg-g-${id}`).h(34).flex_none().px(12).gap(8).items_center().bg(c.header).cursor_pointer()
        .on_click((_e, cx) => { this.open[id] = !open; this.sel = si; cx.notify(); })
        .child(div().w(10).flex_none().text_size(10).text_color(c.number).child(open ? "▾" : "▸"))
        .child(div().w(10).flex_none().text_size(11).text_color(color).child(f.status))
        .child(div().flex_none().max_w(320).truncate().text_size(12).font_medium().text_color(c.text).child(name))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(c.comment).child(parts.join("/")))
        .when(talk > 0, el => el.child(div().flex_none().text_size(11).text_color(t.ansi3).child(`${talk} ${talk === 1 ? "thread" : "threads"}`)))
        .when(f.kind !== "code", el => el.child(div().flex_none().px(5).rounded(4).border_1().border_color(c.line).text_size(10).text_color(c.comment).child(f.kind)))
        .child(this.counts(g.add, g.del, t)))
      .when(open || Boolean(near), el => el.child(v_flex().w_full().py(4).children(body)
        .when(!near && g.rows.length > GROUP_LIMIT, e => e.child(div().px(12).py(6).text_size(12).text_color(c.comment).child(`${g.rows.length - GROUP_LIMIT} more lines. Press o to read them on GitHub.`)))));
  }

  section(s, si, t, c, size, wide) {
    const guide = this.view === "guide", done = guide && Boolean(this.reviewed[si]), current = si === this.sel;
    const left = v_flex().gap(10).when(wide, el => el.w(380).flex_none()).when(!wide, el => el.w_full())
      .child(h_flex().gap(8).items_center()
        .child(div().w(3).h(16).flex_none().rounded(2).bg(current ? t.accent : t.border))
        .child(div().flex_1().min_w(0).text_size(15).font_semibold().text_color(done ? t.muted : t.foreground).child(s.title)))
      .child(h_flex().gap(10).items_center().text_size(11).text_color(t.dim)
        .child(`${pad2(si + 1)} / ${pad2(this.sections.length)}`)
        .when(guide, el => el
          .child(div().px(5).rounded(4).border_1().border_color(t.border).text_size(10).child(s.auto ? "Not placed" : KIND_LABEL[s.kind]))
          .child(h_flex().id(`pg-rev-${si}`).gap(6).items_center().cursor_pointer().hover(st => st.text_color(t.foreground))
            .on_click((_e, cx) => { this.sel = si; this.toggleReviewed(si, cx); })
            .child(div().size(13).flex().flex_none().items_center().justify_center().rounded(3).border_1().border_color(done ? t.accent : t.input)
              .when(done, el => el.bg(t.accent).text_color(t.accent_foreground).text_size(9).child("✓")))
            .child("Reviewed")))
        .child(this.counts(s.add, s.del, t))
        .when(guide && Boolean(s.source) && Boolean(this.guide?.model), el => el.child(this.lengthControl(s, si, t))))
      .when(!done && Boolean(s.explanation), el => el.child(div().w_full().text_size(13).line_height("20px").text_color(t.foreground)
        .child(TextView.markdown(`pg-md-${si}-${s.source?.length ?? ""}`, s.explanation).raw_html(false).selectable(true))))
      .when(!done && Boolean(s.check), el => el.child(div().w_full().text_size(13).line_height("20px").text_color(t.blocked)
        .child(TextView.markdown(`pg-ck-${si}`, `Check: ${s.check}`).raw_html(false).selectable(true))))
      .when(!done && wide && s.groups.length > 1, el => el.child(v_flex().gap(2).pt(4)
        .child(div().pb(2).text_size(11).text_color(t.dim).child("Files to review"))
        .children(s.groups.map((g, gi) => {
          const parts = g.file.path.split("/"), name = parts.pop(), id = `${this.view}:${si}:${gi}`;
          return h_flex().id(`pg-fl-${id}`).h(24).px(6).gap(6).items_center().rounded(5).cursor_pointer().hover(st => st.bg(t.hover))
            .on_click((_e, cx) => { this.open[id] = !this.open[id]; this.sel = si; cx.notify(); })
            .child(div().flex_none().max_w(200).truncate().text_size(12).child(name))
            .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(parts.join("/")))
            .child(this.counts(g.add, g.del, t));
        }))));
    const right = v_flex().gap(8).min_w(0).when(wide, el => el.flex_1()).when(!wide, el => el.w_full())
      .children(s.groups.map((g, gi) => this.group(g, si, gi, t, c, size)).filter(Boolean));
    if (this.onlyThreads && !right_has(s, this)) return null;
    return (wide ? h_flex().items_start().gap(28) : v_flex().gap(12)).id(`pg-s-${this.view}-${si}`).w_full().flex_none().px(24).py(20).border_t(1).border_color(t.border)
      .on_mouse_down("left", (_e, cx) => { if (this.sel !== si) { this.sel = si; cx.notify(); } })
      .child(left).child(right);
  }

  activity(t) {
    const d = this.details;
    if (!d) return div().px(24).py(16).text_color(t.muted).child("No review data.");
    const failing = d.checks.filter(c => this.checkColor(c.state, t) === t.ansi1), other = d.checks.filter(c => !failing.includes(c));
    const label = (text) => div().pt(10).text_size(11).text_color(t.dim).child(text);
    return v_flex().id("pg-activity").flex_1().min_h(0).overflow_y_scrollbar().child(v_flex().w_full().max_w(900).px(24).py(16).gap(8)
      .child(label("Reviewers"))
      .when(!d.reviewers.length, el => el.child(div().text_color(t.muted).child("No reviewers.")))
      .child(h_flex().flex_wrap().gap(8).children(d.reviewers.map(r => h_flex().gap(6).px(8).py(3).rounded(6).border_1().border_color(t.border).text_size(12)
        .child(r.login + (r.team ? " (team)" : ""))
        .child(div().text_color(r.state === "APPROVED" ? t.ansi2 : r.state === "CHANGES_REQUESTED" ? t.ansi1 : t.dim).child(STATE_LABEL[r.state] ?? r.state)))))
      .child(label(`Checks · ${d.checks.length}`))
      .when(!d.checks.length, el => el.child(div().text_color(t.muted).child("No checks.")))
      .child(h_flex().flex_wrap().gap(8).children([...failing, ...other].map(c => h_flex().gap(6).px(8).py(3).rounded(6).border_1().border_color(t.border).text_size(12)
        .child(div().text_size(9).text_color(this.checkColor(c.state, t)).child("●")).child(c.name))))
      .child(label("Conversation"))
      .when(!d.timeline.length, el => el.child(div().text_color(t.muted).child("No comments on the pull request.")))
      .children(d.timeline.map((e, i) => v_flex().rounded(8).border_1().border_color(t.border).bg(t.surface)
        .child(h_flex().px(12).pt(8).gap(8).items_center()
          .child(div().font_semibold().text_size(12).child(e.author)).child(div().text_size(11).text_color(t.dim).child(age(e.at)))
          .when(Boolean(e.state), el => el.child(div().text_size(11).text_color(e.state === "APPROVED" ? t.ansi2 : e.state === "CHANGES_REQUESTED" ? t.ansi1 : t.dim).child(STATE_LABEL[e.state] ?? e.state))))
        .child(div().px(12).py(8).text_size(13).line_height("19px").child(TextView.markdown(`pg-tl-${i}`, clean(e.body)).selectable(true)))))
      .when(this.composer?.kind === "pr", el => el.child(this.composerBlock(t, "pr")))
      .when(this.composer?.kind !== "pr", el => el.child(h_flex().child(this.button("pg-pr-comment", "Comment on the pull request", t, cx => this.compose({ kind: "pr" }, cx)))))
      .when(this.unplaced.length > 0, el => el.child(label("Threads on lines that this diff does not show"))
        .children(this.unplaced.map(th => this.thread(th, t, `${th.path}:${th.line ?? th.originalLine ?? "?"}${th.outdated ? " · outdated" : ""}`))))
      .child(div().h(80).flex_none()));
  }

  renderGuide(t) {
    const pr = this.pr, size = Number(settings().font_size) || 12, d = this.details;
    const zoom = Number(settings().zoom) || 1, wide = (this.size?.width ?? 1200) / zoom >= 980;
    const c = palette(settings().dark !== false, shared("pr-guide.theme"));
    const code = this.files.filter(f => f.kind === "code");
    const add = code.reduce((n, f) => n + f.add, 0), del = code.reduce((n, f) => n + f.del, 0);
    const allAdd = this.files.reduce((n, f) => n + f.add, 0), allDel = this.files.reduce((n, f) => n + f.del, 0);
    const reviewed = this.guideSections.filter((_s, i) => this.reviewed[i]).length;
    const ready = !this.busy && this.guideSections.length > 0;
    const openThreads = d ? d.threads.filter(x => !x.resolved).length : 0;
    this.pendingMap = new Map();
    for (const p of this.pending) this.pendingMap.set(p.key, [...(this.pendingMap.get(p.key) ?? []), p]);
    const setView = (view) => (cx) => { this.view = view; this.sel = 0; cx.notify(); };
    if (ready && this.view === "guide") return renderLayout(this, t, { c, size });
    return v_flex().size_full().min_h(0)
      .child(h_flex().h(48).flex_none().px(16).gap(10).items_center().border_b(1).border_color(t.border)
        .child(this.button("pg-back", "←", t, cx => this.backToList(cx)))
        .child(div().flex_1().min_w(0).truncate().font_semibold().text_size(14).child(pr ? pr.title : this.repo ?? "PR guide"))
        .when(Boolean(pr), el => el.child(div().flex_none().text_size(12).text_color(t.dim).child(`${this.prRepo}#${pr.number}`)))
        .when(ready, el => el
          .child(this.counts(add, del, t))
          .when(add !== allAdd || del !== allDel, e => e.child(div().flex_none().text_size(11).text_color(t.dim).child(`code only · all +${allAdd} −${allDel}`))))
        .when(ready && Boolean(d), el => el
          .when(Boolean(d.checkState), e => e.child(this.chip(d.checkState === "SUCCESS" ? "Checks pass" : d.checkState === "FAILURE" || d.checkState === "ERROR" ? "Checks fail" : "Checks run", t, this.checkColor(d.checkState, t))))
          .when(d.decision === "APPROVED", e => e.child(this.chip("Approved", t, t.ansi2)))
          .when(d.decision === "CHANGES_REQUESTED", e => e.child(this.chip("Changes requested", t, t.ansi1)))
          .when(d.decision === "REVIEW_REQUIRED", e => e.child(this.chip("Review required", t)))
          .when(d.mergeable === "CONFLICTING", e => e.child(this.chip("Conflicts", t, t.ansi1)))
          .when(d.state !== "OPEN", e => e.child(this.chip(d.state === "MERGED" ? "Merged" : "Closed", t)))))
      .when(ready, el => el.child(h_flex().h(40).flex_none().px(16).gap(6).items_center().border_b(1).border_color(t.border)
        .child(this.tabButton("pg-v-guide", "Guide", this.view === "guide", t, setView("guide")))
        .child(this.tabButton("pg-v-diff", "Diff", this.view === "diff", t, setView("diff")))
        .child(this.tabButton("pg-v-activity", `Activity${openThreads ? ` · ${openThreads} open` : ""}`, this.view === "activity", t, setView("activity")))
        .child(div().flex_1())
        .when(this.view === "guide", e => e.child(this.chip(`${reviewed} / ${this.guideSections.length} reviewed`, t, reviewed === this.guideSections.length ? t.done : t.muted)))
        .child(this.button("pg-threads", this.onlyThreads ? "Threads only: on" : "Threads only: off", t, cx => { this.onlyThreads = !this.onlyThreads; cx.notify(); }))
        .child(this.button("pg-tests", this.hideTests ? "Tests: hidden" : "Tests: shown", t, cx => { this.hideTests = !this.hideTests; this.setDefaultOpen(); cx.notify(); }))
        .child(this.button("pg-length", `Guide: ${lengthOf(shared("pr-guide.length"))}`, t, cx => this.stepLength(cx)))
        .child(this.button("pg-theme", `Theme: ${this.themeName()}`, t, cx => { this.themeOpen = !this.themeOpen; cx.notify(); }))
        .child(this.button("pg-open", "GitHub", t, () => this.openInBrowser(pr.url)))
        .child(this.button("pg-regen", "Regenerate", t, cx => cx.spawn(cx => this.openPr(pr.number, cx, true))))
        .child(this.button("pg-review", this.pending.length ? `Review · ${this.pending.length} pending` : "Review", t, cx => { this.reviewOpen = !this.reviewOpen; this.postError = null; if (this.reviewOpen) this.reviewBody.focus(); cx.notify(); }, { bg: t.solid, fg: t.solid_foreground }))))
      .when(ready && this.reviewOpen, el => el.child(this.reviewPanel(t)))
      .when(ready && this.themeOpen, el => el.child(this.themePanel(t)))
      .when(Boolean(this.busy), el => el.child(this.status(this.busy, t)))
      .when(Boolean(this.error), el => el.child(div().px(24).py(12).text_color(t.ansi1).child(this.error)))
      .when(ready && this.view === "activity", el => el.child(this.activity(t)))
      .when(ready && this.view !== "activity", el => el.child(v_flex().id(`pg-scroll-${this.view}`).flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .child(v_flex().w_full().flex_none().px(24).py(16).gap(8)
          .child(h_flex().gap(8).text_size(12).text_color(t.dim)
            .child(pr.author?.login ?? "").child("·").child(`${pr.headRefName} → ${pr.baseRefName}`).child("·").child(`${this.files.length} files`)
            .when(pr.isDraft, e => e.child("·").child("draft"))
            .when(this.view === "guide" && Boolean(this.guide?.model), e => e.child("·").child(`guide by ${this.guide.model}`))
            .when(this.view === "diff", e => e.child("·").child("all files, by file type")))
          .when(this.view === "guide" && Boolean(this.guide?.summary), e => e.child(div().max_w(820).text_size(14).line_height("21px").child(TextView.markdown("pg-summary", this.guide.summary).raw_html(false).selectable(true))))
          .when(this.view === "guide" && Boolean(this.guide?.cut), e => e.child(div().text_size(11).text_color(t.dim).child("The model read only the start of each long hunk. The diffs below are complete.")))
          .when(Boolean(this.note), e => e.child(div().text_size(12).text_color(t.ansi1).child(this.note))))
        .children(this.sections.map((s, si) => this.section(s, si, t, c, size, wide)).filter(Boolean))
        .when(this.onlyThreads && !this.threadMap.size && !this.pending.length, e => e.child(div().px(24).py(16).text_color(t.muted).child("No threads on the lines of this diff. Press f to show all changes.")))
        .child(div().h(120).flex_none())))
      .when(ready, el => el.child(h_flex().h(28).flex_none().px(24).gap(16).items_center().border_t(1).border_color(t.border).text_size(11).text_color(t.dim)
        .child("j k section").child("r reviewed").child("click a line to comment").child("a review").child("1 2 3 views").child("f threads only").child("t tests").child("o GitHub").child("shift-r regenerate").child("esc list")));
  }

  render(_cx) {
    const t = theme();
    return v_flex().id("pr-guide").relative().size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
      .track_focus(this.handle)
      .on_size_change((size, cx) => { this.size = size; cx.notify(); })
      .on_mouse_down("left", () => { if (this.focusCount === 0) this.handle.focus(); })
      .on_key_down((e, cx) => this.key(e, cx))
      .child(this.screen === "guide" ? this.renderGuide(t) : this.renderList(t));
  }
}
