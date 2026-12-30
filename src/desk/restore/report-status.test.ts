import assert from "node:assert/strict";
import { test } from "node:test";
import { purposeUsage } from "../executor/purpose-usage.ts";
import { reportReply, type Delivery } from "../card/report-delivery.ts";
import { reportStatus } from "./report-status.ts";

type Options = Parameters<typeof reportStatus>[0];
const pair = { site: "VIDEO" as const, requestId: "QV1" };
const original = { ...pair, caseId: "C6", session: "S1", account: "U1", space: 1 };
const pending = { ...pair, receiptId: "RV1", revision: 1, code: "PENDING" };
const resolved = { ...pending, revision: 4, code: "RESOLVED" };
const need = { ...pending, revision: 2, code: "NEED_INFO", service: "VIDEO", postId: "51", missing: ["timeRange"] };
const absent = { code: "NOT_FOUND" };
const failed = { code: "LOOKUP_FAILED" };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { resolve, promise };
}

function card() {
  let current: Delivery | undefined;
  const body = { requestId: pair.requestId, postId: "51", category: "NCII", formId: "Y1" };
  return {
    accept(reply: unknown) {
      const next = reportReply(pair, current, reply, body);
      if (!next) return false;
      current = next;
      return true;
    },
    entry: () => current?.entry,
  };
}

function fixture(replies: unknown[], changes: Partial<Options> = {}) {
  const owner = { ...original };
  const usage = changes.usage ?? purposeUsage(!!changes.restored, () => true, changes.restored ? 0 : 8);
  const sent: string[] = [];
  const accepted: unknown[] = [];
  const options: Options = {
    usage, restored: false, current: () => owner, history: "UNKNOWN",
    open: async () => async id => {
      sent.push(id);
      return replies.shift();
    },
    accept: reply => { accepted.push(reply); return true; },
    ...changes,
  };
  return { ...reportStatus(options), usage, sent, accepted, owner };
}

test("enable reads immediately, then at most twice, 15s from each real send", async t => {
  let now = 20_000;
  t.mock.method(Date, "now", () => now);
  const f = fixture([pending, pending, pending]);
  assert.equal(await f.check("auto"), false);
  assert.equal(await f.check("enable"), true);
  assert.equal(f.view().nextAt, 35_000);
  assert.equal(f.view().remaining, 2);
  const expires = f.view().expires;
  now = 21_000;
  assert.equal(await f.check("auto"), false);
  assert.equal(await f.check("enable"), false);
  now = 37_000;
  assert.equal(await f.check("auto"), true);
  assert.equal(f.view().nextAt, 52_000);
  assert.equal(f.view().expires, expires);
  now = 52_000;
  assert.equal(await f.check("auto"), true);
  assert.equal(f.view().autoCheck, false);
  now = 67_000;
  assert.equal(await f.check("auto"), false);
  assert.deepEqual(f.sent, ["QV1", "QV1", "QV1"]);
  assert.equal(f.usage.report().statusReads, 5);
  assert.deepEqual(f.usage.report().entries.map(e => e.stage), ["session", "status", "session", "status", "session", "status"]);
  assert.equal(new Set(f.usage.statusState("VIDEO", "QV1").spent).size, 3);
});

test("expiry, a changed live session, or a different tab cannot carry automatic consent", async t => {
  let now = 1_000;
  t.mock.method(Date, "now", () => now);
  for (const key of ["expires", "account", "session", "site", "caseId", "requestId", "space"]) {
    const f = fixture([pending]);
    assert.ok(await f.check("enable"));
    now = key === "expires" ? f.view().expires! : f.view().nextAt!;
    if (key !== "expires") Object.assign(f.owner, { [key]: key === "space" ? 2 : key === "site" ? "SOCIAL" : "other" });
    assert.equal(await f.check("auto"), false, key);
    Object.assign(f.owner, original);
    assert.equal(await f.check("auto"), false);
    assert.equal(f.view().autoCheck, false);
    assert.equal(f.sent.length, 1);
    assert.equal(await fixture([], { history: "PENDING" }).check("auto"), false);
  }
});

