import assert from "node:assert/strict";
import { test } from "node:test";
import { sendWrite, type TabOriginal, type WriteInput, type WritePorts } from "./send-write.ts";

/** A CANCEL input: registration REG-A on the video site, approved and sent as the same body. */
function cancelInput(): WriteInput {
  return {
    restored: false,
    grantRecord: {
      caseId: "C6",
      sites: ["SOCIAL", "VIDEO"],
      grant: "G1",
      purposes: ["ACCOUNT", "PUBLIC", "CANCEL"],
      active: true,
      requestIds: [],
      cancelRefs: ["REG-A"],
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
        purpose: "CANCEL",
        action: "cancel",
        target: "VIDEO/REG-A",
        version: 1,
        answerVersion: 1,
      },
      body: { kind: "CANCEL", ref: "REG-A", requestId: "QC1" },
    },
    body: { kind: "CANCEL", ref: "REG-A", requestId: "QC1" },
    active: true,
    current: {
      reason: "NCII",
      caseId: "C6",
      site: "VIDEO",
      account: "U1",
      origin: "video.example",
      session: "S1",
      grant: "G1",
      purpose: "CANCEL",
      action: "cancel",
      target: "VIDEO/REG-A",
      version: 1,
      answerVersion: 1,
    },
    attempted: false,
    unresolved: [],
    remaining: 2,
  };
}

/** Virtual ports built from the input's tab fields. Records each port call in order. */
function fakePorts(input: WriteInput) {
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
    readTab: () => {
      log.push("readTab");
      return tab;
    },
    reserve: () => {
      log.push("reserve");
      return { remaining: tab.remaining - 1 };
    },
    send: async () => {
      log.push("send");
      return { receiptId: "R-1" };
    },
  };
  return { ports, log };
}

test("cancel: an approval and body that match registration A are sent once and reported as SENT", async () => {
  const input = cancelInput();
  const { ports, log } = fakePorts(input);
  assert.deepStrictEqual(await sendWrite(input, ports), {
    state: "SENT",
    args: { kind: "CANCEL", ref: "REG-A", requestId: "QC1" },
    site: "VIDEO",
    requestId: "QC1",
    attempt: {
      caseId: "C6",
      site: "VIDEO",
      account: "U1",
      purpose: "CANCEL",
      target: "VIDEO/REG-A",
      requestId: "QC1",
    },
    attempted: true,
    remaining: 1,
    calls: 1,
  });
  assert.deepStrictEqual(log, ["readTab", "reserve", "send"]);
});

test("cancel: the attempt record keeps the registration number and the cancel request number apart", async () => {
  const input = cancelInput();
  const { ports } = fakePorts(input);
  const result = await sendWrite(input, ports);
  assert.equal(result.state, "SENT");
  if (result.state !== "SENT") return;
  assert.equal(result.attempt.target, "VIDEO/REG-A");
  assert.equal(result.attempt.requestId, "QC1");
  assert.notEqual(result.attempt.target, result.attempt.requestId);
});

test("cancel: an approval for registration A cannot cancel registration B when only the body moves", async () => {
  const input = cancelInput();
  input.grantRecord = { ...(input.grantRecord as NonNullable<typeof input.grantRecord>), cancelRefs: ["REG-A", "REG-B"] };
  input.body = { ...input.body, ref: "REG-B" } as WriteInput["body"];
  const { ports, log } = fakePorts(input);
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.ok(!log.includes("reserve") && !log.includes("send"));
});

test("cancel: an approval for registration A cannot cancel registration B even when approval and body both move to B", async () => {
  const input = cancelInput();
  input.grantRecord = { ...(input.grantRecord as NonNullable<typeof input.grantRecord>), cancelRefs: ["REG-A", "REG-B"] };
  input.approval = { ...input.approval, body: { kind: "CANCEL", ref: "REG-B", requestId: "QC1" } };
  input.body = { kind: "CANCEL", ref: "REG-B", requestId: "QC1" };
  const { ports, log } = fakePorts(input);
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.ok(!log.includes("send"));
});

test("cancel: a registration whose version differs from the approved version stops with no call", async () => {
  const input = cancelInput();
  input.postVersion = 2;
  const { ports, log } = fakePorts(input);
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.ok(!log.includes("send"));
});

test("cancel: a grant with no per-registration cancel scope stops with no call", async () => {
  const input = cancelInput();
  input.grantRecord = { ...(input.grantRecord as NonNullable<typeof input.grantRecord>), cancelRefs: ["REG-B"] };
  const { ports, log } = fakePorts(input);
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.ok(!log.includes("send"));
});

test("cancel: a grant with no cancel scope at all stops with no call", async () => {
  const input = cancelInput();
  const { cancelRefs: _omitted, ...withoutScope } = input.grantRecord as NonNullable<typeof input.grantRecord>;
  input.grantRecord = withoutScope;
  const { ports, log } = fakePorts(input);
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.ok(!log.includes("send"));
});

test("cancel: a grant that does not include the CANCEL purpose stops with no call", async () => {
  const input = cancelInput();
  input.grantRecord = { ...(input.grantRecord as NonNullable<typeof input.grantRecord>), purposes: ["ACCOUNT", "PUBLIC", "REPORT"] };
  const { ports, log } = fakePorts(input);
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.ok(!log.includes("send"));
});

test("cancel: approval.once false stops with no call", async () => {
  const input = cancelInput();
  input.approval = { ...input.approval, once: false };
  const { ports, log } = fakePorts(input);
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.ok(!log.includes("send"));
});
