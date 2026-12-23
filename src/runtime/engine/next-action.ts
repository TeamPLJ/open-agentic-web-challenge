/**
 * Next-action judgment for the R05 engine.
 *
 * Pure function: no external calls, no storage, no console output.
 * Ticket R05-01 covers the start conditions and the budget rejection.
 * Tool-result, model-response, cycle, and estimate checks come in R05-02/03.
 */

export type StopState = "STOP" | "INVALID" | "REPLAN" | "OVER_BUDGET";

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
  modelAnswer?: {
    delegate?: string;
    clue?: string;
    candidateRef?: string;
    reply?: string;
  };
}

export type NextActionResult =
  | { state: StopState; calls: 0 }
  | { delegate: string; clue: string };

export function nextAction(input: NextActionInput): NextActionResult {
  // 1. Start conditions.
  if (!input.ready || !input.browser || input.instructions === "") {
    return { state: "STOP", calls: 0 };
  }

  // 2. Budget. An explicit budgetState wins over the generic STOP.
  if (!input.budgetAllowed) {
    return { state: input.budgetState ?? "STOP", calls: 0 };
  }

  // Pass-through. R05-02/03 add the model-response checks before this point.
  const answer = input.modelAnswer ?? {};
  return { delegate: answer.delegate ?? "", clue: answer.clue ?? "" };
}
