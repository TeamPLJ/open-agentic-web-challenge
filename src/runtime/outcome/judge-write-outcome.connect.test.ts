import assert from "node:assert/strict";
import { test } from "node:test";
import { updateCard } from "../../desk/card/update-card.ts";
import { judgeWriteOutcome } from "./judge-write-outcome.ts";

// The caller puts only a confirmed receipt, an unknown outcome or a rejection on the card.
// It does not put INVALID on it (nothing was judged) or UNSENT (nothing was sent).

const attempt = { caseId: "C6", site: "VIDEO", account: "U1", purpose: "REPORT", target: "VIDEO/51", requestId: "QV1" };
const pair = { site: "VIDEO", requestId: "QV1" };
const receipt = { site: "VIDEO", requestId: "QV1", receiptId: "RV1", code: "PENDING", revision: 1 };

/** An earlier report of this case that the card already holds. */
const earlier = { site: "VIDEO", requestId: "QV0", receiptId: "RV0", code: "PENDING", revision: 1 };

/** R10's judgment of the attempt, given the response of its call. */
function judge(response: unknown) {
  return judgeWriteOutcome({ attempt, site: "VIDEO", requestId: "QV1", attempted: true, response });
}

/** The judgment put on the card as it is, with no field renamed, added or removed. */
function put(outcome: ReturnType<typeof judge>, entries: unknown = []) {
  const attempts = [{ site: "VIDEO", requestId: "QV0" }, pair];
  return updateCard({ caseId: "C6", accountVerified: true, entries, attempts, sites: ["VIDEO"], waiting: [], ...outcome });
}

/** The card holding `entries`. */
function card(...entries: unknown[]) {
  return { caseId: "C6", entries, waiting: [], deletionVerified: false };
}

test("a confirmed receipt becomes one receipt entry", () => {
  assert.deepStrictEqual(put(judge({ ...receipt })), card(receipt));
});

test("an unknown outcome stays on the card with no receipt", () => {
  assert.deepStrictEqual(put(judge(null)), card({ ...pair, code: "UNKNOWN_OUTCOME", revision: 0 }));
});

test("the receipt of an unknown number, put in twice, stays one entry", () => {
  const unknown = put(judge(null));
  assert.ok("entries" in unknown);

  const first = put(judge({ ...receipt }), unknown.entries);
  assert.ok("entries" in first);
  assert.deepStrictEqual(first, card(receipt));

  assert.deepStrictEqual(put(judge({ ...receipt }), first.entries), card(receipt));
});

test("a rejection is kept under its number with its code and removes no entry", () => {
  const result = put(judge({ code: "CONFLICT", stored: 0 }), [earlier]);

  assert.deepStrictEqual(result, { ...card(earlier, { ...pair, code: "REJECTED", rejectCode: "CONFLICT", revision: 0 }), state: "REJECTED", code: "CONFLICT", requests: [pair], write: false });
});