test("the clock is checked after opening, without spending on an expired or unverified window", async t => {
  let now = 0;
  t.mock.method(Date, "now", () => now);
  const f = fixture([], { open: async () => {
    now = f.view().expires!;
    return async () => pending;
  } });
  assert.equal(await f.check("enable"), false);
  assert.equal(f.usage.report().statusReads, 8);
  assert.equal(f.view().autoCheck, false);
  for (const open of [async () => undefined, async () => { throw new Error("detached"); }]) {
    const denied = fixture([], { open });
    assert.equal(await denied.check("manual"), false);
    assert.equal(denied.usage.report().statusReads, 8);
  }
});

test("a second click during open is ignored and a changed original before dispatch costs zero", async () => {
  const gate = deferred<(id: string) => Promise<unknown>>();
  const f = fixture([], { open: () => gate.promise });
  const first = f.check("manual");
  assert.equal(f.view().busy, true);
  assert.equal(await f.check("manual"), false);
  f.owner.space++;
  gate.resolve(async () => pending);
  assert.equal(await first, false);
  assert.equal(f.usage.report().statusReads, 8);
  assert.equal(f.view().busy, false);
});

test("two distinct numbers race on the same tab with one STATUS read left", async () => {
  const usage = purposeUsage(false, () => true, 1);
  const a = fixture([pending], { usage });
  const b = fixture([{ ...pending, requestId: "QV2" }], { usage });
  b.owner.requestId = "QV2";
  const results = await Promise.all([a.check("manual"), b.check("enable")]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(a.sent.length + b.sent.length, 1);
  assert.equal(usage.report().statusReads, 0);
  assert.equal(usage.report().entries.filter(e => e.stage === "status").length, 1);
  assert.equal(b.view().autoCheck, false);
});

test("an automatic session is capped by the shared status allowance at approval", async t => {
  let now = 20_000;
  t.mock.method(Date, "now", () => now);
  const f = fixture([pending, pending], { usage: purposeUsage(false, () => true, 2) });
  assert.ok(await f.check("enable"));
  assert.equal(f.view().remaining, 1);
  now += 15_000;
  assert.ok(await f.check("auto"));
  assert.equal(f.view().autoCheck, false);
  now += 15_000;
  assert.equal(await f.check("auto"), false);
  assert.deepEqual(f.sent, ["QV1", "QV1"]);
  assert.equal(f.usage.report().statusReads, 0);
});

test("stop frees a hung port, keeps the debit and prevents a late result from changing a newer generation", async () => {
  const started = deferred<AbortSignal>();
  const gate = deferred<unknown>();
  let calls = 0;
  const f = fixture([], { open: async signal => async () => {
    if (calls++) return resolved;
    started.resolve(signal);
    return gate.promise;
  } });
  const first = f.check("enable");
  const signal = await started.promise;
  f.stop();
  assert.equal(signal.aborted, true);
  assert.equal(f.view().busy, false);
  assert.equal(await first, false);
  assert.equal(await f.check("auto"), false);
  assert.ok(await f.check("manual"));
  gate.resolve(need);
  await gate.promise;
  assert.equal(f.view().history, "RESOLVED");
  assert.deepEqual(f.accepted, [resolved]);
  assert.equal(f.usage.report().statusReads, 6);
  assert.equal(await f.check("manual"), false);
});

test("a stale login or a rejected D13 result cannot release a hold or continue automatically", async () => {
  const f = fixture([], { open: async () => async () => { f.owner.session = "S2"; return resolved; } });
  assert.equal(await f.check("enable"), false);
  assert.deepEqual(f.accepted, []);
  const rejected = fixture([resolved], { accept: () => false });
  assert.equal(await rejected.check("enable"), false);
  for (const run of [f, rejected]) {
    assert.equal(run.view().history, "UNKNOWN");
    assert.equal(run.view().holdSubmit, true);
    assert.equal(run.view().autoCheck, false);
    assert.equal(run.usage.report().statusReads, 7);
  }
});

test("no answer, mismatched replies and non-report codes never reach D13", async () => {
  for (const reply of [undefined, { ...pending, requestId: "other" }, { ...pending, site: "SOCIAL" },
    { ...resolved, registration: "X", enabled: true }, { ...absent, site: "VIDEO" }, { ...pending, revision: 0 },
    { ...pair, code: "AWAITING_CLOSE" }, { ...pending, code: "NOT_ACCEPTED_FINAL" }, { ...failed, receiptId: "X" }]) {
    const f = fixture([reply]);
    assert.equal(await f.check("enable"), false);
    assert.equal(f.view().history, "UNKNOWN");
    assert.equal(f.view().busy, false);
    assert.equal(f.view().autoCheck, false);
    assert.deepEqual(f.accepted, []);
    assert.equal(f.usage.report().statusReads, 7);
  }
});

test("a new grant cannot buy a second LOOKUP_FAILED retry on this tab", async t => {
  let now = 0;
  t.mock.method(Date, "now", () => now);
  const f = fixture([failed, failed]);
  assert.ok(await f.check("enable"));
  now = 15_000;
  assert.ok(await f.check("auto"));
  assert.ok(f.view().directCheck);
  assert.equal(f.view().autoCheck, false);
  now = 30_000;
  assert.equal(await f.check("auto"), false);
  assert.equal(await f.check("manual"), false);
  assert.equal(f.sent.length, 2);
  const sameTab = fixture([], { history: "LOOKUP_FAILED", usage: f.usage });
  assert.equal(await sameTab.check("manual"), false);
  assert.equal(f.usage.statusState("VIDEO", "QV1").retries, 1);
});

test("NOT_FOUND stops automatic reads and grants one explicit recheck on actual dispatch", async () => {
  const f = fixture([absent, absent]);
  assert.ok(await f.check("enable"));
  assert.equal(f.view().autoCheck, false);
  assert.equal(await f.check("enable"), false);
  const denied = fixture([], { history: "NOT_FOUND", usage: f.usage, open: async () => undefined });
  assert.equal(await denied.check("manual"), false);
  assert.ok(await f.check("manual"));
  assert.equal(f.view().history, "NOT_FOUND");
  assert.equal(f.view().directCheck, true);
  assert.equal(f.view().holdSubmit, true);
  assert.equal(await f.check("manual"), false);
  assert.equal(f.sent.length, 2);
  assert.equal(f.usage.statusState("VIDEO", "QV1").retries, 0);
});

test("restore starts and finishes with zero credit, reading only the manually chosen report", async () => {
  const f = fixture([pending], { restored: true });
  assert.equal(f.usage.report().statusReads, 0);
  assert.equal(await f.check("enable"), false);
  assert.equal(await f.check("auto"), false);
  assert.ok(await f.check("manual"));
  assert.equal(f.view().history, "PENDING");
  assert.equal(f.view().autoCheck, false);
  assert.deepEqual(f.sent, ["QV1"]);
  assert.equal(f.usage.report().statusReads, 0);
  assert.ok(f.usage.report().entries.every(e => e.purpose === "STATUS"));
  assert.equal(f.usage.statusState("VIDEO", "QV1").spent.length, 1);
  const wrongTab = fixture([], { usage: f.usage });
  assert.equal(await wrongTab.check("manual"), false);
});

test("R11 report followup with D13 goes NEED_INFO 2 → PENDING 3 → RESOLVED 4 by new manual consents only", async () => {
  const { accept, entry } = card();
  const f = fixture([need, { ...pending, revision: 3 }, resolved, need], { accept });
  assert.ok(await f.check("enable"));
  assert.equal(f.view().history, "NEED_INFO");
  assert.equal(f.view().autoCheck, false);
  assert.equal(await f.check("enable"), false);
  assert.equal(await f.check("auto"), false);
  assert.ok(await f.check("manual"));
  assert.equal(f.view().history, "PENDING");
  assert.equal(await f.check("auto"), false);
  assert.ok(await f.check("manual"));
  assert.equal(f.view().history, "RESOLVED");
  assert.equal(f.view().holdSubmit, false);
  assert.equal(await f.check("manual"), false);
  assert.equal(f.sent.length, 3);
  assert.deepEqual(entry(), resolved);
});

test("R11 report delivery without a receipt stops at AWAITING_CLOSE and requires a fresh manual decision", async () => {
  const { accept, entry } = card();
  const f = fixture([{ ...pair, code: "AWAITING_CLOSE", expiresAt: 120_000 }, { ...pair, code: "RECEIVING" },
    { ...pair, code: "NOT_ACCEPTED_FINAL" }], { accept });
  assert.ok(await f.check("enable"));
  assert.equal(f.view().history, "AWAITING_CLOSE");
  assert.equal(f.view().autoCheck, false);
  assert.equal(await f.check("enable"), false);
  assert.ok(await f.check("manual"));
  assert.equal(f.view().history, "RECEIVING");
  assert.ok(await f.check("manual"));
  assert.equal(f.view().history, "NOT_ACCEPTED_FINAL");
  assert.equal(entry()?.rejectCode, "NOT_ACCEPTED_FINAL");
  assert.equal(f.view().holdSubmit, false);
  assert.equal(await f.check("manual"), false);
  assert.equal(f.usage.statusState("VIDEO", "QV1").rechecked, false);
});

test("a recheck stays with the original account and number; a new session needs fresh consent", async () => {
  const f = fixture([absent, pending]);
  assert.ok(await f.check("manual"));
  f.owner.account = "U2";
  assert.equal(await f.check("manual"), false);
  Object.assign(f.owner, original, { requestId: "QV2" });
  assert.equal(await f.check("manual"), false);
  Object.assign(f.owner, original, { session: "S2" });
  assert.ok(await f.check("manual"));
  assert.equal(f.view().history, "PENDING");
  assert.equal(f.view().autoCheck, false);
  assert.deepEqual(f.sent, ["QV1", "QV1"]);
});

test("lost manual recheck and cancelled retry never refund the extra read", async () => {
  const lost = fixture([], { history: "NOT_FOUND", open: async () => () => { throw new Error("lost"); } });
  assert.equal(await lost.check("manual"), false);
  assert.ok(lost.view().directCheck);
  assert.equal(await lost.check("manual"), false);
  assert.equal(lost.usage.report().statusReads, 7);
  const started = deferred<void>();
  const cancelled = fixture([], { history: "LOOKUP_FAILED", open: async () => async () => {
    started.resolve();
    return new Promise(() => {});
  } });
  const reading = cancelled.check("manual");
  await started.promise;
  cancelled.stop();
  assert.equal(await reading, false);
  assert.ok(cancelled.view().directCheck);
  assert.equal(await cancelled.check("manual"), false);
  assert.equal(cancelled.usage.statusState("VIDEO", "QV1").retries, 1);
});

test("D13 rejects another receipt or a lower revision without releasing the hold or restarting auto-checks", async () => {
  const { accept, entry } = card();
  const latest = { ...pending, revision: 3 };
  const f = fixture([latest, { ...resolved, receiptId: "R2" }, pending], { accept });
  assert.ok(await f.check("manual"));
  assert.equal(await f.check("enable"), false);
  assert.equal(await f.check("manual"), false);
  assert.equal(f.view().autoCheck, false);
  assert.ok(f.view().holdSubmit);
  assert.deepEqual(entry(), latest);
  assert.equal(f.usage.report().statusReads, 5);
});

test("restoration cannot reuse the same grant or leave a credit after a lost response", async t => {
  t.mock.method(crypto, "randomUUID", () => "G1");
  const f = fixture([undefined, pending], { restored: true });
  assert.equal(await f.check("manual"), false);
  assert.equal(f.usage.report().statusReads, 0);
  assert.equal(await f.check("manual"), false);
  assert.deepEqual(f.sent, ["QV1"]);
  assert.equal(f.usage.report().statusReads, 0);
  assert.deepEqual(f.usage.statusState("VIDEO", "QV1").spent, ["G1"]);
});

test("reopening a file in this tab cannot reset NOT_FOUND or LOOKUP_FAILED limits", async () => {
  for (const result of [absent, failed]) {
    const usage = purposeUsage(true, () => true, 0);
    for (let i = 0; i < 3; i++) {
      const row = fixture([result], { restored: true, usage });
      assert.equal(row.view().directCheck, i === 2);
      assert.equal(await row.check("manual"), i < 2);
      assert.equal(row.sent.length, i < 2 ? 1 : 0);
    }
  }
});

test("reference reads exclude restore, timers, reserved report numbers and report histories before opening", async () => {
  const reference = "PROTECT";
  for (const changes of [
    { restored: true }, { current: () => ({ ...original, requestId: "RQ_123" }) },
    { reference: "HASH" as const }, // VIDEO
    ...(["PENDING", "NEED_INFO", "RECEIVING", "AWAITING_CLOSE"] as const).map(history => ({ history })),
  ]) {
    const f = fixture([], { reference, ...changes });
    assert.equal(await f.check("manual"), false);
    assert.deepEqual(f.usage.report().entries, []);
  }
  const f = fixture([], { reference });
  for (const mode of ["enable", "auto"] as const) assert.equal(await f.check(mode), false);
  assert.deepEqual(f.usage.report().entries, []);
});

test("only the original site's revision-one P15 shape for this purpose can settle a reference", async () => {
  const current = () => ({ ...original, site: "SOCIAL" as const });
  const hash = { ...resolved, site: "SOCIAL", revision: 1 };
  const protect = { ...hash, registration: "Z9", enabled: false };
  for (const reference of ["HASH", "PROTECT"] as const) {
    const reply = reference === "HASH" ? hash : protect;
    for (const invalid of [
      reference === "HASH" ? protect : hash, { ...reply, site: "VIDEO" }, { ...reply, requestId: "other" },
      { ...reply, owner: "U2" }, { ...reply, receiptId: "bad id" }, { ...reply, revision: 2 },
      { ...reply, code: "PENDING" }, { ...reply, code: "DECLINED" }, { ...reply, code: "NO_ACTION" },
      { ...need, site: "SOCIAL" }, { ...hash, registration: "Z1" }, { ...protect, enabled: 1 },
      { ...protect, registration: "R1" }, { ...protect, generation: 1 }, { ...absent, stored: 0 },
      { code: "INVALID", stored: 0 }, { ...failed, requestId: reply.requestId }, null,
      ...["RECEIVING", "AWAITING_CLOSE", "NOT_ACCEPTED_FINAL"].map(code =>
        ({ site: "SOCIAL", requestId: pair.requestId, code, ...(code === "AWAITING_CLOSE" && { expiresAt: 10 }) })),
    ]) {
      const f = fixture([invalid, reply], { reference, current });
      assert.equal(await f.check("manual"), false, JSON.stringify(invalid));
      assert.deepEqual(f.accepted, []);
      assert.equal(f.view().history, "UNKNOWN");
      assert.ok(f.view().holdSubmit);
      assert.ok(await f.check("manual"));
      assert.deepEqual(f.accepted, [reply]);
      assert.equal(f.view().history, "RESOLVED");
      assert.equal(f.view().holdSubmit, false);
      assert.equal(await f.check("manual"), false);
      assert.deepEqual(f.sent, [pair.requestId, pair.requestId]);
    }
  }
});

test("reference lookup failures keep R11 manual limits and never create an automatic window", async () => {
  for (const failure of [failed, absent]) {
    const f = fixture([failure, failure], { reference: "PROTECT" });
    assert.ok(await f.check("manual"));
    assert.equal(f.view().history, failure.code);
    assert.equal(f.view().autoCheck, false);
    assert.equal(await f.check("enable"), false);
    assert.ok(await f.check("manual"));
    assert.ok(f.view().directCheck);
    assert.ok(f.view().holdSubmit);
    assert.equal(await f.check("manual"), false);
    assert.deepEqual(f.sent, [pair.requestId, pair.requestId]);
  }
});

test("a late status reply or clock reversal spends one read but never confirms delivery", async t => {
  let now = 200_000;
  t.mock.method(Date, "now", () => now);
  for (const shift of [-180_000, 60_000, 180_000]) {
    now = 200_000;
    const f = fixture([], { open: async () => async () => {
      now += shift;
      return pending;
    } });
    assert.equal(await f.check("enable"), false);
    assert.equal(f.usage.report().statusReads, 7);
    assert.equal(f.view().history, "UNKNOWN");
    assert.equal(f.view().autoCheck, false);
    assert.deepEqual(f.accepted, []);
  }
});

test("a manual balance extension cannot revive another number's old automatic permission", async t => {
  let now = 20_000;
  t.mock.method(Date, "now", () => now);
  const usage = purposeUsage(false, () => true, 2);
  const a = fixture([pending, pending], { usage });
  const b = fixture([{ ...pending, requestId: "QV2" }], { usage });
  b.owner.requestId = "QV2";
  assert.ok(await a.check("enable"));
  assert.ok(await b.check("manual"));
  assert.ok(usage.checks.extension()?.approve());
  now += 15_000;
  assert.equal(await a.check("auto"), false);
  assert.deepEqual(a.sent, ["QV1"]);
  assert.equal(usage.checks.remaining(), 2);
  assert.ok(await a.check("manual"));
  assert.equal(usage.checks.remaining(), 1);
});
