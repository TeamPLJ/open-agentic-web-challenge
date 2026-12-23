import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { nextAction } from "./next-action.ts";

/** The issue's base input (R05 issue "1 · 정상"). */
function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    budgetAllowed: true,
    agent: "Intake",
    start: "Intake",
    ready: true,
    instructions: "단서 유형을 확인하고 Planner에 위임",
    message: "계정명부터 찾기",
    browser: true,
    allowed: ["Planner"],
    modelAnswer: { delegate: "Planner", clue: "ACCOUNT" },
    ...overrides,
  };
}

const stopped = { state: "STOP", calls: 0 };

// Spec cases (R05 issue, numbered as there). Expected values are copied from the issue.

test("1: the base input passes and returns the delegate and clue", () => {
  assert.deepStrictEqual(nextAction(baseInput()), { delegate: "Planner", clue: "ACCOUNT" });
});

test("2: empty instructions stop before any model call", () => {
  assert.deepStrictEqual(nextAction(baseInput({ instructions: "" })), stopped);
});

test("5: budgetAllowed false without budgetState stops with calls 0", () => {
  assert.deepStrictEqual(nextAction(baseInput({ budgetAllowed: false })), stopped);
});

test("9: an explicit budgetState is used as the stop state", () => {
  assert.deepStrictEqual(
    nextAction(baseInput({ budgetAllowed: false, budgetState: "OVER_BUDGET" })),
    { state: "OVER_BUDGET", calls: 0 },
  );
});

// Start conditions (ticket checkboxes).

test("ready false stops with calls 0", () => {
  assert.deepStrictEqual(nextAction(baseInput({ ready: false })), stopped);
});

test("browser false stops with calls 0", () => {
  assert.deepStrictEqual(nextAction(baseInput({ browser: false })), stopped);
});

test("start conditions are checked before the budget", () => {
  assert.deepStrictEqual(
    nextAction(baseInput({ ready: false, budgetAllowed: false, budgetState: "OVER_BUDGET" })),
    stopped,
  );
});

// Budget (ticket checkboxes).

test("budgetState is used as the state even when it is not OVER_BUDGET", () => {
  assert.deepStrictEqual(
    nextAction(baseInput({ budgetAllowed: false, budgetState: "STOP" })),
    { state: "STOP", calls: 0 },
  );
});

// Side effects (ticket checkbox: no external calls, storage, or console output).

test("makes no fetch, console, or other external call", () => {
  const fetchSpy = mock.method(globalThis, "fetch", () => {
    throw new Error("fetch must not be called");
  });
  const logSpy = mock.method(console, "log", () => {});
  const warnSpy = mock.method(console, "warn", () => {});
  const errorSpy = mock.method(console, "error", () => {});

  try {
    nextAction(baseInput());
    nextAction(baseInput({ ready: false }));
    nextAction(baseInput({ budgetAllowed: false }));

    assert.equal(fetchSpy.mock.callCount(), 0);
    assert.equal(logSpy.mock.callCount(), 0);
    assert.equal(warnSpy.mock.callCount(), 0);
    assert.equal(errorSpy.mock.callCount(), 0);
  } finally {
    mock.restoreAll();
  }
});
