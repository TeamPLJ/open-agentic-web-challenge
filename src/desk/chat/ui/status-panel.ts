import { connectionControl } from "./connection-control.ts";
import type { DemoConnections } from "../../executor/demo-connections.ts";
import type { Site } from "../../../platform/common.ts";
import { validSite } from "../../../platform/common.ts";
import { reportReply, describeDelivery, originalReport, closed, type SentReport } from "../../card/report-delivery.ts";
import { decideFollowup } from "../../followup/decide-followup.ts";
import { siteOrigin } from "../../executor/public-lookup.ts";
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

type Options = {
  summary?: import("./live-case.ts").LiveCase;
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
    const login = sessions.get(site);
    if (disposed || !login || login.site !== site || login.origin !== siteOrigin(site) ||
        !Number.isSafeInteger(login.expires) || login.expires <= Date.now() ||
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
    const ok = await engine.check(mode);
    if (disposed || generation !== seq) return;
    if (!ok) error = "Status not verified. Check your login, site window and remaining checks.";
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
  function render(line: HTMLElement) {
    const state = engine.view();
    const entry = delivery?.entry;
    const login = sessions.get(site);
    if (delivery && (!login || owner !== login.account || verifiedSpace !== login.space || login.expires <= Date.now())) {
      line.append(note("This result cannot be verified in the current account or space."));
      return;
    }
    if (delivery && sent) {
      options.summary?.book.observe(sent, delivery, mismatch ? "RECHECK" :
        error || state.history === "LOOKUP_FAILED" || state.history === "NOT_FOUND" ? "FAILED" : undefined);
      options.summary?.refresh();
    }
    if (delivery && !(delivery.progress && state.history === "NOT_FOUND") && (!owner || owner === sessions.get(site)?.account)) {
      line.append(note(describeDelivery(delivery)));
      const step = decideFollowup({ site, requestId, target: sent?.attempt.target, entry });
      if ("next" in step && step.next === "WAIT" && entry?.code === "PENDING")
        line.append(note("WAIT · The demo site is reviewing this report. No new submission is needed."));
      if (restored && "next" in step && step.next === "CONFIRM_TARGET")
        line.append(note("Check the original post and requested details on the demo site. This file contains no answers."));
    }
    if (mismatch) line.append(note("The reply did not match the report. The previous result was kept."));
    if (entry && closed(entry)) return;
    if (state.history === "NOT_FOUND") line.append(note("No matching report found. This does not prove non-delivery. Do not resend. If the delivery window is open, wait until it ends before using your one recheck."));
    if (restored && state.history === "NOT_FOUND" && !state.directCheck)
      line.append(note("If you used a different account, sign in with the original one and reopen the file for your remaining recheck."));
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
      line.append(note(state.busy ? "Checking…" : "Automatic checks enabled for this number."),
        button("Stop checking", stop));
      return;
    }
    if (!restored && usage.report().statusReads < 1) {
      line.append(note("No status checks left. Check directly on the site."));
      return;
    }
    line.append(note("Only this request number is sent to the signed-in demo site."),
      button(state.history === "NOT_FOUND" ? "Allow one recheck" : "Allow one status check", () => void check("manual")));
    if (!restored && ["PENDING", "UNKNOWN", "RECEIVING"].includes(state.history))
      line.append(button("Allow up to 3 checks, 15 seconds apart", () => void check("enable")));
  }
  return { site, render, stop, value: () => delivery, dispose() { disposed = true; stop(); } };
}

export function reportRows(options: Options) {
  const rows = new Map<string, ReturnType<typeof statusRow>>();
  const key = (pair: CaseRequest) => JSON.stringify([pair.site, pair.requestId]);
  function draw(line: HTMLElement, caseId: string, pair: CaseRequest, sent?: SentReport) {
    const id = key(pair);
    if (!rows.has(id)) rows.set(id, statusRow(options, caseId, pair, sent));
    rows.get(id)!.render(line);
  }
  function save(area: HTMLElement, attempts: SentReport[]) {
    const first = attempts[0]?.attempt;
    if (!first) return;
    const entries = attempts.flatMap(row => {
      const {caseId, account, site, requestId} = row.attempt;
      if (!validSite(site) || caseId !== first.caseId || account !== first.account ||
          row.attempt.purpose !== "REPORT" || !originalReport(row)) return [];
      return [{ site, requestId }];
    });
    const saved = saveCaseFile({ caseId: first.caseId, entries });
    if (!("file" in saved) || !entries.length) return;
    area.append(note(CASE_FILE_COPY.saveNotice + " Save before closing the tab, ending the investigation or starting another one. These numbers cannot be recovered automatically."),
      button(CASE_FILE_COPY.saveButton, () => downloadCaseFile(saved.file, window)));
  }
  return { draw, save, value: (pair: CaseRequest) => rows.get(key(pair))?.value(),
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
    close() { for (const row of rows.values()) row.dispose(); rows.clear(); } };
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
  const rows = reportRows({sessions, peer, restored:true, usage, changed});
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
      line.append(note((pair.site === "VIDEO" ? "Frame" : "Weave") + " · " + pair.requestId));
      rows.draw(line, file.caseId, pair);
      output.append(line);
    }
  }
  area.hidden = false;
  area.replaceChildren(note("Read-only recovery. Previous investigation and submission totals are unavailable. Sign in again and allow a check for one report. Reset or expired demo spaces cannot recover previous records."), input, output);
  input.onchange = async () => {
    const seq = ++generation;
    const picked = input.files?.[0];
    input.value = "";
    if (!picked || ended) return;
    const restored = await readCaseFile(picked).catch(() => ({ state: "INVALID" as const }));
    if (ended || seq !== generation) return;
    if (!("requests" in restored)) {
      output.prepend(note("Invalid case file. No requests were imported."));
      return;
    }
    input.disabled = true;
    rows.close();
    file = restored;
    draw();
  };
  return { stop() { generation++; rows.stop(); draw(); }, close() { ended = true; unsubscribe?.(); rows.close(); area.replaceChildren(); area.hidden = true; } };
}
