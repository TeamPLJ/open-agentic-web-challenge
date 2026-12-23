import assert from "node:assert/strict";
import { test } from "node:test";
import { externalImports, recordGlobalIo } from "../testing/io-guard.ts";
import { decideFollowup } from "./decide-followup.ts";

/** The base direct reply of the cases in issue #19. */
function reply(overrides: Record<string, unknown> = {}) {
  return {
    site: "VIDEO",
    replySite: "VIDEO",
    target: "VIDEO/51",
    replyTarget: "VIDEO/51",
    requestId: "QV1",
    replyRequest: "QV1",
    code: "NEED_INFO",
    ...overrides,
  };
}

const INVALID = { state: "INVALID" };

test("case 1: a request for more information on the same post prepares the supplement", () => {
  assert.deepStrictEqual(decideFollowup(reply()), { next: "PREPARE_SUPPLEMENT", write: false });
});

test("case 2: a reply about another post is INVALID", () => {
  assert.deepStrictEqual(decideFollowup(reply({ replyTarget: "VIDEO/52" })), INVALID);
});

for (const [number, code, next] of [
  [3, "DECLINED", "REVIEW_REASON"],
  [4, "NO_ACTION", "SUPPORT"],
  [5, "RESOLVED", "VERIFY"],
] as const) {
  test(`case ${number}: a direct reply ${code} is ${next}`, () => {
    assert.deepStrictEqual(decideFollowup(reply({ code })), { next, write: false });
  });
}

test("a direct reply PENDING is WAIT and carries nothing but next and write", () => {
  assert.deepStrictEqual(decideFollowup(reply({ code: "PENDING" })), { next: "WAIT", write: false });
});

test("a direct reply of another site or another request is INVALID", () => {
  assert.deepStrictEqual(decideFollowup(reply({ replySite: "SOCIAL" })), INVALID);
  assert.deepStrictEqual(decideFollowup(reply({ replyRequest: "QV2" })), INVALID);
});

/** The entry of D13 in cases 6 to 8. */
const ENTRY = {
  site: "VIDEO",
  requestId: "QV1",
  receiptId: "RV1",
  code: "NEED_INFO",
  revision: 2,
  service: "VIDEO",
  postId: "51",
  missing: ["description"],
};

/** A looked-up result without the reply fields, in a tab that knows the post. */
function lookup(overrides: Record<string, unknown> = {}) {
  return { site: "VIDEO", target: "VIDEO/51", requestId: "QV1", entry: ENTRY, ...overrides };
}

test("case 6: a restored tab confirms the post before anything else", () => {
  assert.deepStrictEqual(decideFollowup(reply({ target: null, entry: ENTRY })), {
    next: "CONFIRM_TARGET",
    write: false,
    target: "VIDEO/51",
  });
});

test("case 7: on the confirmed post the supplement is prepared with the missing items", () => {
  assert.deepStrictEqual(decideFollowup(reply({ entry: ENTRY })), {
    next: "PREPARE_SUPPLEMENT",
    write: false,
    target: "VIDEO/51",
    missing: ["description"],
  });
});

test("case 8: an entry of another post than the one in the tab is INVALID", () => {
  assert.deepStrictEqual(decideFollowup(reply({ target: "VIDEO/52", entry: ENTRY })), INVALID);
});

/** A looked-up result asked by the request number alone, as in cases 9 to 12. */
function byNumber(code: string) {
  return { site: "VIDEO", requestId: "QV1", entry: { site: "VIDEO", requestId: "QV1", code } };
}

for (const [number, code, next] of [
  [9, "RESOLVED", "VERIFY"],
  [10, "NO_ACTION", "SUPPORT"],
  [11, "DECLINED", "REVIEW_REASON"],
  [12, "PENDING", "WAIT"],
] as const) {
  test(`case ${number}: a looked-up ${code} is ${next} by the request number alone`, () => {
    assert.deepStrictEqual(decideFollowup(byNumber(code)), { next, write: false });
  });
}

test("an entry of another site or another request is INVALID", () => {
  assert.deepStrictEqual(decideFollowup(lookup({ entry: { ...ENTRY, site: "SOCIAL" } })), INVALID);
  assert.deepStrictEqual(decideFollowup(lookup({ entry: { ...ENTRY, requestId: "QV2" } })), INVALID);
});

test("the reply fields of a looked-up result match when they are there", () => {
  const same = { replySite: "VIDEO", replyRequest: "QV1", code: "NEED_INFO", replyTarget: "VIDEO/51" };
  assert.deepStrictEqual(decideFollowup(lookup(same)), decideFollowup(lookup()));
  for (const other of [{ replySite: "SOCIAL" }, { replyRequest: "QV2" }, { code: "RESOLVED" }, { replyTarget: "VIDEO/52" }]) {
    assert.deepStrictEqual(decideFollowup(lookup(other)), INVALID, JSON.stringify(other));
  }
});

