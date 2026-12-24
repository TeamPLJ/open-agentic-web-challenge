import assert from "node:assert/strict";
import { test } from "node:test";
import { solve } from "../../platform/status/index.ts";
import { judgeWriteOutcome } from "../outcome/judge-write-outcome.ts";
import { settleDirectRejection, settleStatusReply } from "./settle-status-reply.ts";

// QP1 enrolled registration Z1 on VIDEO. QC1 asks to cancel it. A fresh copy on every call.
const login = { caseId: "C6", account: "U1", site: "VIDEO", session: "S1", epoch: 4, space: 1, registration: "Z1" };
const scope = { ...login, protectionRequestId: "QP1", protectionReceiptId: "RP1", cancelRequestId: "QC1" };
const viewer = { ...login, role: "VIEWER", owner: "U1", version: 7 };

function cancelInput(overrides: Record<string, unknown> = {}): any {
  return {
    attempt: { caseId: "C6", account: "U1", site: "VIDEO", requestId: "QC1", purpose: "CANCEL", target: "Z1" },
    scope: { ...scope }, viewer: { ...viewer }, currentViewer: { ...viewer },
    cancelSequence: 2, contextSequence: 3, protectionReceiptId: "RP1",
    history: "UNKNOWN",
    reply: reply("PENDING"),
    registration: "Z1",
    held: [held("51"), held("52"), held("53")],
    consented: true,
    account: "U1",
    protectionRequestId: "QP1",
    current: current(),
    existingPosts: [post("51"), post("53")],
    ...overrides,
  };
}

function post(postId: string) {
  return { site: "VIDEO", service: "VIDEO", postId };
}

// The shape P13 noticeFromDesk takes as its incoming notification.
function held(postId: string, registration = "Z1") {
  return { noticeFor: registration, notice: post(postId) };
}

// The P10 report_status reply for the cancel request.
function reply(code: string) {
  return { site: "VIDEO", requestId: "QC1", receiptId: "RC1", revision: 1, code };
}

function success(overrides: Record<string, unknown> = {}) {
  return { ...reply("RESOLVED"), registration: "Z1", enabled: false, ...overrides };
}

// The P10 lookup of the enrolment request, as noticeFromDesk and cancellationFromDesk take it.
function current(overrides: Record<string, unknown> = {}) {
  return { version: 7, pending: false, receipt: {
    site: "VIDEO", requestId: "QP1", receiptId: "RP1", revision: 1, code: "RESOLVED",
    registration: "Z1", enabled: true, ...overrides,
  } };
}

const allHeld = [held("51"), held("52"), held("53")];

const unresolved: Array<[string, Record<string, unknown>, string]> = [
  ["a mismatched reply", { reply: { ...reply("DECLINED"), requestId: "QC2" } }, "UNKNOWN"],
  ["PENDING", { reply: reply("PENDING") }, "PENDING"],
  ["LOOKUP_FAILED", { reply: { code: "LOOKUP_FAILED" } }, "LOOKUP_FAILED"],
  ["NOT_FOUND", { reply: { code: "NOT_FOUND" } }, "NOT_FOUND"],
];

for (const [name, overrides, history] of unresolved) {
  test(`cancellation with ${name} holds the cancel and the notices`, () => {
    const output = settleStatusReply(cancelInput(overrides));
    assert.equal(output.history, history);
    assert.equal(output.holdCancel, true);
    assert.deepStrictEqual(output.held, allHeld);
    assert.deepStrictEqual(output.deliver, []);
  });
}

test("a confirmed cancellation releases the hold and discards the notices", () => {
  assert.deepStrictEqual(settleStatusReply(cancelInput({ reply: success() })), {
    history: "RESOLVED", autoCheck: false, holdSubmit: false, holdCancel: false, held: [], deliver: [],
  });
});

// Each entry breaks exactly one condition of the success reply.
const unconfirmed: Array<[string, unknown]> = [
  ["another site", success({ site: "SOCIAL" })],
  ["another cancel request number", success({ requestId: "QC2" })],
  ["another registration", success({ registration: "Z2" })],
  ["enabled still true", success({ enabled: true })],
  ["no registration or enabled", reply("RESOLVED")],
  ["DECLINED naming another registration", { ...reply("DECLINED"), registration: "Z2" }],
];

