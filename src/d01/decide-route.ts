import type { ObtainCaseId, StartResult } from "./contract.ts";

/** Ticket 01. `input` is untrusted: it carries `resume` and `start`. */
export function decideRoute(input: unknown, obtainCaseId: ObtainCaseId): StartResult {
  if (typeof input !== "object" || input === null) {
    throw new TypeError("Invalid input: expected an object.");
  }
  const { resume = false, start = false } = input as Record<string, unknown>;
  if (typeof resume !== "boolean" || typeof start !== "boolean") {
    throw new TypeError("Invalid input: resume and start must be true or false.");
  }

  if (resume) return { route: "RESTORE" };
  if (!start) return { route: "WAIT" };

  const caseId = obtainCaseId();
  if (caseId === undefined) return { route: "WAIT" };
  return { route: "INTAKE", caseId };
}
