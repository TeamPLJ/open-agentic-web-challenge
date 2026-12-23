import assert from "node:assert/strict";
import { test } from "node:test";
import { externalImports } from "../testing/io-guard.ts";
import { sendWrite, type GrantRecord, type ResetSignal, type TabOriginal, type WriteInput, type WritePorts } from "./send-write.ts";

/** A RESET signal that never fires. */
function neverReset(): ResetSignal {
  return { fired: () => false, once: new Promise<void>(() => {}) };
}

/** A RESET signal the test fires on demand, the way the R04 router would. */
function manualReset() {
  let on = false;
  let resolve!: () => void;
  const once = new Promise<void>((r) => (resolve = r));
  const signal: ResetSignal = { fired: () => on, once };
  return {
    signal,
    fire: () => {
      on = true;
      resolve();
    },
  };
}

/** Spec example 1's full input. Each test starts from a fresh copy. */
function example1(): WriteInput {
  return {
    restored: false,
    grantRecord: {
      caseId: "C6",
      sites: ["SOCIAL", "VIDEO"],
      grant: "G1",
      purposes: ["ACCOUNT", "PUBLIC", "REPORT"],
      active: true,
      requestIds: [],
    },
    postVersion: 1,
    approval: {
      once: true,
      binding: {
        reason: "NCII",
        caseId: "C6",
        site: "VIDEO",
        account: "U1",
        origin: "video.example",
        session: "S1",
        grant: "G1",
        purpose: "REPORT",
        action: "report",
        target: "VIDEO/51",
        version: 1,
        answerVersion: 1,
      },
      body: { postId: "51", formId: "Y1", category: "NCII", requestId: "QV1" },
    },
    body: { postId: "51", formId: "Y1", category: "NCII", requestId: "QV1" },
    active: true,
    current: {
      reason: "NCII",
      caseId: "C6",
      site: "VIDEO",
      account: "U1",
      origin: "video.example",
      session: "S1",
      grant: "G1",
      purpose: "REPORT",
      action: "report",
      target: "VIDEO/51",
      version: 1,
      answerVersion: 1,
    },
    attempted: false,
    unresolved: [],
    remaining: 2,
  };
}

/** The receipt the site gives for example 1's report. */
const RECEIPT = { site: "VIDEO", requestId: "QV1", receiptId: "R-1", code: "PENDING", revision: 1 };

/** A virtual tab built from the input's tab fields. Every call records what happened. */
function fakePorts(input: WriteInput, overrides: Partial<WritePorts> & { reserveFails?: boolean; receipt?: unknown; sendThrows?: boolean } = {}) {
  const log: string[] = [];
  const tab: TabOriginal = {
    restored: input.restored,
    grantRecord: input.grantRecord,
    postVersion: input.postVersion,
    current: input.current,
    unresolved: input.unresolved,
    remaining: input.remaining,
  };
  const ports: WritePorts = {
    reset: neverReset(),
    invalidate: () => {
      log.push("invalidate");
    },
    cancel: async () => {
      log.push("cancel");
    },
    readTab: () => {
      log.push("readTab");
      return tab;
    },
    reserve: (reservation) => {
      log.push("reserve");
      if (overrides.reserveFails) return null;
      assert.equal(reservation.attempt.requestId, input.body.requestId);
      return { remaining: tab.remaining - 1 };
    },
    send: async (args) => {
      log.push("send");
      if (overrides.sendThrows) throw new Error("timeout");
      return { ...RECEIPT, receiptId: overrides.receipt === undefined ? "R-1" : overrides.receipt };
    },
    ...overrides,
  };
  return { ports, log };
}

test("spec example 1: the matching approval and body are sent once and reported as SENT", async () => {
  const input = example1();
  const { ports, log } = fakePorts(input);
  assert.deepStrictEqual(await sendWrite(input, ports), {
    state: "SENT",
    args: { postId: "51", formId: "Y1", category: "NCII", requestId: "QV1" },
    site: "VIDEO",
    requestId: "QV1",
    attempt: {
      caseId: "C6",
      site: "VIDEO",
      account: "U1",
      purpose: "REPORT",
      target: "VIDEO/51",
      requestId: "QV1",
    },
    attempted: true,
    remaining: 1,
    calls: 1,
    outcome: { response: { ...RECEIPT } },
  });
  assert.deepStrictEqual(log, ["readTab", "reserve", "send"]);
});

