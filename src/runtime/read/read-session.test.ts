import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createSessionTab, runSessionCheckedStatusRead } from "./read-session.ts";
import { createStatusTab } from "./read-status.ts";

// Fresh fixture on every call so no test can leak state into another.
// Mirrors the R08 issue body's test 12 input (the spec case for session scope).
function sessionInput(overrides: Record<string, unknown> = {}) {
  const scope = {
    caseId: "C6",
    session: "S1",
    account: "U1",
    site: "VIDEO",
    requestId: "QV1",
    remaining: 2,
    nextAt: 15,
    expires: 60,
    enabled: true,
    interval: 15,
  };
  return {
    restored: false,
    action: "report_status",
    args: { requestId: "QV1" },
    remaining: 5,
    statusReads: 1,
    site: "VIDEO",
    caseId: "C6",
    account: "U1",
    session: "S1",
    grantRecord: {
      caseId: "C6",
      sites: ["VIDEO"],
      grant: "GS1",
      purposes: ["STATUS"],
      active: true,
      requestIds: ["QV1"],
      sessionScope: { ...scope },
    },
    sameTab: true,
    sessionScope: { ...scope },
    now: 20,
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

// Returns a copy of the base scope with the given field changes, for the top-level (input) copy only.
function withScope(changes: Record<string, unknown>) {
  const base = sessionInput();
  return { ...base.sessionScope, ...changes };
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

// Save spy: the success path must never persist anything.
function saveSpy() {
  const saves: unknown[] = [];
  const save = (value: unknown) => {
    saves.push(value);
  };
  return { save, saves };
}

// Fixed spec test (R08 issue body, case 12).

test("12: a status read after one session check returns remaining 5, statusReads 0, spent GS1, calls 1, nextAt 35", async () => {
  const { callRemote, calls } = remoteStub();
  const result = await runSessionCheckedStatusRead(sessionInput(), { callRemote }, createStatusTab(1, []), createSessionTab(sessionInput().grantRecord.sessionScope));

  assert.deepStrictEqual(result, {
    args: { requestId: "QV1" },
    reply: { ok: true },
    remaining: 5,
    statusReads: 0,
    spent: ["GS1"],
    calls: 1,
    sessionScope: {
      caseId: "C6",
      session: "S1",
      account: "U1",
      site: "VIDEO",
      requestId: "QV1",
      remaining: 1,
      nextAt: 35,
      expires: 60,
      enabled: true,
      interval: 15,
    },
  });
  assert.equal(calls.length, 1);
});

// Fixed spec test (R08 issue body, case 13): top-level and grant copies disagree on enabled.

test("13: enabled differs between the input copy and the tab copy gives STOP with calls 0", async () => {
  const { callRemote, calls } = remoteStub();
  const input = sessionInput({ sessionScope: withScope({ enabled: false }) });
  const result = await runSessionCheckedStatusRead(input, { callRemote }, createStatusTab(input.statusReads, input.spent), createSessionTab(input.grantRecord.sessionScope));

  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

// Time rules.

test("matching input and grant cannot replace the tab's live automatic window", async () => {
  for (const change of [{ remaining: 1 }, { nextAt: 16 }, { interval: 16 }, { expires: 61 }]) {
    const input = sessionInput();
    const status = createStatusTab(1, []);
    const live = withScope(change);
    const session = createSessionTab(live);
    const remote = remoteStub();
    const result = await runSessionCheckedStatusRead(input, remote, status, session);
    assert.deepEqual(result, { state: "STOP", calls: 0 });
    assert.equal(remote.calls.length, 0);
    assert.deepEqual(session.sessionScope, live);
    assert.deepEqual(status, createStatusTab(1, []));
  }
});

test("invalid counters and unsafe times stop before either spend", async () => {
  for (const change of [{ remaining: 1.5 }, { expires: Infinity }, { interval: Number.MAX_SAFE_INTEGER }]) {
    const scope = withScope(change);
    const input = sessionInput();
    input.sessionScope = scope;
    input.grantRecord.sessionScope = { ...scope };
    const status = createStatusTab(1, []);
    const session = createSessionTab(scope);
    const result = await runSessionCheckedStatusRead(input, remoteStub(), status, session);
    assert.equal(result.calls, 0);
    assert.deepEqual(session.sessionScope, scope);
    assert.deepEqual(status, createStatusTab(1, []));
  }
});

test("now earlier than nextAt gives STOP with calls 0", async () => {
  const { callRemote, calls } = remoteStub();
  const input = sessionInput({ now: 14 });
  input.sessionScope = withScope({});
  input.grantRecord.sessionScope = withScope({});
  const result = await runSessionCheckedStatusRead(input, { callRemote }, createStatusTab(input.statusReads, input.spent), createSessionTab(input.grantRecord.sessionScope));

  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

test("now after expires gives STOP with calls 0", async () => {
  const { callRemote, calls } = remoteStub();
  const input = sessionInput({ now: 61 });
  const result = await runSessionCheckedStatusRead(input, { callRemote }, createStatusTab(input.statusReads, input.spent), createSessionTab(input.grantRecord.sessionScope));

  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

// Disabled scope.

test("a disabled session scope in both copies gives STOP with calls 0", async () => {
  const { callRemote, calls } = remoteStub();
  const off = withScope({ enabled: false });
  const input = sessionInput({ sessionScope: { ...off }, grantRecord: { ...sessionInput().grantRecord, sessionScope: { ...off } } });
  const result = await runSessionCheckedStatusRead(input, { callRemote }, createStatusTab(input.statusReads, input.spent), createSessionTab(input.grantRecord.sessionScope));

  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

// Concurrency: one session check spends the scope; a second call on the same tab must not spend again.

test("two concurrent status reads on the same tab: one call, one session spend", async () => {
  const { callRemote, calls } = remoteStub();
  const tab = createSessionTab(sessionInput().grantRecord.sessionScope);
  const first = runSessionCheckedStatusRead(sessionInput(), { callRemote }, createStatusTab(1, []), tab);
  const second = runSessionCheckedStatusRead(sessionInput(), { callRemote }, createStatusTab(1, []), tab);
  const [a, b] = await Promise.all([first, second]);

  assert.equal(a.calls, 1);
  assert.deepStrictEqual(b, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 1);
  assert.equal(tab.sessionScope.remaining, 1);
  assert.equal(tab.sessionScope.nextAt, 35);
});

// Harness checks for the success path.

test("harness: no save and no console output on the success path", async () => {
  const { callRemote } = remoteStub();
  const { save, saves } = saveSpy();
  const logs = [
    mock.method(console, "log", () => {}),
    mock.method(console, "info", () => {}),
    mock.method(console, "warn", () => {}),
    mock.method(console, "error", () => {}),
  ];
  await runSessionCheckedStatusRead(sessionInput(), { callRemote, save }, createStatusTab(1, []), createSessionTab(sessionInput().grantRecord.sessionScope));
  for (const log of logs) {
    assert.equal(log.mock.callCount(), 0);
    log.mock.restore();
  }
  assert.equal(saves.length, 0);
});

// Shared state: a call without its status and session tabs must not fall back to fresh per-call tabs.
test("session status read without tabs gives STOP with calls 0", async () => {
  const { callRemote, calls } = remoteStub();
  // @ts-expect-error status and session tabs are required
  const result = await runSessionCheckedStatusRead(sessionInput(), { callRemote });

  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});
