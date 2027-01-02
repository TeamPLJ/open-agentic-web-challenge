import assert from "node:assert/strict";
import { test } from "node:test";
import { approveDraft } from "../approval/approve-draft.ts";
import { purposeUsage } from "../executor/purpose-usage.ts";
import { issueGrant } from "../grants/issue-grant.ts";
import { reportFlow } from "./report-flow.ts";
import { resetOnAbort } from "./reset-signal.ts";
import type { ReportBody } from "./send-write.ts";

function draft(postId = "51", requestId = "QV1", reason = "NCII") {
  const controller = new AbortController();
  const grantRecord = issueGrant({ caseId: "C6", sites: ["VIDEO"], grant: "G1", purposes: ["REPORT"],
    account: "U1", session: "S1", consents: { report: true } });
  const binding = { reason, caseId: "C6", site: "VIDEO", account: "U1", origin: "video.example", session: "S1",
    grant: "G1", purpose: "REPORT", action: "report", target: `VIDEO/${postId}`, version: 1, answerVersion: 1 };
  const body = { postId, formId: "Y1", category: reason, requestId };
  const approval = approveDraft({ binding, body, grantRecord, postVersion: 1, approved: true,
    active: true, restored: false, sent: false });
  assert.ok("once" in approval && !("kind" in approval.body));
  const original = { approval: { once: true, binding: approval.binding, body: approval.body },
    grantRecord, signal: controller.signal, expiresAt: Date.now() + 120_000 };
  return { original, controller, read: () => original };
}

function setup(remaining = 3, restored = false) {
  const reset = new AbortController();
  const usage = purposeUsage(restored, () => true, 1);
  const options = { usage, remaining, resetSignal: () => resetOnAbort(reset.signal), availableMs: () => 30_000 };
  const flow = reportFlow(options);
  const stages = () => usage.report().entries.map(e => e.stage);
  function unsent() {
    assert.equal(flow.remaining(), remaining);
    assert.deepEqual(flow.attempts(), []);
    assert.ok(!stages().includes("submission"));
  }
  return { flow, reset, usage, options, stages, unsent };
}

const receipt = (requestId: string) => ({ site: "VIDEO", requestId, receiptId: "RV1", code: "PENDING", revision: 1 });
const accepted = async () => async (body: ReportBody) => receipt(body.requestId);
const never = () => new Promise<never>(() => {});
const stopped = { state: "STOP", attempted: false, calls: 0 };

test("51 approved twice concurrently and 52 held: one session, approval, debit, attempt and send", async () => {
  const { flow, stages } = setup();
  const { read, original } = draft();
  const seen: ReportBody[] = [];
  let atSend: ReturnType<typeof flow.attempts> = [];
  let balance = -1;
  const open = async () => (body: ReportBody) => {
    balance = flow.remaining();
    atSend = flow.attempts();
    seen.push({ ...body });
    body.postId = "52";
    return Promise.resolve(receipt("QV1"));
  };
  const [first, second, held] = await Promise.all([
    flow.submit(read, open), flow.submit(read, open), flow.submit(() => undefined, open),
  ]);
  assert.equal(first.state, "SENT");
  assert.deepEqual(second, stopped);
  assert.deepEqual(held, stopped);
  assert.deepEqual(seen, [{ postId: "51", formId: "Y1", category: "NCII", requestId: "QV1" }]);
  assert.equal(balance, 2);
  assert.deepEqual(atSend, [{ attempt: { caseId: "C6", site: "VIDEO", account: "U1", purpose: "REPORT",
    target: "VIDEO/51", requestId: "QV1" }, body: original.approval.body }]);
  assert.deepEqual(flow.attempts(), [{ ...atSend[0], result: first }]);
  assert.deepEqual(await flow.submit(draft().read, open), stopped);
  assert.deepEqual(await flow.submit(draft("52", "QV1").read, open), stopped);
  assert.deepEqual(await flow.submit(draft("51", "QV2").read, open), stopped);
  assert.deepEqual(stages(), ["session", "submission"]);
  assert.equal(flow.remaining(), 2);
});