test("replyTarget is compared with the location of the entry, also in a restored tab", () => {
  assert.deepStrictEqual(decideFollowup(lookup({ target: null, replyTarget: "VIDEO/52" })), INVALID);
});

test("replyTarget is compared with target when the entry has no location", () => {
  const numberOnly = { ...byNumber("RESOLVED"), target: "VIDEO/51" };
  assert.deepStrictEqual(decideFollowup({ ...numberOnly, replyTarget: "VIDEO/51" }), { next: "VERIFY", write: false });
  assert.deepStrictEqual(decideFollowup({ ...numberOnly, replyTarget: "VIDEO/52" }), INVALID);
});

test("missing is a copy of the entry's list", () => {
  const input = lookup({ entry: { ...ENTRY, missing: ["description"] } });
  const result = decideFollowup(input);
  assert.ok("missing" in result);
  result.missing!.push("capacity");
  assert.deepStrictEqual(input.entry, ENTRY);
});

test("it changes no input, calls no tool and stores or sends nothing", () => {
  const inputs = [reply(), lookup(), lookup({ target: null }), byNumber("RESOLVED"), reply({ code: "BANANA" })];
  for (const input of [...inputs, byNumber("UNKNOWN_OUTCOME"), { state: "REJECTED", code: "CONFLICT" }]) {
    const snapshot = structuredClone(input);
    const calls = recordGlobalIo(() => void decideFollowup(input));
    assert.deepStrictEqual(calls, []);
    assert.deepStrictEqual(input, snapshot);
  }
});

test("the module imports nothing outside the project", () => {
  assert.deepStrictEqual(externalImports(new URL("./decide-followup.ts", import.meta.url)), []);
});

/** Every input here is one the function cannot read: `name` tells which. */
function assertInvalid(inputs: Record<string, unknown>) {
  for (const [name, input] of Object.entries(inputs)) {
    assert.deepStrictEqual(decideFollowup(input), INVALID, name);
  }
}

/** The object without one of its keys. */
function without(record: Record<string, unknown>, key: string) {
  return Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));
}

test("input or an entry that is not a plain object is INVALID", () => {
  for (const input of [undefined, null, 1, "reply", [], new Map(), Object.assign([], reply())]) {
    assert.deepStrictEqual(decideFollowup(input), INVALID, String(input));
  }
  assertInvalid({
    "entry {}": lookup({ entry: {} }),
    "entry null": lookup({ entry: null }),
    "entry undefined": lookup({ entry: undefined }),
    "entry array": lookup({ entry: [] }),
    "entry array with fields": lookup({ entry: Object.assign([], ENTRY) }),
  });
});

/** The field of a direct reply that has to equal each field; `code` has no other side. */
const COUNTERPART = {
  site: "replySite",
  replySite: "site",
  target: "replyTarget",
  replyTarget: "target",
  requestId: "replyRequest",
  replyRequest: "requestId",
  code: "code",
};

test("a direct reply needs all seven fields as non-blank strings, also when both sides agree", () => {
  for (const [key, other] of Object.entries(COUNTERPART)) {
    assertInvalid({ [`no ${key}`]: without(reply(), key) });
    for (const value of [undefined, null, 1, "", "  "]) {
      // The same broken value on both sides, so that comparing them is not enough.
      assertInvalid({ [`${key} ${JSON.stringify(value)}`]: reply({ [key]: value, [other]: value }) });
    }
  }
});

test("only the sites SOCIAL and VIDEO are read", () => {
  const social = { site: "SOCIAL", replySite: "SOCIAL", target: "PHOTO/17", replyTarget: "PHOTO/17" };
  assert.deepStrictEqual(decideFollowup(reply(social)), { next: "PREPARE_SUPPLEMENT", write: false });
  assertInvalid({
    "direct reply of another site": reply({ site: "OTHER", replySite: "OTHER" }),
    "lookup of another site": { ...byNumber("RESOLVED"), site: "OTHER", entry: { site: "OTHER", requestId: "QV1", code: "RESOLVED" } },
  });
});

test("an unknown code is INVALID, and so is UNKNOWN_OUTCOME in a direct reply", () => {
  assertInvalid(
    Object.fromEntries(
      ["BANANA", "resolved", "constructor", "UNKNOWN_OUTCOME"].map((code) => [`direct ${code}`, reply({ code })]),
    ),
  );
  assertInvalid({ "looked-up BANANA": byNumber("BANANA"), "looked-up constructor": byNumber("constructor") });
});

