import assert from "node:assert/strict";
import { test } from "node:test";
import { createStatusTab } from "./read-status.ts";
import { runRestoredTab } from "./read-restore.ts";

// Fresh fixture on every call so no test can leak state into another.
// Base input mirrors the R08 issue body; a restored tab has remaining 0 in general, but keeps the file's values.
function restoredInput(overrides: Record<string, unknown> = {}) {
  return {
    restored: true,
    action: "report_status",
    args: { requestId: "QV1" },
    remaining: 0,
    statusReads: 1,
    site: "VIDEO",
    caseId: "C6",
    grantRecord: {
      caseId: "C6",
      sites: ["VIDEO"],
      grant: "G2",
      purposes: ["STATUS"],
      active: true,
      requestIds: ["QV1"],
    },
    spent: [] as string[],
    manifest: true,
    discovery: true,
    execute: true,
    bound: true,
    active: true,
    ready: true,
    ...overrides,
  };
}

// Remote-call stub that counts its calls and returns a fixed reply.
function remoteStub() {
  const calls: Array<{ action: string; args: unknown }> = [];
  const callRemote = async (action: string, args: Record<string, unknown>) => {
    calls.push({ action, args });
    return { ok: true };
  };
  return { callRemote, calls };
}

// Spec test 9: a restored tab refuses a public lookup before any call, even with remaining 5 in the file.
test("9: restored tab with lookup_profile returns STOP with calls 0", async () => {
  const { callRemote, calls } = remoteStub();
  const input = restoredInput({
    action: "lookup_profile",
    args: { alias: "weave_frame" },
    remaining: 5,
    grantRecord: {
      caseId: "C6",
      sites: ["VIDEO"],
      grant: "G2",
      purposes: ["ACCOUNT"],
      active: true,
      requestIds: ["QV1"],
    },
  });
  const result = await runRestoredTab(input, { callRemote }, createStatusTab(1, []));

  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

// Restored tab: report_status for the original request id runs through the status path and continues the file's counts.
test("restored: report_status for the original requestId sends once, statusReads 2 -> 1, remaining stays 0", async () => {
  const { callRemote, calls } = remoteStub();
  const result = await runRestoredTab(restoredInput({ statusReads: 2 }), { callRemote }, createStatusTab(2, []));

  assert.deepStrictEqual(result, {
    args: { requestId: "QV1" },
    reply: { ok: true },
    calls: 1,
    remaining: 0,
    statusReads: 1,
    spent: ["G2"],
  });
  assert.deepStrictEqual(calls, [{ action: "report_status", args: { requestId: "QV1" } }]);
});

// Restored tab: a request id outside the grant is refused before any call, same as the status path.
test("restored: report_status for another requestId returns STOP with calls 0", async () => {
  const { callRemote, calls } = remoteStub();
  const result = await runRestoredTab(
    restoredInput({ args: { requestId: "QV9" } }),
    { callRemote },
    createStatusTab(1, []),
  );

  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

// Restored tab: the file's status record carries over. A grant already in the file's spent list is never sent again.
test("restored: spent from the file is kept and a new grant is appended", async () => {
  const { callRemote, calls } = remoteStub();
  const result = await runRestoredTab(
    restoredInput({ spent: ["G1"], statusReads: 1 }),
    { callRemote },
    createStatusTab(1, ["G1"]),
  );

  assert.deepStrictEqual(result, {
    args: { requestId: "QV1" },
    reply: { ok: true },
    calls: 1,
    remaining: 0,
    statusReads: 0,
    spent: ["G1", "G2"],
  });
  assert.equal(calls.length, 1);
});

// Restored tab: a file with no statusReads left does not get refilled, even when general remaining is nonzero in the file.
test("restored: statusReads 0 in the file returns STOP with calls 0 and no refill", async () => {
  const { callRemote, calls } = remoteStub();
  const result = await runRestoredTab(
    restoredInput({ statusReads: 0, remaining: 5 }),
    { callRemote },
    createStatusTab(0, []),
  );

  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});
