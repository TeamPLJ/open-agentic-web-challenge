import { ALLOWED } from "../address/check-address.ts";
import { isPostId, isSiteService } from "../candidates/dedup-candidate.ts";
import { isPlainRecord } from "../eligibility/check-eligibility.ts";
import { isFilled } from "../questions/share-answers.ts";

type NextStep =
  | "WAIT"
  | "PREPARE_SUPPLEMENT"
  | "CONFIRM_TARGET"
  | "VERIFY"
  | "REVIEW_REASON"
  | "SUPPORT"
  | "VERIFY_ACCOUNT"
  | "RETRY_CHECK"
  | "REJECTED";

/** What to do next, by the code of the platform for the request. */
const NEXT_BY_CODE = new Map<unknown, NextStep>([
  ["PENDING", "WAIT"],
  ["NEED_INFO", "PREPARE_SUPPLEMENT"],
  ["RESOLVED", "VERIFY"],
  ["DECLINED", "REVIEW_REASON"],
  ["NO_ACTION", "SUPPORT"],
]);

/** The names a platform may ask for. Which of them a form has is checked in P09. */
const MISSING_NAMES = new Set<unknown>([
  "capacity",
  "description",
  "timeRange",
  "position",
  "medium",
  "change",
  "displayName",
  "profile",
  "userName",
  "relationship",
  "subject",
  "kind",
  "consent",
  "ageAtCreation",
]);

/** The states of D13 that are already the next step. */
const PASSED_STATES = new Set<unknown>(["VERIFY_ACCOUNT", "RETRY_CHECK", "REJECTED"]);

export type FollowupResult = { next: NextStep; write: false; target?: string; missing?: string[] } | { state: "INVALID" };

const INVALID = { state: "INVALID" } as const;

function isSite(value: unknown): value is string {
  return ALLOWED.some(({ site }) => site === value);
}

/** `service/postId` of a post on `site`. */
function isPostOf(site: unknown, value: unknown): value is string {
  if (typeof value !== "string") return false;
  const [service, postId, ...rest] = value.split("/");
  return rest.length === 0 && isSiteService(site, service) && isPostId(postId);
}

/** A copy of a filled list of known names, each once. */
function readMissing(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  // Array.from turns holes into undefined, which `every` would otherwise skip.
  const names = Array.from<unknown>(value);
  if (names.length === 0 || new Set(names).size < names.length) return undefined;
  return names.every((name) => MISSING_NAMES.has(name)) ? (names as string[]) : undefined;
}

/*
 * The readers below take each value from the input once and return a plain copy.
 * Only the copy is checked and worked on.
 */

function readReply(input: Record<string, unknown>) {
  const { site, replySite, target, replyTarget, requestId, replyRequest, code } = input;
  return { site, replySite, target, replyTarget, requestId, replyRequest, code };
}

function readLookup(input: Record<string, unknown>) {
  const { site, requestId, target, replySite, replyRequest, code, replyTarget, entry } = input;
  return { site, requestId, target, replySite, replyRequest, code, replyTarget, entry: readEntry(entry) };
}

function readEntry(value: unknown) {
  if (!isPlainRecord(value)) return undefined;
  const { site, requestId, code, service, postId, missing } = value;
  return { site, requestId, code, service, postId, missing };
}

type Lookup = ReturnType<typeof readLookup>;
type Entry = NonNullable<Lookup["entry"]>;

/** A next step that carries nothing else; without one the input is not understood. */
function proceed(next: NextStep | undefined): FollowupResult {
  return next === undefined ? INVALID : { next, write: false };
}

function decideState(state: unknown): FollowupResult {
  return PASSED_STATES.has(state) ? { next: state as NextStep, write: false } : INVALID;
}

