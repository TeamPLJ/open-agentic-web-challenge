import assert from "node:assert/strict";
import { test } from "node:test";
import { planStatusCheck } from "./plan-status-check.ts";

const window10 = {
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

type Changes = Record<string, unknown>;

// The full input of issue #54 case 10, with the tab's window and the grant's window changed separately.
function autoInput(overrides: Changes = {}, tab: Changes = {}, granted: Changes = tab): any {
  return {
    caseId: "C6",
    requests: [{ site: "VIDEO", requestId: "QV1" }],
    site: "VIDEO",
    requestId: "QV1",
    newGrant: {
      caseId: "C6",
      sites: ["VIDEO"],
      grant: "GS1",
      purposes: ["STATUS"],
      requestIds: ["QV1"],
      sessionScope: { ...window10, ...granted },
      active: true,
    },
    spent: [],
    login: true,
    fresh: true,
    retry: false,
    history: "PENDING",
    sameTab: true,
    retries: 0,
    sessionScope: { ...window10, ...tab },
    session: "S1",
    account: "U1",
    now: 20,
    ...overrides,
  };
}

const allowed = { site: "VIDEO", action: "report_status", args: { requestId: "QV1" }, statusReads: 1, retries: 0 };
const stopped = { state: "STOP", calls: 0 };

test("10: a PENDING request inside the consented window gives one status request", () => {
  assert.deepStrictEqual(planStatusCheck(autoInput()), allowed);
});

// Case 14 omits sameTab among its replacements, so it keeps case 1's `false`.
const issueStops: Array<[string, any]> = [
  ["11: now at the expiry", autoInput({ now: 60 })],
  ["12: now before the next lookup time", autoInput({ now: 14 })],
  ["13: another account", autoInput({ account: "U2" })],
  ["14: another tab", autoInput({ sameTab: false })],
  ["15: no lookups left in the tab's window", autoInput({}, { remaining: 0 }, {})],
  ["16: auto-check turned off in the tab's window", autoInput({}, { enabled: false }, {})],
  ["17: history NEED_INFO", autoInput({ history: "NEED_INFO" })],
];

for (const [name, input] of issueStops) {
  test(`${name} stops`, () => {
    assert.deepStrictEqual(planStatusCheck(input), stopped);
  });
}

test("now equal to nextAt passes", () => {
  assert.deepStrictEqual(planStatusCheck(autoInput({ now: 15 })), allowed);
});

test("now one before the expiry passes", () => {
  assert.deepStrictEqual(planStatusCheck(autoInput({ now: 59 })), allowed);
});

test("the last remaining lookup passes", () => {
  assert.deepStrictEqual(planStatusCheck(autoInput({}, { remaining: 1 })), allowed);
});

test("the input window is left as it was: R11 spends nothing", () => {
  const input = autoInput();
  planStatusCheck(input);
  assert.deepStrictEqual(input, autoInput());
});

// The window also covers the one retry after a temporary failure.
const retry = { history: "LOOKUP_FAILED", retry: true };

test("a retry inside the window passes and is counted", () => {
  assert.deepStrictEqual(planStatusCheck(autoInput(retry)), { ...allowed, retries: 1 });
});

test("an UNKNOWN request inside the window passes", () => {
  assert.deepStrictEqual(planStatusCheck(autoInput({ history: "UNKNOWN" })), allowed);
});

// A window does not open a history that a consented lookup cannot open either.
const closedInWindow: Array<[string, Changes]> = [
  ["a PENDING retry", { retry: true }],
  ["LOOKUP_FAILED without a retry", { history: "LOOKUP_FAILED" }],
  ["a second retry", { ...retry, retries: 1 }],
  ["NOT_FOUND", { history: "NOT_FOUND" }],
  ["RESOLVED", { history: "RESOLVED" }],
  ["a spent grant", { spent: ["GS1"] }],
];

for (const [name, overrides] of closedInWindow) {
  test(`stops inside a valid window on ${name}`, () => {
    assert.deepStrictEqual(planStatusCheck(autoInput(overrides)), stopped);
  });
}

// Each case breaks one condition. The window is changed on both sides unless the two sides are what differs.
const oneBrokenCondition: Array<[string, any]> = [
  ["only the tab has a window", autoInput({ newGrant: { ...autoInput().newGrant, sessionScope: undefined } })],
  ["only the grant has a window", autoInput({ sessionScope: undefined })],
  ["the window is for another case", autoInput({}, { caseId: "C7" })],
  ["the window is for another session", autoInput({}, { session: "S2" })],
  ["the current session differs", autoInput({ session: "S2" })],
  ["the window is for another account", autoInput({}, { account: "U2" })],
  ["the window is for another site", autoInput({}, { site: "SOCIAL" })],
  ["the window is for another request", autoInput({}, { requestId: "QV2" })],
  ["auto-check is turned off on both sides", autoInput({}, { enabled: false })],
  ["no lookups are left on both sides", autoInput({}, { remaining: 0 })],
  ["the interval is zero", autoInput({}, { interval: 0 })],
  ["the interval is negative", autoInput({}, { interval: -15 })],
  ["now is past the expiry", autoInput({ now: 61 })],
  ["the grant's window has another caseId", autoInput({}, {}, { caseId: "C7" })],
  ["the grant's window has another session", autoInput({}, {}, { session: "S2" })],
  ["the grant's window has another account", autoInput({}, {}, { account: "U2" })],
  ["the grant's window has another site", autoInput({}, {}, { site: "SOCIAL" })],
  ["the grant's window has another requestId", autoInput({}, {}, { requestId: "QV2" })],
  ["the grant's window has another remaining", autoInput({}, {}, { remaining: 1 })],
  ["the grant's window has another nextAt", autoInput({}, {}, { nextAt: 16 })],
  ["the grant's window has another expires", autoInput({}, {}, { expires: 61 })],
  ["the grant's window has another enabled", autoInput({}, {}, { enabled: false })],
  ["the grant's window has another interval", autoInput({}, {}, { interval: 30 })],
  // The retry follows the same window as a progress check.
  ["a retry is past the expiry", autoInput({ ...retry, now: 60 })],
  ["a retry has no lookups left", autoInput(retry, { remaining: 0 })],
  ["a retry has only the tab's window", autoInput({ ...retry, newGrant: { ...autoInput().newGrant, sessionScope: undefined } })],
  ["an UNKNOWN request is before the next lookup time", autoInput({ history: "UNKNOWN", now: 14 })],
  // Wrong types that would otherwise compare as equal.
  ["both windows are null", autoInput({ sessionScope: null, newGrant: { ...autoInput().newGrant, sessionScope: null } })],
  ["the session is missing everywhere", autoInput({ session: undefined }, { session: undefined })],
  ["the account is missing everywhere", autoInput({ account: undefined }, { account: undefined })],
  ["the session is blank everywhere", autoInput({ session: "" }, { session: "" })],
  ["now is missing", autoInput({ now: undefined })],
  ["now is a string", autoInput({ now: "20" })],
  ["now is a fraction", autoInput({ now: 20.5 })],
  ["remaining is a string", autoInput({}, { remaining: "2" })],
  ["remaining is a fraction", autoInput({}, { remaining: 1.5 })],
  ["nextAt is a string", autoInput({}, { nextAt: "15" })],
  ["expires is a string", autoInput({}, { expires: "60" })],
  ["interval is a string", autoInput({}, { interval: "15" })],
  ["enabled is a string", autoInput({}, { enabled: "true" })],
];

for (const [name, input] of oneBrokenCondition) {
  test(`stops when ${name}`, () => {
    assert.deepStrictEqual(planStatusCheck(input), stopped);
  });
}
