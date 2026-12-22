import assert from "node:assert/strict";
import { test } from "node:test";
import { dedupCandidate, type Row } from "../candidates/dedup-candidate.ts";
import { checkEvidence } from "../evidence/check-evidence.ts";
import { externalImports, recordGlobalIo } from "../testing/io-guard.ts";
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

/** The base input's post in `version`, with the same value wherever the version appears. */
function versioned(version: unknown) {
  return { version, basisVersion: version, previewRef: `/preview/PROFILE/17/${String(version)}` };
}

const badVersions: [string, Record<string, unknown>][] = [
  ["version true", versioned(true)],
  ["version \"2\"", versioned("2")],
  ["version 0", versioned(0)],
  ["version 1.5", versioned(1.5)],
  ["an unsafe integer version", versioned(2 ** 53)],
  ["basisVersion \"2\"", { basisVersion: "2" }],
  ["basisVersion 2.5", { basisVersion: 2.5 }],
  ["evidenceVersion 0", { evidenceVersion: 0 }],
  ["evidenceVersion -1", { evidenceVersion: -1 }],
  ["evidenceVersion \"1\"", { evidenceVersion: "1" }],
  ["evidenceVersion true", { evidenceVersion: true }],
  ["no evidenceVersion", { evidenceVersion: undefined }],
];
for (const [name, overrides] of badVersions) {
  test(`${name} is HOLD`, () => {
    assert.deepStrictEqual(selectDraftTarget(baseInput(overrides)), HOLD);
  });
}

const badValues: [string, Record<string, unknown>][] = [
  ["candidate and basisFor both null", { candidate: null, basisFor: null }],
  ["a padded candidate number", { candidate: " A1", basisFor: " A1" }],
  ["no candidate number", { candidate: undefined, basisFor: undefined }],
  ["an empty person", { person: "" }],
  ["a numeric person", { person: 123 }],
  ["facts in a list", { facts: ["E1"] }],
  ["facts null", { facts: null }],
  ["reasons as a string", { reasons: "NONCII" }],
  ["an unknown reason as type", { type: "FOO", reasons: ["FOO"] }],
  ["an unknown reason beside the type", { reasons: ["NCII", "FOO"] }],
  ["a hole in reasons", { reasons: [, "NCII"] }],
  ["no type with one reason", { type: undefined }],
  ["a key of three parts", { key: ["C6", "SOCIAL", "PROFILE"], previewRef: "/preview/PROFILE/undefined/2" }],
  ["a key of five parts", { key: ["C6", "SOCIAL", "PROFILE", "17", "x"] }],
  ["a hole in the key", { key: [, "SOCIAL", "PROFILE", "17"] }],
  ["an empty caseId", { key: ["", "SOCIAL", "PROFILE", "17"] }],
  ["a numeric caseId", { key: [6, "SOCIAL", "PROFILE", "17"] }],
  ["a post number with a leading zero", { key: ["C6", "SOCIAL", "PROFILE", "017"], previewRef: "/preview/PROFILE/017/2" }],
  ["a numeric post number", { key: ["C6", "SOCIAL", "PROFILE", 17] }],
  ["a photo service on the video site", { key: ["C6", "VIDEO", "PHOTO", "17"], previewRef: "/preview/PHOTO/17/2" }],
  ["qualified \"true\"", { qualified: "true" }],
  ["withdrawn null", { withdrawn: null }],
  ["withdrawn \"false\"", { withdrawn: "false" }],
  ["a preview with a leading space", { previewRef: " /preview/PROFILE/17/2" }],
  ["a preview with a trailing space", { previewRef: "/preview/PROFILE/17/2 " }],
  ["an absolute preview URL", { previewRef: "https://weave.test/preview/PROFILE/17/2" }],
  ["a preview with a trailing slash", { previewRef: "/preview/PROFILE/17/2/" }],
  ["a preview of another version", { previewRef: "/preview/PROFILE/17/1" }],
];
for (const [name, overrides] of badValues) {
  test(`${name} is HOLD`, () => {
    assert.deepStrictEqual(selectDraftTarget(baseInput(overrides)), HOLD);
  });
}

for (const input of [undefined, null, "C6", 6, true, [], [baseInput()]]) {
  test(`the input ${JSON.stringify(input) ?? "undefined"} is HOLD`, () => {
    assert.deepStrictEqual(selectDraftTarget(input), HOLD);
  });
}

