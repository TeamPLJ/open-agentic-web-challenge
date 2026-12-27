import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createReadTab, runQuotedRead, type ReadAllowed, type ReadInput, type QuotedResult } from "./read-check.ts";

// One entry for public lookups (runQuotedRead). The tab starts with the fixture's remaining.
const runRead = (input: ReadInput, deps: Parameters<typeof runQuotedRead>[2]) => runQuotedRead(input, createReadTab(input.remaining), deps);


// Fresh fixture on every call so no test can leak state into another.
// Typed as ReadInput with a non-null grantRecord so tests can edit grant fields directly.
function baseInput(): ReadInput & { grantRecord: NonNullable<ReadInput["grantRecord"]> } {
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

// Narrows an allowed result; fails the test if the read was stopped or held.
function allowedResult(result: QuotedResult): ReadAllowed {
  assert.ok(!("state" in result), "expected an allowed read, got a stop");
  return result;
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

test("public reads reject a status grant even when it also names the public purpose", async () => {
  const input = baseInput();
  input.grantRecord.sites = ["VIDEO"];
  input.grantRecord.purposes = ["ACCOUNT", "STATUS"];
  input.grantRecord.requestIds = ["Q1"];
  const { callRemote, calls } = remoteStub();
  assert.deepEqual(await runRead(input, { callRemote }), { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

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
  assert.equal(allowedResult(result).remaining, 4);
});

// Ticket 02: pre-send rejection rules (spec steps 2-5, 8, 9). Every STOP must make zero remote calls.

async function assertStopsWithoutCall(input: ReadInput) {
  const { callRemote, calls } = remoteStub();
  const result = await runRead(input, { callRemote });
  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
}

// Fixed spec tests (R08 issue body, cases 2, 8, 10, 11).

test("2: discovery false returns STOP with calls 0", async () => {
  await assertStopsWithoutCall({ ...baseInput(), discovery: false });
});

test("8: missing grantRecord returns STOP with calls 0", async () => {
  await assertStopsWithoutCall({ ...baseInput(), grantRecord: null });
});

test("10: PROFILE service is refused even when listed in the grant sites", async () => {
  const input = baseInput();
  input.action = "get_post_public";
  input.args = { service: "PROFILE", postId: "17" };
  input.grantRecord.sites.push("PROFILE");
  await assertStopsWithoutCall(input);
});

test("11: non-numeric postId returns STOP with calls 0", async () => {
  const input = baseInput();
  input.action = "get_post_public";
  input.args = { service: "VIDEO", postId: "1a" };
  await assertStopsWithoutCall(input);
});

// Step 2: active must agree between the top-level value and the stored grant.

test("step 2: top-level active differing from grantRecord.active returns STOP", async () => {
  await assertStopsWithoutCall({ ...baseInput(), active: false });
});

// Step 3: caseId, site and account/session against the grant.

test("step 3: caseId differing from grantRecord.caseId returns STOP", async () => {
  await assertStopsWithoutCall({ ...baseInput(), caseId: "C7" });
});

test("step 3: site outside the grant sites returns STOP", async () => {
  await assertStopsWithoutCall({ ...baseInput(), site: "DESK" });
});

test("step 3: account differing from the grant account returns STOP", async () => {
  const input = { ...baseInput(), account: "U2", session: "S1" };
  input.grantRecord = { ...input.grantRecord, account: "U1", session: "S1" } as typeof input.grantRecord;
  await assertStopsWithoutCall(input);
});

test("step 3: session differing from the grant session returns STOP", async () => {
  const input = { ...baseInput(), account: "U1", session: "S2" };
  input.grantRecord = { ...input.grantRecord, account: "U1", session: "S1" } as typeof input.grantRecord;
  await assertStopsWithoutCall(input);
});

// Step 4: each action needs its own purpose.

test("step 4: lookup_profile without the ACCOUNT purpose returns STOP", async () => {
  const input = baseInput();
  input.grantRecord.purposes = ["PUBLIC", "REPORT"];
  await assertStopsWithoutCall(input);
});

test("step 4: get_post_public without the PUBLIC purpose returns STOP", async () => {
  const input = baseInput();
  input.action = "get_post_public";
  input.args = { service: "VIDEO", postId: "17" };
  input.grantRecord.purposes = ["ACCOUNT", "REPORT"];
  await assertStopsWithoutCall(input);
});

test("step 4: an action not in the public lookup list returns STOP", async () => {
  const input = baseInput();
  input.action = "report";
  input.args = { postId: "17" };
  await assertStopsWithoutCall(input);
});

// Step 9: match_past needs an explicit FACE_PAST purpose and only the ref argument.

test("9: match_past without FACE_PAST returns STOP even with a STATUS grant", async () => {
  const input = baseInput();
  input.action = "match_past";
  input.args = { ref: "T1" };
  input.grantRecord.purposes = ["STATUS"];
  await assertStopsWithoutCall(input);
});

test("9: match_past with FACE_PAST and ref is allowed and spends one remaining", async () => {
  const input = baseInput();
  input.action = "match_past";
  input.args = { ref: "T1" };
  input.grantRecord.purposes = ["FACE_PAST"];
  const { callRemote, calls } = remoteStub();
  const result = await runRead(input, { callRemote });
  assert.deepStrictEqual(result, { args: { ref: "T1" }, remaining: 4, calls: 1 });
  assert.equal(calls.length, 1);
});

test("9: match_past with extra arguments returns STOP", async () => {
  const input = baseInput();
  input.action = "match_past";
  input.args = { ref: "T1", alias: "demo" };
  input.grantRecord.purposes = ["FACE_PAST"];
  await assertStopsWithoutCall(input);
});

// Step 5: postId and alias formats.

test("step 5: postId \"0\" is accepted", async () => {
  const input = baseInput();
  input.action = "get_post_public";
  input.args = { service: "VIDEO", postId: "0" };
  const { callRemote, calls } = remoteStub();
  const result = await runRead(input, { callRemote });
  assert.equal(result.calls, 1);
  assert.equal(calls.length, 1);
});

test("step 5: postId with a leading zero returns STOP", async () => {
  const input = baseInput();
  input.action = "get_post_public";
  input.args = { service: "VIDEO", postId: "017" };
  await assertStopsWithoutCall(input);
});

test("step 5: postId longer than 18 digits returns STOP", async () => {
  const input = baseInput();
  input.action = "get_post_public";
  input.args = { service: "VIDEO", postId: "1".repeat(19) };
  await assertStopsWithoutCall(input);
});

test("step 5: alias longer than 30 characters returns STOP", async () => {
  const input = baseInput();
  input.args = { alias: "a".repeat(31) };
  await assertStopsWithoutCall(input);
});

test("step 5: alias with a disallowed character returns STOP", async () => {
  const input = baseInput();
  input.args = { alias: "demo!" };
  await assertStopsWithoutCall(input);
});

// Step 8: discovery, execute, bound and ready must all hold.

test("8: execute false returns STOP with calls 0", async () => {
  await assertStopsWithoutCall({ ...baseInput(), execute: false });
});

test("8: ready false returns STOP with calls 0", async () => {
  await assertStopsWithoutCall({ ...baseInput(), ready: false });
});
