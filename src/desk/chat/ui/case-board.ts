import { requestNumber } from "../../../platform/draft/index.ts";
import { readReceipt } from "../../card/entry.ts";
import type { Delivery } from "../../card/report-delivery.ts";
import type { Display } from "../../drafting/book.ts";
import type { Site } from "../../investigation/intake.ts";
import { draftReason, postTitle, refusalReason, siteNames } from "./case-progress.ts";

type Draft = Pick<Display, "site" | "target" | "outcome" | "reasonCode"> & {
  pending?: "HUMAN"|"QUALITY"|"ERROR"|"DETAIL"|"COMPARE"|"FACT"|"DEFERRED"|"GOAL"|"CONTEXT"; allowed: boolean; checking: boolean; questions: readonly string[];
};
export type BoardAttempt = { site: Site; target: string; pending: boolean; delivery?: Delivery; previous?: boolean };
const labels = {
  waiting: "Waiting", held: "On hold", ready: "Ready", excluded: "Excluded",
  checking: "Checking", received: "Received", unknown: "Unverified",
};
type Card = { site: Site; title: string; status: keyof typeof labels; reason: string };

// Only a public post locator and fixed language can cross this boundary.
// The board retains no drafts, logins, receipt numbers or free-text answers.
function card(item: Draft | BoardAttempt, status: Card["status"], reason: string): Card {
  const name = postTitle(item.target, item.site);
  return name ? { site:item.site, title:name, status, reason } :
    { site:item.site, title:"Unverified post", status:"held", reason:"Check the post on the site." };
}

export function draftCard(item: Draft) {
  if (item.pending === "HUMAN") return card(item,"held","Requires human review. The face comparison was inconclusive.");
  if (item.pending === "QUALITY") return card(item,"held","Image quality remains insufficient after a detail check.");
  if (item.pending === "ERROR") return card(item,"held","Comparison failed. No conclusion is available.");
  if (item.pending === "DETAIL") return card(item,"checking","Post details unverified. Retrieve details before assessment.");
  if (item.pending === "COMPARE") return card(item,"held","Comparison incomplete. Recheck before classification.");
  if (!item.allowed) return card(item, "waiting", "Allow draft preparation.");
  if (item.checking) return card(item, "checking", "Verifying the current post.");
  if (item.pending === "FACT") return card(item,"waiting","Similarity alone is insufficient. Confirm the change when asked.");
  if (item.pending === "GOAL") return card(item,"held","Your model held this post because it may be outside your review criteria.");
  if (item.pending === "CONTEXT") return card(item,"held","Your model found too little public context to ask about this post.");
  if (item.pending === "DEFERRED") return card(item,"held","Change not confirmed. Resume with Review held posts.");
  const reason = item.reasonCode === "MISSING_FIELDS" && item.questions.includes("timeRange")
    ? "Video start time needed." : draftReason(item.reasonCode);
  const status = item.outcome === "READY" ? "ready" : item.outcome === "EXCLUDED" ? "excluded" :
    item.outcome === "WAITING" ? "waiting" : "held";
  const action = status === "excluded" ? " No report will be prepared." :
    item.outcome === "UNAVAILABLE" ? " See direct reporting guidance." :
    status === "held" && item.reasonCode === "INSUFFICIENT_EVIDENCE" ? " Recheck before reporting." : "";
  return card(item, status, reason + action);
}

// The caller has already filtered the attempt ledger by account and space and
// resolved the latest verified update on the original (site, requestId) pair.
export function attemptCard(row: BoardAttempt): Card {
  const unknown = () => card(row, "unknown", "Check the original request. Do not resend.");
  if (row.pending) return card(row, "checking", "Sending. Wait for a receipt.");
  if (!row.delivery) return unknown();
  const { entry, progress } = row.delivery;
  if (entry.site !== row.site || !requestNumber(entry.requestId)) return unknown();
  if ((entry.service !== undefined || entry.postId !== undefined) &&
      entry.service + "/" + entry.postId !== row.target) return unknown();
  if (progress) return card(row, "checking", "Awaiting confirmation. Do not resend.");
  if (entry.code === "REJECTED") return card(row, "held", refusalReason(entry.rejectCode));
  if (entry.code === "UNKNOWN_OUTCOME" || !requestNumber(entry.receiptId) || !readReceipt(entry)) return unknown();
  const review = {
    PENDING: "Site review pending.", NEED_INFO: "Site requested more details.",
    DECLINED: "Declined after review.", RESOLVED: "Resolved. Removal not verified.",
    NO_ACTION: "Reviewed without action.",
  };
  return card(row, "received", row.previous ?
    "Previous result. Check the original request for updates. Do not resend." : review[entry.code]);
}

export function confirmedAttempt(row: BoardAttempt) {
  return attemptCard(row).status === "received";
}

export function summarize(drafts: Card[], attempts: Card[]) {
  // A fresh draft exists for an attempted target only after a verified release.
  const latest = new Map<string, Card>();
  for (const item of [...attempts, ...drafts]) latest.set(item.title, item);
  const posts = [...latest.values()];
  return { posts, received:posts.filter(item => item.status === "received").length };
}