/** A reply of the platform, which names the request and the post it is about. */
function decideReply(reply: ReturnType<typeof readReply>): FollowupResult {
  const { site, replySite, target, replyTarget, requestId, replyRequest, code } = reply;
  // The reply fields equal these, so they are filled too.
  if (!isSite(site) || !isPostOf(site, target) || !isFilled(requestId)) return INVALID;
  if (replySite !== site || replyTarget !== target || replyRequest !== requestId) return INVALID;
  return proceed(NEXT_BY_CODE.get(code));
}

/** A request for more information: the post has to be known before it is prepared. */
function decideSupplement(entry: Entry, site: string, target: unknown): FollowupResult {
  const location = locationOf(entry);
  const missing = readMissing(entry.missing);
  if (!isPostOf(site, location) || !missing) return INVALID;
  if (target === undefined || target === null) return { next: "CONFIRM_TARGET", write: false, target: location };
  if (target !== location) return INVALID;
  return { next: "PREPARE_SUPPLEMENT", write: false, target: location, missing };
}

/** `service/postId` of an entry, if it has both. */
function locationOf({ service, postId }: Entry): string | undefined {
  return typeof service === "string" && typeof postId === "string" ? `${service}/${postId}` : undefined;
}

/** Each reply field of a looked-up result may be left out, but not differ. */
function matchesReply(lookup: Lookup, entry: Entry): boolean {
  const { site, requestId, target, replySite, replyRequest, code, replyTarget } = lookup;
  // An entry without a location is one asked by number; then the tab's target stands in.
  const post = locationOf(entry) ?? target ?? undefined;
  return (
    (replySite === undefined || replySite === site) &&
    (replyRequest === undefined || replyRequest === requestId) &&
    (code === undefined || code === entry.code) &&
    (replyTarget === undefined || post === undefined || replyTarget === post)
  );
}

/** The tab's target may be `null` after a restore, and the reply fields may be left out. */
function hasReadableOptions({ target, replyTarget }: Lookup): boolean {
  // The other reply fields have to equal a value that is checked on its own.
  return (target === undefined || target === null || isFilled(target)) && (replyTarget === undefined || isFilled(replyTarget));
}

/** One looked-up result, whose `entry` the caller picked by the request number. */
function decideLookup(lookup: Lookup): FollowupResult {
  const { site, requestId, target, entry } = lookup;
  if (!isSite(site) || !isFilled(requestId) || !hasReadableOptions(lookup)) return INVALID;
  if (!entry || entry.site !== site || entry.requestId !== requestId) return INVALID;
  if (!matchesReply(lookup, entry)) return INVALID;
  if (entry.code === "NEED_INFO") return decideSupplement(entry, site, target);
  // Only an entry of D13 has these two codes, never a reply of the platform. A rejected one
  // was not stored. An unknown one may have arrived, so wait rather than report the same again.
  if (entry.code === "REJECTED") return proceed("REJECTED");
  return proceed(entry.code === "UNKNOWN_OUTCOME" ? "WAIT" : NEXT_BY_CODE.get(entry.code));
}

/**
 * Decides what to do next about one report from a state of D13, a looked-up
 * result or a reply of the platform. Pure: it neither calls a tool nor stores or sends anything,
 * so a new report or a supplement is never sent from here (`write: false`).
 * A mismatch of site, request or post is INVALID, and so is input it cannot read.
 * Fields it does not know are ignored.
 *
 * The caller's part:
 * - Pick the `entry` with the original `requestId` from the `entries` of D13.
 *   If D13 has a `state` instead, pass that on as it is.
 *   Keeping `revision` and `receiptId` is D13's.
 * - After PREPARE_SUPPLEMENT, check the grant and the original post, and see in
 *   D11 and P07 what can be filled in. Ask for a new approval only if the change
 *   can be sent; else show that it is prepared and how to do it on the site.
 */
export function decideFollowup(input: unknown): FollowupResult {
  try {
    if (!isPlainRecord(input)) return INVALID;
    if ("state" in input) return decideState(input.state);
    return "entry" in input ? decideLookup(readLookup(input)) : decideReply(readReply(input));
  } catch {
    // A getter that throws, or a revoked proxy.
    return INVALID;
  }
}
