import assert from "node:assert/strict";
import { test } from "node:test";
import { updateCard } from "./update-card.ts";

const PAIR = { site: "VIDEO", requestId: "QV1" };
const PENDING = { ...PAIR, receiptId: "RV1", code: "PENDING", revision: 1 };

/** Issue #18's base input (case 1), with top-level values replaced. */
function input(overrides: Record<string, unknown> = {}) {
  return {
    caseId: "C6",
    entries: [],
    attempts: [PAIR],
    response: PENDING,
    sites: ["SOCIAL", "VIDEO"],
    accountVerified: true,
    waiting: ["VIDEO/52"],
    ...overrides,
  };
}

/** The card issue #18 expects, holding `entries`. */
function card(...entries: object[]) {
  return { caseId: "C6", entries, waiting: ["VIDEO/52"], deletionVerified: false };
}

const INVALID = { state: "INVALID" };

test("case 1: the receipt of an attempted pair is put on the card", () => {
  assert.deepStrictEqual(updateCard(input()), card(PENDING));
});

test("case 2: nothing is put on the card of an account that is not verified", () => {
  assert.deepStrictEqual(updateCard(input({ accountVerified: false })), INVALID);
  assert.deepStrictEqual(updateCard(input({ accountVerified: "false" })), INVALID);
});

test("case 7: a request number that was never attempted is refused", () => {
  assert.deepStrictEqual(updateCard(input({ response: { ...PENDING, requestId: "NEW" } })), INVALID);
});

test("a pair of a site that is not allowed is refused", () => {
  assert.deepStrictEqual(updateCard(input({ sites: ["SOCIAL"] })), INVALID);
});

const STORED_NEED_INFO = { ...PENDING, code: "NEED_INFO", revision: 2, service: "VIDEO", postId: "51", missing: ["description"] };

test("case 3: another receipt for the same pair is refused, whatever its revision", () => {
  const stored = [PENDING];
  assert.deepStrictEqual(
    updateCard(input({ entries: stored, response: { ...PENDING, receiptId: "ZZZ", revision: 2 } })),
    INVALID,
  );
  assert.deepStrictEqual(
    updateCard(input({ entries: [STORED_NEED_INFO], response: { ...PENDING, receiptId: "ZZZ" } })),
    INVALID,
  );
});

test("case 4: a late response leaves the stored entry and what it asks for", () => {
  assert.deepStrictEqual(updateCard(input({ entries: [STORED_NEED_INFO] })), card(STORED_NEED_INFO));
});

test("the same revision leaves the stored entry", () => {
  const response = { ...PENDING, code: "RESOLVED" };
  assert.deepStrictEqual(updateCard(input({ entries: [PENDING], response })), card(PENDING));
});

test("case 6: a receipt replaces the unknown outcome of its pair", () => {
  const unknown = { ...PAIR, code: "UNKNOWN_OUTCOME", revision: 0 };
  assert.deepStrictEqual(updateCard(input({ entries: [unknown] })), card(PENDING));
});

test("case 15: a higher revision replaces the whole entry", () => {
  assert.deepStrictEqual(
    updateCard(input({ entries: [PENDING], response: STORED_NEED_INFO })),
    card(STORED_NEED_INFO),
  );
});

test("a new pair goes after the stored ones, which need not be attempted now", () => {
  const earlier = { site: "SOCIAL", requestId: "QF", receiptId: "RF", code: "RESOLVED", revision: 1 };
  assert.deepStrictEqual(updateCard(input({ entries: [earlier] })), card(earlier, PENDING));
});

const NEED_INFO = { ...STORED_NEED_INFO, revision: 1 };

test("case 16: NEED_INFO without the post and its fields is refused", () => {
  assert.deepStrictEqual(updateCard(input({ response: { ...PENDING, code: "NEED_INFO" } })), INVALID);
});

