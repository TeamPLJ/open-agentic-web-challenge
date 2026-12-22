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
  receiptId: "RC1",
  code: "NEED_INFO",
  revision: 1,
  service: "VIDEO",
  postId: "51",
  missing: ["description"],
};

/** A looked-up result in a tab that knows the post, or has `target: null` after a restore. */
function lookup(overrides: Record<string, unknown> = {}) {
  return { site: "VIDEO", target: "VIDEO/51", requestId: "QV1", entry: ENTRY, ...overrides };
}

test("case 6: a restored tab confirms the post before anything else", () => {
  assert.deepStrictEqual(decideFollowup(lookup({ target: null })), {
    next: "CONFIRM_TARGET",
    write: false,
    target: "VIDEO/51",
  });
});

test("case 7: on the confirmed post the supplement is prepared with the missing items", () => {
  assert.deepStrictEqual(decideFollowup(lookup()), {
    next: "PREPARE_SUPPLEMENT",
    write: false,
    target: "VIDEO/51",
    missing: ["description"],
  });
});

test("case 8: an entry of another post than the one in the tab is INVALID", () => {
  assert.deepStrictEqual(decideFollowup(lookup({ target: "VIDEO/52" })), INVALID);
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
  for (const input of [reply(), lookup(), lookup({ target: null }), byNumber("RESOLVED"), reply({ code: "BANANA" })]) {
    const snapshot = structuredClone(input);
    const calls = recordGlobalIo(() => void decideFollowup(input));
    assert.deepStrictEqual(calls, []);
    assert.deepStrictEqual(input, snapshot);
  }
});

test("the module imports nothing outside the project", () => {
  assert.deepStrictEqual(externalImports(new URL("./decide-followup.ts", import.meta.url)), []);
});
