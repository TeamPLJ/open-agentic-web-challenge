import { caseReport } from "../../card/case-report.ts";
import { siteOrigin, type createPublicLookup } from "../../executor/public-lookup.ts";
import type { purposeUsage } from "../../executor/purpose-usage.ts";
import type { LoginMap } from "../../restore/status-channel.ts";
import { positive, type Site } from "../../../platform/common.ts";
import { reportView } from "../session/show-report.ts";
import { drawReport } from "./report-panel.ts";
import { element } from "./panel.ts";

type Reads = ReturnType<typeof createPublicLookup>;
type Ledger = ReturnType<typeof purposeUsage>;
export type LiveCase = ReturnType<typeof liveCase>;

export function verifiedLogin(sessions: LoginMap, site: Site) {
  const login = sessions.get(site);
  if (login?.site === site && login.origin === siteOrigin(site) && login.session && login.tab &&
      login.account && positive(login.space) && positive(login.expires) && login.expires > Date.now()) return login;
}

/** One renderer per intake. Inputs are local observations, never callbacks into the model or a site. */
export function liveCase(caseId: string, sessions: LoginMap) {
  const section = element("#case-report");
  const owner = (site: Site) => verifiedLogin(sessions, site);
  const book = caseReport(caseId, owner);
  const ledgers = new Set<Ledger>();
  const sites = new Set<Site>();
  let scope = "";
  let previous = "";
  let stopped = false;
  let queued = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function bind(site: Site) {
    if (!book.bind(site)) return false;
    sites.add(site);
    return true;
  }

  function draw() {
    if (stopped) return;
    clearTimeout(timer);
    section.dataset.live = "";
    const result = book.screenSnapshot();
    if ("state" in result) {
      section.textContent = result.state === "HIDDEN" ?
        "This case cannot be verified in the current account or demo space." :
        "These results could not be matched to one case. Check the original numbers.";
      return;
    }
    const deadlines = [...sites].map(site => owner(site)?.expires ?? 0);
    for (const row of result.details.rows) if (row.expiresAt) deadlines.push(row.expiresAt);
    const now = Date.now();
    const next = Math.min(...deadlines.filter(t => t > now));
    if (Number.isFinite(next)) timer = setTimeout(draw, Math.min(2147483647, next - now + 1));
    const report = reportView(result.report);
    if (!report) { section.textContent = "Report unavailable."; return; }
    const summary = document.createElement("p");
    if (result.partial) {
      // The progress strings and cumulative ledger cover the entire case.
      summary.textContent = "Only currently verified sites are included in these totals. Reconnect with the original account and demo space to see other results.";
    } else {
      const reads = [...ledgers].reduce((n, ledger) =>
        n + ledger.report().entries.filter(e => e.stage === "status").length, 0);
      summary.textContent = previous + (scope || "No investigation started.") + " Status checks: " + reads + ".";
    }
    const nodes = drawReport(report, result.details);
    section.replaceChildren(...nodes.slice(0, 2), summary, ...nodes.slice(2));
  }
  function refresh() {
    if (queued || stopped) return;
    queued = true;
    queueMicrotask(() => { queued = false; draw(); });
  }
  // Revoking a grant erases its targets and draft evidence. Preserve only a local
  // count of prior work, separate from the current grant and the cumulative ledger.
  function pause(view: ReturnType<Reads["progress"]>) {
    const snapshot = book.snapshot();
    if (!("report" in snapshot) || !view.investigated) return;
    const counts = snapshot.report.counts;
    previous = "Before the settings change, " + view.investigated + " posts were checked. " +
      (counts.WAITING ?? 0) + " waiting for details, " + (counts.HELD ?? 0) +
      " on hold. Unsent drafts need fresh checks and approval. Current permissions: ";
  }
  function progress(stats: ReturnType<Reads["report"]>, view: ReturnType<Reads["progress"]>, paused: boolean) {
    const visited = [...new Set(stats.attempts.map(a => a.site === "SOCIAL" ? "Weave" : "Frame"))];
    const remaining = view.unchecked.length + view.skipped.length;
    const pending = [...new Set(view.unchecked.map(item => item.site === "SOCIAL" ? "Weave" : "Frame"))];
    const cause = stats.hardLimit || view.state === "CONTINUE" ? "Limit reached." :
      paused || ["REPLAN", "HOLD", "STOP"].includes(view.state) ? "Investigation paused." :
      view.state === "WAIT" ? "In progress." : "";
    const extent = view.investigated ? "Posts checked: " + view.investigated + "." :
      view.emptyLists.length ? "No posts found in the permitted lists checked." : "Posts not investigated.";
    scope = [extent, visited.length ? "Lookups: " + visited.join(", ") + "." : "",
      "Investigation calls: " + stats.used.remote + ".", cause,
      pending.length ? "Remaining sources: " + pending.join(", ") + "." : "",
      remaining ? "Outstanding checks: " + remaining + ". See the investigation for reasons." : ""].filter(Boolean).join(" ");
    refresh();
  }
  window.addEventListener("focus", draw);
  document.addEventListener("visibilitychange", draw);
  return { book, bind, refresh, pause, progress, track(ledger: Ledger) { ledgers.add(ledger); refresh(); },
    close() {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("focus", draw);
      document.removeEventListener("visibilitychange", draw);
      book.end();
      ledgers.clear();
      section.replaceChildren();
      delete section.dataset.live;
    } };
}
