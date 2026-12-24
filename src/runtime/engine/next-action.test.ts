import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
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

test("4: a different model answer changes the next action", () => {
  assert.deepStrictEqual(
    nextAction(baseInput({ modelAnswer: { delegate: "Planner", clue: "URL" } })),
    { delegate: "Planner", clue: "URL" },
  );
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

for (const [name, input, expected] of [
  ["delegate", baseInput(), { delegate: "Planner", clue: "ACCOUNT" }],
  ["not ready", baseInput({ ready: false }), stopped],
  ["over budget", baseInput({ budgetAllowed: false }), stopped],
  ["invalid proposal", baseInput({ modelAnswer: { delegate: "Unknown", clue: "ACCOUNT" } }),
    { state: "INVALID", calls: 0 }],
] as const) {
  test(`nextAction (${name}) makes no storage, fetch or console calls`, t => {
    const fetchSpy = t.mock.method(globalThis, "fetch", () => {
      throw new Error("fetch must not be called");
    });
    const output = (["log", "warn", "error"] as const).map(key => t.mock.method(console, key, () => {}));
    // Save descriptors without opening Node's lazy storage getters. Trap even
    // the first access so a caught exception cannot hide a storage call.
    const storage = ["localStorage", "sessionStorage", "indexedDB"].map(key => ({
      key, original: Object.getOwnPropertyDescriptor(globalThis, key),
      access: t.mock.fn(() => { throw new Error(`${key} must not be accessed`); }),
    }));
    try {
      for (const { key, access } of storage) {
        Object.defineProperty(globalThis, key, { configurable: true, get: access, set: access });
      }
      assert.deepStrictEqual(nextAction(input), expected);
      for (const { key, access } of storage) assert.equal(access.mock.callCount(), 0, key);
      assert.equal(fetchSpy.mock.callCount(), 0);
      for (const spy of output) assert.equal(spy.mock.callCount(), 0);
    } finally {
      for (const { key, original } of storage) {
        if (original) Object.defineProperty(globalThis, key, original);
        else Reflect.deleteProperty(globalThis, key);
      }
    }
  });
}

// R05-02: tool-result and model-response checks (issue cases 3, 6, 7, 10, 11, 12, 14, 15).

/** Asserts that every field in `expected` matches `actual`; other fields are not checked. */
function assertFields(actual: object, expected: Record<string, unknown>) {
  for (const [key, value] of Object.entries(expected)) {
    assert.deepStrictEqual((actual as Record<string, unknown>)[key], value, `field ${key}`);
  }
}

test("3: a delegate that is not in allowed is INVALID with calls 0", () => {
  const result = nextAction(
    baseInput({ modelAnswer: { delegate: "Unknown", clue: "ACCOUNT" } }),
  );
  assertFields(result, { state: "INVALID", calls: 0 });
});

test("6: after a MATCH tool result, a model reply is returned as the final answer", () => {
  assert.deepStrictEqual(
    nextAction(
      baseInput({
        modelAnswer: { reply: "후보를 확인해 주세요." },
        toolCode: "MATCH",
      }),
    ),
    { reply: "후보를 확인해 주세요." },
  );
});

test("7: a tool ERROR is INVALID, so a reply after it is blocked", () => {
  const result = nextAction(
    baseInput({ modelAnswer: { reply: "완료" }, toolCode: "ERROR" }),
  );
  assertFields(result, { state: "INVALID", calls: 0 });
  assert.equal("reply" in result, false);
});

test("10: a tool EMPTY is REPLAN with code EMPTY", () => {
  const result = nextAction(baseInput({ toolCode: "EMPTY" }));
  assertFields(result, { code: "EMPTY", state: "REPLAN", calls: 0 });
});

test("11: an unsupported clue is INVALID", () => {
  const result = nextAction(
    baseInput({ modelAnswer: { delegate: "Planner", clue: "WRITE" } }),
  );
  assertFields(result, { state: "INVALID", calls: 0 });
});

test("12: a follow-up delegate from the authorized agent passes", () => {
  assert.deepStrictEqual(
    nextAction(
      baseInput({
        agent: "Planner",
        allowed: ["Drafter"],
        modelAnswer: { delegate: "Drafter", clue: "URL" },
        authorizedAgent: "Planner",
        toolCode: "MATCH",
      }),
    ),
    { delegate: "Drafter", clue: "URL" },
  );
});

test("14: a candidateRef listed in publicRefs passes with the delegate and clue", () => {
  assert.deepStrictEqual(
    nextAction(
      baseInput({
        modelAnswer: { candidateRef: "A51", delegate: "Planner", clue: "URL" },
        publicRefs: ["A51"],
        toolCode: "MATCH",
      }),
    ),
    { candidateRef: "A51", delegate: "Planner", clue: "URL" },
  );
});

test("15: a candidateRef not listed in publicRefs is INVALID", () => {
  const result = nextAction(
    baseInput({
      modelAnswer: { candidateRef: "A99", delegate: "Planner", clue: "URL" },
      publicRefs: ["A51"],
      toolCode: "MATCH",
    }),
  );
  assertFields(result, { state: "INVALID", calls: 0 });
});

// R05-02 extra checks (ticket checkboxes and R05-01 known issue: no unvalidated pass-through).

test("a candidateRef with no publicRefs is INVALID", () => {
  const result = nextAction(
    baseInput({ modelAnswer: { candidateRef: "A51", delegate: "Planner", clue: "URL" } }),
  );
  assertFields(result, { state: "INVALID", calls: 0 });
});

test("an authorizedAgent that differs from agent is INVALID", () => {
  const result = nextAction(baseInput({ authorizedAgent: "Someone" }));
  assertFields(result, { state: "INVALID", calls: 0 });
});

test("an answer with no delegate and no reply is INVALID, not an empty pass-through", () => {
  const result = nextAction(baseInput({ modelAnswer: {} }));
  assertFields(result, { state: "INVALID", calls: 0 });
});

test("a missing modelAnswer is INVALID, not an empty pass-through", () => {
  const { modelAnswer: _unused, ...rest } = baseInput();
  const result = nextAction(rest);
  assertFields(result, { state: "INVALID", calls: 0 });
});

test("an unknown toolCode value is INVALID", () => {
  const result = nextAction(baseInput({ toolCode: "WHATEVER" }));
  assertFields(result, { state: "INVALID", calls: 0 });
});

// R05-03: cycle check and budget estimate (issue cases 8, 13; ticket checkboxes).

test("8: a checkBudget request returns remoteStep, chain, and projected", () => {
  const result = nextAction(
    baseInput({
      checkBudget: true,
      remoteStep: true,
      chain: ["DESK", "SOCIAL"],
      projected: { depth: 4, agent: 12, remote: 6, parallel: 2, seconds: 60 },
    }),
  );
  assertFields(result, {
    remoteStep: true,
    chain: ["DESK", "SOCIAL"],
    projected: { depth: 4, agent: 12, remote: 6, parallel: 2, seconds: 60 },
  });
  assert.equal("state" in result, false);
});

test("13: an internal step reports remoteStep false with its projection", () => {
  const result = nextAction(
    baseInput({
      checkBudget: true,
      chain: ["DESK"],
      projected: { depth: 4, agent: 12, remote: 0, parallel: 2, seconds: 60 },
    }),
  );
  assertFields(result, {
    remoteStep: false,
    chain: ["DESK"],
    projected: { depth: 4, agent: 12, remote: 0, parallel: 2, seconds: 60 },
  });
  assert.equal("state" in result, false);
});

test("without checkBudget, no estimate fields are output", () => {
  const result = nextAction(baseInput({ chain: ["DESK", "SOCIAL"], remoteStep: true }));
  assert.equal("remoteStep" in result, false);
  assert.equal("chain" in result, false);
  assert.equal("projected" in result, false);
});

test("remoteStep is derived true when chain has a non-DESK platform and no remoteStep is given", () => {
  const result = nextAction(baseInput({ checkBudget: true, chain: ["DESK", "SOCIAL"] }));
  assertFields(result, { remoteStep: true });
});

test("remoteStep is derived false when chain is only DESK and no remoteStep is given", () => {
  const result = nextAction(baseInput({ checkBudget: true, chain: ["DESK"] }));
  assertFields(result, { remoteStep: false });
});

test("an explicit remoteStep is used even when chain disagrees", () => {
  const result = nextAction(
    baseInput({ checkBudget: true, remoteStep: false, chain: ["DESK", "SOCIAL"] }),
  );
  assertFields(result, { remoteStep: false });
});

test("a repeated (agent, clue) pair in the chain is CYCLE with calls 0", () => {
  const result = nextAction(
    baseInput({
      chain: [{ agent: "Planner", clue: "ACCOUNT", platform: "DESK" }],
    }),
  );
  assertFields(result, { state: "CYCLE", calls: 0 });
});

test("the same agent with a different clue is allowed", () => {
  assert.deepStrictEqual(
    nextAction(
      baseInput({
        chain: [{ agent: "Planner", clue: "URL", platform: "DESK" }],
      }),
    ),
    { delegate: "Planner", clue: "ACCOUNT" },
  );
});

test("a same-clue pair for a different agent is allowed", () => {
  assert.deepStrictEqual(
    nextAction(
      baseInput({
        chain: [{ agent: "Intake", clue: "ACCOUNT", platform: "DESK" }],
      }),
    ),
    { delegate: "Planner", clue: "ACCOUNT" },
  );
});

test("a cycle is checked even when a checkBudget estimate is requested", () => {
  const result = nextAction(
    baseInput({
      checkBudget: true,
      chain: [{ agent: "Planner", clue: "ACCOUNT", platform: "SOCIAL" }],
    }),
  );
  assertFields(result, { state: "CYCLE", calls: 0 });
});

test("the result never contains a visitor key value", () => {
  const SECRET = "sk-SECRET-VISITOR-KEY-123";
  const result = nextAction(
    baseInput({
      checkBudget: true,
      chain: ["DESK", "SOCIAL"],
      visitorKey: SECRET,
      apiKey: SECRET,
    }),
  );
  assert.equal(JSON.stringify(result).includes(SECRET), false);
});

// R05-04: counterexamples (ticket checkboxes), determinism, and the no-side-effect source check.

test("counterexample: the same agent with a different clue passes", () => {
  assert.deepStrictEqual(
    nextAction(baseInput({ chain: [{ agent: "Planner", clue: "ACCOUNT", platform: "DESK" }], modelAnswer: { delegate: "Planner", clue: "URL" } })),
    { delegate: "Planner", clue: "URL" },
  );
});

test("counterexample: budgetAllowed false with no budgetState is STOP with calls 0", () => {
  const result = nextAction(baseInput({ budgetAllowed: false, checkBudget: true }));
  assertFields(result, { state: "STOP", calls: 0 });
});

test("counterexample: an authorizedAgent that differs from agent is INVALID", () => {
  const result = nextAction(baseInput({ authorizedAgent: "Planner" }));
  assertFields(result, { state: "INVALID", calls: 0 });
});

test("the same input gives the same output on every run", () => {
  const inputs = [
    baseInput(),
    baseInput({ budgetAllowed: false, budgetState: "OVER_BUDGET", checkBudget: true, chain: ["DESK", "SOCIAL"] }),
    baseInput({ modelAnswer: { delegate: "Planner", clue: "URL" }, toolCode: "MATCH", publicRefs: ["A51"] }),
  ];
  for (const input of inputs) {
    const first = JSON.stringify(nextAction(input));
    for (let i = 0; i < 5; i++) {
      assert.equal(JSON.stringify(nextAction(input)), first);
    }
  }
});

test("the input object is not mutated", () => {
  const input = baseInput({ checkBudget: true, chain: ["DESK", "SOCIAL"] });
  const before = JSON.stringify(input);
  nextAction(input);
  assert.equal(JSON.stringify(input), before);
});

test("the module imports nothing, so reaches no storage, network or console", () => {
  const code = readFileSync(new URL("./next-action.ts", import.meta.url), "utf8");

  assert.deepStrictEqual(ts.preProcessFile(code, true, true).importedFiles, []);
  assert.doesNotMatch(code, /\b(import|require)\s*\(|\b(localStorage|sessionStorage|indexedDB|fetch)\b|\bconsole\./);
});

// Review fixes (items 1-4).

test("R-4: a string chain entry is an agent id, so repeating it is CYCLE", () => {
  assert.deepStrictEqual(nextAction(baseInput({ chain: ["Intake", "Planner"] })), {
    state: "CYCLE",
    calls: 0,
  });
});

test("R-4: a delegate that is not among the string chain entries passes", () => {
  assert.deepStrictEqual(nextAction(baseInput({ chain: ["DESK"] })), {
    delegate: "Planner",
    clue: "ACCOUNT",
  });
});

test("R-12: a blocked result carries no estimate fields", () => {
  const estimate = {
    checkBudget: true,
    remoteStep: true,
    chain: ["Planner"],
    projected: { depth: 4, agent: 12, remote: 6, parallel: 2, seconds: 60 },
  };
  for (const [overrides, state] of [
    [{}, "CYCLE"],
    [{ ready: false }, "STOP"],
    [{ budgetAllowed: false, budgetState: "OVER_BUDGET" }, "OVER_BUDGET"],
    [{ toolCode: "ERROR" }, "INVALID"],
  ] as const) {
    assert.deepStrictEqual(nextAction(baseInput({ ...estimate, ...overrides })), { state, calls: 0 });
  }
  assert.deepStrictEqual(nextAction(baseInput({ ...estimate, toolCode: "EMPTY" })), {
    state: "REPLAN",
    calls: 0,
    code: "EMPTY",
  });
});

test("a delegate with no clue is checked against (agent, undefined) chain pairs", () => {
  const result = nextAction(
    baseInput({
      modelAnswer: { delegate: "Planner" },
      chain: [{ agent: "Planner", platform: "DESK" } as unknown as { agent: string; clue: string; platform: string }],
    }),
  );
  assertFields(result, { state: "CYCLE", calls: 0 });
});

test("start must be a non-empty string, otherwise STOP with calls 0", () => {
  assert.deepStrictEqual(nextAction(baseInput({ start: "" })), stopped);
  const { start: _unused, ...withoutStart } = baseInput();
  // Deliberately malformed: `start` is required by the type, so the call is cast.
  assert.deepStrictEqual(nextAction(withoutStart as never), stopped);
});

test("message must be a string, otherwise STOP with calls 0", () => {
  assert.deepStrictEqual(nextAction(baseInput({ message: 42 })), stopped);
});

test("chain entries and projected are copied by named field only, so extra keys and a visitor key do not leak", () => {
  const SECRET = "sk-SECRET-IN-CHAIN-456";
  const result = nextAction(
    baseInput({
      checkBudget: true,
      chain: [
        { agent: "Intake", clue: "URL", platform: "DESK", visitorKey: SECRET, extra: "x" },
        "DESK",
      ],
      projected: { depth: 4, agent: 12, remote: 6, parallel: 2, seconds: 60, visitorKey: SECRET } as never,
    }),
  );
  assertFields(result, {
    chain: [{ agent: "Intake", clue: "URL", platform: "DESK" }, "DESK"],
    projected: { depth: 4, agent: 12, remote: 6, parallel: 2, seconds: 60 },
  });
  assert.equal(JSON.stringify(result).includes(SECRET), false);
});

// R06 ticket 06 (R-1): a cycle is reported as CYCLE, not STOP.

test("a CYCLE from the budget check is passed on unchanged", () => {
  assert.deepStrictEqual(
    nextAction(baseInput({ budgetAllowed: false, budgetState: "CYCLE" })),
    { state: "CYCLE", calls: 0 },
  );
});

test("a verified cycle is CYCLE even when the chain also has a string entry", () => {
  const result = nextAction(
    baseInput({ chain: ["DESK", { agent: "Planner", clue: "ACCOUNT", platform: "DESK" }] }),
  );
  assertFields(result, { state: "CYCLE", calls: 0 });
});
