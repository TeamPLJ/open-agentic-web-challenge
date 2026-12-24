import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeEntry, REJECT_CODES, type Entry } from "./entry.ts";
import { updateCard } from "./update-card.ts";

const pair = { site: "SOCIAL", requestId: "Q1" };
const unknown: Entry = { ...pair, code: "UNKNOWN_OUTCOME", revision: 0 };
const receipt: Entry = { ...pair, code: "PENDING", revision: 1, receiptId: "R1" };
const invalid = { state: "INVALID" };
const report = (entries: unknown[], attempts?: unknown[]) => updateCard({ investigation: [], entries, attempts });

test("direct rejection reasons survive the report without raw fields or a fabricated receipt", () => {
  assert.deepEqual(REJECT_CODES, ["IN_PROGRESS", "CONFLICT", "INVALID", "NOT_FOUND"]);
  for (const rejectCode of REJECT_CODES) {
    const row = { ...pair, code: "REJECTED", rejectCode };
    const result = report([{ ...row, revision: 0, raw: "private" }]);
    assert.ok("report" in result);
    assert.deepEqual(result.report.receipts, [row]);
  }
});

for (const [rejectCode, purpose] of [
  ["NOT_ACCEPTED_FINAL", "REPORT"],
  ["CANCEL_NOT_PROCESSED_FINAL", "CANCEL"],
] as const) {
  const final: Entry = { ...unknown, code: "REJECTED", rejectCode };
  const attempt = { ...pair, purpose };

  test(rejectCode + " closes one unknown and never reopens or replaces a receipt", () => {
    const closed = mergeEntry([unknown], final);
    assert.deepEqual(closed, [final]);
    assert.deepEqual(mergeEntry(closed, final), closed);
    assert.deepEqual(mergeEntry(closed, unknown), closed);
    assert.deepEqual(mergeEntry([receipt], final), [receipt]);
    assert.equal(mergeEntry(closed, receipt), undefined);
    const result = report(closed, [attempt, attempt]);
    assert.ok("report" in result);
    assert.deepEqual(result.report.receipts, [{ ...pair, code: "REJECTED", rejectCode }]);
    assert.deepEqual(result.report.sends, { [purpose]: { sent: 1, confirmed: 0, rejected: 1, unknown: 0 } });
  });

  test(rejectCode + " requires the matching purpose, no receipt and revision zero", () => {
    assert.deepEqual(report([final]), invalid);
    for (const other of ["REPORT", "CANCEL", "PROTECT", "HASH"]) {
      if (other === purpose) continue;
      const wrong = { ...pair, purpose: other };
      assert.deepEqual(report([final], [wrong]), invalid);
      assert.deepEqual(report([final], [attempt, wrong]), invalid);
    }
    for (const broken of [{ ...final, receiptId: "R1" }, { ...final, revision: 1 }]) {
      assert.deepEqual(report([broken], [attempt]), invalid);
      assert.equal(mergeEntry([], broken), undefined);
    }
  });

  test(rejectCode + " cannot enter via a direct reply", () => {
    const card = { caseId: "C6", accountVerified: true, sites: [pair.site], waiting: [],
      entries: [unknown], attempts: [attempt], requests: [pair] };
    assert.deepEqual(updateCard({ ...card, state: "REJECTED", code: rejectCode }), invalid);
    assert.deepEqual(updateCard({ ...card, response: { ...pair, code: rejectCode } }), invalid);
    assert.deepEqual(updateCard({ ...card, response: final }), invalid);
  });
}

test("a conflicting final status cannot change the purpose of a closed number", () => {
  const final: Entry = { ...unknown, code: "REJECTED", rejectCode: "NOT_ACCEPTED_FINAL" };
  assert.equal(mergeEntry([final], { ...final, rejectCode: "CANCEL_NOT_PROCESSED_FINAL" }), undefined);
});
