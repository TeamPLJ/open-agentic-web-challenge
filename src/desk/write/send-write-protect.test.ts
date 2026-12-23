import assert from "node:assert/strict";
import { test } from "node:test";
import { sendWrite, type TabOriginal, type WriteInput, type WritePorts } from "./send-write.ts";

/**
 * A PROTECT (future protection) input: an issued protection material P1 at version 7, valid until
 * 2027-01-01, issued for a SYNTHETIC reason. The approval and body name the same material.
 */
function protectInput(): WriteInput {
  const body = { kind: "PROTECT", ref: "P1", requestId: "QP1" };
  const binding = {
    reason: "SYNTHETIC",
    caseId: "C6",
    site: "SOCIAL",
    account: "U1",
    origin: "social.example",
    session: "S1",
    grant: "G1",
    purpose: "PROTECT",
    action: "protect",
    target: "P1",
    version: 7,
    answerVersion: 1,
  };
  return {
    restored: false,
    grantRecord: {
      caseId: "C6",
      sites: ["SOCIAL", "VIDEO"],
      grant: "G1",
      purposes: ["PROTECT"],
      active: true,
      requestIds: [],
    },
    postVersion: 7,
    approval: { once: true, binding, body },
    body: { ...body },
    active: true,
    current: { ...binding },
    attempted: false,
    unresolved: [],
    remaining: 2,
    material: {
      ref: "P1",
      caseId: "C6",
      account: "U1",
      site: "SOCIAL",
      purpose: "PROTECT",
      version: 7,
      reason: "SYNTHETIC",
      expiresAt: "2027-01-01T00:00:00Z",
    },
    checkedAt: "2026-12-23T00:00:00Z",
  } as WriteInput;
}

/** Sets the site, origin and reason together, keeping the approval, the tab and the body in step. */
function retarget(input: WriteInput, site: string, origin: string, reason: string): void {
  input.approval = { ...input.approval, binding: { ...input.approval.binding, site, origin, reason } };
  input.current = { ...input.current, site, origin, reason };
  input.grantRecord = { ...(input.grantRecord as NonNullable<WriteInput["grantRecord"]>), sites: [site] };
  if (input.material) input.material = { ...input.material, site, reason };
}

/** A virtual tab and ports built from the input. Every call is logged so the order and count can be checked. */
function protectPorts(input: WriteInput, sent: unknown[] = []) {
  const log: string[] = [];
  const tab: TabOriginal = {
    restored: input.restored,
    grantRecord: input.grantRecord,
    postVersion: input.postVersion,
    current: input.current,
    unresolved: input.unresolved,
    remaining: input.remaining,
    material: input.material,
    checkedAt: input.checkedAt,
  } as TabOriginal;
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
      sent.push(args);
      return { site: input.approval.binding.site, requestId: args.requestId, receiptId: "R-P1", code: "RESOLVED", revision: 1, registration: "REG-P1", enabled: true };
    },
  };
  return { ports, log };
}

async function assertStopsWithNoCall(input: WriteInput) {
  const { ports, log } = protectPorts(input);
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.ok(!log.includes("reserve") && !log.includes("send"), "no reservation and no tool call may be made");
}

test("PROTECT: the material version matches the approval, so the request is sent once and reported as SENT", async () => {
  const input = protectInput();
  const sent: unknown[] = [];
  const { ports, log } = protectPorts(input, sent);
  assert.deepStrictEqual(await sendWrite(input, ports), {
    state: "SENT",
    args: { kind: "PROTECT", ref: "P1", requestId: "QP1" },
    site: "SOCIAL",
    requestId: "QP1",
    attempt: {
      caseId: "C6",
      site: "SOCIAL",
      account: "U1",
      purpose: "PROTECT",
      target: "P1",
      requestId: "QP1",
    },
    attempted: true,
    remaining: 1,
    calls: 1,
    outcome: { response: { site: "SOCIAL", requestId: "QP1", receiptId: "R-P1", code: "RESOLVED", revision: 1, registration: "REG-P1", enabled: true } },
  });
  assert.deepStrictEqual(log, ["readTab", "reserve", "send"]);
  assert.deepStrictEqual(sent, [{ kind: "PROTECT", ref: "P1", requestId: "QP1" }]);
});