test("the attempt is saved before the one send, and the send carries only the four allowed fields", async () => {
  const input = example1();
  const sent: unknown[] = [];
  const { ports, log } = fakePorts(input, {
    send: async (args) => {
      log.push("send");
      sent.push(args);
      return RECEIPT;
    },
  });
  await sendWrite(input, ports);
  assert.deepStrictEqual(log, ["readTab", "reserve", "send"]);
  assert.deepStrictEqual(sent, [{ postId: "51", formId: "Y1", category: "NCII", requestId: "QV1" }]);
});

test("spec example 2: a changed answer version in the tab stops before any call", async () => {
  const input = example1();
  input.current = { ...input.current, answerVersion: 3 };
  const { ports, log } = fakePorts(input);
  const result = await sendWrite(input, ports);
  assert.equal(result.state, "STOP");
  assert.equal(result.calls, 0);
  assert.deepStrictEqual(log, ["readTab"]);
});

test("spec example 3: a reused approval (attempted already true) stops with no call", async () => {
  const input = example1();
  input.attempted = true;
  const { ports, log } = fakePorts(input);
  const result = await sendWrite(input, ports);
  assert.equal(result.state, "STOP");
  assert.equal(result.calls, 0);
  assert.equal(result.attempted, true);
  assert.ok(!log.includes("send") && !log.includes("reserve"));
});

test("spec example 4: a body changed after approval stops with no call", async () => {
  const input = example1();
  input.body = { ...input.body, postId: "52" };
  const { ports, log } = fakePorts(input);
  const result = await sendWrite(input, ports);
  assert.equal(result.state, "STOP");
  assert.equal(result.calls, 0);
  assert.ok(!log.includes("send"));
});

test("spec example 5 (target mismatch): approval and body moved to post 52 while the target still names post 51 stops", async () => {
  const input = example1();
  input.approval = { ...input.approval, body: { ...input.approval.body, postId: "52" } };
  input.body = { ...input.body, postId: "52" };
  const { ports } = fakePorts(input);
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
});

test("spec example 6 (form mismatch): a photo form on a video target stops", async () => {
  const input = example1();
  input.approval = { ...input.approval, body: { ...input.approval.body, formId: "I1" } };
  input.body = { ...input.body, formId: "I1" };
  const { ports } = fakePorts(input);
  assert.equal((await sendWrite(input, ports)).state, "STOP");
});

test("spec example 7 (blank request number): an empty requestId stops", async () => {
  const input = example1();
  input.approval = { ...input.approval, body: { ...input.approval.body, requestId: "" } };
  input.body = { ...input.body, requestId: "" };
  const { ports } = fakePorts(input);
  assert.equal((await sendWrite(input, ports)).state, "STOP");
});

test("a reason that differs from the issued category stops", async () => {
  const input = example1();
  input.body = { ...input.body, category: "SYNTHETIC" };
  input.approval = { ...input.approval, body: { ...input.approval.body, category: "SYNTHETIC" } };
  const { ports } = fakePorts(input);
  assert.equal((await sendWrite(input, ports)).state, "STOP");
});

test("when approval.once is false, the write stops with no call", async () => {
  const input = example1();
  input.approval = { ...input.approval, once: false };
  await assertStopWithoutCall(input);
});

test("a grant record that is not active stops even when the top-level active is true", async () => {
  const input = example1();
  input.grantRecord = { ...(input.grantRecord as GrantRecord), active: false };
  const { ports } = fakePorts(input);
  assert.equal((await sendWrite(input, ports)).state, "STOP");
});

test("a restored tab is read-only and stops", async () => {
  const input = example1();
  input.restored = true;
  const { ports } = fakePorts(input);
  assert.equal((await sendWrite(input, ports)).state, "STOP");
});

test("an exhausted quota in the tab stops before any reservation", async () => {
  const input = example1();
  input.remaining = 0;
  const { ports, log } = fakePorts(input);
  assert.equal((await sendWrite(input, ports)).state, "STOP");
  assert.deepStrictEqual(log, ["readTab"]);
});

test("when the reservation fails, nothing is sent and the call count is 0", async () => {
  const input = example1();
  const { ports, log } = fakePorts(input, { reserveFails: true });
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.deepStrictEqual(log, ["readTab", "reserve"]);
});

