import { isTarget } from "../../card/entry.ts";
import { requestNumber } from "../../../platform/draft/index.ts";
import { serviceAt, validRegistration, validSite } from "../../../platform/common.ts";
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
const review = {
  PENDING: "In review", RESOLVED: "Processed", NO_ACTION: "Reviewed without action",
  DECLINED: "Received, then declined in review", NEED_INFO: "Additional information requested",
};
const purposes = { REPORT: "Report", HASH: "Fingerprint", PROTECT: "Protection", CANCEL: "Cancellation" };
const resolved = {
  REPORT: "Review complete", HASH: "Fingerprint processed", PROTECT: "Registration received", CANCEL: "Cancellation processed",
};
const refusals = {
  IN_PROGRESS: "A request is already in progress. Check the original number. Do not resend.",
  CONFLICT: "The request conflicts with an earlier one. Check the original number.",
  INVALID: "The site could not accept these details. Review the request.",
  NOT_FOUND: "The site could not find the item. Check the original request.",
  NOT_ACCEPTED_FINAL: "The report was not accepted. A new report requires new approval.",
  CANCEL_NOT_PROCESSED_FINAL: "The cancellation was not processed. Check protection on the site.",
};
const unknown = "Check the original number with fresh permission. Do not resend.";

function resultLine({ site, requestId, code, receiptId, rejectCode }: ReportView["receipts"][number], details?: CaseDetails) {
  if (!validSite(site) || !requestNumber(requestId) || (receiptId !== undefined && !requestNumber(receiptId)))
    return "Unverified result. " + unknown;
  const detail = details?.rows.find(d => d.site === site && d.requestId === requestId);
  const target = detail?.target;
  const post = detail?.purpose === "REPORT" && isTarget(target) && serviceAt(site, target.split("/")[0]) && target;
  const registration = detail?.purpose === "CANCEL" && validRegistration(target) && "Registration " + target;
  const confirmed = !detail?.progress && receiptId && Object.hasOwn(review, code);
  function status() {
    if (detail?.progress === "AWAITING_CLOSE")
      return Date.now() < (detail.expiresAt ?? 0) ? "Waiting for delivery. Do not resend." : unknown;
    if (detail?.progress === "RECEIVING") return "Processing. Wait for a receipt. Do not resend.";
    if (code === "REJECTED")
      return rejectCode && Object.hasOwn(refusals, rejectCode) ? refusals[rejectCode] : "Request not accepted.";
    if (!confirmed || code === "UNKNOWN_OUTCOME") return unknown;
    if (code === "PENDING" && detail?.purpose === "CANCEL") return "Cancellation pending. Do not resend.";
    if (code === "RESOLVED" && detail) return resolved[detail.purpose];
    return review[code];
  }
  return [site === "VIDEO" ? "Frame" : "Weave", detail && purposes[detail.purpose], post || registration,
    "Request " + requestId, (detail?.check ? "Previous result: " : "") + status(),
    confirmed && "Receipt " + receiptId,
    detail?.check && "Last check unsuccessful. Verify this number again."].filter(Boolean).join(" · ");
}

export function drawReport(report: ReportView, details?: CaseDetails): Node[] {
  const itemLines = (items: ReportView["held"]) => items.filter(i => isTarget(i.target)).map(item => {
    const evidence = details?.reasons.find(d => d.target === item.target)?.reasons ?? [];
    const reason = reasons.includes(item.reasonCode) ? item.reasonCode.replaceAll("_", " ").toLowerCase() : "See investigation";
    return [item.target, reason, ...evidence].join(" · ");
  });
  const lines = (rows: ReportView["receipts"]) => rows.map(row => resultLine(row, details));
  const sends = [...report.sends];
  if (details && !report.received.sends?.REPORT) sends.unshift("Reports: 0 sent");
  const coverage = details?.protections.filter(p => validSite(p.site) && validRegistration(p.registration))
    .map(p => (p.site === "VIDEO" ? "Frame" : "Weave") + " · " + p.registration + " · " + ({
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
    ...group("Awaiting confirmation", lines(report.unconfirmed)),
    ...group("Receipts", lines(report.receipts)),
    ...group("Rejected before acceptance", lines(report.rejected)),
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
