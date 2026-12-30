import { exact, positive, record, serviceAt, validSite } from "../../platform/common.ts";
import { report, requestNumber } from "../../platform/draft/index.ts";
import { required, services } from "../../platform/forms/index.ts";
import { validMissing } from "../../platform/status/index.ts";
import { mergeEntry, readReceipt, samePair, type Entry, type Pair } from "./entry.ts";
import { updateCard } from "./update-card.ts";
import type { ReportBody, Attempt, WriteResult } from "../write/send-write.ts";

export type SentReport = { space?: number; attempt: Attempt; body: ReportBody; result?: Exclude<WriteResult, { state: "STOP" }> };
export type Delivery = { entry: Entry; progress?: "RECEIVING" | "AWAITING_CLOSE"; expiresAt?: number };

// Reuse the attempt on the tab. A corrupt record cannot be repaired from a response.
export function originalReport({ attempt, body, result }: SentReport): Delivery | undefined {
  const { caseId, site, requestId, account, target, purpose } = attempt;
  if (!caseId || !account || !validSite(site) || purpose !== "REPORT" || !report(body) ||
      !serviceAt(site, services[body.formId]) || target !== services[body.formId] + "/" + body.postId ||
      requestId !== body.requestId) return;
  const pair = { site, requestId };
  if (!result) return { entry: { ...pair, code: "UNKNOWN_OUTCOME", revision: 0 } };
  if (result.calls !== 1 || !result.attempted || !samePair(pair, result) || !samePair(pair, result.attempt) ||
      result.attempt.caseId !== caseId || result.attempt.account !== account || result.attempt.purpose !== purpose ||
      result.attempt.target !== target || !report(result.args) || result.args.requestId !== requestId ||
      result.args.formId !== body.formId || result.args.postId !== body.postId || result.args.category !== body.category) return;
  const card = updateCard({ caseId, accountVerified: true, attempts: [pair], sites: [site], entries: [],
    waiting: [], ...result.outcome });
  if ("entries" in card && card.entries.length === 1) return { entry: card.entries[0] };
}

export function closed(entry: Entry) {
  return ["RESOLVED", "NO_ACTION", "DECLINED", "REJECTED"].includes(entry.code);
}

// P09 starts at PENDING(1). A nonterminal transition alternates PENDING and NEED_INFO.
// Any terminal decision is only reachable from PENDING.
function reachable(stored: Entry | undefined, next: Entry) {
  if (!positive(next.revision) || !requestNumber(next.receiptId) ||
      (next.code === "PENDING") !== (next.revision % 2 === 1)) return false;
  if (stored?.rejectCode === "NOT_ACCEPTED_FINAL") return false;
  if (!stored?.receiptId) return true;
  if (next.receiptId !== stored.receiptId || next.revision < stored.revision) return false;
  if (next.revision === stored.revision) return next.code === stored.code &&
    next.service === stored.service && next.postId === stored.postId &&
    JSON.stringify(next.missing) === JSON.stringify(stored.missing);
  return !closed(stored);
}

// Called after the owner, tab, report route, attempt and lookup generation have been checked.
// A restore starts without a verified entry. Absence alone never creates one.
export function reportReply(pair: Pair, previous: Delivery | undefined, raw: unknown, body?: ReportBody): Delivery | undefined {
  const stored = previous?.entry;
  if (!validSite(pair.site) || !requestNumber(pair.requestId) || (stored && !samePair(stored, pair)) ||
      !record(raw) || typeof raw.code !== "string") return;
  if (raw.code === "NOT_FOUND" || raw.code === "LOOKUP_FAILED")
    return exact(raw, ["code"]) ? previous : undefined;
  const keys = ["site", "requestId", "code"];
  if (["AWAITING_CLOSE", "RECEIVING", "NOT_ACCEPTED_FINAL"].includes(String(raw.code))) {
    if (raw.code === "AWAITING_CLOSE") keys.push("expiresAt");
    if (!exact(raw, keys) || raw.site !== pair.site || raw.requestId !== pair.requestId ||
        stored?.receiptId || (stored && closed(stored))) return;
    const entry: Entry = stored ?? { site: pair.site, requestId: pair.requestId, code: "UNKNOWN_OUTCOME", revision: 0 };
    if (raw.code === "AWAITING_CLOSE" && positive(raw.expiresAt) && previous?.progress !== "RECEIVING" &&
        (!previous?.expiresAt || previous.expiresAt === raw.expiresAt))
      return { entry, progress: raw.code, expiresAt: raw.expiresAt };
    if (raw.code === "RECEIVING") return { entry, progress: raw.code };
    if (raw.code === "NOT_ACCEPTED_FINAL") {
      const [final] = mergeEntry([entry], { ...entry, code: "REJECTED", rejectCode: raw.code }) ?? [];
      if (final?.rejectCode === raw.code) return { entry: final };
    }
    return;
  }
  keys.push("receiptId", "revision");
  if (raw.code === "NEED_INFO") keys.push("postId", "service", "missing");
  if (!exact(raw, keys)) return;
  const next = readReceipt(raw);
  if (!next || !samePair(pair, next) || !reachable(stored, next)) return;
  if (next.code === "NEED_INFO") {
    if (!next.missing || !validMissing(pair.site, next.service, next.missing)) return;
    if (body && (!report(body) || body.postId !== next.postId || services[body.formId] !== next.service ||
        body.requestId !== pair.requestId || !next.missing.every(k => required(body.formId, body.category).includes(k)))) return;
  }
  return { entry: next };
}

export function describeDelivery({entry, progress, expiresAt}: Delivery) {
  if (progress === "RECEIVING") return "Delivery unconfirmed. The site is processing this request. Do not resend.";
  if (progress === "AWAITING_CLOSE") return (expiresAt ?? 0) > Date.now() ?
    "Delivery unconfirmed. Waiting for delivery. Do not resend." : "Delivery unconfirmed. Checking closure. Do not resend.";
  if (entry.rejectCode === "NOT_ACCEPTED_FINAL") return "Not accepted. A new report requires a new approval.";
  if (entry.code === "REJECTED") return "Rejected · " + entry.rejectCode + ". Check the cause before making a new report.";
  if (entry.receiptId) return "Receipt confirmed · " + entry.code + " · " + entry.receiptId;
  return "Delivery unconfirmed. Check the original request number. Do not resend.";
}
