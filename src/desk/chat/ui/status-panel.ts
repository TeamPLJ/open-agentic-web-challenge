import { pendingDecision, decidingWithdrawal } from "../../decision.ts";
import { showAllowance } from "./allowance-controls.ts";
import { connectionControl } from "./connection-control.ts";
import { verifiedLogin, type LiveCase } from "./live-case.ts";
import type { DemoConnections } from "../../executor/demo-connections.ts";
import type { Site } from "../../../platform/common.ts";
import { validSite } from "../../../platform/common.ts";
import { requestNumber } from "../../../platform/draft/index.ts";
import { reportReply, describeDelivery, originalReport, closed, type SentReport } from "../../card/report-delivery.ts";
import type { Entry } from "../../card/entry.ts";
import { decideFollowup } from "../../followup/decide-followup.ts";
import type { purposeUsage } from "../../executor/purpose-usage.ts";
import { reportStatus } from "../../restore/report-status.ts";
import { saveCaseFile, type CaseRequest } from "../../restore/case-file.ts";
import { CASE_FILE_COPY, downloadCaseFile, readCaseFile } from "../../restore/case-file-adapter.ts";
import { statusChannel, type LoginMap } from "../../restore/status-channel.ts";
import type { SiteWindow } from "../../drafting/preview.ts";

function button(label: string, click: () => void) {
  const el = document.createElement("button");
  el.type = "button";
  el.textContent = label;
  el.onclick = () => { if (el.isConnected && !el.disabled) click(); };
  return el;
}
function note(text: string) {
  const el = document.createElement("p");
  el.textContent = text;
  return el;
}

const fields: Record<string, string> = {
  capacity: "reporting role", description: "description", timeRange: "scene time",
  position: "location", medium: "media type", change: "what was changed",
  displayName: "display name", profile: "profile ID", userName: "username",
  relationship: "relationship", subject: "person shown", kind: "report type",
  consent: "permission to share", ageAtCreation: "age at creation",
};

// D14 selects the next step from a validated, current receipt. Never act on
// an old receipt, a mismatch, or an untrusted string from a case file.
export function followupText(pair: CaseRequest, entry: Entry, target?: string): string | undefined {
  if (!entry.receiptId) return;
  const step = decideFollowup({ ...pair, target, entry });
  if (!("next" in step)) return;
  switch (step.next) {
    case "WAIT": return "The demo site is reviewing this report. No new submission is needed.";
    case "CONFIRM_TARGET": return "Check " + step.target + " and the requested details on the demo site. This file contains no answers.";
    case "PREPARE_SUPPLEMENT": return "The site needs " + step.missing?.map(k => fields[k]).join(", ") +
      " for " + step.target + ". Preparing answers here does not send a reply.";
    case "VERIFY": return "The site finished its review. Check the original post on the site if you want to verify whether it is still public.";
    case "REVIEW_REASON": return "The site declined this report after review. No reason was supplied. Keep this number and check the original request before considering a new report.";
    case "SUPPORT": return "The site took no action. Keep this receipt. Open the post’s report guide on the site to review other options.";
  }
}

type Options = {
  summary?: LiveCase;
  sessions: LoginMap;
  peer?: SiteWindow;
  usage: ReturnType<typeof purposeUsage>;
  changed: () => void;
  restored: boolean;
};

