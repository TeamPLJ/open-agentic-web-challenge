import { isPlainRecord } from "../questions/share-answers.ts";

/** What to do next, by the code of the platform for the request. */
const NEXT_BY_CODE = new Map<unknown, string>([
  ["PENDING", "WAIT"],
  ["NEED_INFO", "PREPARE_SUPPLEMENT"],
  ["RESOLVED", "VERIFY"],
  ["DECLINED", "REVIEW_REASON"],
  ["NO_ACTION", "SUPPORT"],
]);

export type FollowupResult = { next: string; write: false; target?: string; missing?: string[] } | { state: "INVALID" };

const INVALID = { state: "INVALID" } as const;

/** A reply of the platform, which names the request and the post it is about. */
function decideReply(input: Record<string, unknown>): FollowupResult {
  const { site, replySite, target, replyTarget, requestId, replyRequest, code } = input;
  if (replySite !== site || replyTarget !== target || replyRequest !== requestId) return INVALID;
  const next = NEXT_BY_CODE.get(code);
  return next === undefined ? INVALID : { next, write: false };
}

/** A request for more information: the post has to be known before it is prepared. */
function decideSupplement(entry: Record<string, unknown>, target: unknown): FollowupResult {
  const location = locationOf(entry);
  const { missing } = entry;
  if (location === undefined || !Array.isArray(missing)) return INVALID;
  if (target === undefined || target === null) return { next: "CONFIRM_TARGET", write: false, target: location };
  if (target !== location) return INVALID;
  return { next: "PREPARE_SUPPLEMENT", write: false, target: location, missing: [...missing] };
}

/** `service/postId` of an entry, if it has both. */
function locationOf({ service, postId }: Record<string, unknown>): string | undefined {
  return typeof service === "string" && typeof postId === "string" ? `${service}/${postId}` : undefined;
}

/** Each reply field of a looked-up result may be left out, but not differ. */
function matchesReply(input: Record<string, unknown>, entry: Record<string, unknown>): boolean {
  const { site, requestId, target, replySite, replyRequest, code, replyTarget } = input;
  // An entry without a location is one asked by number; then the tab's target stands in.
  const post = locationOf(entry) ?? target ?? undefined;
  return (
    (replySite === undefined || replySite === site) &&
    (replyRequest === undefined || replyRequest === requestId) &&
    (code === undefined || code === entry.code) &&
    (replyTarget === undefined || post === undefined || replyTarget === post)
  );
}

/** One looked-up result, whose `entry` the caller picked by the request number. */
function decideLookup(input: Record<string, unknown>): FollowupResult {
  const { site, requestId, target, entry } = input;
  if (!isPlainRecord(entry) || entry.site !== site || entry.requestId !== requestId) return INVALID;
  if (!matchesReply(input, entry)) return INVALID;
  if (entry.code === "NEED_INFO") return decideSupplement(entry, target);
  const next = NEXT_BY_CODE.get(entry.code);
  return next === undefined ? INVALID : { next, write: false };
}

/**
 * Decides what to do next about one report from a reply of the platform or a
 * looked-up result. Pure: it neither calls a tool nor stores or sends anything,
 * so a new report or a supplement is never sent from here (`write: false`).
 * A mismatch of site, request or post is INVALID.
 *
 * The caller's part:
 * - Pick the `entry` with the original `requestId` from the `entries` of D13.
 *   Keeping `revision` and `receiptId` is D13's.
 * - After PREPARE_SUPPLEMENT, check the grant and the original post, and see in
 *   D11 and P07 what can be filled in. Ask for a new approval only if the change
 *   can be sent; else show that it is prepared and how to do it on the site.
 */
export function decideFollowup(input: unknown): FollowupResult {
  if (!isPlainRecord(input)) return INVALID;
  return "entry" in input ? decideLookup(input) : decideReply(input);
}
