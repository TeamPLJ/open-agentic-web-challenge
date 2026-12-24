// Reply judgment: what a status reply for one original request settles.
// Pure: it sends nothing and stores nothing. The tab drops the request's sessionScope when autoCheck is false.

import { isOneOf, REJECT_CODES } from "../../desk/card/entry.ts";
import { confirmationFromDesk } from "../../platform/cancel/desk.ts";
import type { WriteOutcome } from "../outcome/judge-write-outcome.ts";
import { isCancelContext, isCancelReply, matchesViewer, validCancelScope } from "../read/cancel-reply.ts";
import { exact, positive, serviceAt, validId, validRegistration, validSite, type Site } from "../../platform/common.ts";
import { solve, type Candidate } from "../../platform/notice/index.ts";
import { isRecord, isText } from "./guards.ts";
import type { Attempt, HeldNotice, History, SettleInput, SettleResult, StatusReply } from "./types.ts";

const HISTORIES: readonly History[] = [
  "UNKNOWN",
  "CHECKING",
  "RECEIVING",
  "AWAITING_CLOSE",
  "NOT_ACCEPTED_FINAL",
  "PENDING",
  "LOOKUP_FAILED",
  "NOT_FOUND",
  "NEED_INFO",
  "RESOLVED",
  "DECLINED",
  "NO_ACTION",
];

// UNKNOWN and CHECKING are tab states that no reply carries.
const REPLY_CODES: readonly string[] = HISTORIES.filter((item) => item !== "UNKNOWN" && item !== "CHECKING");

function isAttempt(value: unknown): value is Attempt {
  return isRecord(value) && [value.caseId, value.account, value.site, value.requestId].every(isText);
}

// NOT_FOUND and LOOKUP_FAILED carry a code only. Every other reply must name the original site and number.
function isReplyToAttempt(reply: unknown, attempt: Attempt): reply is StatusReply & { code: History } {
  if (!isRecord(reply) || typeof reply.code !== "string" || !REPLY_CODES.includes(reply.code)) return false;
  const codeOnly = reply.code === "NOT_FOUND" || reply.code === "LOOKUP_FAILED";
  return (["site", "requestId"] as const).every(
    (key) => reply[key] === attempt[key] || (codeOnly && reply[key] === undefined),
  );
}

// A closed request no longer blocks a new submission for the same target.
function isClosed(history: History): boolean {
  return history === "REJECTED" || history === "CANCEL_NOT_PROCESSED_FINAL" ||
    history === "NOT_ACCEPTED_FINAL" || history === "RESOLVED" || history === "DECLINED" || history === "NO_ACTION";
}

function result(history: History, autoCheck: boolean): SettleResult {
  return { history, autoCheck, holdSubmit: !isClosed(history) };
}

// The three fields every reply settles. `code` is absent when the reply does not answer this attempt.
function settleHistory(previous: History | undefined, code: History | undefined): SettleResult {
  if (previous === undefined) return result("UNKNOWN", false);
  // A lookup that got no answer for this attempt is over. CHECKING would stop every later one,
  // so the request goes back to unknown, where only a new consent can look it up again.
  if (code === undefined) return result(previous === "CHECKING" ? "UNKNOWN" : previous, false);
  // A reply to a manual recheck never turns the auto-check on, and only a found request moves NOT_FOUND.
  if (previous === "NOT_FOUND") return result(code === "LOOKUP_FAILED" ? previous : code, false);
  return result(code, code === "PENDING" || code === "RECEIVING" || code === "LOOKUP_FAILED");
}

// QC and QP are pinned independently of their responses. A site selection
// has no local send record and must never be turned into one.
function matchesCancel(fields: Partial<SettleInput>): boolean {
  const { attempt, scope, viewer } = fields;
  if (fields.report || !validCancelScope(scope) || !scope.cancelRequestId ||
      fields.registration !== scope.registration || !matchesViewer(scope, viewer)) return false;
  if (fields.readOnly === true) return attempt === undefined;
  return (fields.readOnly === undefined || fields.readOnly === false) && isAttempt(attempt) &&
    attempt.purpose === "CANCEL" && attempt.target === scope.registration &&
    attempt.account === scope.account && attempt.caseId === scope.caseId &&
    attempt.site === scope.site && attempt.requestId === scope.cancelRequestId;
}

