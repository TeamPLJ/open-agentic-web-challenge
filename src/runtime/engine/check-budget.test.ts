import assert from "node:assert/strict";
import { test } from "node:test";
import { checkBudget, type Usage } from "./check-budget.ts";

// Fresh fixture on every call so no test can leak state into another.
function baseInput() {
  return {
    restored: false,
    remoteStep: true,
    chain: ["DESK", "SOCIAL"],
    projected: { depth: 4, agent: 12, remote: 6, parallel: 2, seconds: 60 },
    limits: { depth: 4, agent: 12, remote: 6, parallel: 2, seconds: 60 },
  };
}

// Fixed spec tests (R06 issue body). Cases 1, 10, 11, 12, 13, 14, 15 are here; 2-9 are grouped below.

test("1: a remote call within every limit is allowed with the residual remote count", () => {
  assert.deepStrictEqual(checkBudget(baseInput()), { allowed: true, remaining: 1 });
});

test("10: an internal step with remote limit 0 is allowed with remaining 0", () => {
  const input = baseInput();
  input.remoteStep = false;
  input.projected.remote = 0;
  input.limits.remote = 0;
  assert.deepStrictEqual(checkBudget(input), { allowed: true, remaining: 0 });
});

test("11: a remote attempt with projected remote 0 and remote limit 0 is blocked as OVER_BUDGET on remote", () => {
  const input = baseInput();
  input.projected.remote = 0;
  input.limits.remote = 0;
  assert.deepStrictEqual(checkBudget(input), { state: "OVER_BUDGET", limit: "remote" });
});

test("12: an internal step with remote limit 6 is allowed with remaining 0", () => {
  const input = baseInput();
  input.remoteStep = false;
  input.projected.remote = 0;
  assert.deepStrictEqual(checkBudget(input), { allowed: true, remaining: 0 });
});

test("13: a remote attempt that does not include itself (projected remote 0) is blocked by the remote limit", () => {
  const input = baseInput();
  input.projected.remote = 0;
  assert.deepStrictEqual(checkBudget(input), { state: "OVER_BUDGET", limit: "remote" });
});

test("14: a restored tab blocks a remote attempt because its general remote limit is 0", () => {
  const input = baseInput();
  input.restored = true;
  assert.deepStrictEqual(checkBudget(input), { state: "OVER_BUDGET", limit: "remote" });
});

test("15: a remote limit of 0 blocks the first remote call", () => {
  const input = baseInput();
  input.projected.remote = 1;
  input.limits.remote = 0;
  assert.deepStrictEqual(checkBudget(input), { state: "OVER_BUDGET", limit: "remote" });
});

test("a restored tab still allows an internal step with remaining 0", () => {
  const input = baseInput();
  input.restored = true;
  input.remoteStep = false;
  input.projected.remote = 0;
  assert.deepStrictEqual(checkBudget(input), { allowed: true, remaining: 0 });
});

// Residual formula: remaining = limit - (projected.remote - 1).

test("residual remote count is limit minus the calls already made before this attempt", () => {
  const input = baseInput();
  input.projected.remote = 3;
  assert.deepStrictEqual(checkBudget(input), { allowed: true, remaining: 4 });
});

test("the first remote call leaves the whole remote limit as residual", () => {
  const input = baseInput();
  input.projected.remote = 1;
  assert.deepStrictEqual(checkBudget(input), { allowed: true, remaining: 6 });
});

// Over-budget outcomes (R-2, R-6). Fixed spec tests 3, 4, 5, 6, 7.

test("3: a remote call beyond the remote limit (7 of 6) is blocked as OVER_BUDGET on remote", () => {
  const input = baseInput();
  input.projected.remote = 7;
  assert.deepStrictEqual(checkBudget(input), { state: "OVER_BUDGET", limit: "remote" });
});

test("4: a depth of 5 against a depth limit of 4 is blocked as OVER_BUDGET on depth", () => {
  const input = baseInput();
  input.projected.depth = 5;
  assert.deepStrictEqual(checkBudget(input), { state: "OVER_BUDGET", limit: "depth" });
});

test("5: an agent call count of 13 against a limit of 12 is blocked as OVER_BUDGET on agent", () => {
  const input = baseInput();
  input.projected.agent = 13;
  assert.deepStrictEqual(checkBudget(input), { state: "OVER_BUDGET", limit: "agent" });
});

test("6: parallel runs of 3 against a limit of 2 are blocked at once as OVER_BUDGET on parallel", () => {
  const input = baseInput();
  input.projected.parallel = 3;
  assert.deepStrictEqual(checkBudget(input), { state: "OVER_BUDGET", limit: "parallel" });
});

test("7: elapsed seconds of 61 against a limit of 60 are blocked as OVER_BUDGET on seconds", () => {
  const input = baseInput();
  input.projected.seconds = 61;
  assert.deepStrictEqual(checkBudget(input), { state: "OVER_BUDGET", limit: "seconds" });
});

// Boundary: a value equal to its cap is allowed, one above it is blocked.
// Other values sit at 1 so only the key under test is near its cap.

const cappedKeys = ["depth", "agent", "parallel", "seconds"] as const;

