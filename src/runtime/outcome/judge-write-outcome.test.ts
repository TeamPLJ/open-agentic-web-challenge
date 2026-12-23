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

const rejected = (code: string) => ({ state: "REJECTED", code, requests: [{ site: "VIDEO", requestId: "QV1" }], write: false });

test("5: a received IN_PROGRESS rejection is reported with its code", () => {
  assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response: { code: "IN_PROGRESS", stored: 0 } })), rejected("IN_PROGRESS"));
});

test("6-8: the other rejection codes are reported the same way", () => {
  for (const code of ["CONFLICT", "INVALID", "NOT_FOUND"]) {
    assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response: { code, stored: 0 } })), rejected(code));
  }
});

test("a rejection that names the original site and request number is still a rejection", () => {
  const response = { site: "VIDEO", requestId: "QV1", code: "CONFLICT", stored: 0 };
  assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response })), rejected("CONFLICT"));
});

test("a rejection without the number 0 as stored is invalid", () => {
  for (const stored of [undefined, 1, "0", false, null]) {
    assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response: { code: "CONFLICT", stored } })), invalid);
  }
  assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response: { code: "CONFLICT" } })), invalid);
});

test("a code outside the four rejection codes is invalid", () => {
  for (const code of ["CHANGED", "conflict", undefined]) {
    assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response: { code, stored: 0 } })), invalid);
  }
});

test("a rejection that carries a receiptId is not a rejection", () => {
  for (const receiptId of ["RV1", "", null]) {
    const response = { code: "CONFLICT", stored: 0, receiptId };
    assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response })), invalid);
  }
});

test("a rejection that names another site or request number is invalid", () => {
  for (const other of [{ site: "SOCIAL" }, { requestId: "QV2" }, { site: null }]) {
    const response = { code: "CONFLICT", stored: 0, ...other };
    assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response })), invalid);
  }
});

test("a rejection for a disagreeing or unsent attempt is invalid", () => {
  const response = { code: "CONFLICT", stored: 0 };
  assert.deepStrictEqual(judgeWriteOutcome(baseInput({ attempt: { ...record, requestId: "OTHER" }, response })), invalid);
  assert.deepStrictEqual(judgeWriteOutcome(baseInput({ attempted: false, response })), invalid);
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

// Writes other than a report (HASH, PROTECT, CANCEL).

/** The base input for another purpose, with a receipt carrying RESOLVED. */
function writeInput(purpose: string, extra: Record<string, unknown> = {}, target = "VIDEO/51") {
  return baseInput({ attempt: { ...record, purpose, target }, response: { ...receipt, code: "RESOLVED", ...extra } });
}

const resolved = { ...receipt, code: "RESOLVED" };

test("a RESOLVED first receipt of a hash submission is confirmed", () => {
  const input = writeInput("HASH", { registration: "Z1", enabled: true });
  assert.deepStrictEqual(judgeWriteOutcome(input), { response: resolved });
});

test("a hash, protect or cancel receipt whose code is PENDING is invalid", () => {
  for (const [purpose, enabled] of [["HASH", undefined], ["PROTECT", true], ["CANCEL", false]] as const) {
    const input = writeInput(purpose, { code: "PENDING", registration: "Z1", enabled }, "Z1");
    assert.deepStrictEqual(judgeWriteOutcome(input), invalid);
  }
});

test("a protect receipt keeps registration and enabled true", () => {
  const input = writeInput("PROTECT", { registration: "Z1", enabled: true, token: "secret" });
  assert.deepStrictEqual(judgeWriteOutcome(input), { response: { ...resolved, registration: "Z1", enabled: true } });
});

test("a cancel receipt for the attempted registration keeps registration and enabled false", () => {
  const input = writeInput("CANCEL", { registration: "Z1", enabled: false }, "Z1");
  assert.deepStrictEqual(judgeWriteOutcome(input), { response: { ...resolved, registration: "Z1", enabled: false } });
});

test("a protect or cancel receipt without a usable registration or enabled is invalid", () => {
  for (const [purpose, enabled] of [["PROTECT", true], ["CANCEL", false]] as const) {
    for (const registration of [undefined, "", "  ", 1]) {
      assert.deepStrictEqual(judgeWriteOutcome(writeInput(purpose, { registration, enabled }, "Z1")), invalid);
    }
    for (const wrong of [undefined, null, !enabled, String(enabled), Number(enabled)]) {
      assert.deepStrictEqual(judgeWriteOutcome(writeInput(purpose, { registration: "Z1", enabled: wrong }, "Z1")), invalid);
    }
  }
});

test("a cancel receipt for another registration than the target is invalid", () => {
  const input = writeInput("CANCEL", { registration: "Z2", enabled: false }, "Z1");
  assert.deepStrictEqual(judgeWriteOutcome(input), invalid);
});

test("a hash, protect or cancel attempt without a response stays unknown with its request number", () => {
  for (const purpose of ["HASH", "PROTECT", "CANCEL"]) {
    const attempt = { ...record, purpose };
    assert.deepStrictEqual(judgeWriteOutcome(baseInput({ attempt, response: null })), { ...unknown, attempt });
  }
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
  for (const attempt of [{ ...record, purpose: "STATUS" }, { ...record, purpose: "toString" }, { ...record, site: "SOCIAL" }]) {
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

test("an array or class instance is not read as the input, the record or the response", () => {
  class Box {
    constructor(fields: object) {
      Object.assign(this, fields);
    }
  }
  const rejection = { code: "CONFLICT", stored: 0 };
  for (const wrap of [(fields: object) => new Box(fields), (fields: object) => Object.assign([], fields)]) {
    assert.deepStrictEqual(judgeWriteOutcome(wrap(baseInput())), invalid);
    assert.deepStrictEqual(judgeWriteOutcome(baseInput({ attempt: wrap(record), response: null })), invalid);
    assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response: wrap(receipt) })), invalid);
    assert.deepStrictEqual(judgeWriteOutcome(baseInput({ response: wrap(rejection) })), invalid);
  }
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