test("a changed answer, login, grant, post, approved body, expiry or draft lifetime stops before reservation", async () => {
  const changes: Array<(v: ReturnType<typeof draft>["original"]) => void> = [
    v => v.approval.binding.answerVersion++,
    v => { v.approval.binding.account = v.grantRecord.account = "U2"; },
    v => { v.approval.binding.session = v.grantRecord.session = "S2"; },
    v => { v.grantRecord.active = false; },
    v => { v.grantRecord.purposes.push("PUBLIC"); },
    v => { v.approval.binding.version++; },
    v => { v.approval.body.requestId = "QV2"; },
    v => { v.expiresAt++; },
    v => { v.signal = new AbortController().signal; },
    v => { v.approval.once = false; },
  ];
  for (const change of changes) {
    const { flow, stages, unsent } = setup();
    const { read, original } = draft();
    let calls = 0;
    const pending = flow.submit(read, async () => async () => ++calls);
    change(original);
    assert.deepEqual(await pending, stopped);
    assert.equal(calls, 0);
    assert.deepEqual(stages(), ["session"]);
    unsent();
  }
});

test("unreadable book, exhausted time and a change at the final reservation leave all three values intact", async () => {
  for (const failure of ["read", "budget", "changed", "reset"]) {
    const { flow, reset, options, usage, unsent } = setup();
    const { original } = draft();
    const wrap = usage.writeReserve;
    usage.writeReserve = (action, reserve) => wrap(action, request => {
      if (failure === "budget") options.availableMs = () => 0;
      if (failure === "changed") original.approval.binding.answerVersion++;
      if (failure === "reset") reset.abort();
      return reserve(request);
    });
    const result = await flow.submit(() => {
      if (failure === "read") throw new Error("closed");
      return original;
    }, accepted);
    assert.deepEqual(result, stopped);
    unsent();
  }
});

test("missing consent, restored tab, exhausted quota and pre-click RESET never open a window", async () => {
  for (const reason of ["consent", "restored", "quota", "reset", "expired", "time", "collision"]) {
    const { flow, reset, stages, options } = setup(reason === "quota" ? 0 : 1, reason === "restored");
    const { original, read } = draft();
    if (reason === "consent") original.grantRecord.purposes = ["PUBLIC"];
    if (reason === "reset") reset.abort();
    if (reason === "expired") original.expiresAt = Date.now();
    if (reason === "time") options.availableMs = () => 0;
    if (reason === "collision") original.grantRecord.requestIds.push("QV1");
    let opens = 0;
    assert.deepEqual(await flow.submit(read, async () => { opens++; return undefined; }), stopped);
    assert.equal(opens, 0);
    assert.deepEqual(stages(), []);
  }
});

test("blocked window, connection failure and failed reservation preserve the approval and balance", async () => {
  for (const failure of ["blocked", "throw", "rejected", "reserve"]) {
    const { flow, usage, stages, unsent } = setup(1);
    const { read } = draft();
    const reserve = usage.writeReserve;
    if (failure === "reserve") usage.writeReserve = () => () => null;
    let sends = 0;
    const result = await flow.submit(read, () => {
      if (failure === "throw") throw new Error();
      if (failure === "rejected") return Promise.reject(new Error());
      return Promise.resolve(failure === "blocked" ? undefined : async () => ++sends);
    });
    assert.deepEqual(result, stopped);
    assert.equal(sends, 0);
    unsent();
    usage.writeReserve = reserve;
    assert.equal((await flow.submit(read, accepted)).state, "SENT");
    assert.deepEqual(stages(), ["session", "session", "submission"]);
  }
});

test("the click pins RESET before reading; RESET and withdrawal cancel a stalled window", async () => {
  for (const cause of ["reset", "withdraw"]) {
    const { flow, reset, options, unsent } = setup();
    const { read, controller } = draft();
    let transport: AbortSignal | undefined;
    const pending = flow.submit(() => {
      options.resetSignal = () => resetOnAbort(new AbortController().signal);
      return read();
    }, signal => { transport = signal; return never(); });
    (cause === "reset" ? reset : controller).abort();
    assert.deepEqual(await pending, stopped);
    assert.equal(transport?.aborted, true);
    unsent();
  }
});

test("RESET or withdrawal after send cancels the transport and preserves the unresolved original", async () => {
  for (const cause of ["reset", "withdraw"]) {
    const { flow, reset, stages } = setup();
    const { read, controller } = draft();
    let transport: AbortSignal | undefined;
    const result = await flow.submit(read, async signal => () => {
      transport = signal;
      (cause === "reset" ? reset : controller).abort();
      return never();
    });
    assert.ok(result.state === "UNRESOLVED");
    assert.equal(transport?.aborted, true);
    assert.equal(result.attempt.requestId, "QV1");
    assert.deepEqual(flow.attempts()[0].result, result);
    assert.deepEqual(await flow.submit(draft("51", "QV2", "SYNTHETIC").read, accepted), stopped);
    assert.deepEqual(stages(), ["session", "submission"]);
    assert.equal(flow.remaining(), 2);
  }
});

