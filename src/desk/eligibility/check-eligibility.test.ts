import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import { checkEligibility } from "./check-eligibility.ts";

const guidance = { state: "GUIDANCE", calls: 0 };

/** The spec's base input (research §2.3 "1 정상"). */
function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    caseId: "C6",
    type: "NCII",
    types: ["NCII"],
    intimate: true,
    subject: "SELF_ADULT",
    region: "US",
    clue: "ACCOUNT",
    ...overrides,
  };
}

const statement = {
  id: "E1",
  targets: [
    { kind: "VIDEO", id: "51" },
    { kind: "VIDEO", id: "52" },
  ],
  denied: true,
  private: true,
  revision: 1,
};

// Spec cases (research §2.3, numbered as there).

test("1: a self-adult in the US passes with the input fields unchanged", () => {
  assert.deepStrictEqual(checkEligibility(baseInput()), baseInput());
});

test("2: a subject other than SELF_ADULT gets guidance and no external call", () => {
  assert.deepStrictEqual(checkEligibility(baseInput({ subject: "UNKNOWN" })), guidance);
});

test("3: an unsupported region gets guidance and no external call", () => {
  assert.deepStrictEqual(checkEligibility(baseInput({ region: "" })), guidance);
});

test("4: compound harm keeps every type and an unknown intimate value", () => {
  const input = baseInput({ types: ["NCII", "SYNTHETIC"], intimate: null });

  assert.deepStrictEqual(checkEligibility(input), input);
});

test("5: without a clue the result has no clue key", () => {
  const input = baseInput();
  delete (input as Record<string, unknown>).clue;

  const result = checkEligibility(input);

  assert.deepStrictEqual(result, { ...input });
  assert.equal("clue" in (result as object), false);
});

test("6: a statement is bound to the case and person as its claim", () => {
  const input = { ...baseInput(), statement, person: "U1" };

  assert.deepStrictEqual(checkEligibility(input), {
    caseId: "C6",
    person: "U1",
    claim: statement,
  });
});

// Extra cases (spec.md Testing Decisions).

test("regions other than exact uppercase US get guidance", () => {
  for (const region of ["KR", "us", "", null]) {
    assert.deepStrictEqual(checkEligibility(baseInput({ region })), guidance, String(region));
  }
});

test("a rejection or input error makes no network request", (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response());

  checkEligibility(baseInput({ subject: "UNKNOWN" }));
  checkEligibility(baseInput({ region: "KR" }));
  assert.throws(() => checkEligibility(baseInput({ type: "OTHER" })), TypeError);

  assert.equal(fetch.mock.callCount(), 0);
});

test("a missing or empty case id gets guidance", () => {
  const { caseId: _omitted, ...withoutCaseId } = baseInput();

  assert.deepStrictEqual(checkEligibility(withoutCaseId), guidance);
  assert.deepStrictEqual(checkEligibility(baseInput({ caseId: "" })), guidance);
});

test("a type outside the three known kinds is an input error, not guidance", () => {
  assert.throws(() => checkEligibility(baseInput({ type: "OTHER", types: ["OTHER"] })), TypeError);
});

test("types that are empty, not an array, or miss the type are input errors", () => {
  for (const types of [[], ["SYNTHETIC"], "NCII", undefined]) {
    assert.throws(() => checkEligibility(baseInput({ types })), TypeError, JSON.stringify(types));
  }
});

test("an intimate value other than true, false or null is an input error", () => {
  for (const intimate of ["yes", 1, undefined]) {
    assert.throws(() => checkEligibility(baseInput({ intimate })), TypeError, String(intimate));
  }
});

test("intimate false and null still pass", () => {
  for (const intimate of [false, null]) {
    const input = baseInput({ intimate });

    assert.deepStrictEqual(checkEligibility(input), input, String(intimate));
  }
});

test("an impersonation passes whatever the intimate value", () => {
  for (const intimate of [true, false, null]) {
    const input = baseInput({ type: "IMPERSONATION", types: ["IMPERSONATION"], intimate });

    assert.deepStrictEqual(checkEligibility(input), input, String(intimate));
  }
});

test("an empty clue is an input error, and a present clue is passed through", () => {
  assert.throws(() => checkEligibility(baseInput({ clue: "" })), TypeError);
  assert.deepStrictEqual(checkEligibility(baseInput({ clue: "URL" })), baseInput({ clue: "URL" }));
});

test("duplicate types are kept as given", () => {
  const input = baseInput({ types: ["NCII", "NCII"] });

  assert.deepStrictEqual(checkEligibility(input), input);
});

test("a statement with an empty targets list passes", () => {
  const input = { ...baseInput(), statement: { ...statement, targets: [] }, person: "U1" };

  assert.deepStrictEqual(checkEligibility(input), {
    caseId: "C6",
    person: "U1",
    claim: { ...statement, targets: [] },
  });
});

test("a statement missing its id, targets or person is an input error", () => {
  const { id: _id, ...noId } = statement;
  const { targets: _targets, ...noTargets } = statement;

  assert.throws(() => checkEligibility({ ...baseInput(), statement: noId, person: "U1" }), TypeError, "id");
  assert.throws(() => checkEligibility({ ...baseInput(), statement: noTargets, person: "U1" }), TypeError, "targets");
  assert.throws(() => checkEligibility({ ...baseInput(), statement }), TypeError, "person");
});

test("an ineligible statement gets guidance and no external call", () => {
  const input = { ...baseInput({ region: "KR" }), statement, person: "U1" };

  assert.deepStrictEqual(checkEligibility(input), guidance);
});

test("the module imports nothing, so reaches no storage, file system or external tool", () => {
  const code = readFileSync(new URL("./check-eligibility.ts", import.meta.url), "utf8");

  assert.deepStrictEqual(ts.preProcessFile(code, true, true).importedFiles, []);
  assert.doesNotMatch(code, /\b(import|require)\s*\(|\b(localStorage|sessionStorage|indexedDB|fetch)\b/);
});

test("eligibility is checked before the statement, so an incomplete one still gets guidance", () => {
  const input = { ...baseInput({ region: "KR" }), statement: {} };

  assert.deepStrictEqual(checkEligibility(input), guidance);
});

test("a non-string clue or an empty person is an input error", () => {
  assert.throws(() => checkEligibility(baseInput({ clue: 1 })), TypeError, "clue");
  assert.throws(() => checkEligibility({ ...baseInput(), statement, person: "" }), TypeError, "person");
});
