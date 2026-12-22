import { exact, record, text, validAlias, validId } from "../common.ts";

type Account = { alias: string };
type Post = { service: "PROFILE" | "PHOTO"; postId: string };
export type SocialSelection =
  | { action: "lookup_profile"; args: Account }
  | { action: "get_post_public"; args: Post };

type Tool = SocialSelection["action"];
type Failure =
  | { code: "DENIED" | "INVALID_INPUT" | "OVER_BUDGET" | "INVALID_PROPOSAL" | "MODEL_FAILED" }
  | { code: "UNSUPPORTED"; reason: "DEFINITION" | "NO_TOOL" | "NO_PROPOSAL" };

export interface SocialRequest {
  instructions: string;
  target: Account | Post;
  tools: Tool[];
}

export interface SocialRuntime {
  /** R02/R03 have already verified the peer, schema and endpoint before this step. */
  agent: unknown;
  mcpUrl: string;
  /** Names discovered for this endpoint and permitted by the current grant. */
  available: readonly string[];
  /** Bound to this case, origin, session, scope and target, not a model response. */
  current: () => boolean;
  /** R05 supplies the model call. A null response declines the lookup. */
  propose: (request: SocialRequest) => Promise<unknown>;
}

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

function readAgent({ agent, mcpUrl, available }: SocialRuntime) {
  if (!record(agent) || agent.name !== "SocialAgent" || !text(agent.instructions, 3000)) return;
  if (!Array.isArray(agent.tools) || agent.tools.length !== 1 || !Array.isArray(available)) return;
  const descriptor = agent.tools[0];
  if (!record(descriptor) || !text(mcpUrl, 2048) || descriptor.url !== mcpUrl) return;
  const names = descriptor.tools;
  if (!Array.isArray(names) || new Set(names).size !== names.length) return;
  const tools: Tool[] = [];
  for (const name of names) {
    if (name !== "lookup_profile" && name !== "get_post_public") return;
    if (available.includes(name)) tools.push(name);
  }
  return { instructions: agent.instructions, tools };
}

/** Check against the original target, even if the caller ran other requests in parallel. */
function validate(proposal: unknown, target: Account | Post, tools: Tool[]): SocialSelection | Failure {
  if (proposal === null) return { code: "UNSUPPORTED", reason: "NO_PROPOSAL" };
  if (exact(proposal, ["action", "args"])) {
    const { action, args } = proposal;
    if (action === "lookup_profile" && tools.includes(action) && "alias" in target &&
        exact(args, ["alias"]) && args.alias === target.alias) {
      return { action, args: { ...target } };
    }
    if (action === "get_post_public" && tools.includes(action) && "service" in target &&
        exact(args, ["service", "postId"]) && args.service === target.service && args.postId === target.postId) {
      return { action, args: { ...target } };
    }
  }
  return { code: "INVALID_PROPOSAL" };
}

/**
 * D06 → P02 → R07. Only the public target crosses the request boundary.
 * No MCP call, write, grant issuance or budget consumption here. R08 must recheck
 * the live grant and budget immediately before using a validated selection.
 */
export async function selectSocialTool(plan: unknown, runtime: SocialRuntime): Promise<SocialSelection | Failure> {
  if (!record(plan)) return { code: "INVALID_INPUT" };
  const target = readTarget(plan);
  if (!target || !Number.isSafeInteger(plan.remaining)) return { code: "INVALID_INPUT" };
  if (Number(plan.remaining) <= 0) return { code: "OVER_BUDGET" };
  if (runtime.current() !== true) return { code: "DENIED" };
  const agent = readAgent(runtime);
  if (!agent) return { code: "UNSUPPORTED", reason: "DEFINITION" };
  const { instructions, tools } = agent;
  if (!tools.length) return { code: "UNSUPPORTED", reason: "NO_TOOL" };

  let proposal: unknown;
  try {
    proposal = await runtime.propose({ instructions, target: { ...target }, tools: [...tools] });
  } catch {
    return runtime.current() === true ? { code: "MODEL_FAILED" } : { code: "DENIED" };
  }
  if (runtime.current() !== true) return { code: "DENIED" };
  return validate(proposal, target, tools);
}
