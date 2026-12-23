import type { Attempt } from "../../desk/write/send-write.ts";

/**
 * The R10 outcome judgment: compares one send attempt's original record with the
 * response of that call. It sends and saves nothing.
 *
 * Pure function: no external calls, no storage, no console output, and no throw.
 */

export type Receipt = {
  site: string;
  requestId: string;
  receiptId: string;
  code: "PENDING" | "RESOLVED";
  revision: 1;
  /** Only on PROTECT and CANCEL receipts, for a later cancellation and alerts. */
  registration?: string;
  enabled?: boolean;
};

export type WriteOutcome =
  | { response: Receipt }
  | {
      state: "UNKNOWN_OUTCOME";
      /** The site and request number of the original record, for a later status lookup. */
      requests: { site: string; requestId: string }[];
      write: false;
      attempt: Attempt;
    }
  | { state: "UNSENT" }
  | { state: "INVALID" };

const SITES = ["SOCIAL", "VIDEO"];
const PURPOSES = ["REPORT", "HASH", "PROTECT", "CANCEL"];

function invalid(): WriteOutcome {
  return { state: "INVALID" };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function isFilled(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/** A copy of the six fields of the original record, or null when it is incomplete or disagrees with the input. */
function originalAttempt(value: unknown, inputSite: unknown, inputRequestId: unknown): Attempt | null {
  const record = asRecord(value);
  if (record === null) return null;
  const { caseId, site, account, purpose, target, requestId } = record;
  if (!isFilled(caseId) || !isFilled(site) || !isFilled(account)) return null;
  if (!isFilled(purpose) || !isFilled(target) || !isFilled(requestId)) return null;
  if (!SITES.includes(site) || !PURPOSES.includes(purpose)) return null;
  if (site !== inputSite || requestId !== inputRequestId) return null;
  return { caseId, site, account, purpose, target, requestId };
}

/** The first receipt of this attempt with only the fields of its purpose, or null when any condition fails. */
function firstReceipt(response: unknown, attempt: Attempt): Receipt | null {
  const reply = asRecord(response);
  if (reply === null) return null;
  const { site, requestId, receiptId, code, revision } = reply;
  if (site !== attempt.site || requestId !== attempt.requestId) return null;
  if (!isFilled(receiptId) || revision !== 1) return null;
  const expected = attempt.purpose === "REPORT" ? "PENDING" : "RESOLVED";
  if (code !== expected) return null;
  const receipt: Receipt = { site: attempt.site, requestId: attempt.requestId, receiptId, code: expected, revision };
  if (attempt.purpose !== "PROTECT" && attempt.purpose !== "CANCEL") return receipt;

  const { registration, enabled } = reply;
  if (!isFilled(registration) || enabled !== (attempt.purpose === "PROTECT")) return null;
  if (attempt.purpose === "CANCEL" && registration !== attempt.target) return null;
  return { ...receipt, registration, enabled };
}

function judge(input: unknown): WriteOutcome {
  const fields = asRecord(input);
  if (fields === null) return invalid();
  const { attempt, site, requestId, attempted, response } = fields;
  if (typeof attempted !== "boolean") return invalid();
  if (!attempted) return response === null ? { state: "UNSENT" } : invalid();

  const original = originalAttempt(attempt, site, requestId);
  if (original === null) return invalid();

  // Only null means no response arrived. A missing value is a broken input.
  if (response === null) {
    return {
      state: "UNKNOWN_OUTCOME",
      requests: [{ site: original.site, requestId: original.requestId }],
      write: false,
      attempt: original,
    };
  }

  const receipt = firstReceipt(response, original);
  return receipt === null ? invalid() : { response: receipt };
}

export function judgeWriteOutcome(input: unknown): WriteOutcome {
  try {
    return judge(input);
  } catch {
    // An input that cannot be read is not judged.
    return invalid();
  }
}