test("the target of a direct reply is a post of its site", () => {
  const at = (site: string, target: string) => reply({ site, replySite: site, target, replyTarget: target });
  for (const [site, target] of [["SOCIAL", "PROFILE/0"], ["VIDEO", `VIDEO/${"9".repeat(18)}`]] as const) {
    assert.ok("next" in decideFollowup(at(site, target)), target);
  }
  assertInvalid(
    Object.fromEntries(
      [
        ["VIDEO", "PHOTO/51"],
        ["SOCIAL", "VIDEO/51"],
        ["VIDEO", "VIDEO/051"],
        ["VIDEO", `VIDEO/${"9".repeat(19)}`],
        ["VIDEO", "VIDEO/"],
        ["VIDEO", "VIDEO"],
        ["VIDEO", "VIDEO/51/2"],
        ["VIDEO", "VIDEO/5a"],
        ["VIDEO", "https://video.example/VIDEO/51"],
      ].map(([site, target]) => [`${site} ${target}`, at(site!, target!)]),
    ),
  );
});

/** A looked-up NEED_INFO with `overrides` in the entry, in a restored tab. */
function needInfo(overrides: Record<string, unknown> = {}, site = "VIDEO") {
  return { site, target: null, requestId: "QV1", entry: { ...ENTRY, site, ...overrides } };
}

test("the location of a NEED_INFO entry is a post of its site", () => {
  for (const service of ["PROFILE", "PHOTO"]) {
    assert.deepStrictEqual(decideFollowup(needInfo({ service }, "SOCIAL")), {
      next: "CONFIRM_TARGET",
      write: false,
      target: `${service}/51`,
    });
  }
  assertInvalid({
    "VIDEO with PHOTO": needInfo({ service: "PHOTO" }),
    "SOCIAL with VIDEO": needInfo({}, "SOCIAL"),
    "leading zero": needInfo({ postId: "051" }),
    "19 digits": needInfo({ postId: "1".repeat(19) }),
    "postId number": needInfo({ postId: 51 }),
    "postId blank": needInfo({ postId: " " }),
    "postId with a slash": needInfo({ postId: "5/1" }),
    "no service": needInfo({ service: undefined }),
    "no postId": needInfo({ postId: undefined }),
  });
});

test("the missing list of NEED_INFO is a filled list of known names, each once", () => {
  const names = [
    "capacity",
    "description",
    "timeRange",
    "position",
    "medium",
    "change",
    "displayName",
    "profile",
    "userName",
    "relationship",
    "subject",
    "kind",
    "consent",
    "ageAtCreation",
  ];
  assert.deepStrictEqual(decideFollowup(lookup({ entry: { ...ENTRY, missing: names } })), {
    next: "PREPARE_SUPPLEMENT",
    write: false,
    target: "VIDEO/51",
    missing: names,
  });
  const bad: Record<string, unknown> = {
    "no list": undefined,
    "a string": "description",
    "an array-like": { 0: "description", length: 1 },
    empty: [],
    "a hole": Array(1),
    "a hole after a name": Object.assign(Array(2), { 0: "description" }),
    "a number": [1],
    "a blank": [" "],
    "an unknown name": ["<script>"],
    "a padded name": ["description "],
    "one name twice": ["description", "description"],
  };
  for (const [name, missing] of Object.entries(bad)) {
    // Before the post is confirmed and after it.
    assertInvalid({ [name]: needInfo({ missing }), [`${name}, confirmed`]: lookup({ entry: { ...ENTRY, missing } }) });
  }
});

test("an optional field of a looked-up result is left out or a non-blank string", () => {
  const numberOnly = byNumber("RESOLVED");
  for (const key of ["replySite", "replyRequest", "code", "replyTarget"]) {
    for (const value of [null, 1, "", "  "]) assertInvalid({ [`${key} ${JSON.stringify(value)}`]: { ...numberOnly, [key]: value } });
  }
  // `target` may also be null, as after a restore.
  assert.ok("next" in decideFollowup({ ...numberOnly, target: null }));
  for (const target of [1, "", "  ", {}]) assertInvalid({ [`target ${JSON.stringify(target)}`]: { ...numberOnly, target } });
  for (const key of ["site", "requestId"]) assertInvalid({ [`no ${key}`]: without(numberOnly, key) });
  for (const key of ["site", "requestId", "code"]) {
    assertInvalid({ [`no entry.${key}`]: { ...numberOnly, entry: without(numberOnly.entry, key) } });
  }
  // The same broken request number on both sides.
  for (const requestId of [undefined, null, 1, "", "  "]) {
    assertInvalid({ [`requestId ${requestId}`]: { site: "VIDEO", requestId, entry: { site: "VIDEO", requestId, code: "RESOLVED" } } });
  }
});

