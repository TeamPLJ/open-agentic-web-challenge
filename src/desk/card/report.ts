import { isPostId, isSiteService, isVersion } from "../candidates/dedup-candidate.ts";
import { isPlainRecord } from "../eligibility/check-eligibility.ts";
import { isFilled } from "../questions/share-answers.ts";
import { finalPurpose, invalid, isOneOf, isTarget, readEntries, readList, readName, readPair, samePair } from "./entry.ts";
import type { Entry, Invalid, Pair } from "./entry.ts";

export const OUTCOMES = ["HELD", "EXCLUDED", "READY", "WAITING", "UNAVAILABLE"] as const;

type Outcome = (typeof OUTCOMES)[number];

type Item = { target: string; outcome: Outcome; reasonCode: string };

/** A stored entry as the report lists it. An unknown outcome has no `receiptId`. */
type Receipt = Pick<Entry, "site" | "requestId" | "code" | "receiptId" | "rejectCode">;

/** The writes that are counted apart. */
export const PURPOSES = ["REPORT", "HASH", "PROTECT", "CANCEL"] as const;

type Purpose = (typeof PURPOSES)[number];

/** How the writes of one purpose ended. `sent` is the sum of the other three. */
export type SendCounts = { sent: number; confirmed: number; rejected: number; unknown: number };

type Sent = Pair & { purpose: Purpose };

export type ReportOutput = {
  report: {
    counts: Partial<Record<Outcome, number>>;
    items: Item[];
    receipts: Receipt[];
    /** Only when `attempts` were given. */
    sends?: Partial<Record<Purpose, SendCounts>>;
  };
  deletionVerified: false;
};

const toItem = (target: string, outcome: Outcome, reasonCode: string): Item => ({ target, outcome, reasonCode });

/** A code, never a sentence. */
const REASON_CODE = /^[A-Z][A-Z0-9_]*$/;

/** A copy of one investigated target with its three values only. */
function readInvestigated(value: unknown): Item | undefined {
  if (!isPlainRecord(value)) return undefined;
  const { target, outcome, reasonCode } = value;
  if (!isTarget(target) || !isOneOf(OUTCOMES, outcome)) return undefined;
  return typeof reasonCode === "string" && REASON_CODE.test(reasonCode) ? toItem(target, outcome, reasonCode) : undefined;
}

/** The target of a candidate key `[caseId, site, service, postId]` of this case. */
function readKeyTarget(key: unknown, caseId: string): string | undefined {
  if (!Array.isArray(key)) return undefined;
  const parts = Array.from<unknown>(key);
  if (parts.length !== 4) return undefined;
  const [keyCase, site, service, postId] = parts;
  return keyCase === caseId && isSiteService(site, service) && isPostId(postId) ? `${service}/${postId}` : undefined;
}

/**
 * The item of one assessment: what D09 decided about the candidate, and what the
 * form of the same target still misses. A judgement of another version of the
 * candidate is not reported.
 */
function readAssessment(value: unknown, caseId: string): Item | undefined {
  if (!isPlainRecord(value)) return undefined;
  const { key, candidate, version, decision, form } = value;
  const target = readKeyTarget(key, caseId);
  if (!target || !isPlainRecord(decision)) return undefined;
  const { state, qualified, basisFor, basisVersion } = decision;
  if (state === "HOLD") return toItem(target, "HELD", "INSUFFICIENT_EVIDENCE");
  if (state !== undefined || qualified !== true) return undefined;
  if (!isFilled(candidate) || basisFor !== candidate || !isVersion(version) || basisVersion !== version) return undefined;
  if (form === undefined) return toItem(target, "READY", "EVIDENCE_CHECKED");
  if (!isPlainRecord(form) || form.target !== target) return undefined;
  const missing = readList(form.missing, readName);
  return missing && missing.length > 0 ? toItem(target, "WAITING", "MISSING_FIELDS") : undefined;
}

