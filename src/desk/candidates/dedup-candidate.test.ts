import assert from "node:assert/strict";
import { test } from "node:test";
import { externalImports, recordGlobalIo } from "../testing/io-guard.ts";
import { dedupCandidate, type DedupInput } from "./dedup-candidate.ts";

/** Issue #13 base input that every case overrides. */
function baseInput(overrides: Record<string, unknown> = {}): DedupInput {
  return {
    caseId: "C6",
    active: true,
    post: { service: "PROFILE", postId: "17", version: 2, site: "SOCIAL", code: "MATCH" },
    rows: [],
    issued: "A1",
    ...overrides,
  } as DedupInput;
}

test("case 1: a new post gets the issued number and needs review", () => {
  assert.deepStrictEqual(dedupCandidate(baseInput()), {
    key: ["C6", "SOCIAL", "PROFILE", "17"],
    candidate: "A1",
    version: 2,
    review: true,
  });
});

/** The stored row for the base post: number A1 at version 2. */
const STORED = { key: ["C6", "SOCIAL", "PROFILE", "17"], candidate: "A1", version: 2 };
const HOLD = { state: "HOLD" };

function post(overrides: Record<string, unknown>) {
  return { ...baseInput().post, ...overrides };
}

const results: [string, Record<string, unknown>, unknown][] = [
  ["case 3: the same version again needs no review", { rows: [STORED], issued: "A2" }, { ...STORED, review: false }],
  [
    "case 4: the same postId in another service is another candidate",
    { post: post({ service: "PHOTO" }), rows: [STORED], issued: "A2" },
    { key: ["C6", "SOCIAL", "PHOTO", "17"], candidate: "A2", version: 2, review: true },
  ],
  [
    "case 5: a newer version keeps the number and needs review",
    { post: post({ version: 3 }), rows: [STORED], issued: "A2" },
    { ...STORED, version: 3, review: true },
  ],
  ["case 6: an older version is HOLD", { post: post({ version: 1 }), rows: [STORED] }, HOLD],
  [
    "case 20: another case gets its own number",
    { caseId: "C77", rows: [STORED], issued: "A2" },
    { key: ["C77", "SOCIAL", "PROFILE", "17"], candidate: "A2", version: 2, review: true },
  ],
  ["case 22: a stored post needs no new number", { rows: [STORED], issued: "" }, { ...STORED, review: false }],
];
for (const [name, overrides, expected] of results) {
  test(name, () => {
    assert.deepStrictEqual(dedupCandidate(baseInput(overrides)), expected);
  });
}

const holds: [string, Record<string, unknown>][] = [
  ["case 2: an inactive delegation", { active: false }],
  ["case 8: a blank new number", { issued: " " }],
  ["case 9: a number another case already uses", { rows: [{ ...STORED, key: ["C7", "SOCIAL", "PROFILE", "17"] }] }],
  ["case 10: PROFILE on VIDEO", { post: post({ site: "VIDEO" }) }],
  ["case 12: EMPTY with a location", { post: post({ code: "EMPTY" }) }],
  ["case 13: HOLD with a location", { post: post({ code: "HOLD" }) }],
  ["case 14: ERROR with a location", { post: post({ code: "ERROR" }) }],
  ["case 15: EXCLUDED with a location", { post: post({ code: "EXCLUDED" }) }],
  ["case 16: version 0", { post: post({ version: 0 }) }],
  ["case 17: version null", { post: post({ version: null }) }],
  ["case 18: version true", { post: post({ version: true }) }],
  ["case 19: version as a string", { post: post({ version: "1" }) }],
  ["case 23: a new number with a leading space", { issued: " A2" }],
];
for (const [name, overrides] of holds) {
  test(`${name} is HOLD`, () => {
    assert.deepStrictEqual(dedupCandidate(baseInput(overrides)), HOLD);
  });
}

test("a postId outside the post number rule is HOLD", () => {
  // Leading zeros, 19 digits, full-width digits, and values that are not strings.
  for (const postId of ["017", "00", "1234567890123456789", "１７", "17 ", "-1", "", 17, null]) {
    assert.deepStrictEqual(dedupCandidate(baseInput({ post: post({ postId }) })), HOLD, String(postId));
  }
});

test("0 and an 18-digit postId are accepted", () => {
  for (const postId of ["0", "123456789012345678"]) {
    const result = dedupCandidate(baseInput({ post: post({ postId }) }));
    assert.deepStrictEqual(result, { key: ["C6", "SOCIAL", "PROFILE", postId], candidate: "A1", version: 2, review: true });
  }
});

