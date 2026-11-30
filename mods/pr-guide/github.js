// GitHub through the gh command line: review lists, threads and reviews.
import * as fs from "fs/promises";
import { gh, dataDir } from "./guide.js";

async function gql(query, vars = {}) {
  const args = ["api", "graphql", "-f", `query=${query}`];
  for (const [k, v] of Object.entries(vars)) args.push(typeof v === "number" ? "-F" : "-f", `${k}=${v}`);
  const out = JSON.parse(await gh(args));
  if (out.errors?.length) throw new Error(out.errors[0].message);
  return out.data;
}

/** POST with a JSON body. The body goes through a file, because a mod cannot write to stdin. */
async function post(path, payload) {
  await fs.mkdir(dataDir(), { recursive: true });
  const file = `${dataDir()}/post-${Date.now()}.json`;
  await fs.writeFile(file, JSON.stringify(payload));
  try { return JSON.parse(await gh(["api", "-X", "POST", path, "--input", file]) || "{}"); }
  finally { fs.unlink(file).catch(() => {}); }
}

const PR = `fragment P on PullRequest {
  number title url isDraft updatedAt additions deletions changedFiles reviewDecision
  repository { nameWithOwner } author { login __typename }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
  reviewRequests(first: 20) { nodes { requestedReviewer { __typename ... on User { login } ... on Team { name } } } }
  latestReviews(first: 20) { nodes { author { login } state } }
}`;

function summary(n, me) {
  const requests = n.reviewRequests?.nodes?.map(r => r.requestedReviewer).filter(Boolean) ?? [];
  const mine = n.latestReviews?.nodes?.find(r => r.author?.login === me);
  return {
    key: `${n.repository.nameWithOwner}#${n.number}`, repo: n.repository.nameWithOwner, number: n.number,
    title: n.title, url: n.url, author: n.author?.login ?? "", bot: n.author?.__typename === "Bot", draft: n.isDraft, updatedAt: n.updatedAt,
    add: n.additions, del: n.deletions, files: n.changedFiles, decision: n.reviewDecision,
    checks: n.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state ?? null,
    direct: requests.some(r => r.__typename === "User" && r.login === me),
    team: requests.find(r => r.__typename === "Team")?.name ?? null,
    myReview: mine?.state ?? null,
  };
}

/**
 * The pull requests that want this person, in groups.
 * toReview: you (asked by name), team (asked through a team), bots (the author is a bot), waiting (you reviewed, the author must act), approved (by you).
 * created: approved, changes, failing, waiting, draft. The order is the distance to a merge.
 */
export async function loadReviews() {
  const data = await gql(`query($a: String!, $b: String!, $c: String!) {
    viewer { login }
    requested: search(query: $a, type: ISSUE, first: 50) { nodes { ...P } }
    reviewed: search(query: $b, type: ISSUE, first: 50) { nodes { ...P } }
    created: search(query: $c, type: ISSUE, first: 50) { nodes { ...P } }
  } ${PR}`, {
    a: "is:open is:pr review-requested:@me archived:false sort:updated-desc",
    b: "is:open is:pr reviewed-by:@me -author:@me archived:false sort:updated-desc",
    c: "is:open is:pr author:@me archived:false sort:updated-desc",
  });
  const me = data.viewer.login, list = (nodes) => nodes.filter(n => n?.number).map(n => summary(n, me));
  const requested = list(data.requested.nodes), asked = new Set(requested.map(p => p.key));
  const reviewed = list(data.reviewed.nodes).filter(p => !asked.has(p.key));
  const created = list(data.created.nodes);
  const group = (p) => p.draft ? "draft" : p.decision === "APPROVED" ? "approved" : p.decision === "CHANGES_REQUESTED" ? "changes"
    : p.checks === "FAILURE" || p.checks === "ERROR" ? "failing" : "waiting";
  return {
    me,
    toReview: {
      you: requested.filter(p => p.direct && !p.bot),
      team: requested.filter(p => !p.direct && !p.bot),
      bots: requested.filter(p => p.bot),
      waiting: reviewed.filter(p => p.myReview !== "APPROVED"),
      approved: reviewed.filter(p => p.myReview === "APPROVED"),
    },
    created: Object.fromEntries(["approved", "changes", "failing", "waiting", "draft"].map(g => [g, created.filter(p => group(p) === g)])),
  };
}

