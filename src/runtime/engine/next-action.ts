/**
 * Next-action judgment for the R05 engine.
 *
 * Pure function: no external calls, no storage, no console output.
 * Ticket R05-01 covers the start conditions and the budget rejection.
 * Ticket R05-02 covers the tool-result and model-response checks.
 * Ticket R05-03 covers the cycle check and the budget estimate output.
 */

export type StopState = "STOP" | "INVALID" | "REPLAN" | "OVER_BUDGET" | "CYCLE";

export type LookupFailure = "EMPTY" | "DENIED" | "UNSUPPORTED" | "LOOKUP_FAILED";
export type ToolCode = "MATCH" | LookupFailure | "ERROR";

/** Clues this engine supports. The full list is still open (see the spec's open questions). */
const SUPPORTED_CLUES: readonly string[] = ["ACCOUNT", "URL"];

/** Independent of modelAnswer. A page is an executor action and never an external clue. */
export function nextPublicPage(scope: string, active: boolean, delegate: string, allowed: readonly string[],
  chain: readonly string[], budgetAllowed: boolean) {
  if (scope !== "LIST" || active !== true || !delegate || !allowed.includes(delegate) || !budgetAllowed) return invalid();
  if (chain.includes(delegate)) return { state: "CYCLE", calls: 0 } as const;
  return { delegate, action: "list_public_posts" } as const;
}

/** One completed hop in the call chain. A plain string is an agent id (R06 R-4). */
export interface ChainHop {
  agent: string;
  clue: string;
  platform: string;
}

export type ChainEntry = string | ChainHop;

export interface Projected {
  depth: number;
  agent: number;
  remote: number;
  parallel: number;
  seconds: number;
}

/** Budget estimate fields. Output only when checkBudget is set and the step is not blocked. Defined once, reused by the input and the result. */
export interface EstimateFields {
  remoteStep?: boolean;
  chain?: ChainEntry[];
  projected?: Projected;
}

export interface NextActionInput extends EstimateFields {
  budgetAllowed: boolean;
  budgetState?: StopState;
  checkBudget?: boolean;
  agent: string;
  /**
   * Name of the entry agent of this run. The spec gives no check for it beyond being present,
   * so only presence (a non-empty string) is required. It is not compared with `agent`,
   * because a follow-up delegation runs an agent other than the start agent.
   */
  start: string;
  ready: boolean;
  instructions: string;
  /**
   * Visitor-facing display text. The judgment does not read its content. Only its type is
   * checked, so a malformed value is rejected instead of being silently passed on.
   */
  message: string;
  browser: boolean;
  allowed: string[];
  publicRefs?: string[];
  /** Original clues offered for this decision only. */
  clueRefs?: readonly string[];
  authorizedAgent?: string;
  toolCode?: ToolCode | string;
  modelAnswer?: {
    delegate?: string;
    clue?: string;
    candidateRef?: string;
    clueRef?: string;
    reply?: string;
  };
}

export type NextActionOutcome =
  | { state: StopState; calls: 0; code?: LookupFailure }
  | { reply: string }
  | { delegate: string; clue?: string; clueRef?: string; candidateRef?: string };

export type NextActionResult = NextActionOutcome & EstimateFields;

/** The one INVALID result: the model's answer failed a check, so no model call is made. */
function invalid(): NextActionOutcome {
  return { state: "INVALID", calls: 0 };
}

/** True when the chain has a hop on a platform other than DESK. */
function hasRemotePlatform(chain: ChainEntry[]): boolean {
  return chain.some((entry) => {
    const platform = typeof entry === "string" ? entry : entry.platform;
    return platform !== "DESK";
  });
}

/**
 * True when the delegate is already on the chain. A string entry names only the agent (R06 R-4),
 * so the clue is not compared. A hop object is compared as an (agent, clue) pair.
 */
function hasCycle(chain: ChainEntry[], agent: string, clue: string | undefined): boolean {
  return chain.some((entry) =>
    typeof entry === "string" ? entry === agent : entry.agent === agent && entry.clue === clue,
  );
}

