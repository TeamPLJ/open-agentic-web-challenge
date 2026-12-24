import { isPlainRecord } from "../eligibility/check-eligibility.ts";
import { isFilled } from "../questions/share-answers.ts";
import { invalid, isOneOf, isTarget, mergeEntry, readEntries, readList, readName, readPair, readReceipt, REJECT_CODES, samePair } from "./entry.ts";
import type { Entry, Invalid, Pair } from "./entry.ts";
import { reportCase } from "./report.ts";
import type { ReportOutput } from "./report.ts";

/** The codes a lookup by the original number fails with. */
const LOOKUP_CODES = ["NOT_FOUND", "LOOKUP_FAILED"] as const;

type UnwrittenCode = (typeof REJECT_CODES)[number] | (typeof LOOKUP_CODES)[number];

/** The card as it was before this result. */
type Card = { caseId: string; entries: Entry[]; attempts: Pair[]; sites: string[]; waiting: string[] };

type CardOutput = { caseId: string; entries: Entry[]; waiting: string[]; deletionVerified: false };

/** The card of a result with no receipt, with what to check next. */
type UnwrittenOutput = CardOutput & {
  state: "REJECTED" | "VERIFY_ACCOUNT" | "RETRY_CHECK";
  code: UnwrittenCode;
  requests: Pair[];
  write: false;
};

export type UpdateResult = CardOutput | UnwrittenOutput | ReportOutput | Invalid;

/** What to check next for each failed lookup. */
const LOOKUP_STATES = { NOT_FOUND: "VERIFY_ACCOUNT", LOOKUP_FAILED: "RETRY_CHECK" } as const;

const readTarget = (value: unknown) => (isTarget(value) ? value : undefined);

/** The values every result is applied to. Nothing is read for an account that is not verified. */
function readCard(input: Record<string, unknown>): Card | undefined {
  const { caseId, accountVerified } = input;
  if (accountVerified !== true || !isFilled(caseId)) return undefined;
  const entries = readEntries(input.entries);
  const attempts = readList(input.attempts, readPair);
  const sites = readList(input.sites, readName);
  const waiting = readList(input.waiting, readTarget);
  return entries && attempts && sites && waiting && { caseId, entries, attempts, sites, waiting };
}

/** A result is taken only for a pair this case and account attempted, on an allowed site. */
function isAttempted({ attempts, sites }: Card, pair: Pair): boolean {
  return sites.includes(pair.site) && attempts.some((attempt) => samePair(attempt, pair));
}

/** The one attempted pair that a result without a receipt is about. */
function readRequest(card: Card, requests: unknown): Pair | undefined {
  const pairs = readList(requests, readPair);
  const pair = pairs?.length === 1 ? pairs[0] : undefined;
  return pair && isAttempted(card, pair) ? pair : undefined;
}

/** The card holding `entries`. `deletionVerified` stays false: a receipt is not a deletion. */
function toOutput({ caseId, waiting }: Card, entries: Entry[]): CardOutput {
  return { caseId, entries, waiting, deletionVerified: false };
}

function applyResponse(card: Card, response: unknown): UpdateResult {
  const receipt = readReceipt(response);
  if (!receipt || !isAttempted(card, receipt)) return invalid();
  const entries = mergeEntry(card.entries, receipt);
  return entries ? toOutput(card, entries) : invalid();
}

/** A lost response: the pair stays on the card with no receipt, without covering one it already has. */
function applyUnknown(card: Card, requests: unknown): UpdateResult {
  const pair = readRequest(card, requests);
  if (!pair) return invalid();
  const entries = mergeEntry(card.entries, { ...pair, code: "UNKNOWN_OUTCOME", revision: 0 });
  return entries ? toOutput(card, entries) : invalid();
}

/** A rejection or a failed lookup: nothing is known to be received. */
function toUnwritten(card: Card, pair: Pair, state: UnwrittenOutput["state"], code: UnwrittenCode): UpdateResult {
  return { ...toOutput(card, card.entries), state, code, requests: [pair], write: false };
}

/** A rejected attempt stays on the card under its original number, unless the pair already has a result. */
function applyRejected(card: Card, requests: unknown, rejectCode: (typeof REJECT_CODES)[number]): UpdateResult {
  const pair = readRequest(card, requests);
  if (!pair) return invalid();
  const entries = mergeEntry(card.entries, { ...pair, code: "REJECTED", rejectCode, revision: 0 });
  return entries ? toUnwritten({ ...card, entries }, pair, "REJECTED", rejectCode) : invalid();
}

function readAndApply(input: unknown): UpdateResult {
  if (!isPlainRecord(input)) return invalid();
  const { investigation, assessments } = input;
  if (investigation !== undefined || assessments !== undefined) return reportCase(input, investigation, assessments);
  const card = readCard(input);
  if (!card) return invalid();
  const { response, state, lookupCode } = input;
  // Exactly one result: a response, or a `state` or a `lookupCode` with no response.
  if (state === undefined && lookupCode === undefined) return applyResponse(card, response);
  if (response !== undefined && response !== null) return invalid();
  if (state !== undefined && lookupCode !== undefined) return invalid();
  if (state === "UNKNOWN_OUTCOME") return applyUnknown(card, input.requests);
  if (state === "REJECTED") {
    const { code } = input;
    if (!isOneOf(REJECT_CODES, code)) return invalid();
    return applyRejected(card, input.requests, code);
  }
  if (!isOneOf(LOOKUP_CODES, lookupCode)) return invalid();
  const pair = readRequest(card, input.requests);
  return pair ? toUnwritten(card, pair, LOOKUP_STATES[lookupCode], lookupCode) : invalid();
}

/**
 * Puts one result on the case card. Pure: it neither calls a tool nor stores or
 * sends anything. Input it cannot read is INVALID.
 *
 * The caller's part:
 * - Work out `accountVerified`, `attempts` and `sites` from their sources. Check
 *   that a restored request number is this account's before putting it in
 *   `attempts`.
 * - Pass the `entries` of this case only: an entry has no `caseId`.
 * - Pass verified final STATUS results as stored entries only. Reports with
 *   these entries require attempts to verify each original write purpose.
 * - To count what was sent, give a report `attempts` too: one record with its
 *   `purpose` for each write R09 made for this case and account, never for a STOP.
 * - The case file keeps no purpose and no result. Save reports only, so a restored
 *   number counts as a REPORT, and as unknown until a lookup gives its receipt.
 * - Build `waiting`, and take a target off once it is sent.
 * - A card restored with no `entries` keeps no number after a failed lookup: keep
 *   the number the case file already holds.
 * - For a report, leave a target D10 holds out of `assessments` and put it in
 *   `investigation` as HELD / DRAFT_NOT_READY.
 * - Put every other exclusion or hold in `investigation` (form guidance, answers
 *   in conflict, a post the statement excepts, a private or deleted post), and
 *   leave `form` off when nothing is missing.
 * - Count as received only entries or receipts with a `receiptId`. RESOLVED does
 *   not confirm a deletion.
 * - Discard the card and the report on withdrawal or at the end of the case.
 */
export function updateCard(input: unknown): UpdateResult {
  try {
    return readAndApply(input);
  } catch {
    // A getter that throws, or a revoked proxy.
    return invalid();
  }
}
