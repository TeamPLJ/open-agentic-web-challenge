import assert from "node:assert/strict";
import { test } from "node:test";
import { sendWrite, type Material, type TabOriginal, type WriteInput, type WritePorts } from "./send-write.ts";

/**
 * Spec example 20's input: a SOCIAL fingerprint submission for a hash (H1) issued at version 7.
 * The example states H1 in prose, so its issued record is added here as the tab's original.
 */
function hashInput(): WriteInput {
  const body = { kind: "HASH", ref: "H1", requestId: "QH1" };
  return {
    restored: false,
    grantRecord: {
      caseId: "C6",
      sites: ["SOCIAL", "VIDEO"],
      grant: "G1",
      purposes: ["HASH"],
      active: true,
      requestIds: [],
    },
    postVersion: 7,
    approval: {
      once: true,
      binding: {
        reason: "NCII",
        caseId: "C6",
        site: "SOCIAL",
        account: "U1",
        origin: "social.example",
        session: "S1",
        grant: "G1",
        purpose: "HASH",
        action: "submit_hash",
        target: "H1",
        version: 7,
        answerVersion: 1,
      },
      body,
    },
    body: { ...body },
    active: true,
    current: {
      reason: "NCII",
      caseId: "C6",
      site: "SOCIAL",
      account: "U1",
      origin: "social.example",
      session: "S1",
      grant: "G1",
      purpose: "HASH",
      action: "submit_hash",
      target: "H1",
      version: 7,
      answerVersion: 1,
    },
    attempted: false,
    unresolved: [],
    remaining: 2,
    material: hashMaterial(),
    checkedAt: "2026-12-23T00:00:00Z",
  } as WriteInput;
}

/** A virtual tab and ports. Every call is logged so the order and count can be checked. */
function hashPorts(input: WriteInput, sent: unknown[] = []) {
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
      sent.push(args);
      return { site: "SOCIAL", requestId: args.requestId, receiptId: "R-H1", code: "RESOLVED", revision: 1 };
    },
  };
  return { ports, log };
}

/** The issued fingerprint material H1 at version 7, valid until 2027-01-01, for the NCII reason on SOCIAL. */
function hashMaterial(): Material {
  return {
    ref: "H1",
    caseId: "C6",
    account: "U1",
    site: "SOCIAL",
    purpose: "HASH",
    version: 7,
    reason: "NCII",
    expiresAt: "2027-01-01T00:00:00Z",
  };
}

async function assertStopsWithNoCall(input: WriteInput) {
  const { ports, log } = hashPorts(input);
  assert.deepStrictEqual(await sendWrite(input, ports), { state: "STOP", attempted: false, calls: 0 });
  assert.ok(!log.includes("reserve") && !log.includes("send"));
}

test("spec example 20: a SOCIAL fingerprint submission is sent once and reported as SENT", async () => {
  const input = hashInput();
  const sent: unknown[] = [];
  const { ports, log } = hashPorts(input, sent);
  assert.deepStrictEqual(await sendWrite(input, ports), {
    state: "SENT",
    args: { kind: "HASH", ref: "H1", requestId: "QH1" },
    site: "SOCIAL",
    requestId: "QH1",
    attempt: {
      caseId: "C6",
      site: "SOCIAL",
      account: "U1",
      purpose: "HASH",
      target: "H1",
      requestId: "QH1",
    },
    attempted: true,
    remaining: 1,
    calls: 1,
    outcome: { response: { site: "SOCIAL", requestId: "QH1", receiptId: "R-H1", code: "RESOLVED", revision: 1 } },
  });
  assert.deepStrictEqual(log, ["readTab", "reserve", "send"]);
  assert.deepStrictEqual(sent, [{ kind: "HASH", ref: "H1", requestId: "QH1" }]);
});

test("spec example 21: a fingerprint submission to the VIDEO site stops with no call", async () => {
  const input = hashInput();
  input.approval = { ...input.approval, binding: { ...input.approval.binding, site: "VIDEO", origin: "video.example" } };
  input.current = { ...input.current, site: "VIDEO", origin: "video.example" };
  input.material = { ...hashMaterial(), site: "VIDEO" };
  await assertStopsWithNoCall(input);
});

