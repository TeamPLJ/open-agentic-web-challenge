import assert from "node:assert/strict";
import { test } from "node:test";
import { createStatusTab, runStatusRead } from "../../runtime/read/read-status.ts";
import { runRestoredTab } from "../../runtime/read/read-restore.ts";
import { createSessionTab, runSessionCheckedStatusRead } from "../../runtime/read/read-session.ts";
import { issueGrant } from "../grants/issue-grant.ts";
import { sendWrite, type WriteInput } from "../write/send-write.ts";
import { Blocked, createReadLedger, localLimits } from "./read-ledger.ts";

const original = { caseId: "C6", site: "VIDEO", account: "U1", session: "S1" };
function status(grant: string, id: string) {
  const grantRecord = issueGrant({ ...original, sites: ["VIDEO"], purposes: ["STATUS"], grant,
    consents: { statusCheck: true }, requestIds: [id] });
  return { ...original, action: "report_status", args: { requestId: id }, restored: false, statusReads: 1,
    remaining: 0, spent: [], grantRecord, bound: true, execute: true, manifest: true,
    active: true, ready: true, discovery: true };
}

test("independent STATUS grants use the one live remaining status read even with two stale screen values", async () => {
  for (const read of [runStatusRead, runRestoredTab]) {
    const tab = createStatusTab(1, []);
    let sent = 0;
    const results = await Promise.all(["1", "2"].map(i =>
      read({ ...status("G" + i, "Q" + i), restored: read === runRestoredTab },
        { callRemote: async () => { sent++; } }, tab)));
    assert.equal(sent, 1);
    assert.equal(tab.statusReads, 0);
    assert.deepEqual(results.map(x => x.calls), [1, 0]);
  }
});

test("depleted status tab also blocks auto-check without spending its separate session window", async () => {
  const tab = createStatusTab(0, []);
  const scope = { ...original, requestId: "Q", remaining: 2, nextAt: 10, expires: 40, enabled: true, interval: 5 };
  const session = createSessionTab(scope);
  const input = status("G", "Q");
  const reply = await runSessionCheckedStatusRead({ ...input, sessionScope: scope, now: 11,
    grantRecord: { ...input.grantRecord, sessionScope: scope } }, { callRemote: async () => assert.fail() }, tab, session);
  assert.equal(reply.calls, 0);
  assert.deepEqual(session.sessionScope, scope);
  assert.equal(tab.statusReads, 0);
});

test("the remote stages of an initialized peer each spend once and internal work survives zero remote allowance", async () => {
  const config = localLimits();
  config.limits.remote = 3;
  const ledger = createReadLedger(config);
  const network: string[] = [];
  await ledger.run(new AbortController().signal, async () => {
    for (const stage of ["list", "photo permission", "photo"] as const) {
      ledger.remote(stage, "VIDEO", "Frame", () => { network.push(stage); });
    }
    ledger.internal("local");
    assert.throws(() => ledger.remote("photo", "VIDEO", "Frame", () => { network.push("extra"); }), Blocked);
  });
  assert.deepEqual(network, ["list", "photo permission", "photo"]);
  assert.equal(ledger.report().used.remote, 3);
  assert.equal(ledger.report().remaining, 0);
  assert.deepEqual(ledger.report().decisions.map(x => x.input.remoteStep), [true, true, true, false, true]);
});

test("zero investigation calls leaves one ready R09 report and one R08 status, both single use", async () => {
  const config = localLimits();
  config.limits.remote = 0;
  const ledger = createReadLedger(config, 1);
  const uses = ledger.purposes;
  const ticket = { site: "VIDEO", requestId: "QV1", valid: () => true, expires: Date.now() + 30_000 } as const;
  const write = { ...ticket, purpose: "REPORT" } as const;
  const read = { ...ticket, purpose: "STATUS" } as const;
  const grant = issueGrant({ ...original, sites: ["VIDEO"], grant: "G1",
    purposes: ["REPORT"], consents: { report: true } });
  const binding = { ...original, origin: "video.example", reason: "NCII", grant: "G1", purpose: "REPORT",
    action: "report", target: "VIDEO/51", version: 1, answerVersion: 1 };
  const body = { postId: "51", formId: "Y1", category: "NCII", requestId: ticket.requestId };
  const input: WriteInput = { restored: false, grantRecord: grant, postVersion: 1,
    approval: { once: true, binding, body }, body, active: true, current: binding, attempted: false,
    unresolved: [], remaining: 1 };
  for (const action of [write, read]) {
    assert.equal(uses.prepare(action, "session"), true);
    assert.equal(uses.prepare(action, "session"), false);
    assert.equal(uses.prepare({ ...action, expires: Date.now() - 1 }, "definition"), false);
    assert.equal(uses.prepare({ ...action, valid: () => false }, "definition"), false);
  }
  assert.equal(uses.prepare(read, "reservation"), false);
  let remaining = 1;
  let writes = 0, reads = 0;
  const report = () => sendWrite(input, {
    readTab: () => ({ ...input, remaining }),
    reserve: uses.writeReserve(write, () => remaining ? { remaining: --remaining } : null),
    send: async () => { writes++; return null; },
  });
  assert.equal((await report()).state, "UNRESOLVED");
  assert.equal((await report()).calls, 0);
  const lookup = () => uses.readStatus(read, status("G2", ticket.requestId),
    { callRemote: async () => { reads++; } });
  assert.equal((await lookup()).calls, 1);
  assert.equal((await lookup()).calls, 0);
  assert.equal(writes, 1);
  assert.equal(reads, 1);
  assert.equal(ledger.report().remaining, 0);
  assert.equal(ledger.report().used.remote, 0);
  assert.equal(ledger.report().purposes.statusReads, 0);
  assert.deepEqual(ledger.report().purposes.entries.map(x => x.stage), ["session", "session", "submission", "status"]);
  assert.throws(() => ledger.remote("manifest", "VIDEO", "Frame", () => assert.fail()), Blocked);
});