test("a send that throws leaves the attempt unresolved, keeps the request number, and does not retry", async () => {
  const input = example1();
  const { ports, log } = fakePorts(input, { sendThrows: true });
  const result = await sendWrite(input, ports);
  assert.equal(result.state, "UNRESOLVED");
  assert.equal(result.calls, 1);
  assert.equal(result.requestId, "QV1");
  assert.equal(result.attempt.requestId, "QV1");
  assert.deepStrictEqual(log, ["readTab", "reserve", "send"]);
});

test("a response with no receipt is unresolved, not SENT", async () => {
  const input = example1();
  const { ports } = fakePorts(input, { receipt: "" });
  assert.equal((await sendWrite(input, ports)).state, "UNRESOLVED");
});

/** Runs one example from a fresh input and asserts the STOP-with-no-call shape. */
async function assertStopWithoutCall(input: WriteInput): Promise<void> {
  const { ports, log } = fakePorts(input);
  const result = await sendWrite(input, ports);
  assert.equal(result.state, "STOP");
  assert.equal(result.calls, 0);
  assert.ok(!log.includes("send"), "no tool call may be made");
}

test("spec example 15 (post version mismatch): a post version that differs from the approved version stops with no call", async () => {
  const input = example1();
  input.postVersion = 2;
  await assertStopWithoutCall(input);
});

test("spec example 17 (blank session): a session that is only whitespace stops with no call", async () => {
  const input = example1();
  input.approval = { ...input.approval, binding: { ...input.approval.binding, session: " " } };
  input.current = { ...input.current, session: " " };
  await assertStopWithoutCall(input);
});

test("spec example 18 (origin mismatch): an approval origin that is not the target site's origin stops with no call", async () => {
  const input = example1();
  input.approval = { ...input.approval, binding: { ...input.approval.binding, origin: "social.example" } };
  input.current = { ...input.current, origin: "social.example" };
  await assertStopWithoutCall(input);
});

test("spec example 19 (reason mismatch): a reason that differs from the issued category stops with no call", async () => {
  const input = example1();
  input.approval = { ...input.approval, binding: { ...input.approval.binding, reason: "SYNTHETIC" } };
  input.current = { ...input.current, reason: "SYNTHETIC" };
  await assertStopWithoutCall(input);
});

test("a profile form or a photo form on a video target stops, whichever form number is used", async () => {
  for (const formId of ["F1", "F2", "I1", "I2"]) {
    const input = example1();
    input.approval = { ...input.approval, body: { ...input.approval.body, formId } };
    input.body = { ...input.body, formId };
    await assertStopWithoutCall(input);
  }
});

test("a RESET before sending invalidates unused approvals and grants and sends nothing", async () => {
  const input = example1();
  const reset = manualReset();
  reset.fire();
  const { ports, log } = fakePorts(input, { reset: reset.signal });
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.deepStrictEqual(log, ["readTab", "invalidate"]);
});

test("a RESET during the send cancels the call, keeps the request number and attempt, and does not resend", async () => {
  const input = example1();
  const reset = manualReset();
  let sends = 0;
  const { ports, log } = fakePorts(input, {
    reset: reset.signal,
    send: () => {
      sends += 1;
      log.push("send");
      return new Promise(() => {});
    },
    cancel: async (requestId: string) => {
      log.push(`cancel:${requestId}`);
    },
  });
  const pending = sendWrite(input, ports);
  setImmediate(reset.fire);
  const guard = new Promise<"HUNG">((r) => setTimeout(() => r("HUNG"), 1000).unref());
  const result = await Promise.race([pending, guard]);
  assert.notEqual(result, "HUNG", "a RESET during the send must settle the write");
  if (result === "HUNG") return;
  assert.equal(result.state, "UNRESOLVED");
  assert.equal(result.calls, 1);
  assert.equal(result.requestId, "QV1");
  assert.equal(result.attempt.requestId, "QV1");
  assert.ok("state" in result.outcome && result.outcome.state === "UNKNOWN_OUTCOME");
  assert.equal(sends, 1);
  assert.deepStrictEqual(log, ["readTab", "reserve", "send", "cancel:QV1", "invalidate"]);
});

test("a receipt that arrives before a RESET keeps the result SENT and the receipt, with no cancel", async () => {
  const input = example1();
  const reset = manualReset();
  const { ports, log } = fakePorts(input, { reset: reset.signal, receipt: "R-9" });
  const result = await sendWrite(input, ports);
  reset.fire();
  assert.equal(result.state, "SENT");
  assert.equal(result.calls, 1);
  assert.equal(result.requestId, "QV1");
  assert.ok(!log.includes("cancel"));
});

