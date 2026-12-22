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

/** The services each site has. Any other pair is not a public post. */
const SERVICES = new Map([
  ["SOCIAL", ["PROFILE", "PHOTO"]],
  ["VIDEO", ["VIDEO"]],
]);

/** Element by element: joined strings could collide on a separator inside a part. */
function sameKey(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((part, index) => part === right[index]);
}

/** D04's post number rule: `0`, or up to 18 ASCII digits without a leading zero. */
const POST_ID = /^(?:0|[1-9][0-9]{0,17})$/;

function isPostId(value: unknown): boolean {
  return typeof value === "string" && POST_ID.test(value);
}

function isVersion(value: unknown): boolean {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

/** A number the caller prepared: a non-blank string with no surrounding space. */
function isCandidateNumber(value: unknown): boolean {
  return typeof value === "string" && value !== "" && value === value.trim();
}

/**
 * Gives a looked-up post its candidate number. Pure: it neither calls a tool nor
 * stores a row, so the caller puts the result back into `rows`.
 */
export function dedupCandidate(input: Readonly<DedupInput>): DedupResult {
  const { caseId, post, rows, issued } = input;
  const { site, service, postId, version, code } = post;
  if (input.active !== true || code !== "MATCH") return HOLD;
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
