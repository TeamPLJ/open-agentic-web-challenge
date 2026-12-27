import assert from "node:assert/strict";
import { test } from "node:test";
import { caseReport } from "./case-report.ts";
import type { Entry } from "./entry.ts";

const account = "U1", space = 1, caseId = "C6";
const pair = (n: number) => ({ requestId: "Q" + n, site: "VIDEO" });
const sent = (n: number, purpose = "REPORT") => ({ space, attempt: { ...pair(n), caseId, account, purpose,
  target: purpose === "CANCEL" ? "Z1" : "VIDEO/51" } });
const receipt = (n: number): Entry => ({ ...pair(n), receiptId: "R" + n, code: "PENDING", revision: 1 });
const unknown = (n: number): Entry => ({ ...pair(n), code: "UNKNOWN_OUTCOME", revision: 0 });
function setup() {
  let owner = { account, space };
  const book = caseReport(caseId, () => owner);
  book.bind("VIDEO");
  book.bind("SOCIAL");
  function read() {
    const view = book.snapshot();
    assert.ok("report" in view);
    return view;
  }
  return { book, read, switchTo(value: typeof owner) { owner = value; } };
}

for (const final of [true, false]) test("ten writes: a repeated late " + (final ? "refusal" : "receipt") + " moves one row", () => {
  const { book, read } = setup();
  for (let n = 1; n <= 10; n++) {
    book.observe(sent(n));
    if (n <= 7) book.observe(sent(n), { entry: receipt(n) });
  }
  book.observe(sent(8), { entry: { ...unknown(8), code: "REJECTED", rejectCode: "CONFLICT" } });
  assert.deepEqual(read().report.sends?.REPORT, { sent: 10, confirmed: 7, rejected: 1, unknown: 2 });
  for (let i = 0; i < 2; i++) book.observe(sent(9), { entry: final ?
    { ...unknown(9), code: "REJECTED", rejectCode: "NOT_ACCEPTED_FINAL" } : receipt(9) });
  book.observe(sent(9), { entry: unknown(9) });
  assert.deepEqual(read().report.sends?.REPORT, { sent: 10, confirmed: final ? 7 : 8, rejected: final ? 2 : 1, unknown: 1 });
});

test("one post with two reasons, no draft, never ready or counted twice", () => {
  const { book, read } = setup();
  const row = { site: "VIDEO", target: "VIDEO/51", outcome: "READY", reasonCode: "DRAFT_PREPARED" } as const;
  book.review([{ ...row, reasons: ["NCII"] }, { ...row, reasons: ["SYNTHETIC", "private"] }]);
  assert.deepEqual(read().report.counts, { HELD: 1 });
  assert.deepEqual(read().details.reasons, [{ target: row.target, reasons: ["NCII", "SYNTHETIC"] }]);
});

test("site, owner, case, generation and end bound the report", () => {
  const { book, read, switchTo } = setup();
  book.observe(sent(1));
  book.observe({ space, attempt: { ...sent(1).attempt, target: "PROFILE/17", site: "SOCIAL" } });
  for (const patch of [{ account: "U2" }, { caseId: "C7" }])
    assert.equal(book.observe({ space, attempt: { ...sent(2).attempt, ...patch } }), false);
  assert.equal(book.observe({ ...sent(3), space: 2 }), false);
  assert.equal(read().report.sends?.REPORT?.sent, 2);
  for (const next of [{ account: "U2", space }, { account, space: 2 }]) {
    switchTo(next);
    assert.deepEqual(book.snapshot(), { state: "HIDDEN" });
    assert.equal(book.observe(sent(1), { entry: receipt(1) }), false);
  }
  switchTo({ account, space });
  assert.equal(read().report.sends?.REPORT?.confirmed, 0);
  book.end();
  assert.equal(book.observe(sent(1)), false);
  assert.deepEqual(book.snapshot(), { state: "HIDDEN" });
});

test("a delayed, conflicting or failed status cannot erase a receipt or confirm deletion", () => {
  const { book, read } = setup();
  const entry: Entry = { ...receipt(1), revision: 4, code: "DECLINED" };
  book.observe(sent(1), { entry });
  book.observe(sent(1), { entry: receipt(1) });
  book.observe(sent(1), { entry: { ...entry, receiptId: "Other" } });
  book.observe(sent(1), { entry: { ...entry, code: "RESOLVED" } });
  assert.equal(read().details.rows[0].check, "RECHECK");
  book.observe(sent(1), { entry }, "FAILED");
  assert.equal(read().details.rows[0].check, "FAILED");
  assert.equal(read().report.receipts[0].code, "DECLINED");
  assert.equal(read().report.sends?.REPORT?.confirmed, 1);
  assert.equal(read().deletionVerified, false);
});

test("a cancellation changes neither the enrollment receipt nor the report count", () => {
  const { book, read } = setup();
  book.observe(sent(1, "PROTECT"), { entry: { ...receipt(1), code: "RESOLVED" } });
  const qc = sent(2, "CANCEL");
  book.observe(qc, { entry: unknown(2), progress: "AWAITING_CLOSE", expiresAt: 120000 });
  assert.equal(read().report.sends?.CANCEL?.unknown, 1);
  book.observe(qc, { entry: { ...unknown(2), code: "REJECTED", rejectCode: "CANCEL_NOT_PROCESSED_FINAL" } });
  assert.equal(read().report.sends?.PROTECT?.confirmed, 1);
  assert.equal(read().report.sends?.CANCEL?.rejected, 1);
  assert.equal(read().report.sends?.REPORT, undefined);
  assert.deepEqual(read().details.protections, []);
});

