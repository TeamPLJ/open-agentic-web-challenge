import { isPostId, isSiteService, isVersion } from "../candidates/dedup-candidate.ts";
import { isPlainRecord } from "../eligibility/check-eligibility.ts";
import { isFilled } from "../questions/share-answers.ts";
import { invalid, isOneOf, isTarget, readEntries, readList, readName } from "./entry.ts";
import type { Entry, Invalid } from "./entry.ts";

export const OUTCOMES = ["HELD", "EXCLUDED", "READY", "WAITING", "UNAVAILABLE"] as const;

type Outcome = (typeof OUTCOMES)[number];

type Item = { target: string; outcome: Outcome; reasonCode: string };

/** A stored entry as the report lists it. An unknown outcome has no `receiptId`. */
type Receipt = Pick<Entry, "site" | "requestId" | "code" | "receiptId">;

export type ReportOutput = {
  report: { counts: Partial<Record<Outcome, number>>; items: Item[]; receipts: Receipt[] };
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

function toReceipt({ site, requestId, code, receiptId }: Entry): Receipt {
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

/**
 * Report mode of `updateCard`: what became of every investigated target, sent or
 * not. Besides the two lists, already read, it reads `entries` and `caseId` only.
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
  return { report: { counts, items, receipts: entries.map(toReceipt) }, deletionVerified: false };
}
