import assert from "node:assert/strict";
import { test } from "node:test";
import { createChatSession } from "./session.ts";

/** A session whose R04 and R05 must not be called: showing a report calls neither. */
function open() {
  const calls: unknown[] = [];
  const session = createChatSession({
    runAgent: async (input) => void calls.push(input),
    configureModel: (input) => {
      calls.push(input);
      return { route: "fake", ready: true };
    },
  });
  return { session, calls };
}

const item = (target: string, outcome: string, reasonCode: string) => ({ target, outcome, reasonCode });

const HELD = item("VIDEO/52", "HELD", "NO_EVIDENCE");
const EXCLUDED = item("VIDEO/53", "EXCLUDED", "CONSENTED_POST");
const READY = item("VIDEO/51", "READY", "EVIDENCE_CHECKED");
const WAITING = item("PROFILE/17", "WAITING", "MISSING_FIELDS");
const UNAVAILABLE = item("VIDEO/54", "UNAVAILABLE", "PRIVATE_POST");

const RECEIPT = { site: "VIDEO", requestId: "QV1", code: "PENDING", receiptId: "RV1" };
const UNKNOWN = { site: "SOCIAL", requestId: "QF", code: "UNKNOWN_OUTCOME" };

/** D13's output. */
function output(items: object[] = [], receipts: object[] = []) {
  return { report: { counts: {}, items, receipts }, deletionVerified: false };
}

function shown(input: unknown) {
  const { session } = open();
  session.showReport(input);
  const view = session.view();
  assert.strictEqual(view.error, null);
  assert.ok(view.report);
  return view.report;
}

test("the report is kept as D13 made it, and the input is not changed", () => {
  const input = output([HELD, READY], [RECEIPT]);
  const before = structuredClone(input);
  assert.deepStrictEqual(shown(input).received, before.report);
  assert.deepStrictEqual(input, before);
});

test("the targets are counted and divided by outcome", () => {
  const report = shown(output([HELD, EXCLUDED, READY, WAITING, UNAVAILABLE]));
  assert.strictEqual(report.investigated, 5);
  assert.deepStrictEqual(report.excluded, [EXCLUDED]);
  assert.deepStrictEqual(report.held, [HELD]);
  assert.deepStrictEqual(report.ready, [READY]);
  assert.deepStrictEqual(report.waiting, [WAITING]);
  assert.deepStrictEqual(report.unavailable, [UNAVAILABLE]);
});

test("with no receipts the report reads 0 submitted", () => {
  const report = shown(output([HELD]));
  assert.strictEqual(report.submitted, "0 submitted");
  assert.deepStrictEqual(report.receipts, []);
  assert.deepStrictEqual(report.unconfirmed, []);
});

test("an unknown outcome or an entry with no receipt number is not counted as submitted", () => {
  const bare = { site: "VIDEO", requestId: "QV2", code: "PENDING" };
  const numbered = { ...UNKNOWN, requestId: "QF2", receiptId: "RF2" };
  const report = shown(output([], [RECEIPT, UNKNOWN, bare, numbered]));
  assert.strictEqual(report.submitted, "1 submitted");
  assert.deepStrictEqual(report.receipts, [RECEIPT]);
  assert.deepStrictEqual(report.unconfirmed, [UNKNOWN, bare, numbered]);
});

test("a final refusal is separate from both an unknown outcome and a later review refusal", () => {
  const rejected = { site: "VIDEO", requestId: "Q2", code: "REJECTED", rejectCode: "NOT_ACCEPTED_FINAL" };
  const reviewed = { ...RECEIPT, code: "DECLINED" };
  const report = shown(output([], [reviewed, rejected, UNKNOWN]));
  assert.deepEqual(report.rejected, [rejected]);
  assert.deepEqual(report.unconfirmed, [UNKNOWN]);
  assert.deepEqual(report.receipts, [reviewed]);
});

