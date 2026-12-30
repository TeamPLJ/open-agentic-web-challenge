import { isPostId, isSiteService, isVersion } from "../candidates/dedup-candidate.ts";
import { isPlainRecord } from "../eligibility/check-eligibility.ts";
import type { PublicPlan, PublicPost } from "./investigation.ts";

const fields = new Set(["service", "postId", "version", "alias", "displayName", "bio", "duration", "caption", "tag"]);

function optionalText(value: unknown, max: number) {
  return value === undefined || (typeof value === "string" && value.trim().length > 0 && value.length <= max);
}

/** P04 returns a single row for a URL. P05 wraps even that row in posts. Both account
 * tools return the entire list. Validate the envelope before accepting any part of it. */
export function publicResponse(plan: PublicPlan, response: unknown): PublicPost[] | string {
  if (!isPlainRecord(response)) return "UNKNOWN";
  if (response.code !== "MATCH") {
    return Object.keys(response).length === 1 && typeof response.code === "string" ? response.code : "UNKNOWN";
  }
  const { site, code, ...body } = response;
  if (site !== plan.site || typeof site !== "string") return "UNKNOWN";
  const list = plan.purpose === "ACCOUNT" || site === "VIDEO";
  if (list && (Object.keys(body).length !== 1 || !Array.isArray(body.posts))) return "UNKNOWN";
  const posts = list ? body.posts : [body];
  if (!Array.isArray(posts) || !posts.length || (plan.purpose === "PUBLIC" && posts.length !== 1)) return "UNKNOWN";
  const accepted: PublicPost[] = [];
  const seen = new Set<string>();
  for (const post of posts) {
    if (!isPlainRecord(post) || Object.keys(post).some(key => !fields.has(key))) return "UNKNOWN";
    const { service, postId, version, alias, bio, displayName, duration, caption, tag } = post;
    const context = "caption" in post || "tag" in post;
    if (context && (plan.purpose !== "PUBLIC" || service === "PROFILE" ||
        typeof caption !== "string" || typeof tag !== "string" ||
        !optionalText(caption,300) || !optionalText(tag,50))) return "UNKNOWN";
    if (typeof service !== "string" || !isSiteService(site, service) || !isPostId(postId) || !isVersion(version) ||
        (alias !== undefined && (typeof alias !== "string" || !/^[A-Za-z0-9_.]{1,30}$/.test(alias))) ||
        !optionalText(bio, 300) || !optionalText(displayName, 64) ||
        (duration !== undefined && (service !== "VIDEO" || !isVersion(duration)))) return "UNKNOWN";
    if (plan.purpose === "ACCOUNT" ? alias !== plan.alias : service !== plan.service || postId !== plan.postId) {
      return "UNKNOWN";
    }
    const key = service + "/" + postId;
    if (seen.has(key)) return "UNKNOWN";
    seen.add(key);
    accepted.push({ site, service, postId, version, code, public: true, alias,
      ...(typeof caption === "string" && typeof tag === "string" ? {caption,tag} : {}),
      bio: typeof bio === "string" ? bio : undefined,
      ...(typeof displayName === "string" ? { displayName } : {}),
      ...(typeof duration === "number" ? { duration } : {}) });
  }
  return accepted;
}