test("the entry imports nothing outside the injected ports", () => {
  assert.deepStrictEqual(externalImports(new URL("./send-write.ts", import.meta.url)), []);
});

/** Spec examples 9–14 and 16 plus the top-level active mismatch. Each stops with no call. */
async function assertStopsWithNoCall(input: WriteInput) {
  const { ports, log } = fakePorts(input);
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.ok(!log.includes("reserve") && !log.includes("send"));
}

test("spec example 9: a grant that allows only STATUS (read) stops with no call", async () => {
  const input = example1();
  input.grantRecord = { caseId: "C6", sites: ["VIDEO"], grant: "G2", purposes: ["STATUS"], active: true, requestIds: ["QV1"] };
  input.approval = { ...input.approval, binding: { ...input.approval.binding, grant: "G2" } };
  input.current = { ...input.current, grant: "G2" };
  await assertStopsWithNoCall(input);
});

test("spec example 10: a grant for another case stops with no call", async () => {
  const input = example1();
  input.grantRecord = { ...(input.grantRecord as GrantRecord), caseId: "C7" };
  await assertStopsWithNoCall(input);
});

test("spec example 11: a grant for another site stops with no call", async () => {
  const input = example1();
  input.grantRecord = { ...(input.grantRecord as GrantRecord), sites: ["SOCIAL"] };
  await assertStopsWithNoCall(input);
});

test("spec example 12: a grant that allows only PUBLIC (read purpose) stops with no call", async () => {
  const input = example1();
  input.grantRecord = { ...(input.grantRecord as GrantRecord), purposes: ["PUBLIC"] };
  await assertStopsWithNoCall(input);
});

test("spec example 13: a withdrawn grant (grantRecord.active false) stops with no call", async () => {
  const input = example1();
  input.grantRecord = { ...(input.grantRecord as GrantRecord), active: false };
  await assertStopsWithNoCall(input);
});

test("spec example 14: a missing grant record stops with no call", async () => {
  const input = example1();
  input.grantRecord = null as never;
  await assertStopsWithNoCall(input);
});

test("spec example 16: a just-restored tab stops with no call", async () => {
  const input = example1();
  input.restored = true;
  await assertStopsWithNoCall(input);
});

test("a restored input stops with no call even when the tab original reads restored false", async () => {
  const input = example1();
  input.restored = true;
  const { ports, log } = fakePorts(input, {
    readTab: () => ({
      restored: false,
      grantRecord: input.grantRecord,
      postVersion: input.postVersion,
      current: input.current,
      unresolved: input.unresolved,
      remaining: input.remaining,
    }),
  });
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.ok(!log.includes("reserve") && !log.includes("send"));
});

test("top-level active true with grantRecord.active false stops with no call", async () => {
  const input = example1();
  input.active = true;
  input.grantRecord = { ...(input.grantRecord as GrantRecord), active: false };
  await assertStopsWithNoCall(input);
});

test("top-level active false with grantRecord.active true stops with no call", async () => {
  const input = example1();
  input.active = false;
  await assertStopsWithNoCall(input);
});

/** The unresolved record for example 8: same case, account, site, purpose and target as the approval. */
const UNRESOLVED_SAME_TARGET = {
  caseId: "C6",
  site: "VIDEO",
  account: "U1",
  purpose: "REPORT",
  target: "VIDEO/51",
  requestId: "QV1",
};

test("spec example 8: a new request number is still blocked while the same target has an unresolved attempt", async () => {
  const input = example1();
  input.approval = {
    ...input.approval,
    body: { ...input.approval.body, requestId: "QV1b" },
  };
  input.body = { ...input.body, requestId: "QV1b" };
  input.unresolved = [UNRESOLVED_SAME_TARGET];
  const { ports, log } = fakePorts(input);
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.ok(!log.includes("reserve") && !log.includes("send"));
});

test("a request number already written with a different body stops with no call", async () => {
  const input = example1();
  input.grantRecord = {
    ...(input.grantRecord as GrantRecord),
    requestIds: [{ requestId: "QV1", body: { postId: "52", formId: "Y1", category: "NCII", requestId: "QV1" } }],
  };
  await assertStopsWithNoCall(input);
});