test("restored and limited scopes cannot convert preparation, a public permission or an old count into a call", async () => {
  const config = localLimits();
  config.restored = true;
  const ledger = createReadLedger(config, 1);
  const { purposes } = ledger;
  const action = { site: "VIDEO", requestId: "Q", valid: () => true, expires: Date.now() + 60_000,
    purpose: "STATUS" } as const;
  assert.equal(purposes.prepare({ ...action, purpose: "REPORT" }, "reservation"), false);
  assert.equal(ledger.tab.quota.remaining, 0);
  assert.equal(ledger.extension("remote"), undefined);
  const input = { ...status("G", "Q"), restored: true };
  for (const changed of [{ statusReads: 0 }, { statusReads: 0.5 }, { statusReads: Infinity }, { restored: false },
    { action: "get_post_public" }, { args: { requestId: "X" } },
    { grantRecord: issueGrant({ ...original, sites: ["VIDEO"], grant: "G", purposes: ["PUBLIC"], consents: { lookup: true } }) }]) {
    const stopped = await purposes.readStatus(action, { ...input, ...changed }, { callRemote: async () => assert.fail() });
    assert.equal(stopped.calls, 0);
  }
  assert.equal(ledger.report().purposes.statusReads, 1);
  ledger.limit("VIDEO");
  assert.equal(purposes.prepare(action, "session"), false);
  const result = await purposes.readStatus(action, input, { callRemote: async () => assert.fail() });
  assert.equal(result.calls, 0);
  assert.deepEqual(ledger.report().purposes.entries, []);
});

test("default investigation requires a fresh decision every 100 calls beyond 1000 and stops at 1500", () => {
  const ledger = createReadLedger(localLimits());
  const send = () => ledger.remote("list", "SOCIAL", "SocialAgent", () => {});
  for (const cap of [1000, 1100, 1200, 1300, 1400, 1500]) {
    assert.equal(ledger.report().limits.remote, cap);
    assert.equal(ledger.extension("remote"), undefined);
    while (ledger.tab.quota.remaining > 0) assert.ok(send());
    assert.throws(send, (error: Blocked) => error.reason.limit === "remote");
    const change = ledger.extension("remote");
    if (cap === 1500) {
      assert.equal(change, undefined);
      break;
    }
    assert.deepEqual(change, { limit: "remote", amount: 100, used: cap, cap });
    assert.ok(ledger.extend(change!));
    assert.equal(ledger.extend(change!), false);
  }
});

test("active time starts at three minutes and can only be extended twice by one minute", async t => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const ledger = createReadLedger(localLimits());
  const signal = new AbortController().signal;
  for (const cap of [180, 240, 300]) {
    const remaining = cap === 180 ? 180_000 : 60_000;
    assert.equal(ledger.remainingMs(), remaining);
    assert.equal(ledger.extension("seconds"), undefined);
    await ledger.run(signal, async () => { now += remaining; });
    ledger.deadline();
    assert.equal(ledger.remainingMs(), 0);
    const change = ledger.extension("seconds");
    if (cap === 300) {
      assert.equal(change, undefined);
      break;
    }
    assert.deepEqual(change, { limit: "seconds", amount: 60, used: cap, cap });
    assert.ok(ledger.extend(change!));
    assert.equal(ledger.extend(change!), false);
  }
});

