import assert from "node:assert/strict";
import { test } from "node:test";
import { approveDraft, type CancelAuthority } from "../approval/approve-draft.ts";
import { sendWrite, type TabOriginal, type WriteInput, type WritePorts } from "./send-write.ts";

/** A CANCEL input: registration REG-A on the video site, approved and sent as the same body. */
function cancelInput(): WriteInput {
  return {
    restored: false,
    grantRecord: null,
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
        target: "REG-A",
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
      target: "REG-A",
      version: 1,
      answerVersion: 1,
    },
    attempted: false,
    unresolved: [],
    remaining: 2,
  };
}

/** The cancel authority the tab holds after the user consented to cancel REG-A. It names that one registration. */
function authority(scope: Partial<CancelAuthority["scope"]> = {}): CancelAuthority {
  return {
    purpose: "CANCEL",
    active: true,
    grant: "G1",
    scope: {
      caseId: "C6", account: "U1", session: "S1", site: "VIDEO", registration: "REG-A",
      requestId: "QP1", receiptId: "RP1", ...scope,
    },
  };
}

/** Virtual ports built from the input's tab fields. Records each port call in order. */
function fakePorts(input: WriteInput, cancelAuthority: CancelAuthority | null = authority()) {
  const log: string[] = [];
  const tab: TabOriginal = {
    restored: input.restored,
    grantRecord: input.grantRecord,
    postVersion: input.postVersion,
    current: input.current,
    unresolved: input.unresolved,
    remaining: input.remaining,
    cancelAuthority,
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
    send: async (args) => {
      log.push("send");
      const { requestId } = args;
      return { site: "VIDEO", requestId, receiptId: "R-1", code: "RESOLVED", revision: 1, registration: "REG-A", enabled: false };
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
      target: "REG-A",
      requestId: "QC1",
    },
    attempted: true,
    remaining: 1,
    calls: 1,
    outcome: { response: { site: "VIDEO", requestId: "QC1", receiptId: "R-1", code: "RESOLVED", revision: 1, registration: "REG-A", enabled: false } },
  });
  assert.deepStrictEqual(log, ["readTab", "reserve", "send"]);
});

test("cancel: the attempt record keeps the registration number and the cancel request number apart", async () => {
  const input = cancelInput();
  const { ports } = fakePorts(input);
  const result = await sendWrite(input, ports);
  assert.equal(result.state, "SENT");
  if (result.state !== "SENT") return;
  assert.equal(result.attempt.target, "REG-A");
  assert.equal(result.attempt.requestId, "QC1");
  assert.notEqual(result.attempt.target, result.attempt.requestId);
});

test("cancel: an approval for registration A cannot cancel registration B when only the body moves", async () => {
  const input = cancelInput();
  input.body = { ...input.body, ref: "REG-B" } as WriteInput["body"];
  const { ports, log } = fakePorts(input);
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.ok(!log.includes("reserve") && !log.includes("send"));
});

test("cancel: an approval for registration A cannot cancel registration B even when approval and body both move to B", async () => {
  const input = cancelInput();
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

const refusedAuthorities: [string, CancelAuthority | null][] = [
  ["no cancel authority", null],
  ["an authority for another registration", authority({ registration: "REG-B" })],
  ["an authority of another case", authority({ caseId: "C7" })],
  ["an authority of another account", authority({ account: "U2" })],
  ["an authority of another session", authority({ session: "S2" })],
  ["an authority of another site", authority({ site: "SOCIAL" })],
  ["a withdrawn authority", { ...authority(), active: false }],
  ["an authority with another number", { ...authority(), grant: "G2" }],
];
for (const [name, held] of refusedAuthorities) {
  test(`cancel: ${name} stops with no call`, async () => {
    const input = cancelInput();
    const { ports, log } = fakePorts(input, held);
    assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
    assert.ok(!log.includes("reserve") && !log.includes("send"));
  });
}

test("cancel: a D05 grant that lists CANCEL does not stand in for the cancel authority", async () => {
  const input = cancelInput();
  input.grantRecord = { caseId: "C6", sites: ["VIDEO"], grant: "G1", purposes: ["CANCEL"], active: true, requestIds: [] };
  const { ports, log } = fakePorts(input, null);
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.ok(!log.includes("send"));
});

test("cancel: the registration request number is not used again for the cancel request", async () => {
  const input = cancelInput();
  const body = { kind: "CANCEL", ref: "REG-A", requestId: "QP1" } as const;
  input.approval = { ...input.approval, body };
  input.body = { ...body };
  const { ports, log } = fakePorts(input);
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.ok(!log.includes("send"));
});

test("cancel: a cancellation that D12 approves with the authority is sent once", async () => {
  const input = cancelInput();
  const approval = approveDraft({
    binding: input.approval.binding, body: input.body, cancelAuthority: authority(),
    approved: true, postVersion: 1, restored: false, active: true, sent: false,
  });
  assert.ok("once" in approval);
  input.approval = approval as WriteInput["approval"];
  const { ports } = fakePorts(input);
  assert.equal((await sendWrite(input, ports)).state, "SENT");
});

test("cancel: approval.once false stops with no call", async () => {
  const input = cancelInput();
  input.approval = { ...input.approval, once: false };
  const { ports, log } = fakePorts(input);
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.ok(!log.includes("send"));
});
