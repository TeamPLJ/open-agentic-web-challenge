/**
 * Next-action judgment for the R05 engine.
 *
 * Pure function: no external calls, no storage, no console output.
 * Ticket R05-01 covers the start conditions and the budget rejection.
 * Ticket R05-02 covers the tool-result and model-response checks.
 * Cycle and estimate output come in R05-03.
 */

export type StopState = "STOP" | "INVALID" | "REPLAN" | "OVER_BUDGET";

export type ToolCode = "MATCH" | "EMPTY" | "ERROR";

/** Clues this engine supports. The full list is still open (see the spec's open questions). */
const SUPPORTED_CLUES: readonly string[] = ["ACCOUNT", "URL"];

export interface NextActionInput {
  budgetAllowed: boolean;
  budgetState?: StopState;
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

export type NextActionResult =
  | { state: StopState; calls: 0; code?: "EMPTY" }
  | { reply: string }
  | { delegate: string; clue?: string; candidateRef?: string };

export function nextAction(input: NextActionInput): NextActionResult {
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

  // 6. Pass. A reply is the final answer; otherwise a validated delegate is the next step.
  // Cycle check (step 5) comes in R05-03.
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
