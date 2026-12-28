import { isTarget, isOneOf, REJECT_CODES } from "../../card/entry.ts";
import { requestNumber } from "../../../platform/draft/index.ts";
import { validSite } from "../../../platform/common.ts";
import type { CaseDetails } from "../../card/case-report.ts";
import type { ReportView } from "../types.ts";
import { element, type Panel } from "./panel.ts";

function node(tag: string, text: string): HTMLElement {
  const made = document.createElement(tag);
  made.textContent = text;
  return made;
}

function group(title: string, lines: string[]): Node[] {
  if (!lines.length) return [];
  const list = document.createElement("ul");
  list.append(...lines.map(line => node("li", line)));
  if (lines.length > 5 && ["Held", "Excluded", "Unavailable"].includes(title)) {
    const group = node("details", "");
    group.append(node("summary", title + " (" + lines.length + ")"), list);
    return [group];
  }
  return [node("h3", title), list];
}

const reasons = ["AGE_RESTRICTION", "PUBLICATION_ALLOWED", "NO_SUPPORTED_FORM", "CHECK_EXCEPTIONS",
  "EXCEPTION", "INSUFFICIENT_EVIDENCE", "DRAFT_NOT_READY", "MISSING_FIELDS", "INVALID_FIELDS", "CONFLICT",
  "NUMBER_EXPIRED", "NUMBER_UNAVAILABLE", "DRAFT_PREPARED", "NO_EVIDENCE", "CONSENTED_POST", "PRIVATE_POST",
  "EVIDENCE_CHECKED", "PUBLICATION_DENIED", "POST_CHANGED"];
const codes = ["PENDING", "RESOLVED", "NEED_INFO", "DECLINED", "NO_ACTION", "UNKNOWN_OUTCOME", "REJECTED"];
const purposes = { REPORT: "Report", HASH: "Fingerprint", PROTECT: "Protection", CANCEL: "Cancellation" };
const resolved = {
  REPORT: "Review complete", HASH: "Fingerprint processed", PROTECT: "Registration received", CANCEL: "Cancellation processed",
};
const refusals = [...REJECT_CODES, "NOT_ACCEPTED_FINAL", "CANCEL_NOT_PROCESSED_FINAL"];

export function drawReport(report: ReportView, details?: CaseDetails): Node[] {
  const itemLines = (items: ReportView["held"]) => items.filter(i => isTarget(i.target)).map(item => {
    const evidence = details?.reasons.find(d => d.target === item.target)?.reasons ?? [];
    const reason = reasons.includes(item.reasonCode) ? item.reasonCode.replaceAll("_", " ").toLowerCase() : "See investigation";
    return [item.target, reason, ...evidence].join(" · ");
  });
  const lines = (rows: ReportView["receipts"]) => rows.map(({ site, requestId, code, receiptId, rejectCode }) => {
    if (!validSite(site) || !requestNumber(requestId) || !codes.includes(code) ||
        (receiptId !== undefined && !requestNumber(receiptId))) return "Unverified result";
    const detail = details?.rows.find(d => d.site === site && d.requestId === requestId);
    const state = detail?.progress === "AWAITING_CLOSE" ?
      (Date.now() < (detail.expiresAt ?? 0) ? "Waiting for delivery" : "Checking closure") :
      detail?.progress === "RECEIVING" ? "Processing" :
      code === "PENDING" ? "In review" :
      code === "RESOLVED" ? detail ? resolved[detail.purpose] : "Processed" :
      code === "NO_ACTION" ? "Reviewed without action" :
      code === "DECLINED" ? "Received, then declined in review" :
      code === "NEED_INFO" ? "Additional information requested" :
      code === "REJECTED" && isOneOf(refusals, rejectCode) ? rejectCode :
      code === "UNKNOWN_OUTCOME" ? "Check original number with fresh permission. Do not resend." : code;
    return [site === "VIDEO" ? "Frame" : "Weave", detail && purposes[detail.purpose], requestId, state,
      receiptId && "Receipt " + receiptId,
      detail?.check && "Last check unsuccessful. Verify this number again."].filter(Boolean).join(" · ");
  });
  const sends = [...report.sends];
  if (details && !report.received.sends?.REPORT) sends.unshift("Reports: 0 sent");
  const coverage = details?.protections.map(p => (p.site === "VIDEO" ? "Frame" : "Weave") + " · " + p.registration + " · " + ({
    ACTIVE: "Active at last check", INACTIVE: "Inactive at last check",
    CANCELLED: "Cancellation confirmed", PENDING: "Current coverage unconfirmed. Check protection on the site.",
  })[p.state]) ?? [];
  if (report.received.sends?.PROTECT?.confirmed)
    coverage.push("A protection receipt alone does not verify current coverage.");
  return [
    node("h2", "Case report"),
    node("p", report.received.sends?.REPORT?.sent
      ? "Demo only. No real reports are filed. A report receipt or review decision does not verify removal."
      : "Demo only. No requests go to real sites."),
    // This is the current review list. The live report has its own count of checked posts.
    node("p", "Posts in the current review list: " + report.investigated),
    ...group("Send results", sends),
    ...group("Receipts", lines(report.receipts)),
    ...group("Rejected before acceptance", lines(report.rejected)),
    ...group("Awaiting confirmation", lines(report.unconfirmed)),
    ...group("Protection", coverage),
    ...group("Waiting for information", itemLines(report.waiting)),
    ...group("Held", itemLines(report.held)),
    ...group("Ready at assessment", itemLines(report.ready)),
    ...group("Excluded", itemLines(report.excluded)),
    ...group("Unavailable", itemLines(report.unavailable)),
  ];
}

export const reportPanel: Panel = () => {
  const section = element("#case-report");
  return view => {
    if (!section.hasAttribute("data-live")) section.replaceChildren(...(view.report ? drawReport(view.report) : []));
  };
};
