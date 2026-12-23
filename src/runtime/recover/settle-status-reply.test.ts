import assert from "node:assert/strict";
import { test } from "node:test";
import { solve } from "../../platform/status/index.ts";
import { settleStatusReply } from "./settle-status-reply.ts";

// A verified original attempt and a PENDING reply for it. A fresh copy on every call.
function baseInput(overrides: Record<string, unknown> = {}): any {
  return {
    attempt: attempt(),
    history: "UNKNOWN",
    reply: reply("PENDING"),
    ...overrides,
  };
}

function attempt(overrides: Record<string, unknown> = {}) {
  return { caseId: "C6", account: "U1", site: "VIDEO", requestId: "QV1", ...overrides };
}

// The shape P10 report_status returns for a found request.
function reply(code: string, overrides: Record<string, unknown> = {}) {
  return { site: "VIDEO", requestId: "QV1", receiptId: "RV1", revision: 1, code, ...overrides };
}

test("PENDING keeps the auto-check and holds a new submission", () => {
  assert.deepStrictEqual(settleStatusReply(baseInput()), { history: "PENDING", autoCheck: true, holdSubmit: true });
});

// NOT_FOUND and LOOKUP_FAILED carry a code only.
const rows: Array<[unknown, string, boolean, boolean]> = [
  [{ code: "LOOKUP_FAILED" }, "LOOKUP_FAILED", true, true],
  [{ code: "NOT_FOUND" }, "NOT_FOUND", false, true],
  [reply("NEED_INFO", { service: "VIDEO", postId: "51", missing: ["Y1"] }), "NEED_INFO", false, true],
  [reply("RESOLVED"), "RESOLVED", false, false],
  [reply("DECLINED"), "DECLINED", false, false],
  [reply("NO_ACTION"), "NO_ACTION", false, false],
];

for (const [answer, history, autoCheck, holdSubmit] of rows) {
  test(`${history} reply sets autoCheck ${autoCheck} and holdSubmit ${holdSubmit}`, () => {
    assert.deepStrictEqual(settleStatusReply(baseInput({ reply: answer })), { history, autoCheck, holdSubmit });
  });
}

// A previous NOT_FOUND means this reply answers a manual recheck.
const rechecks: Array<[unknown, string, boolean]> = [
  [reply("PENDING"), "PENDING", true],
  [reply("RESOLVED"), "RESOLVED", false],
  [{ code: "NOT_FOUND" }, "NOT_FOUND", true],
  [{ code: "LOOKUP_FAILED" }, "NOT_FOUND", true],
];

for (const [answer, history, holdSubmit] of rechecks) {
  test(`after NOT_FOUND, ${(answer as { code: string }).code} leaves the auto-check off`, () => {
    assert.deepStrictEqual(settleStatusReply(baseInput({ history: "NOT_FOUND", reply: answer })), {
      history,
      autoCheck: false,
      holdSubmit,
    });
  });
}

const undecided = { history: "UNKNOWN", autoCheck: false, holdSubmit: true };

// Each entry breaks exactly one condition of the base input.
const mismatches: Array<[string, unknown]> = [
  ["another site", reply("RESOLVED", { site: "SOCIAL" })],
  ["another request number", reply("RESOLVED", { requestId: "QV2" })],
  ["no site", reply("RESOLVED", { site: undefined })],
  ["no request number", reply("RESOLVED", { requestId: undefined })],
  ["another site on NOT_FOUND", { code: "NOT_FOUND", site: "SOCIAL" }],
  ["another request number on LOOKUP_FAILED", { code: "LOOKUP_FAILED", requestId: "QV2" }],
];

for (const [name, answer] of mismatches) {
  test(`a reply with ${name} settles nothing`, () => {
    assert.deepStrictEqual(settleStatusReply(baseInput({ reply: answer })), undecided);
  });
}

test("a mismatched reply leaves a PENDING history and its hold as they were", () => {
  const input = baseInput({ history: "PENDING", reply: reply("RESOLVED", { requestId: "QV2" }) });
  assert.deepStrictEqual(settleStatusReply(input), { history: "PENDING", autoCheck: false, holdSubmit: true });
});

const malformed: Array<[string, unknown]> = [
  ["a null input", null],
  ["no attempt", baseInput({ attempt: undefined })],
  ...["caseId", "account", "site", "requestId"].map(
    (key): [string, unknown] => [`a blank attempt ${key}`, baseInput({ attempt: attempt({ [key]: " " }) })],
  ),
  // Without a site or number on either side, the two must still not count as a match.
  [
    "no site on the attempt or the reply",
    baseInput({ attempt: attempt({ site: undefined }), reply: reply("RESOLVED", { site: undefined }) }),
  ],
  ["no reply", baseInput({ reply: undefined })],
  ["an unknown reply code", baseInput({ reply: reply("INVALID") })],
  ["a tab-only state as the reply code", baseInput({ reply: reply("CHECKING") })],
];

for (const [name, input] of malformed) {
  test(`${name} settles nothing and does not throw`, () => {
    assert.deepStrictEqual(settleStatusReply(input as any), undecided);
  });
}

test("an unlisted previous history settles nothing and is reported as UNKNOWN", () => {
  assert.deepStrictEqual(settleStatusReply(baseInput({ history: "DONE" })), undecided);
});

test("the reply the P10 lookup returns is accepted as it is", () => {
  const found = solve({
    site: "VIDEO",
    available: true,
    record: { site: "VIDEO", requestId: "QV1", receiptId: "RV1", code: "PENDING", revision: 1 },
    account: "U1",
    owner: "U1",
    requestId: "QV1",
  });
  assert.deepStrictEqual(settleStatusReply({ attempt: attempt(), history: "UNKNOWN", reply: found }), {
    history: "PENDING",
    autoCheck: true,
    holdSubmit: true,
  });
});