/** Review state, checks, comments and review threads of one pull request. */
export async function loadDetails(repo, number) {
  const [owner, name] = repo.split("/");
  const data = await gql(`query($owner: String!, $name: String!, $n: Int!) {
    viewer { login }
    repository(owner: $owner, name: $name) { pullRequest(number: $n) {
      id viewerDidAuthor reviewDecision mergeable state
      commits(last: 1) { nodes { commit { statusCheckRollup { state contexts(first: 60) { nodes {
        __typename ... on CheckRun { name conclusion status } ... on StatusContext { context state } } } } } } }
      reviewRequests(first: 20) { nodes { requestedReviewer { __typename ... on User { login } ... on Team { name } } } }
      latestReviews(first: 30) { nodes { author { login } state } }
      reviews(first: 60) { nodes { author { login } state body submittedAt } }
      comments(first: 60) { nodes { author { login } body createdAt } }
      reviewThreads(first: 100) { nodes { id isResolved isOutdated path line originalLine diffSide
        comments(first: 50) { nodes { databaseId author { login } body createdAt } } } }
    } }
  }`, { owner, name, n: number });
  const pr = data.repository.pullRequest, rollup = pr.commits.nodes[0]?.commit?.statusCheckRollup;
  const checks = (rollup?.contexts?.nodes ?? []).map(c => c.__typename === "CheckRun"
    ? { name: c.name, state: c.status === "COMPLETED" ? c.conclusion : "PENDING" }
    : { name: c.context, state: c.state });
  // A check can run more than once: keep one entry for each name, the failed one first.
  const byName = new Map();
  for (const c of checks) if (!byName.has(c.name) || c.state === "FAILURE") byName.set(c.name, c);
  const uniqueChecks = [...byName.values()];
  const reviewers = pr.latestReviews.nodes.map(r => ({ login: r.author?.login ?? "", state: r.state }));
  for (const r of pr.reviewRequests.nodes) {
    const who = r.requestedReviewer;
    if (who) reviewers.push({ login: who.login ?? who.name, state: "REQUESTED", team: who.__typename === "Team" });
  }
  const timeline = [
    ...pr.comments.nodes.map(c => ({ author: c.author?.login ?? "", body: c.body, at: c.createdAt, state: null })),
    ...pr.reviews.nodes.filter(r => r.body || r.state !== "COMMENTED").map(r => ({ author: r.author?.login ?? "", body: r.body, at: r.submittedAt, state: r.state })),
  ].filter(e => e.at).sort((a, b) => a.at.localeCompare(b.at));
  const threads = pr.reviewThreads.nodes.map(t => ({
    id: t.id, resolved: t.isResolved, outdated: t.isOutdated, path: t.path, line: t.line, originalLine: t.originalLine, side: t.diffSide ?? "RIGHT",
    comments: t.comments.nodes.map(c => ({ id: c.databaseId, author: c.author?.login ?? "", body: c.body, at: c.createdAt })),
  })).filter(t => t.comments.length);
  return { me: data.viewer.login, own: pr.viewerDidAuthor, decision: pr.reviewDecision, mergeable: pr.mergeable, state: pr.state,
    checkState: rollup?.state ?? null, checks: uniqueChecks, reviewers, timeline, threads };
}

/** One review: the verdict, a text, and the line comments, sent in one request. event: APPROVE, REQUEST_CHANGES or COMMENT. */
export function submitReview(repo, number, sha, event, body, comments) {
  const payload = { commit_id: sha, event, comments: comments.map(c => ({ path: c.path, line: c.line, side: c.side, body: c.body })) };
  if (body) payload.body = body;
  return post(`repos/${repo}/pulls/${number}/reviews`, payload);
}

export const replyToThread = (repo, number, commentId, body) => post(`repos/${repo}/pulls/${number}/comments/${commentId}/replies`, { body });

export const commentOnPr = (repo, number, body) => post(`repos/${repo}/issues/${number}/comments`, { body });

export function setResolved(threadId, resolved) {
  const op = resolved ? "resolveReviewThread" : "unresolveReviewThread";
  return gql(`mutation($id: ID!) { ${op}(input: { threadId: $id }) { thread { id isResolved } } }`, { id: threadId });
}

/** The 100 repositories of this person (own, collaborator, organization member) with the most recent push first. */
export async function listRepos() {
  const out = await gh(["api", "user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member", "-q", ".[].full_name"]);
  return out.split("\n").map(s => s.trim()).filter(Boolean);
}

/** Repositories on GitHub that match a typed text. "owner/part" searches the repositories of that owner. */
export async function searchRepos(text) {
  const [owner, part] = text.includes("/") ? text.split("/", 2) : [null, text];
  const q = [part ? `${part} in:name` : "", owner ? `user:${owner}` : ""].filter(Boolean).join(" ");
  if (!q) return [];
  const out = await gh(["api", "-X", "GET", "search/repositories", "-f", `q=${q}`, "-f", "per_page=10", "-q", ".items[].full_name"]);
  return out.split("\n").map(s => s.trim()).filter(Boolean);
}
