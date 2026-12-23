import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { runRead } from "./read-check.ts";

// Fresh fixture on every call so no test can leak state into another.
function baseInput() {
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
  };
}

// Remote-call stub that counts its calls and returns a fixed reply.
function remoteStub() {
  const calls: Array<{ action: string; args: unknown }> = [];
  const callRemote = async (action: string, args: unknown) => {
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

// Fixed spec test (R08 issue body, case 1).

test("1: a lookup inside the granted case, site and purpose returns args, remaining 4 and calls 1", async () => {
  const { callRemote, calls } = remoteStub();
  const result = await runRead(baseInput(), { callRemote });

  assert.deepStrictEqual(result, {
    args: { alias: "demo" },
    remaining: 4,
    calls: 1,
  });
  assert.equal(calls.length, 1);
  assert.deepStrictEqual(calls[0], { action: "lookup_profile", args: { alias: "demo" } });
});

// Harness checks for the success path.

test("harness: the remote stub is called exactly once on the success path", async () => {
  const { callRemote, calls } = remoteStub();
  await runRead(baseInput(), { callRemote });
  assert.equal(calls.length, 1);
});

test("harness: no save and no console output on the success path", async () => {
  const { callRemote } = remoteStub();
  const { save, saves } = saveSpy();
  const logs = [
    mock.method(console, "log", () => {}),
    mock.method(console, "info", () => {}),
    mock.method(console, "warn", () => {}),
    mock.method(console, "error", () => {}),
  ];
  try {
    await runRead(baseInput(), { callRemote, save });
    assert.equal(saves.length, 0);
    for (const spy of logs) assert.equal(spy.mock.callCount(), 0);
  } finally {
    mock.restoreAll();
  }
});

test("harness: each fixture starts from fresh virtual data", async () => {
  const first = baseInput();
  const { callRemote } = remoteStub();
  await runRead(first, { callRemote });
  first.grantRecord.requestIds.push("MUTATED");
  first.remaining = 0;

  const second = baseInput();
  assert.deepStrictEqual(second.grantRecord.requestIds, []);
  assert.equal(second.remaining, 5);
  const result = await runRead(second, { callRemote });
  assert.equal(result.remaining, 4);
});
