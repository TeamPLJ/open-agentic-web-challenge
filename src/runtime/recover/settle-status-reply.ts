// Reply judgment: what a status reply for one original request settles.
// Pure: it sends nothing and stores nothing. The tab drops the request's sessionScope when autoCheck is false.

import { confirmCancellation, matchesReceipt } from "../../platform/cancel/index.ts";
import type { Site } from "../../platform/common.ts";
import { solve, type Candidate } from "../../platform/notice/index.ts";
import type { Attempt, HeldNotice, History, SettleInput, SettleResult, StatusReply } from "./types.ts";

const HISTORIES: readonly History[] = [
  "UNKNOWN",
  "CHECKING",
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isAttempt(value: unknown): value is Attempt {
  return isRecord(value) && [value.caseId, value.account, value.site, value.requestId].every(isText);
}

// NOT_FOUND and LOOKUP_FAILED carry a code only. Every other reply must name the original site and number.
function answers(reply: unknown, attempt: Attempt): reply is StatusReply & { code: History } {
  if (!isRecord(reply) || typeof reply.code !== "string" || !REPLY_CODES.includes(reply.code)) return false;
  const codeOnly = reply.code === "NOT_FOUND" || reply.code === "LOOKUP_FAILED";
  return (["site", "requestId"] as const).every(
    (key) => reply[key] === attempt[key] || (codeOnly && reply[key] === undefined),
  );
}

// A closed request no longer blocks a new submission for the same target.
function isClosed(history: History): boolean {
  return history === "RESOLVED" || history === "DECLINED" || history === "NO_ACTION";
}

function result(history: History, autoCheck: boolean): SettleResult {
  return { history, autoCheck, holdSubmit: !isClosed(history) };
}

// The three fields every reply settles. `code` is absent when the reply does not answer this attempt.
function settleHistory(previous: History | undefined, code: History | undefined): SettleResult {
  if (previous === undefined || code === undefined) return result(previous ?? "UNKNOWN", false);
  // A reply to a manual recheck never turns the auto-check on, and only a found request moves NOT_FOUND.
  if (previous === "NOT_FOUND") return result(code === "LOOKUP_FAILED" ? previous : code, false);
  return result(code, code === "PENDING" || code === "LOOKUP_FAILED");
}

// A RESOLVED cancellation counts only with the cancel tool's receipt: this registration, now disabled.
// DECLINED carries no registration, but must not name another one.
function concerns(reply: StatusReply, attempt: Attempt, registration: string): boolean {
  if (reply.registration !== undefined && reply.registration !== registration) return false;
  if (reply.code !== "RESOLVED") return true;
  return confirmCancellation(attempt.site as Site, registration, attempt.requestId, reply).state === "CLOSED";
}

// Notices of other registrations are not this cancellation's to hold, drop or deliver.
function isOwn(notice: unknown, attempt: Attempt, registration: string): boolean {
  return (
    isRecord(notice) &&
    notice.noticeFor === registration &&
    isRecord(notice.notice) &&
    notice.notice.site === attempt.site
  );
}

// The enrolment is still active for the account that sent the cancel. Anything unconfirmed is not.
function isActive(input: Partial<SettleInput>, attempt: Attempt, registration: string): boolean {
  const { account, current } = input;
  return (
    account === attempt.account &&
    isRecord(current) &&
    matchesReceipt(current, attempt.site as Site, registration, (current as Record<string, unknown>).requestId as string, true)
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
  const verified =
    previous !== undefined &&
    isAttempt(attempt) &&
    answers(reply, attempt) &&
    (registration === undefined || concerns(reply, attempt, registration));
  const settled = settleHistory(previous, verified ? reply.code : undefined);
  if (registration === undefined) return settled;

  const notices = Array.isArray(fields.held) ? fields.held : [];
  const unchanged = { ...settled, holdCancel: true, held: notices, deliver: [] };
  // Without a verified attempt, no notice can be told apart as this registration's.
  if (!isAttempt(attempt)) return unchanged;

  const own = notices.filter((notice) => isOwn(notice, attempt, registration));
  const rest = notices.filter((notice) => !own.includes(notice));
  const cancelled = verified && reply.code === "RESOLVED";
  const refused = verified && reply.code === "DECLINED" && isActive(fields, attempt, registration);
  const holdCancel = !cancelled && !refused;
  // Withdrawn consent and a confirmed cancellation both discard the registration's notices.
  if (cancelled || consented === false) return { ...settled, holdCancel, held: rest, deliver: [] };
  const { existingPosts } = fields;
  if (!refused || consented !== true || !Array.isArray(existingPosts)) return { ...unchanged, holdCancel };
  return { ...settled, holdCancel, held: rest, deliver: deliverable(own, existingPosts, registration) };
}