// A QP check may itself advance the registration generation by clearing
// the sealed reservation. Compare the returned version to the live registration,
// while keeping the same authenticated epoch across the two reads.
function isActive(fields: Partial<SettleInput>): boolean {
  const { scope, current, currentViewer, cancelSequence, contextSequence } = fields;
  return !!scope && fields.account === scope.account &&
    fields.protectionRequestId === scope.protectionRequestId &&
    fields.protectionReceiptId === scope.protectionReceiptId &&
    positive(cancelSequence) && positive(contextSequence) && contextSequence > cancelSequence &&
    isCancelContext(current, scope, currentViewer) &&
    current.receipt.enabled === true && current.pending === false;
}

// Notices of other registrations are not this cancellation's to hold, drop or deliver.
function isOwn(notice: unknown, site: Site, registration: string): boolean {
  return isRecord(notice) && notice.noticeFor === registration &&
    isRecord(notice.notice) && notice.notice.site === site;
}

// The site of the attempt, even of one that is otherwise unreadable.
function readSite(attempt: unknown): Site | undefined {
  return isRecord(attempt) && validSite(attempt.site) ? attempt.site : undefined;
}

// Each still-present post once, in the public shape P13 gives. It starts no investigation.
function deliverable(notices: unknown[], existing: unknown[], registration: string): Candidate[] {
  const found = new Map<string, Candidate>();
  for (const item of notices as HeldNotice[]) {
    const { site, service, postId } = item.notice;
    if (!existing.some((post) => isRecord(post) && post.site === site && post.service === service && post.postId === postId))
      continue;
    const output = solve({ ...item, site, registration, purpose: "NOTICE", enabled: true, consented: true, cancelling: false });
    if (output.state === "CANDIDATE") found.set([site, service, postId].join("/"), output);
  }
  return [...found.values()];
}

export function settleStatusReply(input: SettleInput): SettleResult {
  // The input crosses a module boundary at run time, so its types are not taken on trust.
  const fields: Partial<SettleInput> = isRecord(input) ? input : {};
  const { attempt, reply, registration } = fields;
  if (registration !== undefined || fields.scope !== undefined || attempt?.purpose === "CANCEL" || fields.readOnly)
    return settleCancel(fields);
  const previous = fields.history !== undefined && HISTORIES.includes(fields.history) ? fields.history : undefined;
  const delivery = reply && ["AWAITING_CLOSE", "RECEIVING", "NOT_ACCEPTED_FINAL"].includes(reply.code);
  if (fields.report && previous !== undefined && isClosed(previous)) return result(previous, false);
  const verified =
    previous !== undefined &&
    isAttempt(attempt) &&
    isReplyToAttempt(reply, attempt) &&
    (!delivery || (fields.report === true &&
      previous !== "PENDING" && previous !== "NEED_INFO" &&
      !(previous === "RECEIVING" && reply.code === "AWAITING_CLOSE") &&
      Object.keys(reply).length === (reply.code === "AWAITING_CLOSE" ? 4 : 3) &&
      (reply.code !== "AWAITING_CLOSE" || (Number.isSafeInteger(reply.expiresAt) && reply.expiresAt! > 0))));
  const settled = settleHistory(previous, verified ? reply.code : undefined);
  if (fields.report === true && (previous === "NEED_INFO" || previous === "AWAITING_CLOSE"))
    return { ...settled, autoCheck: false };
  return settled;
}

// Pass the actual R10 outcome. A raw {code, stored} or lookup is never sufficient.
export function settleDirectRejection(input: Omit<SettleInput, "reply"> & { outcome: WriteOutcome }): SettleResult {
  return settleCancel(isRecord(input) ? input : {}, true);
}

