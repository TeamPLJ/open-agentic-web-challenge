import { ALLOWED, POST_ID_PATTERN } from "../address/check-address.ts";
import { isRecord, isText } from "../eligibility/check-eligibility.ts";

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

/** A search result list. `site` and `code` apply to every post in it. */
export interface DedupListInput {
  caseId: string;
  active: boolean;
  posts: readonly { service: string; postId: string; version: number }[];
  site: string;
  code: string;
  rows: readonly Row[];
  /** Numbers for the new posts, taken from the front. */
  issuedList: readonly string[];
}

/** `review` asks the user to look at the post (again). */
export type DedupResult = (Row & { review: boolean }) | { state: "HOLD" };

/** `results` follow the order of `posts`; `rows` is the list to store next. */
export type DedupListResult = { results: DedupResult[]; rows: Row[] } | { state: "HOLD" };

const HOLD = { state: "HOLD" } as const;

/** The services each site has, from D04's table. Any other pair is not a public post. */
const SERVICES = new Map<string, readonly string[]>(ALLOWED.map(({ site, services }) => [site, services]));

export const SITES: readonly string[] = [...SERVICES.keys()];

/** Whether `service` is one that `site` has. */
export function isSiteService(site: unknown, service: unknown): boolean {
  return SERVICES.get(site as string)?.includes(service as string) ?? false;
}

/** Element by element: joined strings could collide on a separator inside a part. */
export function sameKey(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((part, index) => part === right[index]);
}

export function isPostId(value: unknown): value is string {
  return typeof value === "string" && POST_ID_PATTERN.test(value);
}

export function isVersion(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

/** A candidate number, stored or new: a non-blank string with no surrounding space. */
export function isCandidateNumber(value: unknown): value is string {
  return isText(value) && value === value.trim();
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

/** The rules for one post. `rows` must already have passed `isSoundList`. */
function judgePost(caseId: string, post: unknown, rows: readonly Row[], issued: unknown): DedupResult {
  if (!isRecord(post)) return HOLD;
  const { site, service, postId, version, code } = post;
  if (code !== "MATCH") return HOLD;
  if (!isSiteService(site, service)) return HOLD;
  if (!isPostId(postId) || !isVersion(version)) return HOLD;
  const key = [caseId, site, service, postId] as CandidateKey;
  const stored = rows.find((row) => sameKey(row.key, key));
  if (stored) {
    if (version < stored.version) return HOLD;
    return { key, candidate: stored.candidate, version, review: version > stored.version };
  }
  // Checked only here: a stored post keeps its number and needs no new one.
  if (!isCandidateNumber(issued) || rows.some((row) => row.candidate === issued)) return HOLD;
  return { key, candidate: issued, version, review: true };
}

/** A stored row has these three fields only, and its own copy of the key. */
function toRow({ key, candidate, version }: Row): Row {
  return { key: [...key], candidate, version };
}

/** Judges the posts in order, each against the rows the earlier ones left. */
function judgeList(caseId: string, input: Record<string, unknown>, storedRows: readonly Row[]): DedupListResult {
  const { posts, site, code, issuedList } = input;
  if (code !== "MATCH" || !Array.isArray(posts) || posts.length === 0) return HOLD;
  const numbers: unknown[] = Array.isArray(issuedList) ? issuedList : [];
  const rows = storedRows.map(toRow);
  let used = 0;
  // Array.from visits holes, which `map` would leave as holes in `results`.
  const results = Array.from(posts as unknown[], (item) => {
    // The list's `site` and `code` win over any the post carries.
    const post = isRecord(item) ? { ...item, site, code } : item;
    const result = judgePost(caseId, post, rows, numbers[used]);
    if ("state" in result) return result;
    const index = rows.findIndex((row) => sameKey(row.key, result.key));
    if (index === -1) {
      rows.push(toRow(result));
      used += 1; // Only a new row takes a number; a refused one is offered again.
    } else {
      rows[index] = toRow(result);
    }
    return result;
  });
  return { results, rows };
}

/**
 * Gives looked-up posts their candidate numbers. Pure: it neither calls a tool
 * nor stores a row.
 *
 * The caller's part:
 * - `active` and `code` are worked out from the source state. They are only
 *   checked here, and prove no permission.
 * - Look up a post found by its address first: `version` and `code` come from
 *   the lookup tool.
 * - Make the new numbers (`issued`, `issuedList`). Never pass on a value from a
 *   lookup response or from user input.
 * - A list comes back with the `rows` to store. For one post, put the result into
 *   `rows`: replace the row with the same `key` or append one, without `review`.
 * - Once a result says `review: true`, keep the mark until the user has looked,
 *   even if a later result in the same list says `false`.
 * - Keep where a post was found, and a photo match's `signal`, in tab memory,
 *   linked to the candidate number. Neither is stored in a row.
 * - `rows` is derived data: discard it on withdrawal or at the end of the case,
 *   and recover it if it is damaged (every call holds until then).
 * - To follow up on a candidate, hand D06 `rows` as `candidates` and its number
 *   as `candidateRef`.
 */
export function dedupCandidate(input: Readonly<DedupInput>): DedupResult;
export function dedupCandidate(input: Readonly<DedupListInput>): DedupListResult;
export function dedupCandidate(input: unknown): DedupResult | DedupListResult {
  if (!isRecord(input)) return HOLD;
  const { caseId, post, posts, rows, issued } = input;
  if (!isText(caseId) || input.active !== true || !isSoundList(rows)) return HOLD;
  // Both `post` and `posts` is ambiguous, and neither leaves nothing to judge.
  if (posts === undefined) return judgePost(caseId, post, rows, issued);
  if (post !== undefined) return HOLD;
  return judgeList(caseId, input, rows);
}
