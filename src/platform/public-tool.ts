import { exact, record, text, type Service } from "./common.ts";
import { pageTool } from "./public-page.ts";

type Account = { alias: string };
type Post<S extends Service> = { service: S; postId: string };
export type Selection<S extends Service> =
  | { action: "lookup_profile"; args: Account }
  | { action: "get_post_public"; args: Post<S> };

type Tool = Selection<Service>["action"];
type Failure =
  | { code: "DENIED" | "INVALID_INPUT" | "OVER_BUDGET" | "INVALID_PROPOSAL" | "MODEL_FAILED" }
  | { code: "UNSUPPORTED"; reason: "DEFINITION" | "NO_TOOL" | "NO_PROPOSAL" };

export interface ProposalRequest<S extends Service> {
  instructions: string;
  target: Account | Post<S>;
  tools: Tool[];
}

export interface ProposalRuntime<S extends Service> {
  /** R02/R03 have already verified the peer, schema and endpoint before this step. */
  agent: unknown;
  mcpUrl: string;
  /** Names discovered for this endpoint and permitted by the current grant. */
  available: readonly string[];
  /** Bound to this case, origin, session, scope and target, not a model response. */
  current: () => boolean;
  /** R05 supplies the model call. A null response declines the lookup. */
  propose: (request: ProposalRequest<S>) => Promise<unknown>;
}

export type Target<S extends Service> = Account | Post<S>;

function readAgent<S extends Service>(expectedName: string, { agent, mcpUrl, available }: ProposalRuntime<S>) {
  if (!record(agent) || agent.name !== expectedName || !text(agent.instructions, 3000)) return;
  if (!Array.isArray(agent.tools) || agent.tools.length !== 1 || !Array.isArray(available)) return;
  const descriptor = agent.tools[0];
  if (!record(descriptor) || !text(mcpUrl, 2048) || descriptor.url !== mcpUrl) return;
  const names = descriptor.tools;
  if (!Array.isArray(names) || new Set(names).size !== names.length) return;
  const tools: Tool[] = [];
  for (const name of names) {
    if (name === pageTool) continue; // Executor only. Never a model option.
    if (name !== "lookup_profile" && name !== "get_post_public") return;
    if (available.includes(name)) tools.push(name);
  }
  return { instructions: agent.instructions, tools };
}

/** Check against the original target, even if the caller ran other requests in parallel. */
function validate<S extends Service>(proposal: unknown, target: Target<S>, tools: Tool[]): Selection<S> | Failure {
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
 * D06 → P02/P03 → R07. Only the public target crosses the request boundary.
 * No MCP call, write, grant issuance or budget consumption here. R08 must recheck
 * the live grant and budget immediately before using a validated selection.
 */
export async function selectPublicTool<S extends Service>(
  agentName: "SocialAgent" | "VideoAgent",
  plan: unknown,
  readTarget: (plan: Record<string, unknown>) => Target<S> | undefined,
  runtime: ProposalRuntime<S>,
): Promise<Selection<S> | Failure> {
  if (!record(plan)) return { code: "INVALID_INPUT" };
  const target = readTarget(plan);
  if (!target || !Number.isSafeInteger(plan.remaining)) return { code: "INVALID_INPUT" };
  if (Number(plan.remaining) <= 0) return { code: "OVER_BUDGET" };
  if (runtime.current() !== true) return { code: "DENIED" };
  const agent = readAgent(agentName, runtime);
  if (!agent) return { code: "UNSUPPORTED", reason: "DEFINITION" };
  const { instructions, tools } = agent;
  const required = "alias" in target ? "lookup_profile" : "get_post_public";
  if (!tools.includes(required)) return { code: "UNSUPPORTED", reason: "NO_TOOL" };

  let proposal: unknown;
  try {
    proposal = await runtime.propose({ instructions, target: { ...target }, tools: [...tools] });
  } catch {
    return runtime.current() === true ? { code: "MODEL_FAILED" } : { code: "DENIED" };
  }
  if (runtime.current() !== true) return { code: "DENIED" };
  return validate(proposal, target, tools);
}