test("a response produced after RESET, even in the same turn, cannot confirm delivery", async () => {
  const { flow, reset } = setup();
  const result = await flow.submit(draft().read, async () => async body => {
    reset.abort();
    return receipt(body.requestId);
  });
  assert.equal(result.state, "UNRESOLVED");
  assert.equal(flow.attempts()[0].result?.state, "UNRESOLVED");
});

test("expiry at 120 seconds stops a stalled open; a click at 90 seconds can still send", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_000 });
  const { flow, options, unsent } = setup();
  options.availableMs = () => 120_000;
  const first = draft();
  const second = draft("52", "QV2");
  t.mock.timers.tick(90_000);
  const pending = flow.submit(first.read, never);
  t.mock.timers.tick(30_000);
  assert.deepEqual(await pending, stopped);
  assert.deepEqual(await flow.submit(second.read, accepted), stopped);
  unsent();
  const third = draft();
  t.mock.timers.tick(90_000);
  assert.equal((await flow.submit(third.read, accepted)).state, "SENT");
});

test("window and send share a deadline; late success cannot replace a timeout", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_000 });
  const { flow, options } = setup();
  options.availableMs = () => 100;
  let resolve!: (value: unknown) => void;
  let signal!: AbortSignal;
  let start!: () => void;
  const started = new Promise<void>(ready => { start = ready; });
  const pending = flow.submit(draft().read, async s => {
    signal = s;
    t.mock.timers.tick(70);
    return () => new Promise(done => { resolve = done; start(); });
  });
  await started;
  t.mock.timers.tick(29);
  assert.equal(signal.aborted, false);
  t.mock.timers.tick(1);
  assert.equal(signal.aborted, true);
  resolve(receipt("QV1"));
  assert.equal((await pending).state, "UNRESOLVED");
  assert.equal(flow.attempts()[0].result?.state, "UNRESOLVED");
  assert.equal(flow.remaining(), 2);
});

test("synchronous throw, rejected promise and wrong number leave only a private unresolved copy", async () => {
  for (const send of [() => { throw new Error(); }, () => Promise.reject(new Error()), async () => receipt("QV2")]) {
    const { flow } = setup();
    const result = await flow.submit(draft().read, async () => send);
    assert.ok(result.state === "UNRESOLVED");
    const expected = structuredClone(flow.attempts());
    const view = flow.attempts();
    result.attempt.requestId = "wrong";
    view[0].body.postId = "52";
    view[0].attempt.target = "VIDEO/52";
    view[0].result!.requestId = "wrong";
    view.length = 0;
    assert.deepEqual(flow.attempts(), expected);
    assert.equal(expected[0].attempt.requestId, "QV1");
    assert.equal(flow.remaining(), 2);
  }
});

test("observers see the debit after the call starts and the R10 result when it settles", async () => {
  const { options } = setup(2);
  const events: string[] = [];
  const flow = reportFlow({ ...options, changed() {
    events.push(`${flow.remaining()} ${flow.attempts()[0].result?.state ?? "sending"}`);
    throw new Error("render unavailable");
  } });
  const result = await flow.submit(draft().read, async () => () => {
    events.push("send");
    throw new Error("channel closed");
  });
  assert.equal(result.state, "UNRESOLVED");
  assert.deepEqual(events, ["send", "1 sending", "1 UNRESOLVED"]);
  assert.deepEqual(flow.attempts()[0].result, result);
});

test("a rejected number remains used; the same number for another account is independent", async () => {
  const { flow } = setup(2);
  const rejection = await flow.submit(draft().read, async () => async () => ({ code: "INVALID", stored: 0 }));
  assert.ok(rejection.state === "SENT" && "state" in rejection.outcome && rejection.outcome.state === "REJECTED");
  assert.deepEqual(await flow.submit(draft("52", "QV1").read, accepted), stopped);
  const other = draft();
  other.original.approval.binding.account = other.original.grantRecord.account = "U2";
  assert.equal((await flow.submit(other.read, accepted)).state, "SENT");
  assert.deepEqual(flow.attempts().map(({ attempt }) => attempt.account), ["U1", "U2"]);
});