function rejectedByCall(outcome: unknown, site: Site, id: string | undefined):
    outcome is Extract<WriteOutcome, { state: "REJECTED" }> {
  if (!exact(outcome, ["state", "code", "requests", "write"]) || outcome.state !== "REJECTED" ||
      outcome.write !== false || !isOneOf(REJECT_CODES, outcome.code) ||
      !Array.isArray(outcome.requests) || outcome.requests.length !== 1) return false;
  const pair = outcome.requests[0];
  return exact(pair, ["site", "requestId"]) && pair.site === site && pair.requestId === id;
}

function settleCancel(fields: Partial<SettleInput> & { outcome?: WriteOutcome }, direct = false): SettleResult {
  const { attempt, registration, scope, consented, reply, history, outcome } = fields;
  const previous = history && (HISTORIES.includes(history) || history === "REJECTED" ||
    history === "CANCEL_NOT_PROCESSED_FINAL") ? history : undefined;
  let settled = settleHistory(previous, undefined);
  let cancelled = false;
  if (previous && scope && matchesCancel(fields)) {
    if (direct) {
      if (attempt && (previous === "UNKNOWN" || previous === "REJECTED") &&
          rejectedByCall(outcome, scope.site, scope.cancelRequestId))
        settled = { ...result("REJECTED", false), rejection: { source: "DIRECT", code: outcome.code } };
    } else if (isCancelReply(reply, scope, fields.viewer) && (!isClosed(previous) || previous === reply.code)) {
      const { code } = reply;
      if (code === "RESOLVED") {
        // A read-only selection has no R09 attempt. isCancelReply already checked
        // the seven-field confirmation against its independently selected QC.
        cancelled = fields.readOnly === true || (!!attempt && confirmationFromDesk({
          ...scope, requestId: scope.protectionRequestId, receiptId: scope.protectionReceiptId,
        }, { ...attempt, site: scope.site, target: scope.registration, purpose: "CANCEL" }, reply).state === "CLOSED");
        if (cancelled) settled = result(code, false);
      } else if (code === "DECLINED" || code === "CANCEL_NOT_PROCESSED_FINAL") {
        settled = { ...result(code, false), rejection: { source: "STATUS", code } };
      } else {
        settled = settleHistory(previous, code);
        settled.autoCheck = false; // cancel and context always use fresh one-shot grants
      }
    }
  }

  // A list that could not be read is left out, so a caller storing the result does not overwrite its own.
  const notices = Array.isArray(fields.held) ? fields.held : undefined;
  const unchanged = { ...settled, holdCancel: true, ...(notices && { held: notices }), deliver: [] };
  // Without a readable registration, no notice can be told apart as its own.
  if (!validRegistration(registration)) return unchanged;

  const refused = !!settled.rejection && isActive(fields);
  const holdCancel = !cancelled && !refused;
  if (notices === undefined || fields.readOnly) return { ...unchanged, holdCancel };
  const site = readSite(scope) ?? readSite(attempt);
  if (!site || (scope && scope.registration !== registration)) return { ...unchanged, holdCancel };
  const own = notices.filter((notice) => isOwn(notice, site, registration));
  const rest = notices.filter((notice) => !own.includes(notice));
  // Withdrawn consent and a confirmed cancellation both discard the registration's notices.
  if (cancelled || consented === false) return { ...settled, holdCancel, held: rest, deliver: [] };
  const { existingPosts } = fields;
  if (!refused || consented !== true || !Array.isArray(existingPosts) ||
      !Array.from(existingPosts).every(p => isRecord(p) && validSite(p.site) && serviceAt(p.site, p.service) &&
        validId(p.postId))) return { ...unchanged, holdCancel };
  return { ...settled, holdCancel, held: rest, deliver: deliverable(own, existingPosts, registration) };
}
