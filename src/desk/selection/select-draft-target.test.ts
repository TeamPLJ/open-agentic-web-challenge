import assert from "node:assert/strict";
import { test } from "node:test";
import { selectDraftTarget } from "./select-draft-target.ts";

/** Issue #15 base input. */
function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    key: ["C6", "SOCIAL", "PROFILE", "17"],
    candidate: "A1",
    version: 2,
    previewRef: "/preview/PROFILE/17/2",
    type: "NCII",
    reasons: ["NCII"],
    qualified: true,
    basisVersion: 2,
    basisFor: "A1",
    person: "U1",
    facts: "E1",
    evidenceVersion: 1,
    ...overrides,
  };
}

/** The draft target of the base post, for one reason. */
function expectedTarget(type: string) {
  return {
    caseId: "C6",
    site: "SOCIAL",
    type,
    service: "PROFILE",
    postId: "17",
    version: 2,
    qualified: true,
    person: "U1",
    facts: "E1",
    evidenceVersion: 1,
    purpose: "REPORT",
  };
}

test("case 1: a post whose evidence matches is a draft target", () => {
  assert.deepStrictEqual(selectDraftTarget(baseInput()), expectedTarget("NCII"));
});

const HOLD = { state: "HOLD" };

/** Cases 2 to 11 of the issue, each the base input with these values replaced. */
const cases: [string, Record<string, unknown>, unknown][] = [
  ["case 2: a basis for an older version is HOLD", { basisVersion: 1 }, HOLD],
  ["case 3: a reason the evidence does not support is HOLD", { type: "IMPERSONATION" }, HOLD],
  ["case 4: evidence that no longer qualifies is HOLD", { qualified: false }, HOLD],
  ["case 5: a basis for another candidate is HOLD", { basisFor: "A2" }, HOLD],
  [
    "case 6: the chosen one of two reasons is prepared",
    { type: "SYNTHETIC", reasons: ["NCII", "SYNTHETIC"] },
    expectedTarget("SYNTHETIC"),
  ],
  ["case 7: a preview of another service is HOLD", { previewRef: "/preview/PHOTO/17/2" }, HOLD],
  ["case 8: no preview is HOLD", { previewRef: null }, HOLD],
  ["case 9: a service the site does not have is HOLD", { key: ["C6", "VIDEO", "PROFILE", "17"] }, HOLD],
  ["case 10: an empty damage identifier is HOLD", { facts: "" }, HOLD],
  ["case 11: withdrawn evidence is HOLD", { withdrawn: true }, HOLD],
];
for (const [name, overrides, expected] of cases) {
  test(name, () => {
    assert.deepStrictEqual(selectDraftTarget(baseInput(overrides)), expected);
  });
}

test("a video post on the video site is a draft target", () => {
  const input = baseInput({ key: ["C6", "VIDEO", "VIDEO", "51"], previewRef: "/preview/VIDEO/51/2" });
  const expected = { ...expectedTarget("NCII"), site: "VIDEO", service: "VIDEO", postId: "51" };
  assert.deepStrictEqual(selectDraftTarget(input), expected);
});

test("a photo post on the social site is a draft target", () => {
  const input = baseInput({ key: ["C6", "SOCIAL", "PHOTO", "17"], previewRef: "/preview/PHOTO/17/2" });
  assert.deepStrictEqual(selectDraftTarget(input), { ...expectedTarget("NCII"), service: "PHOTO" });
});

test("a video service on the social site is HOLD", () => {
  const input = baseInput({ key: ["C6", "SOCIAL", "VIDEO", "17"], previewRef: "/preview/VIDEO/17/2" });
  assert.deepStrictEqual(selectDraftTarget(input), HOLD);
});
