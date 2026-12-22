import { ALLOWED, POST_ID_PATTERN } from "../address/check-address.ts";

export type CandidateKey = [caseId: string, site: string, service: string, postId: string];

/** One stored candidate. `candidate` is its number, kept for as long as the key is. */
export interface Row {
  key: CandidateKey;
  candidate: string;
  version: number;
}

/** One looked-up post, the stored rows, and the number to use if the post is new. */
export interface DedupInput {
  caseId: string;
  active: boolean;
  post: { service: string; postId: string; version: number; site: string; code: string };
  rows: readonly Row[];
  issued: string;
}

/** `review` asks the user to look at the post (again). */
export type DedupResult = (Row & { review: boolean }) | { state: "HOLD" };

const HOLD = { state: "HOLD" } as const;

/** The services each site has, from D04's table. Any other pair is not a public post. */
const SERVICES = new Map<string, readonly string[]>(ALLOWED.map(({ site, services }) => [site, services]));

/** Element by element: joined strings could collide on a separator inside a part. */
function sameKey(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((part, index) => part === right[index]);
}

function isPostId(value: unknown): boolean {
  return typeof value === "string" && POST_ID_PATTERN.test(value);
}

function isVersion(value: unknown): boolean {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

/** A candidate number, stored or new: a non-blank string with no surrounding space. */
function isCandidateNumber(value: unknown): boolean {
  return typeof value === "string" && value !== "" && value === value.trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): boolean {
  return typeof value === "string" && value !== "";
}

/** Only the shape of the key parts is checked: a row may be about any case or site. */
function isRow(value: unknown): value is Row {
  if (!isRecord(value)) return false;
  const { key, candidate, version } = value;
  // Array.from turns holes into undefined, which `every` would otherwise skip.
  if (!Array.isArray(key) || key.length !== 4 || !Array.from(key).every(isText)) return false;
  return isCandidateNumber(candidate) && isVersion(version);
}

/**
 * The whole list must be sound, not just the row being looked up: with a key
 * stored twice or a number on two rows, a number could point at another post.
 */
function isSoundList(value: unknown): value is readonly Row[] {
  if (!Array.isArray(value)) return false;
  const rows: unknown[] = Array.from(value);
  if (!rows.every(isRow)) return false;
  if (new Set(rows.map((row) => row.candidate)).size !== rows.length) return false;
  return rows.every((row, index) => rows.findIndex((other) => sameKey(other.key, row.key)) === index);
}

/**
 * Gives a looked-up post its candidate number. Pure: it neither calls a tool nor
 * stores a row, so the caller puts the result back into `rows`.
 */
export function dedupCandidate(input: Readonly<DedupInput>): DedupResult {
  if (!isRecord(input)) return HOLD;
  const { caseId, post, rows, issued } = input;
  if (!isText(caseId) || input.active !== true || !isSoundList(rows)) return HOLD;
  // Both `post` and `posts` is ambiguous, and neither leaves nothing to judge.
  if ("posts" in input && input.posts !== undefined) return HOLD;
  if (!isRecord(post)) return HOLD;
  const { site, service, postId, version, code } = post;
  if (code !== "MATCH") return HOLD;
  if (!SERVICES.get(site)?.includes(service)) return HOLD;
  if (!isPostId(postId) || !isVersion(version)) return HOLD;
  const key: CandidateKey = [caseId, site, service, postId];
  const stored = rows.find((row) => sameKey(row.key, key));
  if (stored) {
    if (version < stored.version) return HOLD;
    return { key, candidate: stored.candidate, version, review: version > stored.version };
  }
  // Checked only here: a stored post keeps its number and needs no new one.
  if (!isCandidateNumber(issued) || rows.some((row) => row.candidate === issued)) return HOLD;
  return { key, candidate: issued, version, review: true };
}