export function siteActivity(site: Site, attempts: readonly {site: Site; outcome: string; tool?: string}[],
  decisions: readonly {site?: Site; phase: string; sent: boolean}[]) {
  const reads = attempts.filter(a => a.site === site);
  const tools = ["lookup_profile","get_post_public"].filter(name => reads.some(item => item.tool === name));
  return { ...(tools.length ? { tools } : {}), reads:reads.length, matches:reads.filter(a => a.outcome === "MATCH").length,
    lists:decisions.filter(d => d.site === site && d.phase === "list" && d.sent).length };
}

type SiteRow = { site: Site; activity?: ReturnType<typeof siteActivity> };
type Snapshot = { drafts: Card[]; attempts: Card[]; sites: SiteRow[]; rendered?: string; open?: boolean };
const snapshots = new WeakMap<HTMLElement, Snapshot>();
function element<K extends keyof HTMLElementTagNameMap>(tag: K, text: string) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function update(change: Partial<Snapshot>) {
  const board = document.querySelector<HTMLElement>("#case-board");
  if (!board?.querySelector) return;
  const state: Snapshot = snapshots.get(board) ?? { sites:[], drafts:[], attempts:[] };
  Object.assign(state, change);
  snapshots.set(board, state);
  const { posts, received } = summarize(state.drafts, state.attempts);

  // Background reads alone must not interrupt the ordinary status announcement.
  const signature = JSON.stringify([state.sites, posts]);
  if (signature === state.rendered) return;
  state.rendered = signature;
  board.hidden = !state.sites.length && !posts.length;
  const counts = element("div", "");
  counts.className = "board-counts";

  const summary = posts.some(p => p.status === "unknown") ? "Check the original request. Do not resend." :
    posts.some(p => p.status === "waiting") ? "See what each post needs." :
    posts.some(p => p.status === "ready") ? "Review each ready draft separately." :
    posts.some(p => p.status === "held") ? "Check the reason for each hold." :
    received ? "A receipt does not confirm removal." : "";
  counts.append(element("strong", posts.length ? "Post results" : "Search permissions"), element("span", summary));
  const sites = element("div", "");
  sites.className = "board-sites";
  const diagnostics = element("div", "");
  diagnostics.className = "board-sites";
  for (const { site, activity } of state.sites) {
    const row = element("div", "");
    row.dataset.site = site;
    row.append(element("strong", siteNames[site]), element("span", activity ? "Search allowed" : "No active search permission"));
    sites.append(row);
    if (activity) {
      const detail = element("div", "");
      detail.dataset.site = site;
      detail.append(element("strong", siteNames[site]), element("span",
        "List requests " + activity.lists + " · MCP reads " + activity.reads + " · With results " + activity.matches));
      if (activity.tools) detail.append(element("code", activity.tools.join(" · ")));
      diagnostics.append(detail);
    }
  }
  const list = element("ul", "");
  list.className = "board-posts";
  for (const post of posts) {
    const row = element("li", "");
    row.dataset.status = post.status;
    row.append(element("strong", post.title), element("b", labels[post.status]), element("span", post.reason));
    list.append(row);
  }
  const scroll = board.querySelector(".board-posts")?.scrollTop ?? 0;
  state.open = board.querySelector("details")?.open ?? state.open ?? false;
  board.replaceChildren(counts, sites);
  const jump = document.querySelector<HTMLElement>("#return-board");
  if (jump) jump.hidden = board.hidden;
  if (posts.length) {
    board.append(list);
    list.scrollTop = scroll;
  }
  if (posts.length || diagnostics.children.length) {
    const details = element("details", "");
    details.open = state.open;
    details.append(element("summary", "View processing details"));
    if (posts.length) details.append(element("p", received + " of " + posts.length + " received"));
    details.append(diagnostics);
    board.append(details);
  }
}

export function paintSites(sites: SiteRow[]) { update({ sites }); }
export function paintDrafts(items: Draft[]) { update({ drafts:items.map(draftCard) }); }
export function paintAttempts(rows: BoardAttempt[]) { update({ attempts:rows.map(attemptCard) }); }
// The login timer can fire before the window-close notification. Remove
// projected results and counters for the expired owner immediately.
export function pruneBoard(owns: (site: Site) => boolean) {
  const board = document.querySelector<HTMLElement>("#case-board");
  const state = board && snapshots.get(board);
  if (!state) return;
  const keep = (row: { site: Site }) => owns(row.site);
  const drafts = state.drafts.filter(keep);
  const attempts = state.attempts.filter(keep);
  const sites = state.sites.map(row => row.activity && !keep(row) ? { site: row.site } : row);
  if (drafts.length === state.drafts.length && attempts.length === state.attempts.length &&
      sites.every((row, i) => row === state.sites[i])) return;
  update({ drafts, attempts, sites });
  const line = document.querySelector<HTMLElement>("#case-guidance");
  if (line) { line.textContent = ""; line.hidden = true; }
}

export function clearBoard() {
  const board = document.querySelector<HTMLElement>("#case-board");
  if (!board?.querySelector) return;
  snapshots.delete(board);
  board.replaceChildren();
  board.hidden = true;
  const jump = document.querySelector<HTMLElement>("#return-board");
  if (jump) jump.hidden = true;
}