function toReceipt({ site, requestId, code, receiptId, rejectCode }: Entry): Receipt {
  if (code === "REJECTED") return { site, requestId, code, rejectCode };
  return receiptId === undefined ? { site, requestId, code } : { site, requestId, code, receiptId };
}

/**
 * The investigation, then the assessments. A list that is not there adds nothing.
 * `undefined` if either cannot be read or a target comes twice.
 */
function readItems(input: Record<string, unknown>, investigation: unknown, assessments: unknown): Item[] | undefined {
  const investigated = investigation === undefined ? [] : readList(investigation, readInvestigated);
  let assessed: Item[] | undefined = [];
  if (assessments !== undefined) {
    const { caseId } = input;
    assessed = isFilled(caseId) ? readList(assessments, (item) => readAssessment(item, caseId)) : undefined;
  }
  if (!investigated || !assessed) return undefined;
  const items = [...investigated, ...assessed];
  return new Set(items.map(({ target }) => target)).size === items.length ? items : undefined;
}

function readSent(value: unknown): Sent | undefined {
  if (!isPlainRecord(value)) return undefined;
  const { purpose } = value;
  const pair = readPair(value);
  return pair && isOneOf(PURPOSES, purpose) ? { ...pair, purpose } : undefined;
}

/** Which count an entry goes to. A sent pair with no entry has no result yet. */
function countOf(entry: Entry | undefined): "confirmed" | "rejected" | "unknown" {
  if (entry?.receiptId !== undefined) return "confirmed";
  return entry?.code === "REJECTED" ? "rejected" : "unknown";
}

/**
 * Each sent pair once, by what its entry says now: a later lookup moves it, it
 * is not counted again. One with no entry is unknown. `undefined` if a pair has
 * two purposes, or an entry was never sent.
 */
function countSends(attempts: Sent[], entries: Entry[]): ReportOutput["report"]["sends"] {
  const sent: Sent[] = [];
  for (const attempt of attempts) {
    const seen = sent.find((other) => samePair(other, attempt));
    if (!seen) sent.push(attempt);
    else if (seen.purpose !== attempt.purpose) return undefined;
  }
  for (const entry of entries) {
    const attempt = sent.find((other) => samePair(other, entry));
    const required = finalPurpose(entry.rejectCode);
    if (!attempt || (required && attempt.purpose !== required)) return undefined;
  }
  const sends: NonNullable<ReportOutput["report"]["sends"]> = {};
  for (const attempt of sent) {
    const counts = (sends[attempt.purpose] ??= { sent: 0, confirmed: 0, rejected: 0, unknown: 0 });
    const entry = entries.find((other) => samePair(other, attempt));
    counts.sent += 1;
    counts[countOf(entry)] += 1;
  }
  return sends;
}

/**
 * Report mode of `updateCard`: what became of every investigated target, sent or
 * not. Besides the two lists, already read, it reads `entries`, `caseId` and, to
 * count what was sent, `attempts` only.
 * What the caller must do is listed on `updateCard`.
 */
export function reportCase(
  input: Record<string, unknown>,
  investigation: unknown,
  assessments: unknown,
): ReportOutput | Invalid {
  const entries = readEntries(input.entries);
  const items = readItems(input, investigation, assessments);
  if (!entries || !items) return invalid();
  const counts: ReportOutput["report"]["counts"] = {};
  for (const { outcome } of items) counts[outcome] = (counts[outcome] ?? 0) + 1;
  const report: ReportOutput["report"] = { counts, items, receipts: entries.map(toReceipt) };
  const { attempts } = input;
  if (attempts === undefined && entries.some((entry) => finalPurpose(entry.rejectCode))) return invalid();
  if (attempts !== undefined) {
    const sent = readList(attempts, readSent);
    const sends = sent && countSends(sent, entries);
    if (!sends) return invalid();
    report.sends = sends;
  }
  return { report, deletionVerified: false };
}
