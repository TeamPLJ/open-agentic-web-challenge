import assert from "node:assert/strict";
import { test } from "node:test";
import { createReadTab, runQuotedRead, type ReadDeps, type ReadInput } from "./read-check.ts";
import { runRestoredTab } from "./read-restore.ts";
import { createSessionTab, runSessionCheckedStatusRead, type SessionInput, type SessionScope } from "./read-session.ts";
import { createStatusTab, runStatusRead, type StatusAllowed, type StatusInput } from "./read-status.ts";

// Verbatim copies of the fixed cases 1-13 from the R08 issue body (#51).
// Each case starts from the issue's base input and replaces only the top-level keys the issue names.
// Expected values are copied unchanged from the issue body.

type Fixture = Record<string, unknown>;

function base(): Fixture {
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
      requestIds: [],
    },
    manifest: true,
    discovery: true,
    execute: true,
    bound: true,
    active: true,
    ready: true,
  };
}

function remote() {
  const calls: Array<{ action: string; args: unknown }> = [];
  const callRemote: ReadDeps["callRemote"] = async (action, args) => {
    calls.push({ action, args });
    return { ok: true };
  };
  return { callRemote, calls };
}

// One entry for public lookups (runQuotedRead). The tab starts with the fixture's remaining.
const runRead = (input: ReadInput, deps: ReadDeps) => runQuotedRead(input, createReadTab(input.remaining), deps);

// Routing mirrors the entry gates: restored tabs go to the status-only gate, report_status to the status path,
// and everything else to the general public-lookup path.
async function dispatch(fixture: Fixture, callRemote: ReadDeps["callRemote"]): Promise<unknown> {
  const statusTab = createStatusTab((fixture.statusReads as number) ?? 0, (fixture.spent as string[]) ?? []);
  if (fixture.restored === true) return runRestoredTab(fixture as unknown as StatusInput, { callRemote }, statusTab);
  if (fixture.action === "report_status") {
    const scope = (fixture.grantRecord as { sessionScope?: SessionScope } | null)?.sessionScope ?? ({} as SessionScope);
    return runSessionCheckedStatusRead(fixture as unknown as SessionInput, { callRemote }, statusTab, createSessionTab(scope));
  }
  return runRead(fixture as unknown as ReadInput, { callRemote });
}

async function runFixed(overrides: Fixture) {
  const { callRemote, calls } = remote();
  const result = await dispatch({ ...base(), ...overrides }, callRemote);
  return { result, calls };
}

test("fixed 1: normal lookup returns args, remaining 4, calls 1", async () => {
  const { result, calls } = await runFixed({});
  assert.deepStrictEqual(result, { args: { alias: "demo" }, remaining: 4, calls: 1 });
  assert.equal(calls.length, 1);
});

