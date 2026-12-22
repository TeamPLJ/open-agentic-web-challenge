import assert from "node:assert/strict";
import { test } from "node:test";
import { updateCard } from "./update-card.ts";

const HELD = { target: "VIDEO/52", outcome: "HELD", reasonCode: "NO_EVIDENCE" };

/** The report issue #18 expects. */
function report(counts: object, items: object[], receipts: object[] = []) {
  return { report: { counts, items, receipts }, deletionVerified: false };
}

test("case 17: a case with nothing sent is still reported", () => {
  assert.deepStrictEqual(updateCard({ investigation: [HELD], entries: [] }), report({ HELD: 1 }, [HELD]));
});

const KEY = ["C6", "VIDEO", "VIDEO", "51"];
const ASSESSMENT = { key: KEY, candidate: "A51", version: 1, decision: { state: "HOLD" } };

/** Issue #18's case 18, with values of its one assessment replaced. */
function assessed(overrides: Record<string, unknown> = {}) {
  return { caseId: "C6", entries: [], assessments: [{ ...ASSESSMENT, ...overrides }] };
}

/** The report of the one assessed target. */
function one(outcome: string, reasonCode: string) {
  return report({ [outcome]: 1 }, [{ target: "VIDEO/51", outcome, reasonCode }]);
}

const QUALIFIED = { qualified: true, basisFor: "A51", basisVersion: 1 };
const FORM = { target: "VIDEO/51", missing: ["description"] };
const INVALID = { state: "INVALID" };

test("case 18: a target held for lack of evidence", () => {
  assert.deepStrictEqual(updateCard(assessed()), one("HELD", "INSUFFICIENT_EVIDENCE"));
  assert.deepStrictEqual(updateCard(assessed({ form: FORM })), one("HELD", "INSUFFICIENT_EVIDENCE"));
});

test("a qualified target with a matching basis is ready", () => {
  assert.deepStrictEqual(updateCard(assessed({ decision: QUALIFIED })), one("READY", "EVIDENCE_CHECKED"));
});

test("a qualified target whose form misses fields waits", () => {
  assert.deepStrictEqual(updateCard(assessed({ decision: QUALIFIED, form: FORM })), one("WAITING", "MISSING_FIELDS"));
});

test("a stale or missing judgement, or a form of another target, is refused", () => {
  for (const broken of [
    { decision: { ...QUALIFIED, basisVersion: 0 } },
    { decision: { ...QUALIFIED, basisFor: "A52" } },
    { decision: { ...QUALIFIED, qualified: "true" } },
    { decision: { ...QUALIFIED, state: "OTHER" } },
    { decision: {} },
    { decision: null },
    { decision: QUALIFIED, form: { ...FORM, target: "VIDEO/52" } },
    { decision: QUALIFIED, form: { ...FORM, missing: [] } },
    { decision: QUALIFIED, form: { ...FORM, missing: "description" } },
    { decision: QUALIFIED, form: null },
    { candidate: undefined, decision: { ...QUALIFIED, basisFor: undefined } },
    { version: undefined, decision: { ...QUALIFIED, basisVersion: undefined } },
  ]) {
    assert.deepStrictEqual(updateCard(assessed(broken)), INVALID, JSON.stringify(broken));
  }
});

test("an assessment is of a post of this case", () => {
  for (const broken of [
    { key: ["C7", "VIDEO", "VIDEO", "51"] },
    { key: ["C6", "SOCIAL", "VIDEO", "51"] },
    { key: ["C6", "VIDEO", "VIDEO", "a b"] },
    { key: ["C6", "VIDEO", "VIDEO"] },
    { key: [...KEY, "x"] },
    { key: undefined },
  ]) {
    assert.deepStrictEqual(updateCard(assessed(broken)), INVALID, JSON.stringify(broken));
  }
  assert.deepStrictEqual(updateCard({ ...assessed(), caseId: undefined }), INVALID);
});

const ASSESSED = { target: "VIDEO/51", outcome: "HELD", reasonCode: "INSUFFICIENT_EVIDENCE" };

test("both lists are reported, the investigation first", () => {
  assert.deepStrictEqual(
    updateCard({ ...assessed(), investigation: [HELD] }),
    report({ HELD: 2 }, [HELD, ASSESSED]),
  );
});

test("a target reported twice is refused", () => {
  for (const input of [
    { entries: [], investigation: [HELD, HELD] },
    { ...assessed(), investigation: [{ ...HELD, target: "VIDEO/51" }] },
    { ...assessed(), assessments: [ASSESSMENT, { ...ASSESSMENT, candidate: "A52" }] },
  ]) {
    assert.deepStrictEqual(updateCard(input), INVALID, JSON.stringify(input));
  }
});

test("every outcome of an investigation is counted", () => {
  const items = ["HELD", "EXCLUDED", "READY", "WAITING", "UNAVAILABLE"].map((outcome, index) => ({
    target: `VIDEO/${index + 1}`,
    outcome,
    reasonCode: "R_1",
  }));
  assert.deepStrictEqual(
    updateCard({ entries: [], investigation: items }),
    report({ HELD: 1, EXCLUDED: 1, READY: 1, WAITING: 1, UNAVAILABLE: 1 }, items),
  );
});

test("an investigation carries no free text", () => {
  const extra = { ...HELD, body: "text", photo: "bytes" };
  assert.deepStrictEqual(updateCard({ entries: [], investigation: [extra] }), report({ HELD: 1 }, [HELD]));
  for (const broken of [
    { target: "VIDEO/52 she said" },
    { target: "VIDEO" },
    { target: "VIDEO/52/1" },
    { target: "OTHER/52" },
    { outcome: "DELETED" },
    { reasonCode: "no evidence" },
    { reasonCode: "_X" },
    { reasonCode: undefined },
  ]) {
    const investigation = [{ ...HELD, ...broken }];
    assert.deepStrictEqual(updateCard({ entries: [], investigation }), INVALID, JSON.stringify(broken));
  }
});

test("a list that cannot be read is refused", () => {
  for (const investigation of [null, "VIDEO/52", [null]]) {
    assert.deepStrictEqual(updateCard({ entries: [], investigation }), INVALID);
  }
  assert.deepStrictEqual(updateCard({ ...assessed(), assessments: null }), INVALID);
  assert.deepStrictEqual(updateCard({ ...assessed(), investigation: null }), INVALID);
});

const RECEIVED = { site: "VIDEO", requestId: "QV1", receiptId: "RV1", code: "PENDING", revision: 1 };
const UNKNOWN = { site: "SOCIAL", requestId: "QF", code: "UNKNOWN_OUTCOME", revision: 0 };

test("receipts list every stored entry, an unknown outcome without a receipt number", () => {
  const entries = [{ ...RECEIVED, body: "text" }, UNKNOWN];
  assert.deepStrictEqual(
    updateCard({ entries, investigation: [] }),
    report({}, [], [
      { site: "VIDEO", requestId: "QV1", code: "PENDING", receiptId: "RV1" },
      { site: "SOCIAL", requestId: "QF", code: "UNKNOWN_OUTCOME" },
    ]),
  );
});

test("stored entries that cannot be read are refused", () => {
  for (const entries of [undefined, "none", [{ ...RECEIVED, code: "DELETED" }], [RECEIVED, RECEIVED]]) {
    assert.deepStrictEqual(updateCard({ entries, investigation: [HELD] }), INVALID, JSON.stringify(entries));
  }
});
