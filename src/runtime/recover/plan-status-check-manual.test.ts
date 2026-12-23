import assert from "node:assert/strict";
import { test } from "node:test";
import { planStatusCheck } from "./plan-status-check.ts";

type Changes = Record<string, unknown>;

const attempt = { caseId: "C6", account: "U1", site: "VIDEO", requestId: "QV1" };

// The visitor chose `Check again` after NOT_FOUND and consented again: a new one-time grant G5.
function recheckInput(overrides: Changes = {}): any {
  return {
    caseId: "C6",
    requests: [{ site: "VIDEO", requestId: "QV1" }],
    site: "VIDEO",
    requestId: "QV1",
    newGrant: grant(),
    spent: ["G2"],
    login: true,
    fresh: true,
    retry: false,
    history: "NOT_FOUND",
    retries: 0,
    manualRecheck: true,
    attempt: { ...attempt },
    account: "U1",
    ...overrides,
  };
}

function grant(overrides: Changes = {}) {
  return {
    caseId: "C6",
    sites: ["VIDEO"],
    grant: "G5",
    active: true,
    purposes: ["STATUS"],
    requestIds: ["QV1"],
    ...overrides,
  };
}

const allowed = { site: "VIDEO", action: "report_status", args: { requestId: "QV1" }, statusReads: 1, retries: 0 };
const stopped = { state: "STOP", calls: 0 };

test("a consented Check again on a NOT_FOUND request gives one status request", () => {
  assert.deepStrictEqual(planStatusCheck(recheckInput()), allowed);
});

test("retries is passed through: a recheck is not a retry", () => {
  assert.deepStrictEqual(planStatusCheck(recheckInput({ retries: 1 })), { ...allowed, retries: 1 });
});

const window20 = {
  ...attempt,
  session: "S1",
  remaining: 2,
  nextAt: 15,
  expires: 60,
  enabled: true,
  interval: 15,
};

// A window that would satisfy every auto-check condition.
const autoCheck = { sameTab: true, sessionScope: window20, session: "S1", now: 20 };

// The same request renumbered everywhere but in the attempt on record.
const renumbered = {
  requestId: "QV2",
  requests: [{ site: "VIDEO", requestId: "QV2" }],
  newGrant: grant({ requestIds: ["QV2"] }),
};

// Each case breaks one condition of the passing recheck.
const oneBrokenCondition: Array<[string, any]> = [
  ["manualRecheck is omitted: a new grant and fresh are not enough", recheckInput({ manualRecheck: undefined })],
  ["manualRecheck is false", recheckInput({ manualRecheck: false })],
  ["the grant of this Check again is already spent", recheckInput({ spent: ["G2", "G5"] })],
  ["fresh is false", recheckInput({ fresh: false })],
  ["the request number differs from the attempt", recheckInput(renumbered)],
  ["another account is signed in", recheckInput({ account: "U2" })],
  ["the attempt is from another case", recheckInput({ attempt: { ...attempt, caseId: "C7" } })],
  ["the attempt is on another site", recheckInput({ attempt: { ...attempt, site: "SOCIAL" } })],
  ["the attempt is missing", recheckInput({ attempt: undefined })],
  ["the attempt is null", recheckInput({ attempt: null })],
  ["the account is missing on both sides", recheckInput({ account: undefined, attempt: { ...attempt, account: undefined } })],
  ["the account is blank on both sides", recheckInput({ account: "", attempt: { ...attempt, account: "" } })],
  ["it is marked as a retry", recheckInput({ retry: true, sameTab: true })],
  [
    "a valid auto-check window is present on both sides",
    recheckInput({ ...autoCheck, newGrant: grant({ sessionScope: window20 }) }),
  ],
];

for (const [name, input] of oneBrokenCondition) {
  test(`stops when ${name}`, () => {
    assert.deepStrictEqual(planStatusCheck(input), stopped);
  });
}

// A one-sided window is stopped by the auto-check rule as well, so these two do not isolate the recheck's own rule.
test("stops when an auto-check window is left on one side only", () => {
  assert.deepStrictEqual(planStatusCheck(recheckInput(autoCheck)), stopped);
  assert.deepStrictEqual(planStatusCheck(recheckInput({ newGrant: grant({ sessionScope: window20 }) })), stopped);
});

// Only the tab sets the mark, as a boolean. Anything else is a malformed input.
test("stops when manualRecheck is not a boolean, whatever the history", () => {
  assert.deepStrictEqual(planStatusCheck(recheckInput({ history: "UNKNOWN", manualRecheck: "true" })), stopped);
});
