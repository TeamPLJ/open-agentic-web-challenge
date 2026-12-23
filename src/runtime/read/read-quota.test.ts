import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createReadTab, runQuotedRead } from "./read-check.ts";

// Fresh fixture on every call so no test can leak state into another.
function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    restored: false,
    action: "lookup_profile",
    args: { alias: "demo" },
    remaining: 5,
    site: "VIDEO",
    caseId: "C6",
    grantRecord: {
      caseId: "C6",
      sites: ["SOCIAL", "VIDEO"],
      grant: "G1",
      purposes: ["ACCOUNT", "PUBLIC", "REPORT"],
      active: true,
      requestIds: [] as string[],
    },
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

// Quota-path tests: the tab's remaining count is the single source of truth.

test("quota 1: remaining 0 holds the public lookup with calls 0", async () => {
  const { callRemote, calls } = remoteStub();
  const tab = createReadTab(0);
  const result = await runQuotedRead(baseInput(), tab, { callRemote });

  assert.deepStrictEqual(result, { state: "HOLD", calls: 0 });
  assert.equal(calls.length, 0);
  assert.equal(tab.remaining, 0);
});

test("quota 2: a successful send spends one general remaining and calls once", async () => {
  const { callRemote, calls } = remoteStub();
  const tab = createReadTab(5);
  const result = await runQuotedRead(baseInput(), tab, { callRemote });

  assert.deepStrictEqual(result, { args: { alias: "demo" }, remaining: 4, calls: 1 });
  assert.equal(tab.remaining, 4);
  assert.equal(calls.length, 1);
});

test("quota 3: with remaining 1, two concurrent requests send one call and hold the other", async () => {
  const { callRemote, calls } = remoteStub();
  const tab = createReadTab(1);
  const first = baseInput({ args: { alias: "a51" }, grantRecord: { ...baseInput().grantRecord, grant: "G1" } });
  const second = baseInput({ args: { alias: "a52" }, grantRecord: { ...baseInput().grantRecord, grant: "G2" } });

  const results = await Promise.all([
    runQuotedRead(first, tab, { callRemote }),
    runQuotedRead(second, tab, { callRemote }),
  ]);

  assert.equal(calls.length, 1);
  assert.equal(tab.remaining, 0);
  const states = results.map((r) => ("state" in r ? r.state : "SENT")).sort();
  assert.deepStrictEqual(states, ["HOLD", "SENT"]);
});

test("quota 4: a failed send after the spend keeps the decrement (no refund)", async () => {
  const callRemote = async () => {
    throw new Error("upstream down");
  };
  const tab = createReadTab(1);
  const result = await runQuotedRead(baseInput(), tab, { callRemote });

  assert.deepStrictEqual(result, { state: "FAILED", args: { alias: "demo" }, remaining: 0, calls: 1 });
  assert.equal(tab.remaining, 0);
});

test("quota 5: the same request under one grant is not sent again", async () => {
  const { callRemote, calls } = remoteStub();
  const tab = createReadTab(5);
  await runQuotedRead(baseInput(), tab, { callRemote });
  const again = await runQuotedRead(baseInput(), tab, { callRemote });

  assert.deepStrictEqual(again, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 1);
  assert.equal(tab.remaining, 4);
});

test("quota 6: the quota path saves nothing and prints nothing", async () => {
  const { callRemote } = remoteStub();
  const logs = [
    mock.method(console, "log", () => {}),
    mock.method(console, "error", () => {}),
  ];
  try {
    await runQuotedRead(baseInput(), createReadTab(5), { callRemote });
    for (const spy of logs) assert.equal(spy.mock.callCount(), 0);
  } finally {
    mock.restoreAll();
  }
});

const post = (postId: string, over: Record<string, unknown> = {}) =>
  ({ ...baseInput(), action: "get_post_public", args: { service: "VIDEO", postId }, ...over }) as unknown as ReturnType<typeof baseInput>;

test("quota 7: a different post under the same grant is sent, and the grant is recorded once", async () => {
  const { callRemote, calls } = remoteStub();
  const tab = createReadTab(5);
  const grant = { ...baseInput().grantRecord!, purposes: ["PUBLIC"] };
  await runQuotedRead(post("51", { grantRecord: grant }), tab, { callRemote });
  const second = await runQuotedRead(post("52", { grantRecord: grant }), tab, { callRemote });

  assert.equal(calls.length, 2);
  assert.equal(tab.remaining, 3);
  assert.deepStrictEqual(tab.attempts, [grant.grant]);
  assert.ok(!("state" in second));
});

test("quota 8: the order of argument keys does not make a new request", async () => {
  const { callRemote, calls } = remoteStub();
  const tab = createReadTab(5);
  const grant = { ...baseInput().grantRecord!, purposes: ["PUBLIC"] };
  await runQuotedRead(post("51", { grantRecord: grant }), tab, { callRemote });
  const again = await runQuotedRead(
    post("51", { grantRecord: grant, args: { postId: "51", service: "VIDEO" } }),
    tab,
    { callRemote },
  );

  assert.deepStrictEqual(again, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 1);
});

test("quota 9: the same arguments on another site are a different request", async () => {
  const { callRemote, calls } = remoteStub();
  const tab = createReadTab(5);
  const grant = { ...baseInput().grantRecord!, sites: ["SOCIAL", "VIDEO"] };
  await runQuotedRead({ ...baseInput(), site: "VIDEO", grantRecord: grant }, tab, { callRemote });
  await runQuotedRead({ ...baseInput(), site: "SOCIAL", grantRecord: grant }, tab, { callRemote });

  assert.equal(calls.length, 2);
});
