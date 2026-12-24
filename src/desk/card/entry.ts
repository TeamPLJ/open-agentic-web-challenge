import { isPostId, isSiteService, isVersion, SITES } from "../candidates/dedup-candidate.ts";
import { isPlainRecord } from "../eligibility/check-eligibility.ts";
import { isFilled } from "../questions/share-answers.ts";

/** The codes a receipt carries. */
const RECEIPT_CODES = ["PENDING", "NEED_INFO", "RESOLVED", "DECLINED", "NO_ACTION"] as const;

/** The codes a platform rejects a write with. */
export const REJECT_CODES = ["IN_PROGRESS", "CONFLICT", "INVALID", "NOT_FOUND"] as const;

/** Only a verified STATUS can close these writes without a receipt. */
const FINAL_PURPOSES = {
  NOT_ACCEPTED_FINAL: "REPORT",
  CANCEL_NOT_PROCESSED_FINAL: "CANCEL",
} as const;
export type FinalStatusCode = keyof typeof FINAL_PURPOSES;

function isFinalStatus(code: unknown): code is FinalStatusCode {
  return typeof code === "string" && Object.hasOwn(FINAL_PURPOSES, code);
}

export function finalPurpose(code: Entry["rejectCode"]) {
  return isFinalStatus(code) ? FINAL_PURPOSES[code] : undefined;
}

type EntryCode = (typeof RECEIPT_CODES)[number] | "UNKNOWN_OUTCOME" | "REJECTED";

export type Invalid = { state: "INVALID" };

/** A new object each time: a result belongs to its caller. */
export const invalid = (): Invalid => ({ state: "INVALID" });

/** Whether `value` is one of a closed set. */
export function isOneOf<const T>(values: readonly T[], value: unknown): value is T {
  return values.some((item) => item === value);
}

/** One result on the card, identified by `(site, requestId)`. */
export type Entry = {
  site: string;
  requestId: string;
  receiptId?: string;
  code: EntryCode;
  revision: number;
  service?: string;
  postId?: string;
  missing?: string[];
  /** Why the platform rejected it. On a REJECTED entry only. */
  rejectCode?: (typeof REJECT_CODES)[number] | FinalStatusCode;
};

export type Pair = Pick<Entry, "site" | "requestId">;

/** The field names a platform form can ask for. No other text gets onto the card. */
const MISSING_NAMES = new Set([
  "capacity", "description", "timeRange", "position", "medium", "change", "displayName",
  "profile", "userName", "relationship", "subject", "kind", "consent", "ageAtCreation",
]);

/** The value if it is a filled string. */
export const readName = (value: unknown) => (isFilled(value) ? value : undefined);

/** A target is a post position `service/postId`, so no other text gets onto the card or into the report. */
export function isTarget(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const [service, postId, ...rest] = value.split("/");
  const onSite = SITES.some((site) => isSiteService(site, service));
  return rest.length === 0 && onSite && isPostId(postId);
}

/** An array whose every item `read` can use. Array.from visits holes, which `map` would skip. */
export function readList<T>(value: unknown, read: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = Array.from<unknown, T | undefined>(value, read);
  return items.every((item) => item !== undefined) ? (items as T[]) : undefined;
}

export function readPair(value: unknown): Pair | undefined {
  if (!isPlainRecord(value)) return undefined;
  const { site, requestId } = value;
  return isFilled(site) && isFilled(requestId) ? { site, requestId } : undefined;
}

const readMissingName = (value: unknown) => (MISSING_NAMES.has(value as string) ? (value as string) : undefined);

/** The values of one entry, each taken from it once. `missing` is taken for NEED_INFO only. */
function takeFields(value: unknown) {
  if (!isPlainRecord(value)) return undefined;
  const { site, requestId, receiptId, code, revision, service, postId } = value;
  const missing = code === "NEED_INFO" ? value.missing : undefined;
  const rejectCode = code === "REJECTED" ? value.rejectCode : undefined;
  return { site, requestId, receiptId, code, revision, service, postId, missing, rejectCode };
}

type Fields = NonNullable<ReturnType<typeof takeFields>>;

/** A copy of a receipt with its allowed keys only, or `undefined` if it cannot be read. */
export function readReceipt(value: unknown): Entry | undefined {
  const fields = takeFields(value);
  return fields && toReceiptEntry(fields);
}

function toReceiptEntry(fields: Fields): Entry | undefined {
  const pair = readPair(fields);
  const { receiptId, code, revision, service, postId } = fields;
  if (!pair || !isFilled(receiptId) || !isVersion(revision)) return undefined;
  if (!isOneOf(RECEIPT_CODES, code)) return undefined;
  const entry: Entry = { ...pair, receiptId, code, revision };
  // The post is kept only when both parts can be read.
  const located = isSiteService(pair.site, service) && isPostId(postId);
  if (located) Object.assign(entry, { service, postId });
  if (code !== "NEED_INFO") return entry;
  const missing = readList(fields.missing, readMissingName);
  return located && missing && missing.length > 0 ? { ...entry, missing } : undefined;
}

/** A stored entry: a receipt, or an unknown or rejected attempt, which has no receipt and revision 0. */
function readEntry(value: unknown): Entry | undefined {
  const fields = takeFields(value);
  if (!fields) return undefined;
  const { code, rejectCode } = fields;
  if (code !== "UNKNOWN_OUTCOME" && code !== "REJECTED") return toReceiptEntry(fields);
  const pair = readPair(fields);
  if (!pair || fields.receiptId !== undefined || fields.revision !== 0) return undefined;
  if (code === "UNKNOWN_OUTCOME") return { ...pair, code, revision: 0 };
  if (!isOneOf(REJECT_CODES, rejectCode) && !isFinalStatus(rejectCode)) return undefined;
  return { ...pair, code, rejectCode, revision: 0 };
}

export function samePair(left: Pair, right: Pair): boolean {
  return left.site === right.site && left.requestId === right.requestId;
}

/** Copies of the stored entries. One pair stored twice cannot be read either. */
export function readEntries(value: unknown): Entry[] | undefined {
  const entries = readList(value, readEntry);
  const twice = entries?.some((entry, index) => entries.findIndex((other) => samePair(other, entry)) !== index);
  return twice ? undefined : entries;
}

/**
 * The entries with `next` put in: a new pair goes last, and a higher revision
 * replaces the whole entry. `undefined` if the pair's receipt number would change.
 * An unknown outcome also replaces a rejection, but not the other way round: a
 * direct rejection ends its own call only. A verified final STATUS closes the number.
 */
export function mergeEntry(entries: Entry[], next: Entry): Entry[] | undefined {
  const final = finalPurpose(next.rejectCode);
  if (final && (next.code !== "REJECTED" || next.revision !== 0 || next.receiptId !== undefined)) return undefined;
  const index = entries.findIndex((entry) => samePair(entry, next));
  const stored = entries[index];
  if (!stored) return [...entries, next];
  if (stored.receiptId !== undefined && next.receiptId !== undefined && next.receiptId !== stored.receiptId) {
    return undefined;
  }
  const previous = finalPurpose(stored.rejectCode);
  if (previous && final && previous !== final) return undefined;
  if (previous)
    return next.revision === 0 && next.receiptId === undefined ? entries : undefined;
  if (stored.code === "UNKNOWN_OUTCOME" && final)
    return entries.with(index, next);
  const reopened = stored.code === "REJECTED" && next.code === "UNKNOWN_OUTCOME";
  return next.revision > stored.revision || reopened ? entries.with(index, next) : entries;
}