for (const key of cappedKeys) {
  test(`${key} equal to its cap is allowed`, () => {
    const input = baseInput();
    input.projected = { depth: 1, agent: 1, remote: 1, parallel: 1, seconds: 1 };
    input.projected[key] = input.limits[key];
    assert.deepStrictEqual(checkBudget(input), { allowed: true, remaining: 6 });
  });

  test(`${key} one above its cap is blocked as OVER_BUDGET`, () => {
    const input = baseInput();
    input.projected = { depth: 1, agent: 1, remote: 1, parallel: 1, seconds: 1 };
    input.projected[key] = input.limits[key] + 1;
    assert.deepStrictEqual(checkBudget(input), { state: "OVER_BUDGET", limit: key });
  });
}

// Reporting order when several limits are exceeded at once (R-9):
// depth, agent, remote, parallel, seconds. The first exceeded item wins.

test("when every limit is exceeded, depth is reported", () => {
  const input = baseInput();
  input.projected = { depth: 5, agent: 13, remote: 7, parallel: 3, seconds: 61 };
  assert.deepStrictEqual(checkBudget(input), { state: "OVER_BUDGET", limit: "depth" });
});

test("when agent, remote, parallel and seconds are exceeded, agent is reported", () => {
  const input = baseInput();
  input.projected = { depth: 4, agent: 13, remote: 7, parallel: 3, seconds: 61 };
  assert.deepStrictEqual(checkBudget(input), { state: "OVER_BUDGET", limit: "agent" });
});

test("when remote, parallel and seconds are exceeded, remote is reported", () => {
  const input = baseInput();
  input.projected = { depth: 4, agent: 12, remote: 7, parallel: 3, seconds: 61 };
  assert.deepStrictEqual(checkBudget(input), { state: "OVER_BUDGET", limit: "remote" });
});

test("when parallel and seconds are exceeded, parallel is reported", () => {
  const input = baseInput();
  input.projected = { depth: 4, agent: 12, remote: 6, parallel: 3, seconds: 61 };
  assert.deepStrictEqual(checkBudget(input), { state: "OVER_BUDGET", limit: "parallel" });
});

// Cycle detection (R-4, R-5, R-11). The last chain entry is the new delegation; it is a cycle
// only when that agent identifier is still in the active path before it.

test("2: a delegation back to an agent still on the active path is a cycle", () => {
  const input = baseInput();
  input.chain = ["DESK", "SOCIAL", "DESK"];
  assert.deepStrictEqual(checkBudget(input), { state: "CYCLE" });
});

test("an agent that already left the active path may be called again", () => {
  const input = baseInput();
  input.chain = ["DESK", "SOCIAL"];
  input.projected.remote = 2;
  assert.deepStrictEqual(checkBudget(input), { allowed: true, remaining: 5 });
});

test("a cycle together with a depth overrun reports CYCLE without a limit", () => {
  const input = baseInput();
  input.chain = ["DESK", "SOCIAL", "DESK"];
  input.projected.depth = 5;
  assert.deepStrictEqual(checkBudget(input), { state: "CYCLE" });
});

test("[new counterexample] INVALID takes precedence over CYCLE when a limit is non-integer (R-11)", () => {
  const input = baseInput();
  input.chain = ["DESK", "SOCIAL", "DESK"];
  input.limits.depth = 2.5;
  assert.deepStrictEqual(checkBudget(input), { state: "INVALID" });
});

test("a cycle together with a remote overrun reports CYCLE without a limit", () => {
  const input = baseInput();
  input.chain = ["DESK", "SOCIAL", "DESK"];
  input.projected.remote = 7;
  assert.deepStrictEqual(checkBudget(input), { state: "CYCLE" });
});

// Missing limit values (R-3, fixed tests 8 and 9). No limit field: the limit cannot be checked.

test("8: empty projected and limits are blocked as OVER_BUDGET with no limit field", () => {
  const input = baseInput();
  input.projected = {} as Usage;
  input.limits = {} as Usage;
  assert.deepStrictEqual(checkBudget(input), { state: "OVER_BUDGET" });
});

test("9: limits with only remote filled are blocked as OVER_BUDGET with no limit field", () => {
  const input = baseInput();
  input.projected = { remote: 1 } as Usage;
  input.limits = { remote: 1 } as Usage;
  assert.deepStrictEqual(checkBudget(input), { state: "OVER_BUDGET" });
});

// New counterexamples for input shape (R-3). Not fixed tests: expectations derived from R-3 and R-11.

test("[new counterexample] a non-integer limit is INVALID", () => {
  const input = baseInput();
  input.limits.depth = 2.5;
  assert.deepStrictEqual(checkBudget(input), { state: "INVALID" });
});

test("[new counterexample] a non-integer projected value is INVALID", () => {
  const input = baseInput();
  input.projected.remote = 2.5;
  assert.deepStrictEqual(checkBudget(input), { state: "INVALID" });
});

test("[new counterexample] a string limit is INVALID", () => {
  const input: any = baseInput();
  input.limits.remote = "6";
  assert.deepStrictEqual(checkBudget(input), { state: "INVALID" });
});

test("[new counterexample] chain that is not an array is INVALID", () => {
  const input: any = baseInput();
  input.chain = "DESK";
  assert.deepStrictEqual(checkBudget(input), { state: "INVALID" });
});

test("[new counterexample] a non-boolean remoteStep is INVALID", () => {
  const input: any = baseInput();
  input.remoteStep = "yes";
  assert.deepStrictEqual(checkBudget(input), { state: "INVALID" });
});

test("[new counterexample] INVALID takes precedence over a missing limit (R-11)", () => {
  const input: any = baseInput();
  input.limits = { remote: "6" };
  assert.deepStrictEqual(checkBudget(input), { state: "INVALID" });
});
