import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeWriteOutcome } from "../../runtime/outcome/judge-write-outcome.ts";
import { updateCard } from "./update-card.ts";

const numbers = Array.from({ length: 10 }, (_, index) => `QV${index + 1}`);
const attempts = numbers.map((requestId) => ({
  caseId: "C6", site: "VIDEO", account: "U1", purpose: "REPORT", target: "VIDEO/51", requestId,
}));
const receipt = (requestId: string) => ({ site: "VIDEO", requestId, receiptId: `R-${requestId}`, code: "PENDING", revision: 1 });

/** R10's judgment of one attempt with `response`, put on a card holding `entries`. */
function put(entries: unknown, requestId: string, response: unknown) {
  const attempt = attempts.find((one) => one.requestId === requestId);
  const outcome = judgeWriteOutcome({ attempt, site: "VIDEO", requestId, attempted: true, response });
  const card = updateCard({ caseId: "C6", accountVerified: true, entries, attempts, sites: ["VIDEO"], waiting: [], ...outcome });
  assert.ok("entries" in card);
  return card.entries;
}

/** The send counts of the report on `entries`. */
function sends(entries: unknown, sent: unknown = attempts) {
  const result = updateCard({ caseId: "C6", entries, investigation: [], attempts: sent });
  assert.ok("report" in result, JSON.stringify(result));
  return result.report.sends;
}

/** Ten reports: seven received, one rejected, two with no reply. */
function tenReports() {
  let entries: unknown = [];
  for (const id of numbers.slice(0, 7)) entries = put(entries, id, receipt(id));
  entries = put(entries, "QV8", { code: "CONFLICT", stored: 0 });
  entries = put(entries, "QV9", null);
  return put(entries, "QV10", null);
}

const counts = (sent: number, confirmed: number, rejected: number, unknown: number) => ({ sent, confirmed, rejected, unknown });

test("ten sent: the same receipt of an unknown one, taken twice, only moves it to confirmed", () => {
  const before = tenReports();
  assert.deepStrictEqual(sends(before), { REPORT: counts(10, 7, 1, 2) });

  const once = put(before, "QV9", receipt("QV9"));
  const twice = put(once, "QV9", receipt("QV9"));

  assert.deepStrictEqual(sends(once), { REPORT: counts(10, 8, 1, 1) });
  assert.deepStrictEqual(sends(twice), { REPORT: counts(10, 8, 1, 1) });
});

test("each kind of write is counted apart, a pair given twice is one, and one with no result is unknown", () => {
  const sent = ["REPORT", "HASH", "PROTECT", "CANCEL"].map((purpose) => ({ site: "SOCIAL", requestId: purpose, purpose }));
  const one = counts(1, 0, 0, 1);

  assert.deepStrictEqual(sends([], [...sent, sent[0]]), { REPORT: one, HASH: one, PROTECT: one, CANCEL: one });
});

test("a report with no attempts given counts no sends", () => {
  const result = updateCard({ entries: [], investigation: [] });
  assert.ok("report" in result);
  assert.strictEqual("sends" in result.report, false);
});

test("attempts that cannot be counted refuse the report", () => {
  const sent = { site: "VIDEO", requestId: "QV1", purpose: "REPORT" };
  for (const [entries, broken] of [
    [[], [{ site: "VIDEO", requestId: "QV1" }]],
    [[], [{ ...sent, purpose: "STATUS" }]],
    [[], [sent, { ...sent, purpose: "HASH" }]],
    [[], null],
    [[receipt("QV2")], [sent]],
  ]) {
    const result = updateCard({ caseId: "C6", entries, investigation: [], attempts: broken });
    assert.deepStrictEqual(result, { state: "INVALID" }, JSON.stringify(broken));
  }
});
