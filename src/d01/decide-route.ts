import type { ObtainCaseId, StartResult } from "./contract.ts";

/** Ticket 01. `input` is untrusted: it carries `resume` and `start`. */
export function decideRoute(input: unknown, obtainCaseId: ObtainCaseId): StartResult {
  throw new Error("not implemented: ticket 01");
}
