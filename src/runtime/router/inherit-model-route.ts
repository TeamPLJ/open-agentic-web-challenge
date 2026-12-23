/**
 * A sub-agent asks the model the way its caller does. It takes the caller's result of the
 * router and decides nothing again, so it cannot name another provider or model.
 */

import type { RouterResult } from "./decide-model-route.ts";

export function inheritModelRoute<Result extends RouterResult>(caller: Result): Result {
  return structuredClone(caller);
}