test("elapsed time includes overlapping active work once and excludes the wait for a choice", async t => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const config = localLimits();
  config.limits.seconds = 1;
  const ledger = createReadLedger(config);
  const signal = new AbortController().signal;
  await ledger.run(signal, async () => {
    now += 500;
    await ledger.run(signal, async () => { now += 500; });
    ledger.internal("local");
    now += 1;
    assert.throws(() => ledger.internal("local"), (error: Blocked) => error.reason.limit === "seconds");
  });
  assert.equal(ledger.report().runningMs, 1001);
  assert.equal(ledger.report().pausedMs, 0);
  const addition = ledger.extension("seconds")!;
  now += 75_000;
  assert.equal(ledger.report().runningMs, 1001);
  assert.equal(ledger.report().pausedMs, 75_000);
  assert.equal(ledger.extend(addition), true);
  assert.equal(ledger.extend(addition), false);
  assert.equal(ledger.report().limits.seconds, 61);
  await ledger.run(signal, async () => {
    now += 10;
    assert.equal(ledger.report().pausedMs, 75_000);
  });
  now += 500;
  assert.equal(ledger.report().pausedMs, 75_500);
  assert.equal(ledger.report().runningMs, 1011);
});

test("a positive timeout floor must not permit preparation or writes after the executor deadline", () => {
  const config = localLimits();
  const ledger = createReadLedger(config);
  assert.ok(ledger.remainingMs() > 0);
  ledger.deadline();
  assert.equal(ledger.remainingMs(), 0);
  config.limits.seconds = 0;
  assert.equal(createReadLedger(config).remainingMs(), 0);
});

test("12 status checks require one fresh extension, preserving spent grants and all other balances", async () => {
  const ledger = createReadLedger(localLimits(), 12);
  const usage = ledger.purposes;
  let calls = 0;
  const check = (id: string) => usage.readStatus({ site: "VIDEO", purpose: "STATUS", requestId: id,
    valid: () => true, expires: Date.now() + 60_000 }, status("G" + id, id), { callRemote: async () => { calls++; } });
  for (let n = 1; n <= 12; n++) {
    assert.equal(usage.checks.extension(), undefined);
    assert.equal((await check("Q" + n)).calls, 1);
  }
  assert.equal((await check("Q13")).calls, 0);
  const spent = usage.statusState("VIDEO", "Q1").spent;
  const first = usage.checks.extension()!;
  const duplicate = usage.checks.extension()!;
  assert.equal(first.used, 12);
  assert.equal(first.approve(), true);
  assert.equal(duplicate.approve(), false);
  assert.equal(calls, 12);
  assert.deepEqual(usage.statusState("VIDEO", "Q1").spent, spent);
  assert.equal((await check("Q1")).calls, 0);
  assert.equal((await check("Q13")).calls, 1);
  assert.equal(usage.checks.remaining(), 11);
  assert.equal(ledger.report().used.remote, 0);
  assert.equal(usage.report().entries.length, 13);
  assert.equal(createReadLedger({ ...localLimits(), restored: true }, 0).purposes.checks.extension(), undefined);
});

test("site expiry never authorizes a call until manual resume, stale decisions and hard stops stay blocked", t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const ledger = createReadLedger(localLimits(), 12);
  const prepare = (site: "VIDEO" | "SOCIAL") => (["REPORT", "HASH", "PROTECT", "CANCEL", "STATUS"] as const)
    .map(purpose => ledger.purposes.prepare({ site, purpose, requestId: "Q", expires: now + 60_000, valid: () => true }, "session"));
  ledger.remote("list", "VIDEO", "Frame", () => {});
  ledger.limit("VIDEO",now + 10_000);
  const old = ledger.sites.hold("VIDEO")!;
  assert.equal(ledger.sites.resume(old), false);
  now = old.until;
  assert.ok(prepare("VIDEO").every(ok => !ok));
  assert.ok(prepare("SOCIAL").every(Boolean));
  assert.equal(ledger.remote("list", "VIDEO", "Frame", () => assert.fail()), false);
  ledger.limit("VIDEO",now + 20_000);
  assert.equal(ledger.sites.resume(old), false);
  const next = ledger.sites.hold("VIDEO")!;
  now = next.until;
  assert.equal(ledger.sites.resume({ ...next }), false);
  assert.ok(ledger.sites.resume(next));
  assert.equal(ledger.sites.resume(next), false);
  assert.ok(prepare("VIDEO").every(Boolean));
  assert.equal(ledger.report().used.remote, 1);
  assert.equal(ledger.purposes.checks.remaining(), 12);
  ledger.limit("VIDEO");
  const last = ledger.sites.hold("VIDEO")!;
  ledger.sites.stop();
  now = last.until;
  assert.equal(ledger.sites.resume(last), false);
  assert.ok(prepare("VIDEO").every(ok => !ok));
});