test("PROTECT: a SYNTHETIC protection may be sent to the VIDEO site", async () => {
  const input = protectInput();
  retarget(input, "VIDEO", "video.example", "SYNTHETIC");
  input.material = { ...input.material!, site: "VIDEO" };
  const { ports } = protectPorts(input);
  const result = await sendWrite(input, ports);
  assert.equal(result.state, "SENT");
  assert.equal(result.calls, 1);
  assert.equal(result.site, "VIDEO");
});

test("PROTECT: an IMPERSONATION protection sent to the VIDEO site stops with no call", async () => {
  const input = protectInput();
  retarget(input, "VIDEO", "video.example", "IMPERSONATION");
  await assertStopsWithNoCall(input);
});

test("PROTECT: an IMPERSONATION protection is sent once to the SOCIAL site", async () => {
  const input = protectInput();
  retarget(input, "SOCIAL", "social.example", "IMPERSONATION");
  const { ports } = protectPorts(input);
  const result = await sendWrite(input, ports);
  assert.equal(result.state, "SENT");
  assert.equal(result.calls, 1);
});

test("PROTECT: the material was replaced (its version changed after approval) stops with no call", async () => {
  const input = protectInput();
  input.postVersion = 8;
  input.material = { ...input.material!, version: 8 };
  await assertStopsWithNoCall(input);
});

test("PROTECT: the material expired before the check stops with no call", async () => {
  const input = protectInput();
  input.checkedAt = "2027-01-02T00:00:00Z";
  await assertStopsWithNoCall(input);
});

test("PROTECT: a material whose expiry cannot be read stops with no call", async () => {
  const input = protectInput();
  input.material = { ...input.material!, expiresAt: "not-a-date" };
  await assertStopsWithNoCall(input);
});

test("PROTECT: a missing material record (the original is absent) stops with no call", async () => {
  const input = protectInput();
  input.material = null;
  await assertStopsWithNoCall(input);
});

test("PROTECT: a material with a different number from the approved target stops with no call", async () => {
  const input = protectInput();
  input.material = { ...input.material!, ref: "P2" };
  await assertStopsWithNoCall(input);
});

test("PROTECT: a material issued for another reason than the approval stops with no call", async () => {
  const input = protectInput();
  input.material = { ...input.material!, reason: "IMPERSONATION" };
  await assertStopsWithNoCall(input);
});

test("PROTECT: a grant that does not list the PROTECT purpose stops with no call", async () => {
  const input = protectInput();
  input.grantRecord = { ...(input.grantRecord as NonNullable<WriteInput["grantRecord"]>), purposes: ["HASH"] };
  await assertStopsWithNoCall(input);
});

test("PROTECT: an unresolved attempt on the same target blocks a new request number", async () => {
  const input = protectInput();
  input.unresolved = [
    { caseId: "C6", site: "SOCIAL", account: "U1", purpose: "PROTECT", target: "P1", requestId: "QP0" },
  ];
  await assertStopsWithNoCall(input);
});

test("PROTECT: the request body carries only kind, ref and requestId", async () => {
  const input = protectInput();
  const withExtra = { kind: "PROTECT", ref: "P1", requestId: "QP1", imageData: "RAW-PIXELS" };
  input.body = { ...withExtra } as never;
  input.approval = { ...input.approval, body: { ...withExtra } as never };
  const sent: unknown[] = [];
  const { ports } = protectPorts(input, sent);
  const result = await sendWrite(input, ports);
  assert.equal(result.state, "SENT");
  assert.deepStrictEqual(Object.keys(sent[0] as object).sort(), ["kind", "ref", "requestId"]);
  assert.ok(!JSON.stringify(sent).includes("RAW-PIXELS"));
});
