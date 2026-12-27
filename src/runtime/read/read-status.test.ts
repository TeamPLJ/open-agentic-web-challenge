import assert from "node:assert/strict";
import { test } from "node:test";
import { createStatusTab, runStatusRead } from "./read-status.ts";

// Fresh fixture on every call so no test can leak state into another.
// Mirrors the R08 issue body's status-read base input (test 3 is the spec case).
function statusInput(overrides: Record<string, unknown> = {}) {
  return {
    restored: false,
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

// Fixed spec test (R08 issue body, case 3): a status read spends statusReads, records the grant, keeps remaining.
test("3: a status read for a listed request returns args, calls 1, remaining 0, statusReads 0, spent [G2]", async () => {
  const { callRemote, calls } = remoteStub();
  const result = await runStatusRead(statusInput(), { callRemote }, createStatusTab(1, []));

  assert.deepStrictEqual(result, {
    args: { requestId: "QV1" },
    reply: { ok: true },
    calls: 1,
    remaining: 0,
    statusReads: 0,
    spent: ["G2"],
  });
  assert.equal(calls.length, 1);
  assert.deepStrictEqual(calls[0], { action: "report_status", args: { requestId: "QV1" } });
});

// A request id outside the grant's requestIds is refused before any call (spec test 4).
test("4: a request id not in requestIds returns STOP with calls 0", async () => {
  const { callRemote, calls } = remoteStub();
  const result = await runStatusRead(statusInput({ args: { requestId: "QV2" } }), { callRemote }, createStatusTab(1, []));

  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

// A status grant must name the STATUS purpose (spec test 5).
test("5: a grant without the STATUS purpose returns STOP with calls 0", async () => {
  const { callRemote, calls } = remoteStub();
  const input = statusInput();
  input.grantRecord!.purposes = ["ACCOUNT", "PUBLIC"];
  const result = await runStatusRead(input, { callRemote }, createStatusTab(1, []));

  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

test("a mixed status grant cannot reach the status endpoint or spend a check", async () => {
  const input = statusInput();
  const { callRemote, calls } = remoteStub();
  const tab = createStatusTab(1, []);
  input.grantRecord.purposes = ["STATUS", "PUBLIC"];
  assert.deepEqual(await runStatusRead(input, { callRemote }, tab), { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
  input.grantRecord.purposes = ["STATUS"];
  assert.equal((await runStatusRead(input, { callRemote }, tab)).calls, 1);
});

// A grant already in spent is never sent again (spec test 7).
test("7: a grant already listed in spent returns STOP with calls 0", async () => {
  const { callRemote, calls } = remoteStub();
  const result = await runStatusRead(statusInput({ spent: ["G2"], statusReads: 1 }), { callRemote }, createStatusTab(1, ["G2"]));

  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

// Status reads need a statusReads allowance; general remaining alone does not allow one.
test("status: statusReads 0 returns STOP with calls 0 even when remaining is 5", async () => {
  const { callRemote, calls } = remoteStub();
  const result = await runStatusRead(statusInput({ statusReads: 0, remaining: 5 }), { callRemote }, createStatusTab(0, []));

  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

// General remaining is never touched by a status read (spec step 10, ticket: status reads do not touch remaining).
test("status: a status read with remaining 3 keeps remaining at 3 and spends statusReads", async () => {
  const { callRemote, calls } = remoteStub();
  const result = await runStatusRead(statusInput({ remaining: 3, statusReads: 2 }), { callRemote }, createStatusTab(2, []));

  assert.deepStrictEqual(result, {
    args: { requestId: "QV1" },
    reply: { ok: true },
    calls: 1,
    remaining: 3,
    statusReads: 1,
    spent: ["G2"],
  });
  assert.equal(calls.length, 1);
});

// Two concurrent uses of the same status right: one call, one spend, one recorded grant (spec concurrency row).
test("concurrent: two status reads on one tab with one statusRead allowance send once and spend once", async () => {
  const { callRemote, calls } = remoteStub();
  const tab = createStatusTab(1, []);
  const [first, second] = await Promise.all([
    runStatusRead(statusInput(), { callRemote }, tab),
    runStatusRead(statusInput(), { callRemote }, tab),
  ]);

  assert.equal(calls.length, 1);
  assert.equal(first.calls + second.calls, 1);
  assert.deepStrictEqual(tab.spent, ["G2"]);
  assert.equal(tab.statusReads, 0);
});

// A failed send keeps the spend: spent and statusReads are not refunded.
test("failure: a status read whose send throws keeps the spend", async () => {
  const callRemote = async () => {
    throw new Error("network");
  };
  const tab = createStatusTab(1, []);
  await assert.rejects(runStatusRead(statusInput(), { callRemote }, tab), /network/);

  assert.deepStrictEqual(tab.spent, ["G2"]);
  assert.equal(tab.statusReads, 0);
});

// A status grant cannot authorize match_past (spec step 9). Handled by the general pre-send check.
test("9: match_past with a STATUS-only grant is refused by the general check with calls 0", async () => {
  const { createReadTab, runQuotedRead } = await import("./read-check.ts");
  const { callRemote, calls } = remoteStub();
  const input = statusInput({ action: "match_past", args: { ref: "T1" }, remaining: 1 });
  const result = await runQuotedRead(input, createReadTab(input.remaining), { callRemote });

  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

// Non-status actions are refused by the status path, so a status grant cannot reach a public lookup.
test("status: a public lookup action is refused by the status path with calls 0", async () => {
  const { callRemote, calls } = remoteStub();
  const result = await runStatusRead(statusInput({ action: "lookup_profile", args: { alias: "demo" } }), { callRemote }, createStatusTab(1, []));

  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

// The status tab is shared state: a call without one must not fall back to a fresh per-call tab.
test("status read without a tab gives STOP with calls 0", async () => {
  const { callRemote, calls } = remoteStub();
  // @ts-expect-error tab is required
  const result = await runStatusRead(statusInput(), { callRemote });

  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});