for (const [name, answer] of unconfirmed) {
  test(`a reply with ${name} leaves the cancellation undecided`, () => {
    assert.deepStrictEqual(settleStatusReply(cancelInput({ history: "PENDING", reply: answer })), {
      history: "PENDING", autoCheck: false, holdSubmit: true, holdCancel: true, held: allHeld, deliver: [],
    });
  });
}

const replies: Array<[string, unknown, boolean]> = [
  ["PENDING", reply("PENDING"), true],
  ["NOT_FOUND", { code: "NOT_FOUND" }, true],
  ["RESOLVED", success(), false],
  ["DECLINED", reply("DECLINED"), false],
  ["a mismatched reply", success({ requestId: "QC2" }), true],
];

for (const [name, answer, holdCancel] of replies) {
  test(`withdrawn consent discards the notices on ${name}`, () => {
    const output = settleStatusReply(cancelInput({ consented: false, reply: answer }));
    assert.deepStrictEqual(output.held, []);
    assert.deepStrictEqual(output.deliver, []);
    assert.equal(output.holdCancel, holdCancel);
  });
}

const candidate = (postId: string) => ({
  state: "CANDIDATE", write: false, clue: "URL", site: "VIDEO", service: "VIDEO", postId,
});

const declined = (overrides: Record<string, unknown> = {}) => cancelInput({ reply: reply("DECLINED"), ...overrides });

test("a final decline delivers each still-present post once", () => {
  assert.deepStrictEqual(settleStatusReply(declined()), {
    history: "DECLINED", rejection: { source: "STATUS", code: "DECLINED" }, autoCheck: false, holdSubmit: false, holdCancel: false,
    held: [], deliver: [candidate("51"), candidate("53")],
  });
});

test("calling again with the returned held notices delivers nothing", () => {
  const first = settleStatusReply(declined());
  const second = settleStatusReply(declined({ history: first.history, held: first.held }));
  assert.deepStrictEqual(second.deliver, []);
});

test("a notification held twice is delivered once", () => {
  const output = settleStatusReply(declined({ held: [held("51"), held("51")] }));
  assert.deepStrictEqual(output.deliver, [candidate("51")]);
});

// A post is told apart by site, service and post number.
const otherPosts: Array<[string, unknown]> = [
  ["site", { ...post("51"), site: "SOCIAL" }],
  ["service", { ...post("51"), service: "PHOTO" }],
  ["post number", post("52")],
];

for (const [name, existing] of otherPosts) {
  test(`a post existing under another ${name} does not count`, () => {
    const output = settleStatusReply(declined({ held: [held("51")], existingPosts: [existing] }));
    assert.deepStrictEqual(output.deliver, []);
  });
}

test("a notification P13 would not accept is not delivered", () => {
  const notice = { ...post("51"), title: "look" };
  const output = settleStatusReply(declined({ held: [{ noticeFor: "Z1", notice }] }));
  assert.deepStrictEqual(output.deliver, []);
});

// Each entry breaks exactly one condition for verifying the registration or the posts.
const unverified: Array<[string, Record<string, unknown>]> = [
  ["no current lookup", { current: undefined }],
  ["a legacy bare receipt", { current: current().receipt }],
  ["a replaced original receipt", { current: current({ receiptId: "RP2" }) }],
  ["no original receipt number", { protectionReceiptId: undefined }],
  ["another original receipt number", { protectionReceiptId: "RP2" }],
  ["the old registration generation", { current: { ...current(), version: 1 } }],
  ["a newer registration generation", { currentViewer: { ...viewer, version: 8 } }],
  ["a different generation between reads", { viewer: { ...viewer, epoch: 3 } }],
  ["pending", { current: { ...current(), pending: true } }],
  ["missing pending", { current: { version: 7, receipt: current().receipt } }],
  ["a changed owner", { currentViewer: { ...viewer, owner: "U2" } }],
  ["a changed session", { currentViewer: { ...viewer, session: "S2" } }],
  ["a changed role", { currentViewer: { ...viewer, role: "ADMIN" } }],
  ["a changed space", { currentViewer: { ...viewer, space: 2 } }],
  ["no current viewer", { currentViewer: undefined }],
  ["an earlier QP lookup", { contextSequence: 1 }],
  ["no evidence of lookup order", { cancelSequence: undefined }],
  ["a failed lookup", { current: { code: "LOOKUP_FAILED" } }],
  ["a disabled registration", { current: current({ enabled: false }) }],
  ["another registration", { current: current({ registration: "Z2" }) }],
  ["another site's registration", { current: current({ site: "SOCIAL" }) }],
  ["another account", { account: "U2" }],
  ["no account", { account: undefined }],
  ["a lookup of the cancel number", { current: current({ requestId: "QC1" }) }],
  ["a lookup of another protection request", { current: current({ requestId: "QP2" }) }],
  ["no protection request number", { protectionRequestId: undefined }],
  ["no existence check", { existingPosts: undefined }],
  ["no consent value", { consented: undefined }],
];

