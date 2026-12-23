// Reply judgment: what a status reply for one original request settles.
// Pure: it sends nothing and stores nothing. The tab drops the request's sessionScope when autoCheck is false.

import type { Attempt, History, SettleInput, SettleResult, StatusReply } from "./types.ts";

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

export function settleStatusReply(input: SettleInput): SettleResult {
  // The input crosses a module boundary at run time, so its types are not taken on trust.
  const { attempt, history, reply }: Partial<SettleInput> = isRecord(input) ? input : {};
  const previous = history !== undefined && HISTORIES.includes(history) ? history : undefined;
  if (previous === undefined || !isAttempt(attempt) || !answers(reply, attempt)) {
    return result(previous ?? "UNKNOWN", false);
  }
  const { code } = reply;
  // A reply to a manual recheck never turns the auto-check on, and only a found request moves NOT_FOUND.
  if (previous === "NOT_FOUND") return result(code === "LOOKUP_FAILED" ? previous : code, false);
  return result(code, code === "PENDING" || code === "LOOKUP_FAILED");
}
