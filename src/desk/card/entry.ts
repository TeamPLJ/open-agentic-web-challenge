import { isPostId, isSiteService, isVersion } from "../candidates/dedup-candidate.ts";
import { isPlainRecord } from "../questions/share-answers.ts";

/** One result on the card, identified by `(site, requestId)`. */
export type Entry = {
  site: string;
  requestId: string;
  receiptId?: string;
  code: string;
  revision: number;
  service?: string;
  postId?: string;
  missing?: string[];
};

export type Pair = Pick<Entry, "site" | "requestId">;

/** The codes a receipt carries. */
const RECEIPT_CODES = new Set(["PENDING", "NEED_INFO", "RESOLVED", "DECLINED", "NO_ACTION"]);

/** The field names a platform form can ask for. No other text gets onto the card. */
const MISSING_NAMES = new Set([
  "capacity", "description", "timeRange", "position", "medium", "change", "displayName",
  "profile", "userName", "relationship", "subject", "kind", "consent", "ageAtCreation",
]);

/** A string with something besides whitespace. It is kept and compared untrimmed. */
export function isFilled(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/** A target is a post position `service/postId`, so no other text gets onto the card or into the report. */
export function isTarget(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const [service, postId, ...rest] = value.split("/");
  const onSite = isSiteService("SOCIAL", service) || isSiteService("VIDEO", service);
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
  return { site, requestId, receiptId, code, revision, service, postId, missing };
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
  if (typeof code !== "string" || !RECEIPT_CODES.has(code)) return undefined;
  const entry: Entry = { ...pair, receiptId, code, revision };
  // The post is kept only when both parts can be read.
  const located = isSiteService(pair.site, service) && isPostId(postId);
  if (located) Object.assign(entry, { service, postId });
  if (code !== "NEED_INFO") return entry;
  const missing = readList(fields.missing, readMissingName);
  return located && missing && missing.length > 0 ? { ...entry, missing } : undefined;
}

/** A stored entry: a receipt, or an unknown outcome, which has no receipt and revision 0. */
function readEntry(value: unknown): Entry | undefined {
  const fields = takeFields(value);
  if (!fields) return undefined;
  if (fields.code !== "UNKNOWN_OUTCOME") return toReceiptEntry(fields);
  const pair = readPair(fields);
  if (!pair || fields.receiptId !== undefined || fields.revision !== 0) return undefined;
  return { ...pair, code: "UNKNOWN_OUTCOME", revision: 0 };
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
 */
export function mergeEntry(entries: Entry[], next: Entry): Entry[] | undefined {
  const index = entries.findIndex((entry) => samePair(entry, next));
  const stored = entries[index];
  if (!stored) return [...entries, next];
  if (stored.receiptId !== undefined && next.receiptId !== undefined && next.receiptId !== stored.receiptId) {
    return undefined;
  }
  return next.revision > stored.revision ? entries.with(index, next) : entries;
}