test("withdrawn false and unknown extra fields do not hold a target", () => {
  const input = baseInput({ withdrawn: false, review: true, region: "KR" });
  assert.deepStrictEqual(selectDraftTarget(input), expectedTarget("NCII"));
});

test("the input is left unchanged and no I/O is done, whether a target comes out or not", () => {
  const inputs = [baseInput({ reasons: ["NCII", "SYNTHETIC"], withdrawn: false }), baseInput({ reasons: ["NCII", "FOO"] })];
  for (const input of inputs) {
    const snapshot = structuredClone(input);
    const calls = recordGlobalIo(() => void selectDraftTarget(input));
    assert.deepStrictEqual(calls, []);
    assert.deepStrictEqual(input, snapshot);
  }
});

test("the module imports nothing outside the project", () => {
  assert.deepStrictEqual(externalImports(new URL("./select-draft-target.ts", import.meta.url)), []);
});

/** Looks up profile post 17 in `version` and gives it its candidate number, as D08's caller does. */
function lookUpProfile(version: number, rows: Row[] = []) {
  const post = { site: "SOCIAL", service: "PROFILE", postId: "17", version, code: "MATCH" };
  const result = dedupCandidate({ caseId: "C6", active: true, post, rows, issued: "A1" });
  assert.ok("key" in result);
  return result;
}

/** D09's input for that lookup: its result, and the publication in the same version. */
function evidenceInput({ key, candidate, version }: Row) {
  return {
    key,
    candidate,
    version,
    caseId: "C6",
    site: "SOCIAL",
    person: "U1",
    claim: { id: "E1", targets: ["PROFILE/17"], denied: true, private: true, revision: 1 },
    publication: { service: "PROFILE", postId: "17", version },
  };
}

test("a candidate from D08 with its D09 result becomes a draft target", () => {
  const found = lookUpProfile(2);
  const { key, candidate, version } = found;
  const evidence = checkEvidence(evidenceInput(found));
  const input = { key, candidate, version, ...evidence, type: "NCII", previewRef: "/preview/PROFILE/17/2" };
  assert.deepStrictEqual(selectDraftTarget(input), expectedTarget("NCII"));
});

test("after the post version changes, the earlier D09 result is HOLD", () => {
  const { review: _review, ...row } = lookUpProfile(2);
  const earlier = checkEvidence(evidenceInput(row));
  assert.ok("qualified" in earlier);
  const { key, candidate, version } = lookUpProfile(3, [row]);
  // The preview is the current one, so only the old basis can hold the post.
  const input = { key, candidate, version, ...earlier, type: "NCII", previewRef: "/preview/PROFILE/17/3" };
  assert.deepStrictEqual(selectDraftTarget(input), HOLD);
});

test("after the post version changes, the earlier preview is HOLD", () => {
  const { review: _review, ...row } = lookUpProfile(2);
  const found = lookUpProfile(3, [row]);
  const { key, candidate, version } = found;
  const evidence = checkEvidence(evidenceInput(found));
  const input = { key, candidate, version, ...evidence, type: "NCII", previewRef: "/preview/PROFILE/17/2" };
  assert.deepStrictEqual(selectDraftTarget(input), HOLD);
  // With the current preview the same values are a target, so the old one alone held it.
  const current = { ...input, previewRef: "/preview/PROFILE/17/3" };
  assert.deepStrictEqual(selectDraftTarget(current), { ...expectedTarget("NCII"), version: 3 });
});

test("a D09 HOLD stays HOLD", () => {
  const found = lookUpProfile(2);
  const { key, candidate, version } = found;
  const evidence = checkEvidence({ ...evidenceInput(found), relation: "AUTHORIZED" });
  assert.deepStrictEqual(evidence, HOLD);
  const input = { key, candidate, version, ...evidence, type: "NCII", previewRef: "/preview/PROFILE/17/2" };
  assert.deepStrictEqual(selectDraftTarget(input), HOLD);
});

test("a reason classification prepares no draft target", () => {
  const { key, candidate, version } = lookUpProfile(2);
  const codes = { candidate, basisFor: candidate, facts: ["NO_CONSENT"], version, basisVersion: version };
  const evidence = checkEvidence(codes);
  assert.ok("reasons" in evidence);
  // Everything else a target needs is added, so only the missing `qualified` can hold it.
  const added = { basisFor: candidate, basisVersion: version, person: "U1", facts: "E1", evidenceVersion: 1 };
  const input = { key, ...evidence, ...added, type: "NCII", previewRef: "/preview/PROFILE/17/2" };
  assert.deepStrictEqual(selectDraftTarget(input), HOLD);
});
