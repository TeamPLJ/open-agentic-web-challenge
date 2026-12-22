import assert from "node:assert/strict";
import { test } from "node:test";
import { checkEvidence } from "./check-evidence.ts";

/** Issue #14 base input for the reason cases (1 to 5). */
function reasonInput(overrides: Record<string, unknown> = {}) {
  return { candidate: "A1", basisFor: "A1", facts: ["NO_CONSENT"], version: 2, basisVersion: 2, ...overrides };
}

const HOLD = { state: "HOLD" };

/** The reason result for the base post. */
function expectedResult(...reasons: string[]) {
  return { candidate: "A1", version: 2, reasons };
}

test("case 1: no consent on the same candidate and version is NCII", () => {
  assert.deepStrictEqual(checkEvidence(reasonInput()), expectedResult("NCII"));
});

const cases: [string, Record<string, unknown>, unknown][] = [
  ["case 2: a matching name alone is HOLD", { facts: ["NAME_ONLY"] }, HOLD],
  [
    "case 3: two reasons are both kept, in the order of the facts",
    { facts: ["FALSE_BIO", "CHANGE_DESCRIPTION"] },
    expectedResult("IMPERSONATION", "SYNTHETIC"),
  ],
  ["case 4: a basis for another candidate is HOLD", { basisFor: "A2" }, HOLD],
  [
    "case 5: only the reasons the victim named are kept",
    { facts: ["FALSE_BIO", "NO_CONSENT"], types: ["NCII"] },
    expectedResult("NCII"),
  ],
  [
    "unknown codes, FALSE_ACCOUNT included, are ignored and repeats are dropped",
    { facts: ["FALSE_ACCOUNT", "NO_CONSENT", "toString", 7, "NO_CONSENT"] },
    expectedResult("NCII"),
  ],
  ["FALSE_ACCOUNT alone is HOLD", { facts: ["FALSE_ACCOUNT"] }, HOLD],
  ["no named reason among those found is HOLD", { types: ["SYNTHETIC"] }, HOLD],
  ["types that is not a list is HOLD", { types: "NCII" }, HOLD],
  ["no conflict is allowed", { conflict: false }, expectedResult("NCII")],
  ["a conflict is HOLD", { conflict: true }, HOLD],
  ["a conflict that is not a boolean is HOLD", { conflict: null }, HOLD],
  ["relation OTHER keeps the reasons", { relation: "OTHER" }, expectedResult("NCII")],
  [
    "a suspected account takeover drops impersonation only",
    { relation: "COMPROMISED", facts: ["FALSE_BIO", "NO_CONSENT"] },
    expectedResult("NCII"),
  ],
  ["relation AUTHORIZED is HOLD", { relation: "AUTHORIZED" }, HOLD],
  ["an unknown relation is HOLD", { relation: "???" }, HOLD],
  ["a basis for another version is HOLD", { basisVersion: 1 }, HOLD],
  ["a missing candidate is HOLD", { candidate: undefined }, HOLD],
  ["a candidate and basis both missing are HOLD", { candidate: undefined, basisFor: undefined }, HOLD],
  ["a blank candidate and basis are HOLD", { candidate: " ", basisFor: " " }, HOLD],
  ["version true is HOLD", { version: true, basisVersion: true }, HOLD],
  ["version 0 is HOLD", { version: 0, basisVersion: 0 }, HOLD],
  ["missing versions are HOLD", { version: undefined, basisVersion: undefined }, HOLD],
  ["missing facts are HOLD", { facts: undefined }, HOLD],
  ["facts that is not a list is HOLD", { facts: "NO_CONSENT" }, HOLD],
  // Until the draft connection exists, a statement gets nothing, least of all from `facts`.
  ["facts do not count when a claim is present", { claim: {} }, HOLD],
];
for (const [name, overrides, expected] of cases) {
  test(name, () => {
    assert.deepStrictEqual(checkEvidence(reasonInput(overrides)), expected);
  });
}

test("an input that is not an object is HOLD", () => {
  for (const input of [null, undefined, "A1", []]) assert.deepStrictEqual(checkEvidence(input), HOLD);
});
