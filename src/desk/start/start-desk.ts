import { newCaseId, obtainCaseId } from "./case-id.ts";
import type { CaseIdStorage, StartResult } from "./contract.ts";
import { decideRoute } from "./decide-route.ts";

/**
 * The D01 test boundary. Production calls it without `issue`, so a caller's
 * `issued` input can never become a case id; tests pass a fixed issuer.
 */
export function startDesk(
  input: unknown,
  storage: CaseIdStorage,
  issue: () => string = newCaseId,
): StartResult {
  return decideRoute(input, () => obtainCaseId(storage, issue));
}
