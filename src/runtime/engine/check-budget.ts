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

// Decides whether the next attempt may run and reports the remote calls left before it.
// Only the allow path is implemented here; anything else throws instead of allowing silently.
export function checkBudget(input: BudgetInput): BudgetResult {
  const { restored, remoteStep, projected, limits } = input;
  const withinLimits = LIMIT_KEYS.every((key) => projected[key] <= limits[key]);

  if (!remoteStep && withinLimits) {
    return { allowed: true, remaining: 0 };
  }
  if (remoteStep && !restored && projected.remote >= 1 && withinLimits) {
    return { allowed: true, remaining: limits.remote - (projected.remote - 1) };
  }

  // Remote blocks (R-2 OVER_BUDGET, limit remote). A restored tab's general remote limit is 0 (test 14).
  // Ordering against depth/agent/parallel/seconds (R-9) belongs to the ticket that adds those blocks.
  if (remoteStep && restored) {
    return { state: "OVER_BUDGET", limit: "remote" };
  }
  if (remoteStep && (projected.remote < 1 || projected.remote > limits.remote)) {
    return { state: "OVER_BUDGET", limit: "remote" };
  }

  throw new Error("checkBudget: blocked outcomes are not implemented yet (R06-02 to R06-05)");
}
