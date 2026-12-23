import assert from "node:assert/strict";
import { test } from "node:test";
import { checkBudget } from "./check-budget.ts";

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

test("a cycle together with a remote overrun reports CYCLE without a limit", () => {
  const input = baseInput();
  input.chain = ["DESK", "SOCIAL", "DESK"];
  input.projected.remote = 7;
  assert.deepStrictEqual(checkBudget(input), { state: "CYCLE" });
});
