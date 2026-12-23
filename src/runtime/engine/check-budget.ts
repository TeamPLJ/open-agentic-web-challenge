export type Usage = {
  depth: number;
  agent: number;
  remote: number;
  parallel: number;
  seconds: number;
};

export type BudgetInput = {
  restored: boolean;
  remoteStep: boolean;
  chain: string[];
  projected: Usage;
  limits: Usage;
};

export type BudgetAllowed = { allowed: true; remaining: number };

// R-2 output contract: blocked results carry only `state`, except OVER_BUDGET, which also names the limit.
export type BudgetBlocked = {
  state: "CYCLE" | "OVER_BUDGET" | "INVALID";
  limit?: keyof Usage;
};

export type BudgetResult = BudgetAllowed | BudgetBlocked;

const LIMIT_KEYS = ["depth", "agent", "remote", "parallel", "seconds"] as const;

// R-3: wrong shapes are INVALID. A missing (undefined) value is not a shape error; it is handled below.
// projected values must be finite numbers; limit values must be integers.
function hasValidShape(input: BudgetInput): boolean {
  const { restored, remoteStep, chain, projected, limits } = input;
  if (typeof restored !== "boolean" || typeof remoteStep !== "boolean") return false;
  if (!Array.isArray(chain) || !chain.every((id) => typeof id === "string")) return false;
  if (typeof projected !== "object" || projected === null || Array.isArray(projected)) return false;
  if (typeof limits !== "object" || limits === null || Array.isArray(limits)) return false;
  const projectedOk = LIMIT_KEYS.every(
    (key) => projected[key] === undefined || (typeof projected[key] === "number" && Number.isFinite(projected[key])),
  );
  const limitsOk = LIMIT_KEYS.every((key) => limits[key] === undefined || Number.isInteger(limits[key]));
  return projectedOk && limitsOk;
}

// The last chain entry is the new delegation; it is a cycle when that agent is still on the path before it.
function isCycle(chain: string[]): boolean {
  if (chain.length === 0) {
    return false;
  }
  return chain.slice(0, -1).includes(chain[chain.length - 1]);
}

// Decides whether the next attempt may run and reports the remote calls left before it.
// Check order (R-11): INVALID, CYCLE, OVER_BUDGET (missing limit, then R-9 order), remote-only blocks, allow.
export function checkBudget(input: BudgetInput): BudgetResult {
  // INVALID is checked first (R-11).
  if (!hasValidShape(input)) {
    return { state: "INVALID" };
  }

  const { restored, remoteStep, chain, projected, limits } = input;

  // CYCLE is checked before OVER_BUDGET (R-11).
  if (isCycle(chain)) {
    return { state: "CYCLE" };
  }

  // A missing limit value cannot be checked, so the attempt is blocked with no limit field (fixed tests 8, 9).
  if (LIMIT_KEYS.some((key) => projected[key] === undefined || limits[key] === undefined)) {
    return { state: "OVER_BUDGET" };
  }

  // OVER_BUDGET (R-9): the first exceeded limit in LIMIT_KEYS order is reported; a value equal to its cap passes.
  const exceeded = LIMIT_KEYS.find((key) => projected[key] > limits[key]);
  if (exceeded !== undefined) {
    return { state: "OVER_BUDGET", limit: exceeded };
  }

  // Remote-only blocks. A restored tab's general remote limit is 0 (fixed test 14).
  if (remoteStep && restored) {
    return { state: "OVER_BUDGET", limit: "remote" };
  }
  if (remoteStep && (projected.remote < 1 || projected.remote > limits.remote)) {
    return { state: "OVER_BUDGET", limit: "remote" };
  }

  // Allow path. An internal step (remoteStep: false) has no remote calls left to report.
  if (!remoteStep) {
    return { allowed: true, remaining: 0 };
  }
  return { allowed: true, remaining: limits.remote - (projected.remote - 1) };
}