test("input that fails when it is read is INVALID instead of an exception", () => {
  const fail = () => {
    throw new Error("unreadable");
  };
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assertInvalid({
    "a getter": Object.defineProperty(reply(), "code", { get: fail, enumerable: true }),
    "a getter in the entry": lookup({ entry: Object.defineProperty({ ...ENTRY }, "missing", { get: fail }) }),
    "a revoked proxy": proxy,
    "a revoked entry": lookup({ entry: proxy }),
  });
});

test("each value is read once, so what was checked is what is put out", () => {
  const reads = new Map<string, number>();
  const counted = (record: Record<string, unknown>, prefix: string) =>
    new Proxy(record, {
      get: (target, key) => {
        const name = prefix + String(key);
        reads.set(name, (reads.get(name) ?? 0) + 1);
        return Reflect.get(target, key);
      },
    });
  const entry = counted({ ...ENTRY }, "entry.");
  assert.ok("next" in decideFollowup(counted(lookup({ code: "NEED_INFO", replyTarget: "VIDEO/51", entry }), "")));
  assert.ok("next" in decideFollowup(counted({ state: "REJECTED" }, "passed.")));
  assert.deepStrictEqual([...reads].filter(([, count]) => count > 1), []);
});

test("a state of D13 passes through as next, whatever comes with it", () => {
  for (const state of ["VERIFY_ACCOUNT", "RETRY_CHECK", "REJECTED"]) {
    assert.deepStrictEqual(decideFollowup({ state }), { next: state, write: false }, state);
  }
  // `code` here is the reason of a refusal, and the rest of D13's output is not read either.
  const refused = { ...reply(), state: "REJECTED", code: "IN_PROGRESS", entries: [], entry: ENTRY };
  assert.deepStrictEqual(decideFollowup(refused), { next: "REJECTED", write: false });
});

test("any other state is INVALID, also next to a readable reply or entry", () => {
  assertInvalid(
    Object.fromEntries(
      [undefined, null, 1, "", "  ", "UNKNOWN_OUTCOME", "rejected", "REJECTED ", "INVALID", ["REJECTED"]].map((state) => [
        `state ${JSON.stringify(state)}`,
        { ...reply(), entry: ENTRY, state },
      ]),
    ),
  );
});

// The example of the service design answers INVALID here; the team decided on WAIT.
test("a looked-up UNKNOWN_OUTCOME is WAIT, so the same report is not sent again", () => {
  assert.deepStrictEqual(decideFollowup(byNumber("UNKNOWN_OUTCOME")), { next: "WAIT", write: false });
  assert.deepStrictEqual(decideFollowup(lookup({ entry: { ...ENTRY, code: "UNKNOWN_OUTCOME" } })), {
    next: "WAIT",
    write: false,
  });
});

// Hand-written in the shapes of the D13 and P09 examples of the service design; neither is built.
test("inputs shaped like the design examples of D13 and P09 give the expected next", () => {
  const pair = { site: "VIDEO", requestId: "QV1" };
  const card = { caseId: "C6", waiting: ["VIDEO/52"], deletionVerified: false };
  // D13 keeps several entries, and the caller picks the one with the original number.
  const entries = [
    { site: "SOCIAL", requestId: "QS1", receiptId: "RF", code: "PENDING", revision: 1 },
    { ...pair, receiptId: "RV1", code: "NEED_INFO", revision: 2, service: "VIDEO", postId: "51", missing: ["description"] },
  ];
  const entry = entries.find(({ site, requestId }) => site === pair.site && requestId === pair.requestId);
  assert.deepStrictEqual(decideFollowup({ ...pair, entry }), { next: "CONFIRM_TARGET", write: false, target: "VIDEO/51" });
  assert.deepStrictEqual(decideFollowup({ ...pair, entry, target: "VIDEO/51" }), {
    next: "PREPARE_SUPPLEMENT",
    write: false,
    target: "VIDEO/51",
    missing: ["description"],
  });

  const lost = { ...pair, code: "UNKNOWN_OUTCOME", revision: 0 };
  assert.deepStrictEqual(decideFollowup({ ...pair, entry: lost }), { next: "WAIT", write: false });

  for (const [state, code] of [
    ["VERIFY_ACCOUNT", "NOT_FOUND"],
    ["RETRY_CHECK", "LOOKUP_FAILED"],
    ["REJECTED", "CONFLICT"],
  ]) {
    const output = { ...card, entries: [], requests: [pair], write: false, state, code };
    assert.deepStrictEqual(decideFollowup(output), { next: state, write: false }, state);
  }
});

test("a rejected entry of D13 is REJECTED, with nothing to send", () => {
  const entry = { site: "VIDEO", requestId: "QV1", code: "REJECTED", rejectCode: "CONFLICT", revision: 0 };
  assert.deepStrictEqual(decideFollowup({ site: "VIDEO", requestId: "QV1", entry }), { next: "REJECTED", write: false });
});
