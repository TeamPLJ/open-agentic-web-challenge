import { isPostId, isSiteService, isVersion } from "../candidates/dedup-candidate.ts";
import { isRecord } from "../eligibility/check-eligibility.ts";
import { isFilled, readEntries, readList } from "./entry.ts";
import type { Entry } from "./entry.ts";

type Item = { target: string; outcome: string; reasonCode: string };

/** A stored entry as the report lists it. An unknown outcome has no `receiptId`. */
type Receipt = Pick<Entry, "site" | "requestId" | "code" | "receiptId">;

export type ReportOutput = {
  report: { counts: Record<string, number>; items: Item[]; receipts: Receipt[] };
  deletionVerified: false;
};

const INVALID = { state: "INVALID" } as const;

const toItem = (target: string, outcome: string, reasonCode: string): Item => ({ target, outcome, reasonCode });

const OUTCOMES = new Set(["HELD", "EXCLUDED", "READY", "WAITING", "UNAVAILABLE"]);

/** A code, never a sentence. */
const REASON_CODE = /^[A-Z][A-Z0-9_]*$/;

/** A target is a post position `service/postId`, so no other text gets into the report. */
function isTarget(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const [service, postId, ...rest] = value.split("/");
  const onSite = isSiteService("SOCIAL", service) || isSiteService("VIDEO", service);
  return rest.length === 0 && onSite && isPostId(postId);
}

/** A copy of one investigated target with its three values only. */
function readInvestigated(value: unknown): Item | undefined {
  if (!isRecord(value)) return undefined;
  const { target, outcome, reasonCode } = value;
  if (!isTarget(target) || typeof outcome !== "string" || !OUTCOMES.has(outcome)) return undefined;
  return typeof reasonCode === "string" && REASON_CODE.test(reasonCode) ? toItem(target, outcome, reasonCode) : undefined;
}

/** The target of a candidate key `[caseId, site, service, postId]` of this case. */
function readTarget(key: unknown, caseId: string): string | undefined {
  if (!Array.isArray(key) || key.length !== 4) return undefined;
  const [keyCase, site, service, postId] = key;
  return keyCase === caseId && isSiteService(site, service) && isPostId(postId) ? `${service}/${postId}` : undefined;
}

/**
 * The item of one assessment: what D09 decided about the candidate, and what the
 * form of the same target still misses. A judgement of another version of the
 * candidate is not reported.
 */
function readAssessment(value: unknown, caseId: string): Item | undefined {
  if (!isRecord(value)) return undefined;
  const { key, candidate, version, decision, form } = value;
  const target = readTarget(key, caseId);
  if (!target || !isRecord(decision)) return undefined;
  const { state, qualified, basisFor, basisVersion } = decision;
  if (state === "HOLD") return toItem(target, "HELD", "INSUFFICIENT_EVIDENCE");
  if (state !== undefined || qualified !== true) return undefined;
  if (!isFilled(candidate) || basisFor !== candidate || !isVersion(version) || basisVersion !== version) return undefined;
  if (form === undefined) return toItem(target, "READY", "EVIDENCE_CHECKED");
  if (!isRecord(form) || form.target !== target) return undefined;
  const { missing } = form;
  return Array.isArray(missing) && missing.length > 0 ? toItem(target, "WAITING", "MISSING_FIELDS") : undefined;
}

function toReceipt({ site, requestId, code, receiptId }: Entry): Receipt {
  return receiptId === undefined ? { site, requestId, code } : { site, requestId, code, receiptId };
}

/**
 * The investigation, then the assessments. A list that is not there adds nothing.
 * `undefined` if either cannot be read or a target comes twice.
 */
function readItems(input: Record<string, unknown>): Item[] | undefined {
  const { investigation, assessments, caseId } = input;
  const investigated = investigation === undefined ? [] : readList(investigation, readInvestigated);
  let assessed: Item[] | undefined = [];
  if (assessments !== undefined) {
    assessed = isFilled(caseId) ? readList(assessments, (item) => readAssessment(item, caseId)) : undefined;
  }
  if (!investigated || !assessed) return undefined;
  const items = [...investigated, ...assessed];
  return new Set(items.map(({ target }) => target)).size === items.length ? items : undefined;
}

/**
 * Report mode of `updateCard`: what became of every investigated target, sent or
 * not. It reads `entries`, `investigation`, `assessments` and `caseId` only.
 *
 * The caller's part:
 * - Leave a target D10 holds out of `assessments` and put it in `investigation`
 *   as HELD / DRAFT_NOT_READY.
 * - Put every other exclusion or hold in `investigation`, and leave `form` off
 *   when nothing is missing.
 * - Count as received only receipts with a `receiptId`.
 */
export function reportCase(input: Record<string, unknown>): ReportOutput | typeof INVALID {
  const entries = readEntries(input.entries);
  const items = readItems(input);
  if (!entries || !items) return INVALID;
  const counts: Record<string, number> = {};
  for (const { outcome } of items) counts[outcome] = (counts[outcome] ?? 0) + 1;
  return { report: { counts, items, receipts: entries.map(toReceipt) }, deletionVerified: false };
}
