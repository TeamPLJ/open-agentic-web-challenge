import assert from "node:assert/strict";
import { test } from "node:test";
import { createWithdrawTab, runWithdrawableRead, withdrawGrant, addEvidence } from "./read-withdraw.ts";

// Fresh fixtures on every call so no test can leak state into another.
function baseInput(grant = "G1", overrides: Record<string, unknown> = {}) {
  return {
    restored: false,
    action: "get_post_public",
    args: { service: "VIDEO", postId: "17" },
    remaining: 5,
    site: "VIDEO",
    caseId: "C6",
    grantRecord: {
      caseId: "C6",
      sites: ["SOCIAL", "VIDEO"],
      grant,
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

function traceFor(grant = "G1", postId = "17") {
  return {
    action: "get_post_public",
    caseId: "C6",
    site: "VIDEO",
    source: "src-a",
    service: "VIDEO",
    postId,
    version: "v3",
    grant,
  };
}

// Remote stub that counts calls and answers with a response that echoes the trace.
function remoteStub(grant = "G1", postId = "17") {
  const calls: Array<{ action: string; args: unknown }> = [];
  const callRemote = async (action: string, args: Record<string, unknown>) => {
    calls.push({ action, args });
    return { ...traceFor(grant, postId), body: { title: "hello" } };
  };
  return { callRemote, calls };
}

// Deferred remote: lets a test withdraw consent while the send is in flight.
function deferredRemote(grant = "G1", postId = "17") {
  let resolve!: (value: unknown) => void;
  let reject!: (reason: unknown) => void;
  const calls: Array<{ action: string; args: unknown }> = [];
  const callRemote = (action: string, args: Record<string, unknown>) => {
    calls.push({ action, args });
    return new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
  };
  return {
    callRemote,
    calls,
    answer: () => resolve({ ...traceFor(grant, postId), body: { title: "late" } }),
    fail: () => reject(new Error("send failed")),
  };
}

// Withdrawal: an unanswered send is cancelled; cancel success is recorded but does not change the rules.
test("W1: a grant withdrawn before send gives STOP with calls 0 and spend 0", async () => {
  const tab = createWithdrawTab(5);
  await withdrawGrant(tab, "G1", {});
  const { callRemote, calls } = remoteStub();

  const result = await runWithdrawableRead(baseInput("G1"), tab, { callRemote }, traceFor("G1"));

  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
  assert.equal(tab.quota.remaining, 5);
  assert.deepStrictEqual(tab.quota.attempts, []);
});

test("W2: a target changed before send (site outside the grant) gives STOP with calls 0 and spend 0", async () => {
  const tab = createWithdrawTab(5);
  const { callRemote, calls } = remoteStub();

  const result = await runWithdrawableRead(
    baseInput("G1", { site: "OTHER" }),
    tab,
    { callRemote },
    traceFor("G1"),
  );

  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
  assert.equal(tab.quota.remaining, 5);
  assert.deepStrictEqual(tab.quota.attempts, []);
});

test("W3: withdrawal during flight cancels the send, discards the late response, and keeps the spend", async () => {
  const tab = createWithdrawTab(5);
  const remote = deferredRemote("G1");
  const cancelled: number[] = [];
  const pending = runWithdrawableRead(baseInput("G1"), tab, { callRemote: remote.callRemote }, traceFor("G1"));

  const withdrawal = await withdrawGrant(tab, "G1", {
    cancelRemote: async (token: number) => {
      cancelled.push(token);
    },
  });
  remote.answer();
  const result = await pending;

  assert.equal(withdrawal.cancelAttempts, 1);
  assert.equal(withdrawal.cancelled, 1);
  assert.equal(cancelled.length, 1);
  assert.deepStrictEqual(result, { state: "DISCARDED", stored: false, calls: 1, remaining: 4, spent: ["G1"] });
  assert.deepStrictEqual(tab.results.find(traceFor("G1")), []);
  assert.equal(tab.quota.remaining, 4);
});

test("W4: a failed cancel attempt does not change spend or the discard rule", async () => {
  const tab = createWithdrawTab(5);
  const remote = deferredRemote("G1");
  const pending = runWithdrawableRead(baseInput("G1"), tab, { callRemote: remote.callRemote }, traceFor("G1"));

  const withdrawal = await withdrawGrant(tab, "G1", {
    cancelRemote: async () => {
      throw new Error("cancel refused");
    },
  });
  remote.answer();
  const result = await pending;

  assert.equal(withdrawal.cancelAttempts, 1);
  assert.equal(withdrawal.cancelled, 0);
  assert.equal(tab.cancels[0].ok, false);
  assert.deepStrictEqual(result, { state: "DISCARDED", stored: false, calls: 1, remaining: 4, spent: ["G1"] });
  assert.deepStrictEqual(tab.results.find(traceFor("G1")), []);
});

test("W5: re-consent to the same site does not revive the earlier response, and the spend stays", async () => {
  const tab = createWithdrawTab(5);
  const remote = deferredRemote("G1");
  const pending = runWithdrawableRead(baseInput("G1"), tab, { callRemote: remote.callRemote }, traceFor("G1"));

  await withdrawGrant(tab, "G1", {});
  // Re-consent issues a new grant for the same site.
  const reconsent = remoteStub("G2", "17");
  const fresh = await runWithdrawableRead(baseInput("G2"), tab, { callRemote: reconsent.callRemote }, traceFor("G2"));
  assert.equal(fresh.state, "ACCEPTED");

  remote.answer();
  const late = await pending;

  assert.deepStrictEqual(late, { state: "DISCARDED", stored: false, calls: 1, remaining: 3, spent: ["G1", "G2"] });
  assert.deepStrictEqual(tab.results.find(traceFor("G1")), []);
  assert.equal(tab.results.find(traceFor("G2")).length, 1);
});

test("W6: withdrawal removes the grant's results and derived evidence and leaves other grants alone", async () => {
  const tab = createWithdrawTab(5);
  const g1 = remoteStub("G1", "17");
  const g2 = remoteStub("G2", "18");
  await runWithdrawableRead(baseInput("G1"), tab, { callRemote: g1.callRemote }, traceFor("G1", "17"));
  await runWithdrawableRead(baseInput("G2", { args: { service: "VIDEO", postId: "18" } }), tab, { callRemote: g2.callRemote }, traceFor("G2", "18"));
  addEvidence(tab, { ...traceFor("G1", "17"), body: { quote: "a" } });
  addEvidence(tab, { ...traceFor("G2", "18"), body: { quote: "b" } });

  await withdrawGrant(tab, "G1", {});

  assert.deepStrictEqual(tab.results.find(traceFor("G1", "17")), []);
  assert.equal(tab.results.find(traceFor("G2", "18")).length, 1);
  assert.deepStrictEqual(tab.evidence.map((item) => item.grant), ["G2"]);
  assert.deepStrictEqual(tab.quota.attempts, ["G1", "G2"]);
  assert.equal(tab.quota.remaining, 3);
});

// Spend and response rules that still apply without withdrawal.
test("W7: with one remaining, two concurrent lookups send once and the other is held", async () => {
  const tab = createWithdrawTab(1);
  const first = remoteStub("G1", "51");
  const second = remoteStub("G1", "52");

  const [a, b] = await Promise.all([
    runWithdrawableRead(baseInput("G1", { args: { service: "VIDEO", postId: "51" } }), tab, { callRemote: first.callRemote }, traceFor("G1", "51")),
    runWithdrawableRead(baseInput("G1", { args: { service: "VIDEO", postId: "52" } }), tab, { callRemote: second.callRemote }, traceFor("G1", "52")),
  ]);

  assert.equal(a.state, "ACCEPTED");
  assert.deepStrictEqual(b, { state: "HOLD", calls: 0 });
  assert.equal(first.calls.length + second.calls.length, 1);
  assert.equal(tab.quota.remaining, 0);
});

test("W8: a response with no withdrawal is stored and the result carries no body", async () => {
  const tab = createWithdrawTab(5);
  const { callRemote } = remoteStub("G1", "17");

  const result = await runWithdrawableRead(baseInput("G1"), tab, { callRemote }, traceFor("G1"));

  assert.deepStrictEqual(result, { state: "ACCEPTED", stored: true, calls: 1, remaining: 4, spent: ["G1"] });
  assert.equal("body" in result, false);
  assert.equal(tab.results.find(traceFor("G1")).length, 1);
});

test("W9: a failed send keeps the spend and stores nothing", async () => {
  const tab = createWithdrawTab(5);
  const remote = deferredRemote("G1");
  const pending = runWithdrawableRead(baseInput("G1"), tab, { callRemote: remote.callRemote }, traceFor("G1"));
  remote.fail();

  const result = await pending;

  assert.deepStrictEqual(result, { state: "FAILED", calls: 1, remaining: 4, spent: ["G1"] });
  assert.deepStrictEqual(tab.results.find(traceFor("G1")), []);
});

// A missing response (undefined or null) is a mismatch: discarded, spend kept, nothing stored, no throw.
test("response undefined is discarded, not thrown", async () => {
  for (const missing of [undefined, null]) {
    const tab = createWithdrawTab(5);
    const callRemote = async () => missing;

    const result = await runWithdrawableRead(baseInput("G1"), tab, { callRemote }, traceFor("G1"));

    assert.deepStrictEqual(result, { state: "DISCARDED", stored: false, calls: 1, remaining: 4, spent: ["G1"] });
    assert.deepStrictEqual(tab.results.find(traceFor("G1")), []);
  }
});
