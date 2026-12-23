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
// The last chain entry is the new delegation; it is a cycle when that agent is still on the path before it.
function isCycle(chain: string[]): boolean {
  if (chain.length === 0) {
    return false;
  }
  return chain.slice(0, -1).includes(chain[chain.length - 1]);
}

export function checkBudget(input: BudgetInput): BudgetResult {
  const { restored, remoteStep, chain, projected, limits } = input;
  // INVALID (R-3, R06-04) is checked before CYCLE; its branch goes here.
  if (isCycle(chain)) {
    return { state: "CYCLE" };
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
