import assert from "node:assert/strict";
import { test } from "node:test";
import { planNextAction, type PlanInput } from "../planner/plan-next-action.ts";
import { externalImports, recordGlobalIo } from "../testing/io-guard.ts";
import { dedupCandidate, type DedupInput, type DedupListInput } from "./dedup-candidate.ts";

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
    assert.deepStrictEqual(dedupCandidate(baseInput({ rows })), HOLD);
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

/** Issue #13 list input over the base input. Its `post` is dropped: with `posts` beside it, the spec holds. */
function listInput(overrides: Record<string, unknown> = {}): DedupListInput {
  const { post: _post, ...base } = baseInput();
  return { ...base, posts: [LISTED], site: "SOCIAL", code: "MATCH", issuedList: ["A1", "A2"], ...overrides } as DedupListInput;
}

/** The base post as a search list carries it: no site and no code of its own. */
const LISTED = { service: "PROFILE", postId: "17", version: 2 };
const PHOTO_ROW = { key: ["C6", "SOCIAL", "PHOTO", "17"], candidate: "A2", version: 2 };

test("case 24: a list is judged in order and one HOLD does not stop the rest", () => {
  const posts = [LISTED, LISTED, { ...LISTED, service: "VIDEO" }, { ...LISTED, service: "PHOTO" }];
  assert.deepStrictEqual(dedupCandidate(listInput({ posts })), {
    results: [{ ...STORED, review: true }, { ...STORED, review: false }, HOLD, { ...PHOTO_ROW, review: true }],
    rows: [STORED, PHOTO_ROW],
  });
});

test("case 25: a list whose own code is not MATCH is HOLD, whatever its posts say", () => {
  const input = listInput({ posts: [{ ...LISTED, code: "MATCH" }], code: "EMPTY", issuedList: ["A1"] });
  assert.deepStrictEqual(dedupCandidate(input), HOLD);
});

test("a list's site and code win over a post's own", () => {
  const posts = [{ ...LISTED, site: "VIDEO", code: "EMPTY" }];
  assert.deepStrictEqual(dedupCandidate(listInput({ posts })), { results: [{ ...STORED, review: true }], rows: [STORED] });
});

test("posts that are not a non-empty array are HOLD as a whole", () => {
  for (const posts of [[], null, "17", {}, { length: 1 }, LISTED]) {
    assert.deepStrictEqual(dedupCandidate(listInput({ posts })), HOLD, JSON.stringify(posts));
  }
});

test("a list with a post beside it, or a list on a bad case, delegation or stored list, is HOLD", () => {
  const overrides = [{ post: baseInput().post }, { caseId: "" }, { active: false }, { rows: [STORED, STORED] }];
  for (const override of overrides) {
    assert.deepStrictEqual(dedupCandidate(listInput(override)), HOLD, JSON.stringify(override));
  }
});

test("an item that is not an object is HOLD by itself", () => {
  const posts = [null, "17", [], , LISTED];
  assert.deepStrictEqual(dedupCandidate(listInput({ posts })), {
    results: [HOLD, HOLD, HOLD, HOLD, { ...STORED, review: true }],
    rows: [STORED],
  });
});

test("the same post at v2 then v3 is raised to v3 and needs review both times", () => {
  const posts = [LISTED, { ...LISTED, version: 3 }];
  assert.deepStrictEqual(dedupCandidate(listInput({ posts })), {
    results: [{ ...STORED, review: true }, { ...STORED, version: 3, review: true }],
    rows: [{ ...STORED, version: 3 }],
  });
});

test("the same post at v3 then v2 keeps v3 and holds the older one", () => {
  const posts = [{ ...LISTED, version: 3 }, LISTED];
  assert.deepStrictEqual(dedupCandidate(listInput({ posts })), {
    results: [{ ...STORED, version: 3, review: true }, HOLD],
    rows: [{ ...STORED, version: 3 }],
  });
});

test("a refused number is not used up, so later new posts are HOLD on it too", () => {
  // A1 is taken by the stored row; " A2" is malformed.
  for (const first of ["A1", " A2", "", 7]) {
    const posts = [{ ...LISTED, service: "PHOTO" }, { ...LISTED, postId: "18" }, LISTED];
    const result = dedupCandidate(listInput({ posts, rows: [STORED], issuedList: [first, "A9"] }));
    assert.deepStrictEqual(result, { results: [HOLD, HOLD, { ...STORED, review: false }], rows: [STORED] }, String(first));
  }
});

test("a post held for another reason uses up no number", () => {
  const posts = [{ ...LISTED, postId: "017" }, LISTED];
  assert.deepStrictEqual(dedupCandidate(listInput({ posts })), {
    results: [HOLD, { ...STORED, review: true }],
    rows: [STORED],
  });
});

