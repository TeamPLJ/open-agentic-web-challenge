// Reply judgment: what a status reply for one original request settles.
// Pure: it sends nothing and stores nothing. The tab drops the request's sessionScope when autoCheck is false.

import { confirmCancellation, matchesReceipt } from "../../platform/cancel/index.ts";
import { validSite, type Site } from "../../platform/common.ts";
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
  return history === "NOT_ACCEPTED_FINAL" || history === "RESOLVED" || history === "DECLINED" || history === "NO_ACTION";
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

// A RESOLVED cancellation counts only with the cancel tool's receipt: this registration, now disabled.
// DECLINED carries no registration, but must not name another one.
function isAboutRegistration(reply: StatusReply, attempt: Attempt, registration: string): boolean {
  if (reply.registration !== undefined && reply.registration !== registration) return false;
  if (reply.code !== "RESOLVED") return true;
  const site = readSite(attempt);
  return site !== undefined && confirmCancellation(site, registration, attempt.requestId, reply).state === "CLOSED";
}

// Notices of other registrations are not this cancellation's to hold, drop or deliver.
// Without a readable site, the registration number alone tells them apart.
function isOwn(notice: unknown, site: Site | undefined, registration: string): boolean {
  if (!isRecord(notice) || notice.noticeFor !== registration) return false;
  return site === undefined || (isRecord(notice.notice) && notice.notice.site === site);
}

// The site of the attempt, even of one that is otherwise unreadable.
function readSite(attempt: unknown): Site | undefined {
  return isRecord(attempt) && validSite(attempt.site) ? attempt.site : undefined;
}

// The enrolment is still active for the account that sent the cancel. Anything unconfirmed is not.
// The protection request number comes from the tab's record, never from the lookup it is compared with.
function isActive(input: Partial<SettleInput>, attempt: Attempt, registration: string): boolean {
  const { account, current, protectionRequestId = "" } = input;
  const site = readSite(attempt);
  return (
    account === attempt.account &&
    site !== undefined &&
    matchesReceipt(current, site, registration, protectionRequestId, true)
  );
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
  const { attempt, reply, registration, consented } = fields;
  const previous = fields.history !== undefined && HISTORIES.includes(fields.history) ? fields.history : undefined;
  const delivery = reply && ["AWAITING_CLOSE", "RECEIVING", "NOT_ACCEPTED_FINAL"].includes(reply.code);
  if (fields.report && previous !== undefined && isClosed(previous)) return result(previous, false);
  const verified =
    previous !== undefined &&
    isAttempt(attempt) &&
    isReplyToAttempt(reply, attempt) &&
    (!delivery || (fields.report === true && registration === undefined &&
      previous !== "PENDING" && previous !== "NEED_INFO" &&
      !(previous === "RECEIVING" && reply.code === "AWAITING_CLOSE") &&
      Object.keys(reply).length === (reply.code === "AWAITING_CLOSE" ? 4 : 3) &&
      (reply.code !== "AWAITING_CLOSE" || (Number.isSafeInteger(reply.expiresAt) && reply.expiresAt! > 0)))) &&
    (registration === undefined || (isText(registration) && isAboutRegistration(reply, attempt, registration)));
  const settled = settleHistory(previous, verified ? reply.code : undefined);
  if (registration === undefined && fields.report === true && (previous === "NEED_INFO" || previous === "AWAITING_CLOSE"))
    return { ...settled, autoCheck: false };
  if (registration === undefined) return settled;

  // A list that could not be read is left out, so a caller storing the result does not overwrite its own.
  const notices = Array.isArray(fields.held) ? fields.held : undefined;
  const unchanged = { ...settled, holdCancel: true, ...(notices && { held: notices }), deliver: [] };
  // Without a readable registration, no notice can be told apart as its own.
  if (!isText(registration)) return unchanged;

  const cancelled = verified && reply.code === "RESOLVED";
  const refused = verified && reply.code === "DECLINED" && isActive(fields, attempt, registration);
  const holdCancel = !cancelled && !refused;
  if (notices === undefined) return { ...unchanged, holdCancel };
  const site = readSite(attempt);
  const own = notices.filter((notice) => isOwn(notice, site, registration));
  const rest = notices.filter((notice) => !own.includes(notice));
  // Withdrawn consent and a confirmed cancellation both discard the registration's notices.
  if (cancelled || consented === false) return { ...settled, holdCancel, held: rest, deliver: [] };
  const { existingPosts } = fields;
  if (!refused || consented !== true || !Array.isArray(existingPosts)) return { ...unchanged, holdCancel };
  return { ...settled, holdCancel, held: rest, deliver: deliverable(own, existingPosts, registration) };
}