for (const [name, overrides] of unverified) {
  test(`a decline with ${name} keeps the notices`, () => {
    const output = settleStatusReply(declined(overrides));
    assert.deepStrictEqual(output.held, allHeld);
    assert.deepStrictEqual(output.deliver, []);
    // Only these two lack something needed for delivery, not for knowing the registration is still active.
    assert.equal(output.holdCancel, !["no existence check", "no consent value"].includes(name));
  });
}

test("a decline keeps the cancel held until the registration is verified", () => {
  assert.equal(settleStatusReply(declined({ current: undefined })).holdCancel, true);
});

// Another registration's notices pass through, whatever happens to this one.
const others = [held("61", "Z2"), { noticeFor: "Z1", notice: { site: "SOCIAL", service: "PROFILE", postId: "17" } }];
const outcomes: Array<[string, Record<string, unknown>]> = [
  ["a pending cancel", {}],
  ["a confirmed cancel", { reply: success() }],
  ["withdrawn consent", { consented: false }],
  ["a final decline", { reply: reply("DECLINED") }],
];

for (const [name, overrides] of outcomes) {
  test(`${name} leaves other registrations' notices held and undelivered`, () => {
    const output = settleStatusReply(
      cancelInput({ held: [held("51"), ...others], existingPosts: [post("51"), post("61")], ...overrides }),
    );
    assert.deepStrictEqual(output.held?.slice(-2), others);
    assert.ok((output.deliver ?? []).every((item) => item.postId === "51"));
  });
}

const malformed: Array<[string, Record<string, unknown>]> = [
  ["a blank registration", { registration: " " }],
  ["a non-text registration", { registration: 1 }],
  ["a null held entry", { held: [null] }],
  ["a null existing post", { existingPosts: [null] }],
  ["no attempt", { attempt: undefined }],
];

for (const [name, overrides] of malformed) {
  test(`a decline with ${name} delivers nothing and does not throw`, () => {
    assert.deepStrictEqual(settleStatusReply(declined(overrides)).deliver, []);
  });
}

// A registration that cannot be read settles nothing, even where the reply names none.
for (const registration of [null, "", " ", 1]) {
  test(`a decline with the registration ${JSON.stringify(registration)} settles nothing`, () => {
    assert.deepStrictEqual(settleStatusReply(declined({ history: "PENDING", registration })), {
      history: "PENDING", autoCheck: false, holdSubmit: true, holdCancel: true, held: allHeld, deliver: [],
    });
  });

  test(`withdrawn consent with the registration ${JSON.stringify(registration)} discards nothing`, () => {
    const notices = [{ noticeFor: registration, notice: post("51") }];
    const output = settleStatusReply(cancelInput({ registration, held: notices, consented: false }));
    assert.deepStrictEqual(output.held, notices);
  });
}

// An emptied list would make a caller that stores the result drop notices it still keeps.
const unreadableLists: Array<[string, Record<string, unknown>, boolean]> = [
  ["a pending cancel", {}, true],
  ["a confirmed cancel", { reply: success() }, false],
  ["withdrawn consent", { consented: false }, true],
  ["a final decline", { reply: reply("DECLINED") }, false],
  ["a blank registration", { registration: " " }, true],
];

