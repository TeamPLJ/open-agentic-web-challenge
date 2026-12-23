import assert from "node:assert/strict";
import { test } from "node:test";
import { planStatusCheck } from "./plan-status-check.ts";

// The full input of issue #54 case 1. A fresh copy on every call.
function baseInput(overrides: Record<string, unknown> = {}): any {
  return {
    caseId: "C6",
    requests: [{ site: "VIDEO", requestId: "QV1" }],
    site: "VIDEO",
    requestId: "QV1",
    newGrant: grant(),
    spent: [],
    login: true,
    fresh: true,
    retry: false,
    history: "UNKNOWN",
    sameTab: false,
    retries: 0,
    ...overrides,
  };
}

function grant(overrides: Record<string, unknown> = {}) {
  return {
    caseId: "C6",
    sites: ["VIDEO"],
    grant: "G2",
    active: true,
    purposes: ["STATUS"],
    requestIds: ["QV1"],
    ...overrides,
  };
}

const allowed = { site: "VIDEO", action: "report_status", args: { requestId: "QV1" }, statusReads: 1, retries: 0 };
const stopped = { state: "STOP", calls: 0 };

test("1: a freshly consented UNKNOWN request gives one status request", () => {
  assert.deepStrictEqual(planStatusCheck(baseInput()), allowed);
});

// Issue #54 cases that stop: only the listed top-level values are replaced.
const issueStops: Array<[string, Record<string, unknown>]> = [
  ["2: retry on an UNKNOWN request", { retry: true }],
  ["3: another site", { site: "SOCIAL" }],
  ["6: a spent grant", { spent: ["G2"] }],
  ["7: history NOT_FOUND", { history: "NOT_FOUND" }],
  ["8: history LOOKUP_FAILED without a retry", { history: "LOOKUP_FAILED" }],
];

for (const [name, overrides] of issueStops) {
  test(`${name} stops`, () => {
    assert.deepStrictEqual(planStatusCheck(baseInput(overrides)), stopped);
  });
}

// A temporary lookup failure may be read once more in the same tab.
const retryOfFailed = { history: "LOOKUP_FAILED", retry: true, sameTab: true };

test("4: a confirmed temporary failure is retried once in the same tab", () => {
  assert.deepStrictEqual(planStatusCheck(baseInput(retryOfFailed)), { ...allowed, retries: 1 });
});

// Issue #54 case 9: a new grant G4, after G2 and G3 were spent.
const case9 = {
  newGrant: grant({ grant: "G4" }),
  spent: ["G2", "G3"],
  history: "LOOKUP_FAILED",
  sameTab: true,
  retries: 1,
};

const retryStops: Array<[string, Record<string, unknown>]> = [
  ["5: a used-up retry stops", { ...retryOfFailed, retries: 1 }],
  ["9: a new grant for a second retry stops", case9],
  ["9 with retry: a new grant does not give the retry back, so it stops", { ...case9, retry: true }],
  ["a retry from another tab stops", { ...retryOfFailed, sameTab: false }],
  ["a retry that does not know its tab stops", { ...retryOfFailed, sameTab: undefined }],
  ["a retry of a PENDING request stops", { history: "PENDING", retry: true, sameTab: true }],
  ["a retry of a NOT_FOUND request stops", { ...retryOfFailed, history: "NOT_FOUND" }],
];

for (const [name, overrides] of retryStops) {
  test(name, () => {
    assert.deepStrictEqual(planStatusCheck(baseInput(overrides)), stopped);
  });
}

test("PENDING without an auto-check window passes on a new consent", () => {
  assert.deepStrictEqual(planStatusCheck(baseInput({ history: "PENDING" })), allowed);
});

test("retries is passed through unchanged", () => {
  assert.deepStrictEqual(planStatusCheck(baseInput({ retries: 1 })), { ...allowed, retries: 1 });
});

test("sameTab is not needed for a consented first lookup", () => {
  const input = baseInput();
  delete input.sameTab;
  assert.deepStrictEqual(planStatusCheck(input), allowed);
});

