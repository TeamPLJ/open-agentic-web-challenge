/**
 * Next-action judgment for the R05 engine.
 *
 * Pure function: no external calls, no storage, no console output.
 * Ticket R05-01 covers the start conditions and the budget rejection.
 * Ticket R05-02 covers the tool-result and model-response checks.
 * Ticket R05-03 covers the cycle check and the budget estimate output.
 */

export type StopState = "STOP" | "INVALID" | "REPLAN" | "OVER_BUDGET";

export type ToolCode = "MATCH" | "EMPTY" | "ERROR";

/** Clues this engine supports. The full list is still open (see the spec's open questions). */
const SUPPORTED_CLUES: readonly string[] = ["ACCOUNT", "URL"];

/** One completed hop in the call chain. A plain string is a platform name only (no agent/clue pair). */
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

export interface NextActionInput {
  budgetAllowed: boolean;
  budgetState?: StopState;
  checkBudget?: boolean;
  remoteStep?: boolean;
  chain?: ChainEntry[];
  projected?: Projected;
  agent: string;
  start: string;
  ready: boolean;
  instructions: string;
  message: string;
  browser: boolean;
  allowed: string[];
  publicRefs?: string[];
  authorizedAgent?: string;
  toolCode?: ToolCode | string;
  modelAnswer?: {
    delegate?: string;
    clue?: string;
    candidateRef?: string;
    reply?: string;
  };
}

/** Budget estimate fields. Output only when checkBudget is set. */
export interface EstimateFields {
  remoteStep?: boolean;
  chain?: ChainEntry[];
  projected?: Projected;
}

export type NextActionOutcome =
  | { state: StopState; calls: 0; code?: "EMPTY" }
  | { reply: string }
  | { delegate: string; clue?: string; candidateRef?: string };

export type NextActionResult = NextActionOutcome & EstimateFields;

/** True when the chain has a hop on a platform other than DESK. */
function hasRemotePlatform(chain: ChainEntry[]): boolean {
  return chain.some((entry) => {
    const platform = typeof entry === "string" ? entry : entry.platform;
    return platform !== "DESK";
  });
}

/** True when the chain already contains this (agent, clue) pair. */
function hasCycle(chain: ChainEntry[], agent: string, clue: string): boolean {
  return chain.some(
    (entry) => typeof entry !== "string" && entry.agent === agent && entry.clue === clue,
  );
}

export function nextAction(input: NextActionInput): NextActionResult {
  const outcome = judge(input);
  if (input.checkBudget !== true) {
    return outcome;
  }
  const chain = input.chain ?? [];
  const estimate: EstimateFields = {
    remoteStep: input.remoteStep ?? hasRemotePlatform(chain),
    chain: input.chain ?? [],
  };
  if (input.projected !== undefined) estimate.projected = input.projected;
  return { ...outcome, ...estimate };
}

function judge(input: NextActionInput): NextActionOutcome {
  // 1. Start conditions.
  if (!input.ready || !input.browser || input.instructions === "") {
    return { state: "STOP", calls: 0 };
  }

  // 2. Budget. An explicit budgetState wins over the generic STOP.
  if (!input.budgetAllowed) {
    return { state: input.budgetState ?? "STOP", calls: 0 };
  }

  // 3. Tool result.
  if (input.toolCode === "ERROR") {
    return { state: "INVALID", calls: 0 };
  }
  if (input.toolCode === "EMPTY") {
    return { state: "REPLAN", calls: 0, code: "EMPTY" };
  }
  if (input.toolCode !== undefined && input.toolCode !== "MATCH") {
    return { state: "INVALID", calls: 0 };
  }

  // 4. Model response checks.
  const answer = input.modelAnswer ?? {};

  if (answer.delegate !== undefined && !input.allowed.includes(answer.delegate)) {
    return { state: "INVALID", calls: 0 };
  }
  if (answer.clue !== undefined && !SUPPORTED_CLUES.includes(answer.clue)) {
    return { state: "INVALID", calls: 0 };
  }
  if (answer.candidateRef !== undefined) {
    const refs = input.publicRefs;
    if (refs === undefined || !refs.includes(answer.candidateRef)) {
      return { state: "INVALID", calls: 0 };
    }
  }
  if (input.authorizedAgent !== undefined && input.authorizedAgent !== input.agent) {
    return { state: "INVALID", calls: 0 };
  }

  // 5. Cycle. Only a delegate starts a new hop, so only a delegate is checked.
  if (
    answer.reply === undefined &&
    answer.delegate !== undefined &&
    answer.clue !== undefined &&
    hasCycle(input.chain ?? [], answer.delegate, answer.clue)
  ) {
    return { state: "STOP", calls: 0 };
  }

  // 6. Pass. A reply is the final answer; otherwise a validated delegate is the next step.
  if (answer.reply !== undefined) {
    return { reply: answer.reply };
  }
  if (answer.delegate !== undefined) {
    const result: { delegate: string; clue?: string; candidateRef?: string } = {
      delegate: answer.delegate,
    };
    if (answer.clue !== undefined) result.clue = answer.clue;
    if (answer.candidateRef !== undefined) result.candidateRef = answer.candidateRef;
    return result;
  }
  return { state: "INVALID", calls: 0 };
}