test("ambiguous purpose or unbound reply prevents a partial report", () => {
  for (const broken of [true, false]) {
    const { book } = setup();
    book.observe(sent(1));
    if (broken) book.observe(sent(1, "HASH"));
    else book.observe(sent(1), { entry: receipt(2) });
    assert.deepEqual(book.snapshot(), { state: "INVALID" });
  }
});

test("verified QC closes a pending QP without borrowing a registration version, including a new tab", () => {
  const scope = { site: "VIDEO" as const, caseId, account, space };
  const identity = { site: scope.site, registration: "Z1", requestId: "QP", receiptId: "RP" };
  for (const existing of [false, true]) {
    const { book, read } = setup();
    if (existing) {
      book.protection(scope, { ...identity, version: 4, state: "PENDING" });
      book.protection(scope, { ...identity, version: 3, state: "ACTIVE" });
      book.protection(scope, { ...identity, receiptId: "different", state: "CANCELLED" });
      assert.equal(read().details.protections[0].state, "PENDING");
    }
    book.protection(scope, { ...identity, state: "CANCELLED" });
    book.protection(scope, { ...identity, version: 5, state: "ACTIVE" });
    assert.deepEqual(read().details.protections, [{ ...identity, state: "CANCELLED" }]);
    assert.deepEqual(read().report.sends, {});
  }
});

test("a failed check does not replace the last result", () => {
  const { book, read } = setup();
  book.observe(sent(1), { entry: receipt(1) });
  book.markFailed(sent(1));
  assert.equal(read().report.sends?.REPORT?.confirmed, 1);
  assert.equal(read().details.rows[0].check, "FAILED");
});

test("the screen scopes assessments, reasons, protection and counts before and after a redraw", () => {
  const frame = { account, space };
  const weave = { account: "U2", space: 2 };
  let login: typeof weave | undefined = weave;
  const book = caseReport(caseId, site => site === "VIDEO" ? frame : login);
  assert.ok(book.bind("VIDEO") && book.bind("SOCIAL"));
  const scope = { ...weave, caseId, site: "SOCIAL" as const };
  const hidden = { site: scope.site, target: "PROFILE/17", outcome: "HELD" as const, reasonCode: "NO_EVIDENCE", reasons: ["NCII"] };
  const active = { site: "VIDEO", target: "VIDEO/51", outcome: "WAITING", reasonCode: "MISSING_FIELDS" } as const;
  book.review([hidden, active]);
  book.protection(scope, { site: scope.site, registration: "Z1", requestId: "QP", receiptId: "RP", state: "ACTIVE", version: 1 });
  const attempt = { ...scope, purpose: "PROTECT", target: "Z1", requestId: "QP" };
  assert.ok(book.observe({ attempt, space: weave.space }));
  assert.ok(book.observe(sent(1), { entry: receipt(1) }));
  login = undefined;
  assert.deepEqual(book.snapshot(), { state: "HIDDEN" });
  const view = book.screenSnapshot();
  assert.ok("report" in view && view.partial);
  assert.deepEqual(view.report.items, [{ target: "VIDEO/51", outcome: "WAITING", reasonCode: "MISSING_FIELDS" }]);
  assert.deepEqual(view.report.counts, { WAITING: 1 });
  assert.deepEqual(view.report.sends, { REPORT: { sent: 1, confirmed: 1, rejected: 0, unknown: 0 } });
  assert.deepEqual(view.details.protections, []);
  assert.deepEqual(view.details.reasons, [{ target: active.target, reasons: [] }]);
  assert.doesNotMatch(JSON.stringify(view), /SOCIAL|PROFILE|NCII|QP|RP|Z1/);
  book.review([hidden, { ...active, outcome: "HELD", reasonCode: "DRAFT_NOT_READY" }]);
  const changed = book.screenSnapshot();
  assert.ok("report" in changed);
  assert.deepEqual(changed.report.counts, { HELD: 1 });
  assert.equal(book.observe({ attempt, space: weave.space }), false);
  login = weave;
  const back = book.snapshot();
  assert.ok("report" in back);
  assert.equal(back.report.sends?.PROTECT?.sent, 1);
  assert.equal(back.details.protections.length, 1);
  assert.doesNotMatch(JSON.stringify(back), /PROFILE|NCII/);
  book.end();
  assert.deepEqual(book.screenSnapshot(), { state: "HIDDEN" });
});

test("partial display cannot bypass conflicting attempts or reveal data with no verified owner", () => {
  let frame = true, weave = true;
  const book = caseReport(caseId, site => (site === "VIDEO" ? frame : weave) ? { account, space } : undefined);
  assert.ok(book.bind("VIDEO") && book.bind("SOCIAL"));
  book.observe(sent(1));
  book.observe(sent(1, "HASH"));
  frame = false;
  assert.deepEqual(book.screenSnapshot(), { state: "INVALID" });
  weave = false;
  assert.deepEqual(book.screenSnapshot(), { state: "HIDDEN" });
});