// The engine outlives redraws, including failed lookups and consent changes.
function statusRow(options: Options, caseId: string, pair: CaseRequest, sent?: SentReport) {
  const { sessions, peer, usage, restored, changed } = options;
  const { site, requestId } = pair;
  let delivery = sent && originalReport(sent);
  const pinned = sent?.attempt.account;
  let owner = pinned;
  let verifiedSpace = sent?.space;
  let mismatch = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let error = "";
  let generation = 0;
  let disposed = false;
  function current() {
    const login = verifiedLogin(sessions, site);
    if (disposed || !login ||
        (verifiedSpace !== undefined && verifiedSpace !== login.space) || (owner && login.account !== owner) || !peer || !peer(site) || peer(site)?.closed) return;
    return { caseId, site, requestId, session: login.session, account: login.account, space: login.space };
  }
  const initial = delivery?.entry.code;
  const engine = reportStatus({
    restored, current, usage, history: !initial || initial === "UNKNOWN_OUTCOME" || initial === "REJECTED" ? "UNKNOWN" : initial,
    open: async (signal, prepare) => {
      const login = sessions.get(site);
      if (!peer || !login) return;
      const start = current();
      if (!start) return;
      return statusChannel(peer, login, site, restored, signal, prepare, () => {
        const live = current();
        return !!live && live.account === start.account && live.space === start.space && live.session === start.session;
      });
    },
    accept(raw) {
      const live = current();
      if (!live) return false;
      if (raw && typeof raw === "object" && "code" in raw &&
          (raw.code === "NOT_FOUND" || raw.code === "LOOKUP_FAILED")) {
        mismatch = false;
        return true;
      }
      const next = reportReply(pair, delivery, raw, sent?.body);
      if (!next) { mismatch = true; return false; }
      mismatch = false;
      owner = live.account;
      verifiedSpace = live.space;
      delivery = next;
      return true;
    },
    changed,
  });
  async function check(mode: "manual" | "auto" | "enable") {
    clearTimeout(timer);
    error = "";
    const seq = ++generation;
    while (decidingWithdrawal() && !disposed && seq===generation) await pendingDecision();
    if (disposed || seq !== generation) return;
    const ok = await engine.check(mode);
    if (disposed || generation !== seq) return;
    if (!ok) error = "Status not verified. Check your connection and remaining checks.";
    const state = engine.view();
    if (state.autoCheck && state.nextAt) {
      timer = setTimeout(() => { void check("auto"); }, Math.max(1, state.nextAt - Date.now()));
    }
    changed();
  }
  function stop() {
    generation++;
    clearTimeout(timer);
    engine.stop();
  }
  function value() {
    const login = verifiedLogin(sessions, site);
    if (!disposed && login && owner === login.account && verifiedSpace === login.space) return delivery;
  }
  function previous() {
    const state = engine.view();
    return !!error || mismatch || state.busy || state.history === "LOOKUP_FAILED" || state.history === "NOT_FOUND";
  }
  function render(line: HTMLElement) {
    // Files preserve opaque IDs verbatim. This demo's status tool accepts a
    // narrower format. Do not present a check it can never perform.
    if (restored && !requestNumber(requestId)) {
      line.append(note("This number cannot be checked here. Check the original request on the site."));
      return;
    }
    const state = engine.view();
    const entry = delivery?.entry;
    if (delivery && !value()) {
      line.append(note("This result cannot be verified in the current account or space."));
      return;
    }
    const unverified = !!error || state.history === "LOOKUP_FAILED" || state.history === "NOT_FOUND";
    const remaining = usage.statusState(site, requestId).statusReads;
    if (delivery && sent) {
      options.summary?.book.observe(sent, delivery, mismatch ? "RECHECK" : unverified ? "FAILED" : undefined);
      options.summary?.refresh();
    }
    if (delivery && !(delivery.progress && state.history === "NOT_FOUND")) {
      const prior = previous();
      line.append(note((prior && entry?.receiptId ? "Previous result · " : "") + (entry?.receiptId && !delivery.progress ?
        "Receipt confirmed · " + entry.receiptId + " · " + ({
          PENDING:"Pending review", NEED_INFO:"More information requested", RESOLVED:"Resolved. Removal unverified",
          DECLINED:"Declined", NO_ACTION:"Reviewed without action", UNKNOWN_OUTCOME:"Outcome unknown", REJECTED:"Rejected"
        }[entry.code]) : describeDelivery(delivery))));
      const next = !prior && entry && followupText(pair, entry, sent?.attempt.target);
      if (next) line.append(note(next));
    }
    if (mismatch) line.append(note("The reply did not match the report. The previous result was kept."));
    if (entry && closed(entry)) return;
    if (state.history === "NOT_FOUND") {
      line.append(note((entry?.receiptId || (delivery && !delivery.progress) ? "" : "Delivery unconfirmed. ") +
        "No matching report found. This does not prove non-delivery. Do not resend."));
      if (!state.directCheck && !state.busy && (restored || remaining > 0)) {
        line.append(note("If the delivery window is open, wait until it ends before using your one recheck."));
        if (restored) line.append(note("If you used a different account, sign in with the original one and reopen the file for your remaining recheck."));
      }
    }
    if (state.history === "LOOKUP_FAILED") line.append(note("The site could not check this number."));
    if (state.directCheck) {
      line.append(note("Check this original number directly on the site. No further attempts here."));
      return;
    }
    if (error) line.append(note(error));
    if (!current()) {
      line.append(note("Sign in to the matching demo site and keep its window open to check this number."));
      return;
    }
    if (state.busy || state.autoCheck) {
      if (state.busy) line.append(note("Checking…"));
      if (state.autoCheck) line.append(note("Automatic checks remaining for this number · " +
        Math.min(state.remaining ?? 0, remaining) + " · 15 seconds apart. Stopping keeps your report."));
      line.append(button("Stop checking", stop));
      return;
    }
    if (!usage.sites.allows(site)) {
      line.append(note("Status checks are paused for this site."));
      return;
    }
    if (!restored && remaining < 1) {
      showAllowance(line, "Status checks", usage.checks, changed, () => usage.sites.allows(site));
      return;
    }
    if (!restored) line.append(note("Status checks remaining across this case · " + remaining));
    line.append(note("Only this request number is sent to the signed-in demo site."),
      button(state.history === "NOT_FOUND" ? "Allow one recheck" : "Allow one status check", () => void check("manual")));
    if (!restored && remaining > 1 && ["PENDING", "UNKNOWN", "RECEIVING"].includes(state.history))
      line.append(button("Allow up to " + Math.min(3, remaining) + " checks, 15 seconds apart", () => void check("enable")));
  }
  return { site, render, stop, value, previous, dispose() { disposed = true; stop(); } };
}