for (const held of [undefined, null, "51", { 0: "51" }]) {
  for (const [name, overrides, holdCancel] of unreadableLists) {
    test(`${name} with held ${JSON.stringify(held)} returns no held list`, () => {
      const output = settleStatusReply(cancelInput({ held, ...overrides }));
      assert.equal("held" in output, false);
      assert.deepStrictEqual(output.deliver, []);
      assert.equal(output.holdCancel, holdCancel);
    });
  }
}

const socialZ1 = { noticeFor: "Z1", notice: { site: "SOCIAL", service: "PROFILE", postId: "17" } };
const mixed = [held("51"), held("61", "Z2"), socialZ1];

// A pinned site still distinguishes another site’s Z1 when the attempt is unreadable.
const brokenAttempts: Array<[string, unknown, unknown[]]> = [
  ["no attempt", undefined, [held("61", "Z2"), socialZ1]],
  ["a null attempt", null, [held("61", "Z2"), socialZ1]],
  [
    "an attempt with an unknown site",
    { caseId: "C6", account: "U1", site: "AUDIO", requestId: "QC1" },
    [held("61", "Z2"), socialZ1],
  ],
  ["an attempt with a site but no account", { site: "VIDEO" }, [held("61", "Z2"), socialZ1]],
];

for (const [name, attempt, kept] of brokenAttempts) {
  test(`withdrawn consent with ${name} discards this registration's notices`, () => {
    const output = settleStatusReply(cancelInput({ attempt, consented: false, held: mixed }));
    assert.deepStrictEqual(output.held, kept);
    assert.equal(output.holdCancel, true);
  });

  test(`${name} keeps the notices while consent stands`, () => {
    assert.deepStrictEqual(settleStatusReply(declined({ attempt, held: mixed })).held, mixed);
  });
}

test("the replies the P10 lookup returns are accepted as they are", () => {
  const found = (requestId: string, enabled: boolean) =>
    solve({
      site: "VIDEO", available: true, account: "U1", owner: "U1", requestId,
      record: {
        site: "VIDEO", requestId, receiptId: "RP1", code: "RESOLVED", revision: 1, registration: "Z1", enabled,
      },
      currentRegistration: { owner: "U1", site: "VIDEO", registration: "Z1", enabled },
    });
  const success = settleStatusReply(cancelInput({ reply: found("QC1", false) }));
  assert.equal(success.holdCancel, false);
  const refused = settleStatusReply(cancelInput({ reply: reply("DECLINED"), current: { ...current(), receipt: found("QP1", true) } }));
  assert.deepStrictEqual(refused.deliver, [candidate("51"), candidate("53")]);
});

const final = { site: "VIDEO", requestId: "QC1", registration: "Z1", code: "CANCEL_NOT_PROCESSED_FINAL" };

test("a sealed QC from P10 needs its own subsequent QP read before release", () => {
  const reply = solve({ site: "VIDEO", requestId: "QC1", available: true, account: "U1", owner: "U1",
    kind: "CANCEL", record: final, generation: 7,
    currentRegistration: { site: "VIDEO", owner: "U1", registration: "Z1", generation: 7 } });
  assert.deepEqual(reply, final);
  const first = settleStatusReply(cancelInput({ reply, current: undefined }));
  assert.equal(first.history, final.code);
  assert.deepEqual(first.rejection, { source: "STATUS", code: final.code });
  assert.equal(first.holdSubmit, false);
  assert.equal(first.holdCancel, true);
  const next = settleStatusReply(cancelInput({ reply, history: first.history }));
  assert.equal(next.holdCancel, false);
  assert.deepEqual(next.deliver, [candidate("51"), candidate("53")]);
  assert.deepEqual(settleStatusReply(cancelInput({ reply, held: next.held })).deliver, []);
});