// Each of these breaks exactly one condition of the passing base input.
const oneBrokenCondition: Array<[string, Record<string, unknown>]> = [
  ["login is false", { login: false }],
  ["fresh is false", { fresh: false }],
  ["the grant is inactive", { newGrant: grant({ active: false }) }],
  ["the grant is for another case", { newGrant: grant({ caseId: "C7" }) }],
  ["the grant lacks the STATUS purpose", { newGrant: grant({ purposes: ["PUBLIC"] }) }],
  ["the pair is not a listed attempt", { requests: [{ site: "VIDEO", requestId: "QV2" }] }],
  ["the listed attempt is on another site", { requests: [{ site: "SOCIAL", requestId: "QV1" }] }],
  ["the grant is for another site", { newGrant: grant({ sites: ["SOCIAL"] }) }],
  ["the grant names two sites", { newGrant: grant({ sites: ["VIDEO", "SOCIAL"] }) }],
  ["the grant is for another request", { newGrant: grant({ requestIds: ["QV2"] }) }],
  ["the grant names two requests", { newGrant: grant({ requestIds: ["QV1", "QV2"] }) }],
  ["the grant number is blank", { newGrant: grant({ grant: " " }) }],
  ["history is CHECKING", { history: "CHECKING" }],
  ["history is NEED_INFO", { history: "NEED_INFO" }],
  ["history is RESOLVED", { history: "RESOLVED" }],
  ["history is DECLINED", { history: "DECLINED" }],
  ["history is NO_ACTION", { history: "NO_ACTION" }],
  ["history is not a known value", { history: "DONE" }],
  ["only the tab has an auto-check window", { history: "PENDING", sessionScope: scope() }],
  ["only the grant has an auto-check window", { history: "PENDING", newGrant: grant({ sessionScope: scope() }) }],
];

for (const [name, overrides] of oneBrokenCondition) {
  test(`stops when ${name}`, () => {
    assert.deepStrictEqual(planStatusCheck(baseInput(overrides)), stopped);
  });
}

function scope() {
  return {
    caseId: "C6",
    session: "S1",
    account: "U1",
    site: "VIDEO",
    requestId: "QV1",
    remaining: 2,
    nextAt: 15,
    expires: 60,
    enabled: true,
    interval: 15,
  };
}

const requiredFields = [
  "caseId",
  "requests",
  "site",
  "requestId",
  "newGrant",
  "spent",
  "login",
  "fresh",
  "retry",
  "history",
  "retries",
];

for (const field of requiredFields) {
  test(`stops without throwing when ${field} is missing`, () => {
    const input = baseInput();
    delete input[field];
    assert.deepStrictEqual(planStatusCheck(input), stopped);
  });
}

// Wrong-typed values that would otherwise pass or throw.
const wrongTypes: Array<[string, Record<string, unknown>]> = [
  ["requests is not a list", { requests: { site: "VIDEO", requestId: "QV1" } }],
  ["requests holds a null entry", { requests: [null, { site: "VIDEO", requestId: "QV1" }] }],
  ["newGrant is null", { newGrant: null }],
  // One-character values, so that the string has the same length and first item as the list it replaces.
  ["sites is a string", { site: "V", requests: [{ site: "V", requestId: "QV1" }], newGrant: grant({ sites: "V" }) }],
  ["purposes is a string", { newGrant: grant({ purposes: "STATUS" }) }],
  [
    "requestIds is a string",
    { requestId: "Q", requests: [{ site: "VIDEO", requestId: "Q" }], newGrant: grant({ requestIds: "Q" }) },
  ],
  ["spent is a string", { spent: "G3" }],
  ["login is a string", { login: "true" }],
  ["retry is a number", { retry: 0 }],
  ["sameTab is a string", { sameTab: "false" }],
  ["the case id is blank on both sides", { caseId: "", newGrant: grant({ caseId: "" }) }],
  [
    "the site is blank everywhere",
    { site: "", requests: [{ site: "", requestId: "QV1" }], newGrant: grant({ sites: [""] }) },
  ],
  [
    "the request id is blank everywhere",
    { requestId: "", requests: [{ site: "VIDEO", requestId: "" }], newGrant: grant({ requestIds: [""] }) },
  ],
  ["retries is negative", { retries: -1 }],
  ["retries is a fraction", { retries: 0.5 }],
  ["retries is a string", { retries: "0" }],
];

for (const [name, overrides] of wrongTypes) {
  test(`stops without throwing when ${name}`, () => {
    assert.deepStrictEqual(planStatusCheck(baseInput(overrides)), stopped);
  });
}

test("stops without throwing when the input is not an object", () => {
  for (const input of [null, undefined, "C6", []]) {
    assert.deepStrictEqual(planStatusCheck(input as never), stopped);
  }
});

test("makes no external call, storage write or console output, and leaves the input unchanged", (t) => {
  const spies = (["log", "info", "warn", "error", "debug"] as const).map((name) => t.mock.method(console, name));
  const fetchSpy = t.mock.method(globalThis, "fetch");
  const storage: unknown[] = [];
  const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: { getItem: (key: string) => storage.push(key), setItem: (key: string) => storage.push(key) },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    else delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
  });

  const input = baseInput();
  planStatusCheck(input);

  assert.deepStrictEqual(input, baseInput());
  assert.equal(fetchSpy.mock.callCount(), 0);
  assert.equal(storage.length, 0);
  for (const spy of spies) assert.equal(spy.mock.callCount(), 0);
});