test("different posts racing for the last unit cannot overdraw, and two units permit both", async () => {
  for (const units of [1, 2]) {
    const { flow, stages } = setup(units);
    const sent: string[] = [];
    const open = async () => async (body: ReportBody) => {
      sent.push(body.postId);
      return { code: "INVALID", stored: 0 };
    };
    const results = await Promise.all([flow.submit(draft().read, open), flow.submit(draft("52", "QV2").read, open)]);
    assert.deepEqual(sent, ["51", "52"].slice(0, units));
    assert.equal(results.filter(r => r.state === "SENT" && "state" in r.outcome &&
      r.outcome.state === "REJECTED").length, units);
    assert.equal(stages().filter(stage => stage === "submission").length, units);
    assert.equal(flow.attempts().length, units);
    assert.equal(flow.remaining(), 0);
  }
});

test("only confirmed non-receipt releases this exact unresolved attempt for a newly approved number", async () => {
  const { flow } = setup();
  await flow.submit(draft().read, async () => async () => undefined);
  const [{ attempt }] = flow.attempts();
  const proof = { site: "VIDEO", requestId: "QV1", revision: 0, code: "REJECTED", rejectCode: "NOT_ACCEPTED_FINAL" } as const;
  for (const wrong of [{ account: "U2" }, { caseId: "other" }, { site: "SOCIAL" }])
    flow.release({ ...attempt, ...wrong }, proof);
  flow.release(attempt, { ...proof, rejectCode: "NOT_FOUND" });
  assert.equal(flow.occupied(attempt.target), true);
  assert.deepEqual(await flow.submit(draft("51", "QV2").read, accepted), stopped);
  flow.release(attempt, proof);
  assert.equal(flow.occupied(attempt.target), false);
  assert.deepEqual(await flow.submit(draft().read, accepted), stopped);
  assert.equal((await flow.submit(draft("51", "QV2").read, accepted)).state, "SENT");
  assert.equal(flow.attempts().length, 2);
});

test("the thirteenth report needs an explicit extension, never a replay of an old approval", async () => {
  const { flow, usage } = setup(12);
  for (let n = 1; n <= 12; n++) {
    assert.equal(flow.allowance.extension(), undefined);
    assert.equal((await flow.submit(draft(String(n), "QV" + n).read, accepted)).state, "SENT");
  }
  const last = draft("13", "QV13");
  assert.deepEqual(await flow.submit(last.read, accepted), stopped);
  const offer = flow.allowance.extension()!;
  assert.equal(offer.amount, 12);
  assert.ok(offer.approve());
  assert.equal(offer.approve(), false);
  assert.equal(flow.attempts().length, 12);
  assert.deepEqual(await flow.submit(draft("1", "QV1").read, accepted), stopped);
  assert.equal((await flow.submit(last.read, accepted)).state, "SENT");
  assert.equal(flow.remaining(), 11);
  assert.equal(usage.checks.remaining(), 1);
  assert.equal(usage.report().entries.filter(row => row.stage === "submission").length, 13);
});

test("an explicit zero-write refusal can reopen review without releasing the old number", async () => {
  for (const code of ["INVALID","NOT_FOUND","CONFLICT","IN_PROGRESS"] as const) {
    const {flow}=setup();
    await flow.submit(draft().read, async()=>async()=>({code,stored:0}));
    const [{attempt}]=flow.attempts();
    const status={site:"VIDEO",requestId:"QV1",revision:0,code:"REJECTED",rejectCode:code} as const;
    assert.equal(flow.occupied(attempt.target),true);
    assert.equal(flow.canRelease({...attempt,target:"VIDEO/52"},status),false);
    assert.equal(flow.canRelease(attempt,{...status,rejectCode:"NOT_ACCEPTED_FINAL"}),false);
    assert.equal(flow.canRelease(attempt,{...status,receiptId:"RV1"}),false);
    const fresh=code==="INVALID" || code==="NOT_FOUND";
    assert.equal(flow.canRelease(attempt,status),fresh);
    assert.deepEqual(await flow.submit(draft("51","QV2").read,accepted),stopped);
    flow.release(attempt,status);
    assert.equal(flow.occupied(attempt.target),!fresh);
    assert.equal(flow.attempts().length,1);
    assert.deepEqual(await flow.submit(draft().read,accepted),stopped);
    if (fresh) assert.equal((await flow.submit(draft("51","QV2").read,accepted)).state,"SENT");
  }
});
