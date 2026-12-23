import assert from "node:assert/strict";
import { test } from "node:test";
import { updateCard } from "./update-card.ts";

const PAIR = { site: "VIDEO", requestId: "QV1" };
const PENDING = { ...PAIR, receiptId: "RV1", code: "PENDING", revision: 1 };
const UNKNOWN = { ...PAIR, code: "UNKNOWN_OUTCOME", revision: 0 };

/** Issue #18's base input (case 1) with no response: the values cases 5 and 9-14 share. */
function input(overrides: Record<string, unknown> = {}) {
  return {
    caseId: "C6",
    entries: [],
    attempts: [PAIR],
    response: null as unknown,
    sites: ["SOCIAL", "VIDEO"],
    accountVerified: true,
    waiting: ["VIDEO/52"],
    requests: [PAIR],
    ...overrides,
  };
}

/** The card issue #18 expects, holding `entries`. */
function card(...entries: object[]) {
  return { caseId: "C6", entries, waiting: ["VIDEO/52"], deletionVerified: false };
}

const INVALID = { state: "INVALID" };

test("case 5: a lost response is put on the card as an unknown outcome", () => {
  assert.deepStrictEqual(updateCard(input({ state: "UNKNOWN_OUTCOME" })), card(UNKNOWN));
});

test("case 8: an unknown outcome that comes with a response is refused", () => {
  assert.deepStrictEqual(updateCard(input({ state: "UNKNOWN_OUTCOME", response: PENDING })), INVALID);
});

test("a result without a receipt takes no response, whether it is null or absent", () => {
  const { response: _, ...absent } = input({ state: "UNKNOWN_OUTCOME" });
  assert.deepStrictEqual(updateCard(absent), card(UNKNOWN));
  assert.deepStrictEqual(updateCard(input({ state: "UNKNOWN_OUTCOME", response: "lost" })), INVALID);
});

test("a result without a receipt needs exactly one pair, attempted and on an allowed site", () => {
  const second = { site: "VIDEO", requestId: "QV2" };
  for (const broken of [
    { requests: undefined },
    { requests: PAIR },
    { requests: [] },
    { requests: [PAIR, second], attempts: [PAIR, second] },
    { requests: [second] },
    { requests: [{ site: "VIDEO" }] },
    { sites: ["SOCIAL"] },
  ]) {
    assert.deepStrictEqual(updateCard(input({ state: "UNKNOWN_OUTCOME", ...broken })), INVALID, JSON.stringify(broken));
  }
});

test("an unknown outcome does not cover a receipt, and a later receipt replaces it", () => {
  assert.deepStrictEqual(updateCard(input({ state: "UNKNOWN_OUTCOME", entries: [PENDING] })), card(PENDING));
  const lost = updateCard(input({ state: "UNKNOWN_OUTCOME" }));
  assert.ok("entries" in lost);
  assert.deepStrictEqual(updateCard(input({ entries: lost.entries, response: PENDING })), card(PENDING));
});

/** The card of a result with no receipt, with what to check next. */
function unwritten(state: string, code: string, ...entries: object[]) {
  return { ...card(...entries), state, code, requests: [PAIR], write: false };
}

/** The entry a rejected attempt leaves. */
const rejected = (rejectCode: string) => ({ ...PAIR, code: "REJECTED", rejectCode, revision: 0 });

for (const [number, code] of [[9, "IN_PROGRESS"], [10, "CONFLICT"], [11, "INVALID"], [12, "NOT_FOUND"]] as const) {
  test(`case ${number}: a write rejected with ${code} is kept under its number, with no receipt`, () => {
    const result = updateCard(input({ state: "REJECTED", code, write: false }));
    assert.deepStrictEqual(result, unwritten("REJECTED", code, rejected(code)));
  });
}

test("a rejection keeps the stored entries as they are", () => {
  const result = updateCard(input({ state: "REJECTED", code: "CONFLICT", entries: [PENDING] }));
  assert.deepStrictEqual(result, { ...unwritten("REJECTED", "CONFLICT"), entries: [PENDING] });
});

test("a rejection does not cover an open or received number; a later unknown or receipt replaces it", () => {
  const rejection = { state: "REJECTED", code: "IN_PROGRESS" };
  assert.deepStrictEqual(updateCard(input({ ...rejection, entries: [UNKNOWN] })), unwritten("REJECTED", "IN_PROGRESS", UNKNOWN));

  const entries = [rejected("CONFLICT")];
  assert.deepStrictEqual(updateCard(input({ ...rejection, entries })), unwritten("REJECTED", "IN_PROGRESS", ...entries));
  assert.deepStrictEqual(updateCard(input({ state: "UNKNOWN_OUTCOME", entries })), card(UNKNOWN));
  assert.deepStrictEqual(updateCard(input({ entries, response: PENDING })), card(PENDING));
});

test("a stored rejection needs a known reject code, no receipt and revision 0", () => {
  for (const broken of [{ rejectCode: undefined }, { rejectCode: "PENDING" }, { receiptId: "RV1" }, { revision: 1 }]) {
    const entries = [{ ...rejected("CONFLICT"), ...broken }];
    assert.deepStrictEqual(updateCard(input({ entries, response: PENDING })), INVALID, JSON.stringify(broken));
  }
});

test("a rejection needs a known code, no response and an attempted pair", () => {
  for (const broken of [
    { code: undefined },
    { code: "LOOKUP_FAILED" },
    { code: "PENDING" },
    { response: PENDING },
    { lookupCode: "NOT_FOUND" },
    { requests: [] },
    { attempts: [] },
  ]) {
    const result = updateCard(input({ state: "REJECTED", code: "CONFLICT", ...broken }));
    assert.deepStrictEqual(result, INVALID, JSON.stringify(broken));
  }
});

test("only the pair's own keys come back in `requests`", () => {
  const requests = [{ ...PAIR, body: "text" }];
  const result = updateCard(input({ state: "REJECTED", code: "CONFLICT", requests }));
  assert.deepStrictEqual(result, unwritten("REJECTED", "CONFLICT", rejected("CONFLICT")));
});

test("case 13: a request number that is not found asks for the account to be checked", () => {
  assert.deepStrictEqual(updateCard(input({ lookupCode: "NOT_FOUND" })), unwritten("VERIFY_ACCOUNT", "NOT_FOUND"));
});

test("case 14: a lookup that failed can be tried again", () => {
  const result = updateCard(input({ lookupCode: "LOOKUP_FAILED" }));
  assert.deepStrictEqual(result, unwritten("RETRY_CHECK", "LOOKUP_FAILED"));
});

test("an unknown state or lookup code, or two results at once, is refused", () => {
  for (const broken of [
    { state: "DONE" },
    { state: "VERIFY_ACCOUNT" },
    { lookupCode: "TIMEOUT" },
    { lookupCode: "toString" },
    { lookupCode: "NOT_FOUND", state: "UNKNOWN_OUTCOME" },
    { lookupCode: "NOT_FOUND", response: PENDING },
    { lookupCode: "NOT_FOUND", requests: [] },
  ]) {
    assert.deepStrictEqual(updateCard(input(broken)), INVALID, JSON.stringify(broken));
  }
});