export function reportRows(options: Options) {
  const rows = new Map<string, ReturnType<typeof statusRow>>();
  const unsubscribe = options.usage.onStatusChange(options.changed);
  const unwatch = options.usage.sites.subscribe((site, blocked) => {
    if (blocked) for (const row of rows.values()) if (row.site === site) row.stop();
    options.changed();
  });
  const key = (pair: CaseRequest) => JSON.stringify([pair.site, pair.requestId]);
  function draw(line: HTMLElement, caseId: string, pair: CaseRequest, sent?: SentReport) {
    const id = key(pair);
    if (!rows.has(id)) rows.set(id, statusRow(options, caseId, pair, sent));
    rows.get(id)!.render(line);
  }
  function save(area: HTMLElement, attempts: SentReport[]) {
    const caseId = attempts[0]?.attempt.caseId;
    if (!caseId || options.restored) return;
    // A v1 file covers one case and account. Each site verifies its own login.
    const groups = new Map<string, { entries: CaseRequest[]; checks: (() => boolean)[] }>();
    for (const row of attempts) {
      const { account, site, requestId } = row.attempt;
      if (!validSite(site) || row.attempt.caseId !== caseId || !originalReport(row)) continue;
      const login = verifiedLogin(options.sessions, site);
      if (!login || login.account !== account || login.space !== row.space) continue;
      const { tab, session, space } = login;
      const scope = { site, caseId, account, space };
      if (options.summary && !options.summary.book.matches(scope)) continue;
      const group = groups.get(account) ?? { entries: [], checks: [] };
      group.entries.push({ site, requestId });
      group.checks.push(() => {
        const current = verifiedLogin(options.sessions, site);
        return current?.tab === tab && current.session === session && current.account === account &&
          current.space === space && (!options.summary || options.summary.book.matches(scope));
      });
      groups.set(account, group);
    }
    const included = [...groups.values()].reduce((n, group) => n + group.entries.length, 0);
    const excluded = attempts.length - included;
    if (excluded) area.append(note("Not included · " + excluded +
      ". Reconnect with the original account and demo space to save missing report numbers. Do not resend."));
    if (!groups.size) return;
    area.append(note(CASE_FILE_COPY.saveNotice + " Save your report numbers before leaving. The file cannot restore photos, keys, permissions or protection registrations."));
    if (groups.size > 1) area.append(note("You used different accounts. Save a separate file for each site."));
    for (const { entries, checks } of groups.values()) {
      const saved = saveCaseFile({ caseId, entries });
      if (!("file" in saved)) {
        area.append(note("These numbers could not be saved. Check the original reports."));
        continue;
      }
      const label = CASE_FILE_COPY.saveButton + (groups.size > 1 ? " · " + (entries[0].site === "VIDEO" ? "Frame" : "Weave") : "");
      area.append(note("Report numbers in this file · " + entries.length));
      area.append(button(label, () => {
        if (!checks.every(check => check())) return options.changed();
        downloadCaseFile(saved.file, window);
      }));
    }
  }
  return { draw, save, value: (pair: CaseRequest) => rows.get(key(pair))?.value(),
    previous: (pair: CaseRequest) => !!rows.get(key(pair))?.previous(),
    stop(site?: Site) {
      for (const [id, row] of rows) {
        if (site && row.site !== site) continue;
        if (options.restored) {
          // Keep the imported pair and the tab's spent-check ledger only.
          // Reopening a window cannot reveal an earlier private response.
          row.dispose();
          rows.delete(id);
        } else row.stop();
      }
    },
    close() { unsubscribe(); unwatch(); for (const row of rows.values()) row.dispose(); rows.clear(); } };
}