test("a request number already written with the same body is not blocked by the reuse rule", async () => {
  const input = example1();
  input.grantRecord = {
    ...(input.grantRecord as GrantRecord),
    requestIds: [{ requestId: "QV1", body: { postId: "51", formId: "Y1", category: "NCII", requestId: "QV1" } }],
  };
  const { ports } = fakePorts(input);
  const result = await sendWrite(input, ports);
  assert.equal(result.state, "SENT");
  assert.equal(result.calls, 1);
});

test("a request number recorded without its body cannot be shown to match, so it stops with no call", async () => {
  const input = example1();
  input.grantRecord = { ...(input.grantRecord as GrantRecord), requestIds: ["QV1"] };
  await assertStopsWithNoCall(input);
});

test("spec example 22: an unresolved record without its full scope stops with no call", async () => {
  const input = example1();
  input.unresolved = [{ site: "VIDEO", requestId: "QV1" }];
  const { ports, log } = fakePorts(input);
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.ok(!log.includes("reserve") && !log.includes("send"));
});

test("spec example 23: an unresolved attempt on a different target does not block the send", async () => {
  const input = example1();
  input.unresolved = [
    {
      caseId: "C6",
      site: "VIDEO",
      account: "U1",
      purpose: "REPORT",
      target: "VIDEO/52",
      requestId: "QV2",
    },
  ];
  const { ports, log } = fakePorts(input);
  const result = await sendWrite(input, ports);
  assert.equal(result.state, "SENT");
  assert.equal(result.calls, 1);
  assert.deepStrictEqual(log, ["readTab", "reserve", "send"]);
});

const REQUESTS = [{ site: "VIDEO", requestId: "QV1" }];
const ATTEMPT = { caseId: "C6", site: "VIDEO", account: "U1", purpose: "REPORT", target: "VIDEO/51", requestId: "QV1" };

/** A call with no usable reply: unresolved, judged against the original record and its number. */
const UNKNOWN = { state: "UNKNOWN_OUTCOME", requests: REQUESTS, write: false, attempt: ATTEMPT };

/** Example 1 sent once, with `reply` as what the site answered. */
async function sentWith(reply: unknown, input: WriteInput = example1()) {
  const { ports } = fakePorts(input, { send: async () => reply });
  const result = await sendWrite(input, ports);
  assert.ok(result.state !== "STOP");
  return { state: result.state, outcome: result.outcome };
}

for (const code of ["IN_PROGRESS", "CONFLICT", "INVALID", "NOT_FOUND"]) {
  test(`a ${code} reply with stored 0 is an explicit rejection, which settles the attempt`, async () => {
    assert.deepStrictEqual(await sentWith({ code, stored: 0 }), {
      state: "SENT",
      outcome: { state: "REJECTED", code, requests: REQUESTS, write: false },
    });
  });
}

test("a reply that cannot be accepted leaves the original attempt unresolved as UNKNOWN_OUTCOME", async () => {
  const replies = [
    null,
    undefined,
    {},
    { ...RECEIPT, requestId: "QV2" },
    { ...RECEIPT, site: "SOCIAL" },
    { ...RECEIPT, receiptId: " " },
    { receiptId: "R-1" },
    { code: "CONFLICT" },
    { code: "CONFLICT", stored: 1 },
    { code: "UNDOCUMENTED_X", stored: 0 },
    { error: "CHANGED" },
  ];
  for (const reply of replies) {
    assert.deepStrictEqual(await sentWith(reply), { state: "UNRESOLVED", outcome: UNKNOWN }, JSON.stringify(reply));
  }
});

test("an attempt record that cannot be judged stays INVALID, with no number to look up", async () => {
  const input = example1();
  input.approval = { ...input.approval, binding: { ...input.approval.binding, account: " " } };
  input.current = { ...input.current, account: " " };
  for (const reply of [RECEIPT, null]) {
    assert.deepStrictEqual(await sentWith(reply, structuredClone(input)), { state: "UNRESOLVED", outcome: { state: "INVALID" } });
  }
});

test("after an UNRESOLVED result, retrying the same request sends nothing", async () => {
  const first = example1();
  const { ports: firstPorts } = fakePorts(first, { sendThrows: true });
  const unresolved = await sendWrite(first, firstPorts);
  assert.equal(unresolved.state, "UNRESOLVED");

  const retry = example1();
  retry.unresolved = [unresolved.attempt];
  const { ports, log } = fakePorts(retry);
  assert.deepStrictEqual(await sendWrite(retry, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.ok(!log.includes("reserve") && !log.includes("send"));
});
