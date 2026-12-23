import assert from "node:assert/strict";
import { test } from "node:test";
import { externalImports, recordGlobalIo } from "../../desk/testing/io-guard.ts";
import { judgeWriteOutcome } from "./judge-write-outcome.ts";

const record = { caseId: "C6", site: "VIDEO", account: "U1", purpose: "REPORT", target: "VIDEO/51", requestId: "QV1" };
const receipt = { site: "VIDEO", requestId: "QV1", receiptId: "RV1", code: "PENDING", revision: 1 };

/** The issue's base input (R10 issue "1 · 정상"). */
function baseInput(overrides: Record<string, unknown> = {}) {
  return { attempt: { ...record }, site: "VIDEO", requestId: "QV1", attempted: true, response: { ...receipt }, ...overrides };
}

const invalid = { state: "INVALID" };
const unknown = { state: "UNKNOWN_OUTCOME", requests: [{ site: "VIDEO", requestId: "QV1" }], write: false, attempt: record };

// Spec cases (R10 issue, numbered as there). Expected values are copied from the issue.

test("1: a receipt matching the original attempt is confirmed", () => {
  assert.deepStrictEqual(judgeWriteOutcome(baseInput()), { response: receipt });
});

test("2: no response leaves the outcome unknown and keeps the original request number", () => {
  assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response: null })), unknown);
});

test("3: a receipt with another request number is invalid", () => {
  assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response: { ...receipt, requestId: "QV2" } })), invalid);
});

test("4: an attempt stopped before sending is unsent", () => {
  assert.deepStrictEqual(judgeWriteOutcome(baseInput({ attempted: false, response: null })), { state: "UNSENT" });
});

test("9: an original record that disagrees with the input is invalid", () => {
  assert.deepStrictEqual(judgeWriteOutcome(baseInput({ attempt: { ...record, requestId: "OTHER" } })), invalid);
});

test("10: an empty response object is invalid", () => {
  assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response: {} })), invalid);
});

// Receipt conditions.

test("a receipt from another site is invalid", () => {
  assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response: { ...receipt, site: "SOCIAL" } })), invalid);
});

test("a receipt with an empty or non-string receiptId is invalid", () => {
  for (const receiptId of ["", "  ", 7, undefined]) {
    assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response: { ...receipt, receiptId } })), invalid);
  }
});

test("a report receipt whose code is not PENDING is invalid", () => {
  for (const code of ["RESOLVED", "pending", undefined]) {
    assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response: { ...receipt, code } })), invalid);
  }
});

test("a receipt that is not the first revision is invalid", () => {
  for (const revision of [2, 0, "1", undefined]) {
    assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response: { ...receipt, revision } })), invalid);
  }
});

test("a missing response or an HTTP error body is invalid, not unknown", () => {
  for (const response of [undefined, { error: "CHANGED" }, "PENDING", 1, true, []]) {
    assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response })), invalid);
  }
});

test("only the five receipt fields are copied to the output", () => {
  const response = { ...receipt, token: "secret", registration: "Z1", enabled: true };
  assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response })), { response: receipt });
});

// Attempted flag.

test("attempted that is not a boolean is invalid", () => {
  for (const attempted of [undefined, null, 0, 1, "true", "false"]) {
    assert.deepStrictEqual(judgeWriteOutcome(baseInput({ attempted })), invalid);
    assert.deepStrictEqual(judgeWriteOutcome(baseInput({ attempted, response: null })), invalid);
  }
});

test("attempted false with a response is invalid", () => {
  assert.deepStrictEqual(judgeWriteOutcome(baseInput({ attempted: false })), invalid);
  assert.deepStrictEqual(judgeWriteOutcome(baseInput({ attempted: false, response: undefined })), invalid);
});

// Original attempt record.

test("a record with a missing or blank field is invalid and builds no requests", () => {
  for (const key of Object.keys(record)) {
    for (const value of [undefined, "", "  ", 1]) {
      const attempt = { ...record, [key]: value };
      assert.deepStrictEqual(judgeWriteOutcome(baseInput({ attempt, response: null })), invalid);
      assert.deepStrictEqual(judgeWriteOutcome(baseInput({ attempt })), invalid);
    }
  }
  for (const attempt of [undefined, null, "QV1"]) {
    assert.deepStrictEqual(judgeWriteOutcome(baseInput({ attempt, response: null })), invalid);
  }
});

test("a record with an unknown site or purpose, or another site than the input, is invalid", () => {
  for (const attempt of [{ ...record, purpose: "STATUS" }, { ...record, site: "SOCIAL" }]) {
    assert.deepStrictEqual(judgeWriteOutcome(baseInput({ attempt, response: null })), invalid);
  }
  assert.deepStrictEqual(
    judgeWriteOutcome(baseInput({ attempt: { ...record, site: "DESK" }, site: "DESK", response: null })),
    invalid,
  );
});

test("requests and attempt are copies of the original record only", () => {
  const attempt: Record<string, string> = { ...record, token: "secret" };
  const result = judgeWriteOutcome(baseInput({ attempt, response: null }));
  attempt.requestId = "CHANGED";
  assert.deepStrictEqual(result, unknown);
});

// No throw, no I/O.

test("an unreadable input is invalid instead of an exception", () => {
  const trap = () => {
    throw new Error("trap");
  };
  const throwing = Object.defineProperty({}, "site", { get: trap, enumerable: true });
  for (const input of [undefined, null, 1, "x", [], {}]) {
    assert.deepStrictEqual(judgeWriteOutcome(input), invalid);
  }
  assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response: throwing })), invalid);
  assert.deepStrictEqual(judgeWriteOutcome(baseInput({ attempt: throwing })), invalid);
  assert.deepStrictEqual(judgeWriteOutcome(new Proxy({}, { get: trap })), invalid);
});

test("the judgment calls no network or storage and loads no external module", () => {
  const calls = recordGlobalIo(() => {
    judgeWriteOutcome(baseInput());
    judgeWriteOutcome(baseInput({ response: null }));
  });
  assert.deepStrictEqual(calls, []);
  assert.deepStrictEqual(externalImports(new URL("./judge-write-outcome.ts", import.meta.url)), []);
});
