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
// Allow and OVER_BUDGET are implemented here; other blocked cases still throw instead of allowing silently.
export function checkBudget(input: BudgetInput): BudgetResult {
  const { restored, remoteStep, projected, limits } = input;

  // R-11 order: INVALID (R06-04) and CYCLE (R06-03) are checked before this line.
  // OVER_BUDGET (R-9): the first exceeded limit in LIMIT_KEYS order is reported; a value equal to its cap passes.
  const exceeded = LIMIT_KEYS.find((key) => projected[key] > limits[key]);
  if (exceeded !== undefined) {
    return { state: "OVER_BUDGET", limit: exceeded };
  }

  if (!remoteStep) {
    return { allowed: true, remaining: 0 };
  }
  if (!restored && projected.remote >= 1) {
    return { allowed: true, remaining: limits.remote - (projected.remote - 1) };
  }

  throw new Error("checkBudget: blocked outcomes are not implemented yet (R06-02 to R06-05)");
}
