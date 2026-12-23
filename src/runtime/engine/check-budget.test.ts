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

// Fixed spec tests (R06 issue body, cases 1, 10, 12).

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

test("12: an internal step with remote limit 6 is allowed with remaining 0", () => {
  const input = baseInput();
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

// Missing limit values (R-3, fixed tests 8 and 9). No limit field: the limit cannot be checked.

test("8: empty projected and limits are blocked as OVER_BUDGET with no limit field", () => {
  const input = baseInput();
  input.projected = {} as Usage;
  input.limits = {} as Usage;
  assert.deepStrictEqual(checkBudget(input), { state: "OVER_BUDGET" });
});

test("9: limits with only remote filled are blocked as OVER_BUDGET with no limit field", () => {
  const input = baseInput();
  input.limits = { remote: 6 } as Usage;
  assert.deepStrictEqual(checkBudget(input), { state: "OVER_BUDGET" });
});

// New counterexamples for input shape (R-3). Not fixed tests: expectations derived from R-3 and R-11.

test("[new counterexample] a non-integer limit is INVALID", () => {
  const input = baseInput();
  input.limits.depth = 2.5;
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