test("fixed 2: discovery false returns STOP with calls 0", async () => {
  const { result, calls } = await runFixed({ discovery: false });
  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

test("fixed 3: status read for a listed request returns args, calls 1, remaining 0, statusReads 0, spent [G2]", async () => {
  const { result, calls } = await runFixed({
    action: "report_status",
    args: { requestId: "QV1" },
    remaining: 0,
    grantRecord: {
      caseId: "C6",
      sites: ["VIDEO"],
      grant: "G2",
      active: true,
      purposes: ["STATUS"],
      requestIds: ["QV1"],
    },
    spent: [],
    statusReads: 1,
  });
  assert.deepStrictEqual(result, {
    args: { requestId: "QV1" },
    reply: { ok: true },
    calls: 1,
    remaining: 0,
    statusReads: 0,
    spent: ["G2"],
  });
  assert.equal(calls.length, 1);
});

test("fixed 4: request id replaced with QV2 returns STOP with calls 0", async () => {
  const { result, calls } = await runFixed({
    action: "report_status",
    args: { requestId: "QV2" },
    remaining: 0,
    grantRecord: {
      caseId: "C6",
      sites: ["VIDEO"],
      grant: "G2",
      active: true,
      purposes: ["STATUS"],
      requestIds: ["QV1"],
    },
    spent: [],
    statusReads: 1,
  });
  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

test("fixed 5: status read without the status delegation returns STOP with calls 0", async () => {
  const { result, calls } = await runFixed({
    action: "report_status",
    args: { requestId: "QV1" },
  });
  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

test("fixed 5 (fail-closed): missing spent/statusReads gives STOP calls 0", async () => {
  const { result, calls } = await runFixed({
    action: "report_status",
    args: { requestId: "QV1" },
    grantRecord: {
      caseId: "C6",
      sites: ["VIDEO"],
      grant: "G2",
      active: true,
      purposes: ["STATUS"],
      requestIds: ["QV1"],
    },
  });
  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

test("fixed 5 (fail-closed): wrong-typed spent gives STOP calls 0", async () => {
  const { result, calls } = await runFixed({
    action: "report_status",
    args: { requestId: "QV1" },
    grantRecord: {
      caseId: "C6",
      sites: ["VIDEO"],
      grant: "G2",
      active: true,
      purposes: ["STATUS"],
      requestIds: ["QV1"],
    },
    spent: "G2",
    statusReads: 1,
  });
  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

test("fixed 1 (fail-closed): general lookup with missing args gives STOP calls 0", async () => {
  const { result, calls } = await runFixed({ args: undefined });
  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

test("fixed 6: match_past under a status grant returns STOP with calls 0", async () => {
  const { result, calls } = await runFixed({
    action: "match_past",
    args: { ref: "T1" },
    remaining: 1,
    grantRecord: {
      caseId: "C6",
      sites: ["VIDEO"],
      grant: "G2",
      active: true,
      purposes: ["STATUS"],
      requestIds: ["QV1"],
    },
    spent: [],
    statusReads: 1,
  });
  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

test("fixed 7: grant already in spent returns STOP with calls 0", async () => {
  const { result, calls } = await runFixed({
    action: "report_status",
    args: { requestId: "QV1" },
    remaining: 0,
    grantRecord: {
      caseId: "C6",
      sites: ["VIDEO"],
      grant: "G2",
      active: true,
      purposes: ["STATUS"],
      requestIds: ["QV1"],
    },
    spent: ["G2"],
    statusReads: 1,
  });
  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

test("fixed 8: missing grantRecord returns STOP with calls 0", async () => {
  const { result, calls } = await runFixed({ grantRecord: null });
  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

test("fixed 9: restored tab with lookup_profile returns STOP with calls 0", async () => {
  const { result, calls } = await runFixed({ restored: true });
  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

test("fixed 10: PROFILE service returns STOP with calls 0 (grant sites unchanged from base)", async () => {
  const { result, calls } = await runFixed({
    action: "get_post_public",
    args: { service: "PROFILE", postId: "17" },
  });
  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

test("fixed 11: non-numeric postId returns STOP with calls 0", async () => {
  const { result, calls } = await runFixed({
    action: "get_post_public",
    args: { service: "VIDEO", postId: "1a" },
  });
  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

test("fixed 12: status read after one session check returns remaining 5, statusReads 0, spent GS1, calls 1, nextAt 35", async () => {
  const { result, calls } = await runFixed({
    action: "report_status",
    args: { requestId: "QV1" },
    grantRecord: {
      caseId: "C6",
      sites: ["VIDEO"],
      grant: "GS1",
      purposes: ["STATUS"],
      active: true,
      requestIds: ["QV1"],
      sessionScope: {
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
      },
    },
    sameTab: true,
    sessionScope: {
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
    },
    account: "U1",
    session: "S1",
    now: 20,
    statusReads: 1,
    spent: [],
  });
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

test("fixed 13: enabled differs between input copy and tab copy returns STOP with calls 0", async () => {
  const { result, calls } = await runFixed({
    action: "report_status",
    args: { requestId: "QV1" },
    grantRecord: {
      caseId: "C6",
      sites: ["VIDEO"],
      grant: "GS1",
      purposes: ["STATUS"],
      active: true,
      requestIds: ["QV1"],
      sessionScope: {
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
      },
    },
    sameTab: true,
    sessionScope: {
      caseId: "C6",
      session: "S1",
      account: "U1",
      site: "VIDEO",
      requestId: "QV1",
      remaining: 2,
      nextAt: 15,
      expires: 60,
      enabled: false,
      interval: 15,
    },
    account: "U1",
    session: "S1",
    now: 20,
    statusReads: 1,
    spent: [],
  });
  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 0);
});

// Connection-table rows with no existing test.

test("connection: with remaining 1, two public lookups for 51 and 52 at once send one call and hold the other", async () => {
  const { callRemote, calls } = remote();
  const tab = createReadTab(1);
  const at = (postId: string) => ({
    ...base(),
    action: "get_post_public",
    args: { service: "VIDEO", postId },
    grantRecord: { ...(base().grantRecord as object), grant: "G1", purposes: ["PUBLIC"] },
  });
  const [first, second] = await Promise.all([
    runQuotedRead(at("51") as unknown as ReadInput, tab, { callRemote }),
    runQuotedRead(at("52") as unknown as ReadInput, tab, { callRemote }),
  ]);
  assert.equal(calls.length, 1);
  assert.equal(tab.remaining, 0);
  assert.equal(tab.attempts.length, 1);
  assert.deepStrictEqual(
    [first.calls, second.calls].sort(),
    [0, 1],
  );
  assert.ok([first, second].some((r) => "state" in r && r.state === "HOLD"));
});

test("connection: two concurrent status uses keep general remaining and spend one statusRead", async () => {
  const { callRemote, calls } = remote();
  const input: StatusInput = {
    ...(base() as unknown as StatusInput),
    action: "report_status",
    args: { requestId: "QV1" },
    remaining: 3,
    statusReads: 1,
    spent: [],
    grantRecord: {
      caseId: "C6",
      sites: ["VIDEO"],
      grant: "G2",
      active: true,
      purposes: ["STATUS"],
      requestIds: ["QV1"],
    },
  };
  const tab = createStatusTab(1, []);
  const [first, second] = await Promise.all([
    runStatusRead(input, { callRemote }, tab),
    runStatusRead(input, { callRemote }, tab),
  ]);
  assert.equal(calls.length, 1);
  assert.equal(first.calls + second.calls, 1);
  assert.equal(tab.statusReads, 0);
  assert.deepStrictEqual(tab.spent, ["G2"]);
  const allowed = [first, second].find((r): r is StatusAllowed => !("state" in r));
  assert.equal(allowed?.remaining, 3);
});

test("connection: a later public post in the same grant still runs the pre-send check and needs no new consent", async () => {
  const { callRemote, calls } = remote();
  const tab = createReadTab(5);
  const first = await runQuotedRead(
    { ...base(), action: "get_post_public", args: { service: "VIDEO", postId: "51" } } as unknown as ReadInput,
    tab,
    { callRemote },
  );
  assert.ok(!("state" in first));
  // The grant is withdrawn before the next post: the pre-send check must refuse it with no call and no spend.
  const withdrawn = {
    ...base(),
    action: "get_post_public",
    args: { service: "VIDEO", postId: "52" },
    active: false,
    grantRecord: { ...(base().grantRecord as object), active: false },
  };
  const second = await runQuotedRead(withdrawn as unknown as ReadInput, tab, { callRemote });
  assert.deepStrictEqual(second, { state: "STOP", calls: 0 });
  assert.equal(calls.length, 1);
  assert.equal(tab.remaining, 4);
});
