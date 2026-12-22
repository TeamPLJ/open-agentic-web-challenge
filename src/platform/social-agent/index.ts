import { exact, record, validAlias, validId } from "../common.ts";
import { selectPublicTool, type ProposalRequest, type ProposalRuntime, type Selection } from "../public-tool.ts";

type Account = { alias: string };
type Post = { service: "PROFILE" | "PHOTO"; postId: string };
export type SocialSelection = Selection<Post["service"]>;
export type SocialRequest = ProposalRequest<Post["service"]>;
export type SocialRuntime = ProposalRuntime<Post["service"]>;

function account(alias: unknown): Account | undefined {
  return validAlias(alias) ? { alias } : undefined;
}

function post(service: unknown, postId: unknown): Post | undefined {
  if ((service === "PROFILE" || service === "PHOTO") && validId(postId)) return { service, postId };
}

/** Compatibility for the five original #24 examples only. Never use this to approve a proposal. */
export function solve(input: unknown): SocialSelection | { code: "UNSUPPORTED" } {
  if (record(input) && input.site === "SOCIAL") {
    if (input.action === "lookup_profile") {
      const args = account(input.alias);
      if (args) return { action: input.action, args };
    }
    if (input.action === "get_post_public") {
      const args = post(input.service, input.postId);
      if (args) return { action: input.action, args };
    }
  }
  return { code: "UNSUPPORTED" };
}

function readTarget(plan: Record<string, unknown>): Account | Post | undefined {
  if (plan.site !== "SOCIAL") return;
  if (plan.purpose === "ACCOUNT" && exact(plan, ["site", "purpose", "remaining", "alias"])) {
    return account(plan.alias);
  }
  if (plan.purpose === "PUBLIC" && exact(plan, ["site", "purpose", "remaining", "service", "postId"])) {
    return post(plan.service, plan.postId);
  }
}

export function selectSocialTool(plan: unknown, runtime: SocialRuntime) {
  return selectPublicTool("SocialAgent", plan, readTarget, runtime);
}