test("a receipt-free cancellation cannot settle a report, a QP, another QC or an old login", () => {
  const { attempt } = cancelInput();
  const report = { ...attempt, purpose: "REPORT" };
  assert.equal(settleStatusReply({ attempt: report, report: true, history: "UNKNOWN", reply: final }).history, "UNKNOWN");
  for (const overrides of [
    { scope: undefined }, { viewer: undefined }, { viewer: { ...viewer, epoch: undefined } },
    { viewer: { ...viewer, owner: "U2" } }, { viewer: { ...viewer, space: 2 } },
    { viewer: { ...viewer, session: "S2" } }, { report: true }, { attempt: report },
    { attempt: { ...attempt, purpose: "PROTECT" } }, { attempt: { ...attempt, target: "Z2" } },
    { reply: { ...final, requestId: "QP1" } }, { reply: { ...final, registration: "Z2" } },
    { reply: { ...final, receiptId: "RC1" } }, { reply: { ...final, code: "NOT_ACCEPTED_FINAL" } },
    { reply: { ...final, code: "DECLINED" } }, { reply: { ...final, code: "NO_ACTION" } },
    { reply: { site: "VIDEO", requestId: "QC1", code: "DECLINED" } },
    { reply: { ...reply("DECLINED"), revision: 0 } }, { reply: { ...reply("DECLINED"), stored: 0 } },
  ]) {
    const result = settleStatusReply(cancelInput({ reply: final, ...overrides }));
    assert.equal(result.history, "UNKNOWN", JSON.stringify(overrides));
    assert.equal(result.holdCancel, true);
    assert.deepEqual(result.held, allHeld);
  }
});

test("R10 stored=0 is a direct rejection, never a lookup NOT_FOUND or a timeout", () => {
  const { reply: _, ...base } = cancelInput();
  const judge = (response: unknown) => judgeWriteOutcome({ attempt: base.attempt,
    site: "VIDEO", requestId: "QC1", attempted: true, response });
  for (const code of ["NOT_FOUND", "IN_PROGRESS", "CONFLICT", "INVALID"]) {
    const outcome = judge({ code, stored: 0 });
    const result = settleDirectRejection({ ...base, outcome });
    assert.equal(result.history, "REJECTED");
    assert.deepEqual(result.rejection, { source: "DIRECT", code });
    assert.equal(result.holdCancel, false);
    assert.deepEqual(result.deliver, [candidate("51"), candidate("53")]);
    for (const [_, overrides] of unverified) {
      const blocked = settleDirectRejection({ ...base, outcome, ...overrides });
      assert.deepEqual(blocked.deliver, []);
      assert.deepEqual(blocked.held, allHeld);
    }
  }
  for (const outcome of [judge(null), judge({ code: "NOT_FOUND" }), judge({ code: "INVALID", stored: 1 }),
    { code: "NOT_FOUND", stored: 0 }, { ...judge({ code: "INVALID", stored: 0 }),
      requests: [{ site: "VIDEO", requestId: "QC2" }] }]) {
    assert.equal(settleDirectRejection({ ...base, outcome }).holdCancel, true);
  }
});

test("two misses and a QP observation never close QC; only the late QC receipt does", () => {
  for (const enabled of [true, false]) {
    const reply = { code: "NOT_FOUND" };
    const first = settleStatusReply(cancelInput({ reply, current: current({ enabled }) }));
    const second = settleStatusReply(cancelInput({ reply, history: first.history, current: current({ enabled }) }));
    assert.equal(second.history, "NOT_FOUND");
    assert.equal(second.holdCancel, true);
    assert.deepEqual(second.held, allHeld);
    const closed = settleStatusReply(cancelInput({ reply: success({ receiptId: "RP1" }), history: second.history }));
    assert.equal(closed.history, "RESOLVED");
    assert.deepEqual(closed.held, []);
    const late = settleStatusReply(declined({ history: closed.history }));
    assert.equal(late.history, "RESOLVED");
    assert.deepEqual(late.deliver, []);
  }
});

test("bare cancellation inputs cannot close or release, even with a well-shaped receipt", () => {
  for (const answer of [success(), reply("DECLINED"), final, { code: "NOT_FOUND", stored: 0 }]) {
    const weak = cancelInput({ reply: answer, scope: undefined, viewer: undefined, current: current().receipt,
      attempt: { caseId: "C6", account: "U1", site: "VIDEO", requestId: "QC1" } });
    assert.equal(settleStatusReply(weak).holdCancel, true);
    assert.deepEqual(settleStatusReply(weak).held, allHeld);
  }
  assert.deepEqual(settleStatusReply(declined({ existingPosts: [null] })).held, allHeld);
  assert.deepEqual(settleStatusReply(cancelInput({
    attempt: undefined, scope: undefined, consented: false, held: mixed,
  })).held, mixed);
});