test("a fingerprint whose issued material version differs from the approval stops with no call", async () => {
  const input = hashInput();
  input.postVersion = 8;
  await assertStopsWithNoCall(input);
});

test("a fingerprint whose approved version differs from the tab's current version stops with no call", async () => {
  const input = hashInput();
  input.approval = { ...input.approval, binding: { ...input.approval.binding, version: 6 } };
  input.current = { ...input.current, version: 6 };
  await assertStopsWithNoCall(input);
});

test("a fingerprint is allowed with no report at all: the grant lists only HASH", async () => {
  const input = hashInput();
  assert.deepStrictEqual(input.grantRecord?.purposes, ["HASH"]);
  const { ports } = hashPorts(input);
  const result = await sendWrite(input, ports);
  assert.equal(result.state, "SENT");
  assert.equal(result.calls, 1);
});

test("the request body carries only kind, ref and requestId, never image or video data", async () => {
  const input = hashInput();
  const withRaw = { kind: "HASH", ref: "H1", requestId: "QH1", imageData: "BASE64-RAW-PIXELS", videoBytes: "RAW" };
  input.body = { ...withRaw } as never;
  input.approval = { ...input.approval, body: { ...withRaw } as never };
  const sent: unknown[] = [];
  const { ports } = hashPorts(input, sent);
  const result = await sendWrite(input, ports);
  assert.equal(result.state, "SENT");
  assert.deepStrictEqual(Object.keys(sent[0] as object).sort(), ["kind", "ref", "requestId"]);
  assert.ok(!JSON.stringify(sent).includes("BASE64-RAW-PIXELS"));
  assert.ok(!JSON.stringify(sent).includes("RAW"));
});

test("a fingerprint body whose ref changed after approval stops with no call", async () => {
  const input = hashInput();
  input.body = { ...input.body, ref: "H2" } as never;
  await assertStopsWithNoCall(input);
});

test("a fingerprint with a blank request number stops with no call", async () => {
  const input = hashInput();
  input.approval = { ...input.approval, body: { ...input.approval.body, requestId: " " } } as never;
  input.body = { ...input.body, requestId: " " } as never;
  await assertStopsWithNoCall(input);
});

test("a fingerprint whose approved target differs from its ref stops with no call", async () => {
  const input = hashInput();
  input.approval = { ...input.approval, binding: { ...input.approval.binding, target: "H9" } };
  await assertStopsWithNoCall(input);
});

test("a fingerprint with issued material that matches the approval is sent once and reported as SENT", async () => {
  const input = hashInput();
  input.material = hashMaterial();
  input.checkedAt = "2026-12-23T00:00:00Z";
  const { ports, log } = hashPorts(input);
  const result = await sendWrite(input, ports);
  assert.equal(result.state, "SENT");
  assert.equal(result.calls, 1);
  assert.deepStrictEqual(log, ["readTab", "reserve", "send"]);
});

test("a fingerprint whose issued material was replaced (version changed) stops with no call", async () => {
  const input = hashInput();
  input.material = { ...hashMaterial(), version: 8 };
  input.checkedAt = "2026-12-23T00:00:00Z";
  await assertStopsWithNoCall(input);
});

test("a fingerprint whose issued material has expired before the check stops with no call", async () => {
  const input = hashInput();
  input.material = { ...hashMaterial(), expiresAt: "2026-12-01T00:00:00Z" };
  input.checkedAt = "2026-12-23T00:00:00Z";
  await assertStopsWithNoCall(input);
});

test("a fingerprint whose issued material has an issued reason other than the approval stops with no call", async () => {
  const input = hashInput();
  input.material = { ...hashMaterial(), reason: "IMPERSONATION" };
  input.checkedAt = "2026-12-23T00:00:00Z";
  await assertStopsWithNoCall(input);
});

test("a fingerprint whose issued material record is missing from the original stops with no call", async () => {
  const input = hashInput();
  input.material = null;
  input.checkedAt = "2026-12-23T00:00:00Z";
  await assertStopsWithNoCall(input);
});

test("a fingerprint with no issued material record at all stops with no call", async () => {
  const input = hashInput();
  delete input.material;
  await assertStopsWithNoCall(input);
});