test("NEED_INFO needs a service of its site, a post number and known field names", () => {
  for (const broken of [
    { service: undefined },
    { service: "SOCIAL" },
    { postId: undefined },
    { postId: "a b" },
    { missing: [] },
    { missing: "description" },
    { missing: ["description", "address"] },
  ]) {
    assert.deepStrictEqual(updateCard(input({ response: { ...NEED_INFO, ...broken } })), INVALID, JSON.stringify(broken));
  }
});

test("every field name a form can miss is accepted", () => {
  const missing = [
    "capacity", "description", "timeRange", "position", "medium", "change", "displayName",
    "profile", "userName", "relationship", "subject", "kind", "consent", "ageAtCreation",
  ];
  const response = { ...NEED_INFO, missing };
  assert.deepStrictEqual(updateCard(input({ response })), card(response));
});

test("only the receipt codes are taken from a response", () => {
  for (const code of ["RESOLVED", "DECLINED", "NO_ACTION"]) {
    const response = { ...PENDING, code };
    assert.deepStrictEqual(updateCard(input({ response })), card(response));
  }
  for (const code of ["DELETED", "UNKNOWN_OUTCOME", "REJECTED"]) {
    assert.deepStrictEqual(updateCard(input({ response: { ...PENDING, code } })), INVALID, code);
  }
});

test("a response needs a receipt number and a positive revision", () => {
  for (const broken of [{ receiptId: undefined }, { receiptId: " " }, { revision: 0 }, { revision: 1.5 }, { revision: "1" }]) {
    assert.deepStrictEqual(updateCard(input({ response: { ...PENDING, ...broken } })), INVALID, JSON.stringify(broken));
  }
});

const SENSITIVE = { body: "text", photo: "bytes", registration: "R", enabled: true };

test("the card keeps only the allowed keys of new and stored entries", () => {
  const earlier = { site: "SOCIAL", requestId: "QF", receiptId: "RF", code: "RESOLVED", revision: 1 };
  const result = updateCard(
    input({ entries: [{ ...earlier, ...SENSITIVE, missing: ["description"] }], response: { ...PENDING, ...SENSITIVE } }),
  );
  assert.deepStrictEqual(result, card(earlier, PENDING));
});

test("another code keeps the post only when both its service and number can be read", () => {
  const located = { ...PENDING, service: "VIDEO", postId: "51" };
  assert.deepStrictEqual(updateCard(input({ response: located })), card(located));
  for (const broken of [{ service: "SOCIAL" }, { postId: "a b" }]) {
    assert.deepStrictEqual(updateCard(input({ response: { ...located, ...broken } })), card(PENDING));
  }
});

test("a stored entry that cannot be read, or a pair stored twice, is refused", () => {
  for (const entries of [
    [{ ...PENDING, code: "DELETED" }],
    [{ ...PAIR, code: "UNKNOWN_OUTCOME", revision: 1 }],
    [{ ...PENDING, code: "UNKNOWN_OUTCOME", revision: 0 }],
    [{ ...STORED_NEED_INFO, missing: undefined }],
    [PENDING, PENDING],
  ]) {
    assert.deepStrictEqual(updateCard(input({ entries })), INVALID, JSON.stringify(entries));
  }
});

test("a response that comes with a state or a lookup code is refused", () => {
  assert.deepStrictEqual(updateCard(input({ state: "UNKNOWN_OUTCOME", requests: [PAIR] })), INVALID);
  assert.deepStrictEqual(updateCard(input({ lookupCode: "NOT_FOUND" })), INVALID);
});

test("a waiting list that is not a list of targets is refused", () => {
  assert.deepStrictEqual(updateCard(input({ waiting: "VIDEO/52" })), INVALID);
});

test("an input without a response is INVALID, not an exception", () => {
  for (const broken of [null, 1, {}, input({ response: null }), input({ entries: undefined })]) {
    assert.deepStrictEqual(updateCard(broken), INVALID);
  }
});