test("a version that is not a positive safe integer is HOLD", () => {
  for (const version of [1.5, -1, Number.MAX_SAFE_INTEGER + 1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.deepStrictEqual(dedupCandidate(baseInput({ post: post({ version }) })), HOLD, String(version));
  }
});

test("a service that does not belong to the site is HOLD", () => {
  const pairs = [["SOCIAL", "VIDEO"], ["VIDEO", "PHOTO"], ["FORUM", "PROFILE"], ["constructor", "PROFILE"]];
  for (const [site, service] of pairs) {
    assert.deepStrictEqual(dedupCandidate(baseInput({ post: post({ site, service }) })), HOLD, `${site}/${service}`);
  }
});

test("a video on VIDEO is a candidate", () => {
  const result = dedupCandidate(baseInput({ post: post({ site: "VIDEO", service: "VIDEO", postId: "51" }) }));
  assert.deepStrictEqual(result, { key: ["C6", "VIDEO", "VIDEO", "51"], candidate: "A1", version: 2, review: true });
});

test("keys are compared part by part, so a separator inside caseId cannot merge two posts", () => {
  for (const separator of [",", "|", ":", "/", " "]) {
    const caseId = ["C6", "SOCIAL"].join(separator);
    // Joined with the separator, this row reads the same as the looked-up key.
    const other = { key: ["C6", "SOCIAL", ["SOCIAL", "PROFILE"].join(separator), "17"], candidate: "A1", version: 2 };
    const result = dedupCandidate(baseInput({ caseId, rows: [other], issued: "A2" }));
    assert.deepStrictEqual(result, { key: [caseId, "SOCIAL", "PROFILE", "17"], candidate: "A2", version: 2, review: true });
  }
});

test("judging a post leaves the input unchanged and does no I/O", () => {
  for (const overrides of [{}, { post: post({ version: 3 }), rows: [structuredClone(STORED)] }]) {
    const input = baseInput(overrides);
    const snapshot = structuredClone(input);
    const calls = recordGlobalIo(() => void dedupCandidate(input));
    assert.deepStrictEqual(calls, []);
    assert.deepStrictEqual(input, snapshot);
  }
});

test("the module imports nothing outside the project", () => {
  assert.deepStrictEqual(externalImports(new URL("./dedup-candidate.ts", import.meta.url)), []);
});

/** A sound row about some other post, so it never matches the looked-up one. */
const OTHER = { key: ["C7", "VIDEO", "VIDEO", "51"], candidate: "B1", version: 1 };

const storedLists: [string, unknown[]][] = [
  ["case 7: the looked-up key stored twice", [STORED, { ...STORED, candidate: "A8" }]],
  ["case 11: a stored number that is empty", [{ ...STORED, candidate: "" }]],
  ["case 21: two posts sharing one number", [STORED, { ...STORED, key: ["C6", "SOCIAL", "PHOTO", "17"] }]],
  ["another post's key stored twice", [STORED, OTHER, { ...OTHER, candidate: "B2" }]],
  ["two other cases' posts sharing one number", [STORED, OTHER, { ...OTHER, key: ["C8", "VIDEO", "VIDEO", "52"] }]],
];
for (const [name, rows] of storedLists) {
  test(`${name} is HOLD`, () => {
    assert.deepStrictEqual(dedupCandidate(baseInput({ rows, issued: "A2" })), HOLD);
  });
}

test("a damaged row about another post is HOLD", () => {
  const damaged: unknown[] = [
    null,
    undefined,
    "row",
    [],
    {},
    { ...OTHER, key: undefined },
    { ...OTHER, key: "C7,VIDEO,VIDEO,51" },
    { ...OTHER, key: ["C7", "VIDEO", "VIDEO"] },
    { ...OTHER, key: ["C7", "VIDEO", "VIDEO", "51", "x"] },
    { ...OTHER, key: ["C7", "VIDEO", "VIDEO", ""] },
    { ...OTHER, key: ["C7", "VIDEO", "VIDEO", 51] },
    { ...OTHER, key: ["C7", "VIDEO", , "51"] },
    { ...OTHER, candidate: " B1" },
    { ...OTHER, candidate: "B1 " },
    { ...OTHER, candidate: 1 },
    { ...OTHER, version: 0 },
    { ...OTHER, version: 1.5 },
    { ...OTHER, version: "1" },
    { ...OTHER, version: Number.MAX_SAFE_INTEGER + 1 },
  ];
  for (const row of damaged) {
    const result = dedupCandidate(baseInput({ rows: [STORED, row] }));
    assert.deepStrictEqual(result, HOLD, JSON.stringify(row) ?? "undefined");
  }
});

test("a hole in the stored list is HOLD", () => {
  assert.deepStrictEqual(dedupCandidate(baseInput({ rows: [STORED, , OTHER] })), HOLD);
});

test("rows that are not an array are HOLD", () => {
  for (const rows of [undefined, null, "", {}, { length: 0 }]) {
    assert.deepStrictEqual(dedupCandidate(baseInput({ rows })), HOLD, JSON.stringify(rows) ?? "undefined");
  }
});

test("an input that is not an object is HOLD", () => {
  for (const input of [undefined, null, 0, "C6", true, []]) {
    assert.deepStrictEqual(dedupCandidate(input as unknown as DedupInput), HOLD, JSON.stringify(input) ?? "undefined");
  }
});

test("a caseId that is not a non-empty string is HOLD", () => {
  for (const caseId of [undefined, null, "", 6, ["C6"]]) {
    assert.deepStrictEqual(dedupCandidate(baseInput({ caseId })), HOLD, JSON.stringify(caseId) ?? "undefined");
  }
});

test("both post and posts, or neither, is HOLD", () => {
  const posts = [{ service: "PROFILE", postId: "17", version: 2 }];
  for (const overrides of [{ posts }, { post: undefined }]) {
    assert.deepStrictEqual(dedupCandidate(baseInput(overrides)), HOLD);
  }
});

test("a post that is not an object is HOLD", () => {
  for (const value of [null, "17", 17, []]) {
    assert.deepStrictEqual(dedupCandidate(baseInput({ post: value })), HOLD, JSON.stringify(value));
  }
});
