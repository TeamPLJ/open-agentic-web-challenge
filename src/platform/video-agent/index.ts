import { exact, record, validAlias, validId } from "../common.ts";
import { selectPublicTool, type ProposalRequest, type ProposalRuntime, type Selection } from "../public-tool.ts";

type Account = { alias: string };
type Post = { service: "VIDEO"; postId: string };
export type VideoSelection = Selection<Post["service"]>;
export type VideoRequest = ProposalRequest<Post["service"]>;
export type VideoRuntime = ProposalRuntime<Post["service"]>;

function account(alias: unknown): Account | undefined {
  return validAlias(alias) ? { alias } : undefined;
}

function post(service: unknown, postId: unknown): Post | undefined {
  if (service === "VIDEO" && validId(postId)) return { service, postId };
}

/** Compatibility for the five original #25 examples only. Never use this to approve a proposal. */
export function solve(input: unknown): VideoSelection | { code: "UNSUPPORTED" } {
  if (record(input) && input.site === "VIDEO") {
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
  if (plan.site !== "VIDEO") return;
  if (plan.purpose === "ACCOUNT" && exact(plan, ["site", "purpose", "remaining", "alias"])) {
    return account(plan.alias);
  }
  if (plan.purpose === "PUBLIC" && exact(plan, ["site", "purpose", "remaining", "service", "postId"])) {
    return post(plan.service, plan.postId);
  }
}

export function selectVideoTool(plan: unknown, runtime: VideoRuntime) {
  return selectPublicTool("VideoAgent", plan, readTarget, runtime);
}