test("no investigation or report is required for protection and cancellation", () => {
  const sends = {
    PROTECT: { sent: 1, confirmed: 1, rejected: 0, unknown: 0 },
    CANCEL: { sent: 1, confirmed: 0, rejected: 1, unknown: 0 },
  };
  const { session, calls } = open();
  const input = { ...output([], [RECEIPT, { ...UNKNOWN, code: "REJECTED", rejectCode: "CANCEL_NOT_PROCESSED_FINAL" }]).report, sends };
  for (let i = 0; i < 3; i++) session.showReport({ report: input });
  const view = session.view().report!;
  assert.equal(view.investigated, 0);
  assert.equal(view.rejected.length, 1);
  assert.deepEqual(view.unconfirmed, []);
  assert.deepEqual(calls, []);
});

test("counts cannot be negative or inconsistent with total attempts", () => {
  for (const row of [{ sent: 0, confirmed: 1, rejected: 0, unknown: -1 },
    { sent: 1, confirmed: 1, rejected: 1, unknown: 0 }]) {
    const { session } = open();
    session.showReport({ report: { ...output().report, sends: { REPORT: row } } });
    assert.equal(session.view().report, null);
  }
});

test("showing a report calls neither R04 nor R05", () => {
  const { session, calls } = open();
  session.showReport(output([HELD]));
  assert.deepStrictEqual(calls, []);
});

test("a later change of the input does not change what is shown", () => {
  const { session } = open();
  const input = output([HELD]);
  session.showReport(input);
  input.report.items.push(READY);
  assert.strictEqual(session.view().report?.investigated, 1);
});

for (const [name, input] of [
  ["no input", undefined],
  ["a string", "report"],
  ["no report", { deletionVerified: false }],
  ["a report that is not an object", { report: "0 submitted" }],
  ["no items", { report: { counts: {}, receipts: [] } }],
  ["no receipts", { report: { counts: {}, items: [] } }],
  ["an item that is not an object", output([null as unknown as object])],
  ["an item of an unknown outcome", output([item("VIDEO/52", "DELETED", "X")])],
  ["an item with a reason that is not a string", output([{ ...HELD, reasonCode: 7 }])],
  ["a receipt with no request number", output([], [{ site: "VIDEO", code: "PENDING" }])],
  ["a value that cannot be copied", output([], [{ ...RECEIPT, extra: () => {} }])],
] as const) {
  test(`stops on ${name}, showing no report`, () => {
    const { session } = open();
    session.showReport(output([HELD]));
    session.showReport(input);
    assert.strictEqual(session.view().report, null);
    assert.strictEqual(session.view().error?.display, "STOP");
  });
}

test("a D13 result with a state and no report shows why it stopped", () => {
  const { session } = open();
  session.showReport({ state: "INVALID" });
  assert.strictEqual(session.view().report, null);
  assert.ok(session.view().error);
});

test("an error is gone once a report is shown", () => {
  const { session } = open();
  session.showReport(undefined);
  session.showReport(output([HELD]));
  assert.strictEqual(session.view().error, null);
});

test("each kind of write sent is shown with how those writes ended", () => {
  const sends = {
    CANCEL: { sent: 1, confirmed: 0, rejected: 0, unknown: 1 },
    REPORT: { sent: 10, confirmed: 7, rejected: 1, unknown: 2 },
  };
  const report = shown({ report: { counts: {}, items: [], receipts: [], sends }, deletionVerified: false });
  assert.deepStrictEqual(report.sends, [
    "Reports: 10 sent, 7 confirmed, 1 rejected, 2 unknown",
    "Cancellations: 1 sent, 0 confirmed, 0 rejected, 1 unknown",
  ]);
  assert.deepStrictEqual(shown(output()).sends, []);
});

test("stops on send counts that cannot be read, showing no report", () => {
  for (const sends of [1, { REPORT: null }, { REPORT: { sent: "10", confirmed: 7, rejected: 1, unknown: 2 } }]) {
    const { session } = open();
    session.showReport({ report: { counts: {}, items: [], receipts: [], sends }, deletionVerified: false });
    assert.strictEqual(session.view().report, null, JSON.stringify(sends));
  }
});