export function restoreReports(area: HTMLElement, sessions: LoginMap, usage: Options["usage"], peer?: SiteWindow, links?: DemoConnections) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.setAttribute("aria-label", "Open a case file");
  const output = document.createElement("div");
  let generation = 0;
  let file: { caseId: string; requests: CaseRequest[] } | undefined;
  let ended = false;
  function changed() { queueMicrotask(draw); }
  const createRows = () => reportRows({sessions, peer, restored:true, usage, changed});
  let rows = createRows();
  const unsubscribe = links?.subscribe((site, state) => {
    if (state === "ended") rows.stop(site);
    draw();
  });
  function draw() {
    if (ended || !file) return;
    output.replaceChildren();
    if (links) for (const site of new Set(file.requests.map(pair => pair.site))) {
      output.append(connectionControl(links, site));
    }
    for (const pair of file.requests) {
      const line = document.createElement("article");
      line.append(note((pair.site === "VIDEO" ? "Frame" : "Weave") + " · Original request number · " + pair.requestId));
      rows.draw(line, file.caseId, pair);
      output.append(line);
    }
  }
  area.hidden = false;
  const heading = document.createElement("h2");
  heading.textContent = "Check a request";
  area.replaceChildren(heading, note("Read-only recovery. Previous investigation and submission totals are unavailable. Sign in again and allow a check for one report. Reset or expired demo spaces cannot recover previous records. Choosing a file replaces this view, stops any active check and disconnects previous site access. Reopening a file keeps the same retry limits."), input, output);
  input.onchange = async () => {
    const picked = input.files?.[0];
    input.value = "";
    if (!picked || ended) return;
    const seq = ++generation;
    file = undefined;
    rows.close();
    links?.reset();
    rows = createRows();
    output.replaceChildren();
    const restored = await readCaseFile(picked).catch(() => ({ state: "INVALID" as const }));
    if (ended || seq !== generation) return;
    if (!("requests" in restored)) {
      output.prepend(note("Invalid case file. No requests were imported."));
      return;
    }
    file = restored;
    draw();
  };
  return { stop() { generation++; rows.stop(); draw(); }, close() { ended = true; unsubscribe?.(); rows.close(); area.replaceChildren(); area.hidden = true; } };
}