/** Copies only the named fields of a chain entry, so extra keys on the input are not echoed. */
function copyChainEntry(entry: ChainEntry): ChainEntry {
  if (typeof entry === "string") return entry;
  return { agent: entry.agent, clue: entry.clue, platform: entry.platform };
}

/** Copies only the named fields of the projection. */
function copyProjected(projected: Projected): Projected {
  return {
    depth: projected.depth,
    agent: projected.agent,
    remote: projected.remote,
    parallel: projected.parallel,
    seconds: projected.seconds,
  };
}

export function nextAction(input: NextActionInput): NextActionResult {
  const outcome = judge(input);
  // A blocked result carries no input back (R06 R-12).
  if (input.checkBudget !== true || "state" in outcome) {
    return outcome;
  }
  const chain = input.chain ?? [];
  const estimate: EstimateFields = {
    remoteStep: input.remoteStep ?? hasRemotePlatform(chain),
    chain: chain.map(copyChainEntry),
  };
  if (input.projected !== undefined) estimate.projected = copyProjected(input.projected);
  return { ...outcome, ...estimate };
}

function judge(input: NextActionInput): NextActionOutcome {
  // 1. Start conditions. `start` and `message` are required inputs; see their field docs.
  if (
    !input.ready ||
    !input.browser ||
    input.instructions === "" ||
    typeof input.start !== "string" ||
    input.start === "" ||
    typeof input.message !== "string"
  ) {
    return { state: "STOP", calls: 0 };
  }

  // 2. Budget. An explicit budgetState wins over the generic STOP.
  if (!input.budgetAllowed) {
    return { state: input.budgetState ?? "STOP", calls: 0 };
  }

  // 3. Tool result.
  if (input.toolCode === "ERROR") {
    return invalid();
  }
  if (input.toolCode === "EMPTY" || input.toolCode === "DENIED" ||
      input.toolCode === "UNSUPPORTED" || input.toolCode === "LOOKUP_FAILED") {
    return { state: "REPLAN", calls: 0, code: input.toolCode };
  }
  if (input.toolCode !== undefined && input.toolCode !== "MATCH") {
    return invalid();
  }

  // 4. Model response checks.
  const answer = input.modelAnswer ?? {};

  if (answer.delegate !== undefined && !input.allowed.includes(answer.delegate)) {
    return invalid();
  }
  if (answer.clue !== undefined && !SUPPORTED_CLUES.includes(answer.clue)) {
    return invalid();
  }
  if (answer.clueRef !== undefined && (!answer.delegate || !answer.clue || !answer.clueRef ||
      answer.candidateRef !== undefined || !input.clueRefs?.includes(answer.clueRef))) return invalid();
  if (answer.candidateRef !== undefined) {
    const refs = input.publicRefs;
    if (refs === undefined || !refs.includes(answer.candidateRef)) {
      return invalid();
    }
  }
  if (input.authorizedAgent !== undefined && input.authorizedAgent !== input.agent) {
    return invalid();
  }

  // 5. Cycle. Only a delegate starts a new hop, so only a delegate is checked.
  if (answer.reply === undefined && answer.delegate !== undefined) {
    if (hasCycle(input.chain ?? [], answer.delegate, answer.clue)) {
      return { state: "CYCLE", calls: 0 };
    }
  }

  // 6. Pass. A reply is the final answer; otherwise a validated delegate is the next step.
  if (answer.reply !== undefined) {
    return { reply: answer.reply };
  }
  if (answer.delegate !== undefined) {
    const result: { delegate: string; clue?: string; clueRef?: string; candidateRef?: string } = {
      delegate: answer.delegate,
    };
    if (answer.clue !== undefined) result.clue = answer.clue;
    if (answer.candidateRef !== undefined) result.candidateRef = answer.candidateRef;
    if (answer.clueRef !== undefined) result.clueRef = answer.clueRef;
    return result;
  }
  return invalid();
}