test("once the numbers run out only new posts are HOLD", () => {
  const posts = [LISTED, { ...LISTED, service: "PHOTO" }, LISTED];
  assert.deepStrictEqual(dedupCandidate(listInput({ posts, issuedList: ["A1"] })), {
    results: [{ ...STORED, review: true }, HOLD, { ...STORED, review: false }],
    rows: [STORED],
  });
});

test("without an array of numbers only new posts are HOLD", () => {
  const posts = [{ ...LISTED, service: "PHOTO" }, LISTED];
  for (const issuedList of [undefined, null, "A2", { 0: "A2" }]) {
    const result = dedupCandidate(listInput({ posts, rows: [STORED], issuedList }));
    assert.deepStrictEqual(result, { results: [HOLD, { ...STORED, review: false }], rows: [STORED] }, String(issuedList));
  }
});

test("stored rows keep their order and new rows follow them", () => {
  const video = { key: ["C7", "VIDEO", "VIDEO", "51"], candidate: "B1", version: 1 };
  const posts = [{ ...LISTED, service: "PHOTO" }, { ...LISTED, version: 3 }];
  const result = dedupCandidate(listInput({ posts, rows: [video, STORED], issuedList: ["A2"] }));
  assert.ok("rows" in result);
  assert.deepStrictEqual(result.rows, [video, { ...STORED, version: 3 }, PHOTO_ROW]);
});

test("extra fields reach neither the results nor the rows", () => {
  const extra = { alias: "demo", signal: "PHOTO_SIMILAR" };
  const rows = [{ ...PHOTO_ROW, ...extra, review: true }];
  const result = dedupCandidate(listInput({ posts: [{ ...LISTED, ...extra }], rows, issuedList: ["A1"] }));
  assert.deepStrictEqual(result, { results: [{ ...STORED, review: true }], rows: [PHOTO_ROW, STORED] });
});

test("judging a list leaves the input unchanged, returns new rows and does no I/O", () => {
  const posts = [{ ...LISTED, version: 3 }, { ...LISTED, service: "PHOTO" }];
  const input = listInput({ posts, rows: [structuredClone(STORED)] });
  const snapshot = structuredClone(input);
  let result: ReturnType<typeof dedupCandidate> | undefined;
  const calls = recordGlobalIo(() => void (result = dedupCandidate(input)));
  assert.deepStrictEqual(calls, []);
  assert.deepStrictEqual(input, snapshot);
  assert.ok(result && "rows" in result);
  assert.notStrictEqual(result.rows, input.rows);
  assert.notStrictEqual(result.rows[0], input.rows[0]);
  assert.notStrictEqual(result.rows[0]?.key, input.rows[0]?.key);
});

/** What the caller hands D06 to follow up on one candidate: the stored rows and its number. */
function followUpInput(rows: PlanInput["candidates"], candidateRef: string): PlanInput {
  return {
    site: "SOCIAL",
    active: true,
    sites: ["SOCIAL"],
    available: ["SOCIAL"],
    clue: "URL",
    purposes: ["PUBLIC"],
    remaining: 5,
    caseId: "C6",
    candidates: rows,
    candidateRef,
  };
}

/** The plan for the post in `service` numbered 17. */
function expectedPlan(service: string) {
  return { site: "SOCIAL", action: "get_post_public", remaining: 5, service, postId: "17" };
}

test("a single post's verdict, put into rows, is the target D06 plans for", () => {
  const result = dedupCandidate(baseInput());
  assert.ok("candidate" in result);
  const rows = [{ key: result.key, candidate: result.candidate, version: result.version }];
  assert.deepStrictEqual(planNextAction(followUpInput(rows, result.candidate)), expectedPlan("PROFILE"));
});

test("each number from a list plans its own post, with no I/O and nothing changed", () => {
  const input = listInput({ posts: [LISTED, { ...LISTED, service: "PHOTO" }] });
  const snapshot = structuredClone(input);
  const calls = recordGlobalIo(() => {
    const listed = dedupCandidate(input);
    assert.ok("rows" in listed);
    const rowsBefore = structuredClone(listed.rows);
    assert.deepStrictEqual(planNextAction(followUpInput(listed.rows, "A1")), expectedPlan("PROFILE"));
    assert.deepStrictEqual(planNextAction(followUpInput(listed.rows, "A2")), expectedPlan("PHOTO"));
    assert.deepStrictEqual(listed.rows, rowsBefore);
  });
  assert.deepStrictEqual(calls, []);
  assert.deepStrictEqual(input, snapshot);
});

test("another case's number plans nothing", () => {
  const other = { key: ["C7", "SOCIAL", "PHOTO", "17"], candidate: "B1", version: 1 };
  const listed = dedupCandidate(listInput({ rows: [other] }));
  assert.ok("rows" in listed);
  assert.deepStrictEqual(planNextAction(followUpInput(listed.rows, "B1")), { state: "REPLAN" });
});
