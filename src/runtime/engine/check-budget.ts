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

// Declared now so the output contract (R-2) is fixed; blocked outcomes are produced by later tickets.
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

// Decides whether the next attempt may run and reports the remote calls left before it.
// Implemented so far: INVALID, missing limits, and the allow path. Anything else throws instead of allowing silently.
export function checkBudget(input: BudgetInput): BudgetResult {
  // INVALID is checked first (R-11).
  if (!hasValidShape(input)) {
    return { state: "INVALID" };
  }
  // CYCLE is checked here, before OVER_BUDGET (R-11). Not implemented yet (R06-03).

  const { restored, remoteStep, projected, limits } = input;
  // A missing limit value cannot be checked, so the attempt is blocked with no limit field (fixed tests 8, 9).
  if (LIMIT_KEYS.some((key) => projected[key] === undefined || limits[key] === undefined)) {
    return { state: "OVER_BUDGET" };
  }
  const withinLimits = LIMIT_KEYS.every((key) => projected[key] <= limits[key]);

  if (!remoteStep && withinLimits) {
    return { allowed: true, remaining: 0 };
  }
  if (remoteStep && !restored && projected.remote >= 1 && withinLimits) {
    return { allowed: true, remaining: limits.remote - (projected.remote - 1) };
  }

  throw new Error("checkBudget: blocked outcomes are not implemented yet (R06-02 to R06-05)");
}
