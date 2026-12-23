import { SITES } from "../../desk/candidates/dedup-candidate.ts";
import type { Pair } from "../../desk/card/entry.ts";
import { REJECT_CODES } from "../../desk/card/update-card.ts";
import { isPlainRecord } from "../../desk/eligibility/check-eligibility.ts";
import { isFilled } from "../../desk/questions/share-answers.ts";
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

export type RejectionCode = (typeof REJECT_CODES)[number];

export type WriteOutcome =
  | { response: Receipt }
  | {
      state: "UNKNOWN_OUTCOME";
      /** The site and request number of the original record, for a later status lookup. */
      requests: Pair[];
      write: false;
      attempt: Attempt;
    }
  | {
      /** The site said it did not save this attempt. It ends this attempt only. */
      state: "REJECTED";
      code: RejectionCode;
      requests: Pair[];
      write: false;
    }
  | { state: "UNSENT" }
  | { state: "INVALID" };

type ReceiptRule = {
  code: Receipt["code"];
  /** Set when the receipt must carry a registration, with `enabled` equal to this. */
  enabled?: boolean;
  /** The registration must be the one the attempt targeted. */
  registrationIsTarget?: true;
};

/** What the first receipt of each purpose must say. No other purpose is judged. */
const RECEIPT_RULES: ReadonlyMap<string, ReceiptRule> = new Map<string, ReceiptRule>([
  ["REPORT", { code: "PENDING" }],
  ["HASH", { code: "RESOLVED" }],
  ["PROTECT", { code: "RESOLVED", enabled: true }],
  ["CANCEL", { code: "RESOLVED", enabled: false, registrationIsTarget: true }],
]);

function invalid(): WriteOutcome {
  return { state: "INVALID" };
}

/** A copy of the six fields of the original record, or null when it is incomplete or disagrees with the input. */
function originalAttempt(value: unknown, inputSite: unknown, inputRequestId: unknown): Attempt | null {
  if (!isPlainRecord(value)) return null;
  const { caseId, site, account, purpose, target, requestId } = value;
  if (!isFilled(caseId) || !isFilled(site) || !isFilled(account)) return null;
  if (!isFilled(purpose) || !isFilled(target) || !isFilled(requestId)) return null;
  if (!SITES.includes(site) || !RECEIPT_RULES.has(purpose)) return null;
  if (site !== inputSite || requestId !== inputRequestId) return null;
  return { caseId, site, account, purpose, target, requestId };
}

/** The first receipt of this attempt with only the fields of its purpose, or null when any condition fails. */
function firstReceipt(response: unknown, attempt: Attempt): Receipt | null {
  const rule = RECEIPT_RULES.get(attempt.purpose);
  if (!rule || !isPlainRecord(response)) return null;
  const { site, requestId, receiptId, code, revision } = response;
  if (site !== attempt.site || requestId !== attempt.requestId) return null;
  if (!isFilled(receiptId) || code !== rule.code || revision !== 1) return null;
  const receipt: Receipt = { site: attempt.site, requestId: attempt.requestId, receiptId, code: rule.code, revision };
  if (rule.enabled === undefined) return receipt;

  const { registration, enabled } = response;
  if (!isFilled(registration) || enabled !== rule.enabled) return null;
  if (rule.registrationIsTarget && registration !== attempt.target) return null;
  return { ...receipt, registration, enabled };
}

/**
 * The code of an explicit rejection of this attempt, or null. A rejection states that nothing was
 * stored and carries no receipt number. A site or request number it names must be the original one.
 */
function rejectionCode(response: unknown, attempt: Attempt): RejectionCode | null {
  if (!isPlainRecord(response)) return null;
  if ("site" in response && response.site !== attempt.site) return null;
  if ("requestId" in response && response.requestId !== attempt.requestId) return null;
  if (response.stored !== 0 || "receiptId" in response) return null;
  return REJECT_CODES.find((code) => code === response.code) ?? null;
}

function judge(input: unknown): WriteOutcome {
  if (!isPlainRecord(input)) return invalid();
  const { attempt, site, requestId, attempted, response } = input;
  if (typeof attempted !== "boolean") return invalid();
  if (!attempted) return response === null ? { state: "UNSENT" } : invalid();

  const original = originalAttempt(attempt, site, requestId);
  if (original === null) return invalid();
  const requests: Pair[] = [{ site: original.site, requestId: original.requestId }];

  // Only null means no response arrived. A missing value is a broken input.
  if (response === null) {
    return { state: "UNKNOWN_OUTCOME", requests, write: false, attempt: original };
  }

  const code = rejectionCode(response, original);
  if (code !== null) {
    return { state: "REJECTED", code, requests, write: false };
  }

  const receipt = firstReceipt(response, original);
  return receipt === null ? invalid() : { response: receipt };
}

/**
 * Judges one send attempt. Input it cannot read is INVALID.
 *
 * The caller's part:
 * - Pass the original record that R09 saved before sending.
 * - Release the pending attempt only on a confirmed receipt or REJECTED, never
 *   on UNKNOWN_OUTCOME or INVALID.
 * - After INVALID, look up the original number if the response caused it, not if
 *   the record did: check the saved record's `site` and `requestId` to tell.
 *   `sendWrite` does this by judging that record again with `null`.
 * - Pass `null` only for a lost connection, which any throw or abort after `fetch`
 *   was called is. `attempted: false` means it was not called.
 * - An HTTP error body is not a rejection: passed as it is, it is INVALID and the
 *   attempt stays pending.
 */
export function judgeWriteOutcome(input: unknown): WriteOutcome {
  try {
    return judge(input);
  } catch {
    // An input that cannot be read is not judged.
    return invalid();
  }
}
