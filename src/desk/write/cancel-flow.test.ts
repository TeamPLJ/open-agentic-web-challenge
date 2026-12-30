import assert from "node:assert/strict";
import { test } from "node:test";
import { Registry } from "../../platform/registry/store.ts";
import { purposeUsage } from "../executor/purpose-usage.ts";
import { cancelFlow, type Draft } from "./cancel-flow.ts";
import { resetOnAbort } from "./reset-signal.ts";
import type { CancelBody } from "./send-write.ts";

const stopped = { state: "STOP", attempted: false, calls: 0 };
const closed = (body: CancelBody) => ({ site: "VIDEO", requestId: body.requestId, registration: body.ref,
  code: "RESOLVED", enabled: false, revision: 1, receiptId: "RP1" });
function gate() {
  let resume!: () => void;
  const wait = new Promise<void>(resolve => { resume = resolve; });
  return { wait, resume };
}

function setup(remaining = 1, restored = false) {
  let reset = new AbortController();
  /** A RESET as the app sees it: the connection in use ends and the next one has its own signal (#111). */
  function reconnect() {
    reset.abort();
    reset = new AbortController();
  }
  const usage = purposeUsage(false, () => true, 1);
  const scope = { caseId: "C1", account: "U1", site: "VIDEO" as const, session: "S1",
    registration: "Z1", requestId: "QP1", receiptId: "RP1" };
  const receipt = { site: scope.site, registration: "Z1", requestId: "QP1", receiptId: "RP1",
    code: "RESOLVED" as const, enabled: true, revision: 1 };
  const input = { scope, reason: "SYNTHETIC", tag: '"one"', expiresAt: Date.now() + 60_000,
    valid: () => live.session === "S1", context: { receipt, version: 7, pending: false } };
  const live = {
    session: "S1", expiresAt: Date.now() + 120_000, releases: 0, available: true,
    before: async () => {}, reply: async (body: CancelBody): Promise<unknown> => closed(body),
  };
  const reservations: { body: CancelBody; tag: string; signal: AbortSignal }[] = [];
  const sent: CancelBody[] = [];
  const flow = cancelFlow({
    remaining, restored, resetSignal: () => resetOnAbort(reset.signal), usage,
    async reserve(body, tag, signal) {
      reservations.push({ body: { ...body }, tag, signal });
      body.ref = "Z2";
      await live.before();
      if (!live.available) return;
      return {
        expiresAt: live.expiresAt,
        async release() { live.releases++; },
        async send(args) { sent.push({ ...args }); return live.reply(args); },
      };
    },
  });
  const prepare = () => {
    const draft = flow.prepare(input, true);
    assert.ok(draft);
    return draft;
  };
  const stages = () => usage.report().entries.map(entry => entry.stage);
  const unsent = () => {
    assert.deepEqual(sent, []);
    assert.deepEqual(flow.attempts(), []);
    assert.ok(!stages().includes("submission"));
  };
  return { flow, live, input, reservations, sent, reset, reconnect, prepare, stages, unsent, usage };
}

test("no number without consent, an active exact QP1/RP1, a valid tab and a current selection", () => {
  const { flow, input, reset, stages } = setup();
  assert.equal(flow.prepare(input, false), undefined);
  for (const restored of [true, false]) assert.equal(setup(restored ? 1 : 0, restored).flow.prepare(input, true), undefined);
  for (const patch of [{ tag: "" }, { tag: "*" }, { expiresAt: Date.now() }, { reason: "OTHER" },
    { reason: "IMPERSONATION" }, { valid: () => false },
    { valid: () => { throw Error(); } }]) assert.equal(flow.prepare({ ...input, ...patch }, true), undefined);
  for (const registration of ["REG-A", "Z3f2a-01", "Z", "Z" + "A".repeat(33)]) {
    const scope = { ...input.scope, registration };
    const context = { ...input.context, receipt: { ...input.context.receipt, registration } };
    assert.equal(flow.prepare({ ...input, scope, context }, true), undefined);
  }
  for (const patch of [{ receiptId: "RP2" }, { requestId: "QP2" }, { enabled: false }, { registration: "Z2" },
    { revision: 0 }, { extra: true }]) {
    const context = { ...input.context, receipt: { ...input.context.receipt, ...patch } };
    assert.equal(flow.prepare({ ...input, context }, true), undefined);
  }
  for (const patch of [{ pending: true }, { version: 0 }, { version: 1.1 }])
    assert.equal(flow.prepare({ ...input, context: { ...input.context, ...patch } }, true), undefined);
  reset.abort();
  assert.equal(flow.prepare(input, true), undefined);
  assert.deepEqual(stages(), []);
});

test("D12/R09 spend once, keep both original IDs and accept an equal receipt number for QC1", async () => {
  const { flow, input, live, reservations, sent, prepare, stages } = setup();
  const first = prepare();
  const draft = prepare();
  assert.notEqual(first.binding.grant, draft.binding.grant);
  assert.notEqual(first.body.requestId, draft.body.requestId);
  assert.ok(draft.binding.answerVersion > first.binding.answerVersion);
  assert.deepEqual(draft.binding, { grant: draft.binding.grant, answerVersion: draft.binding.answerVersion,
    caseId: "C1", account: "U1", session: "S1", site: "VIDEO", reason: "SYNTHETIC", purpose: "CANCEL",
    action: "cancel", target: "Z1", version: 7, origin: "video.example" });
  assert.deepEqual(draft.body, { kind: "CANCEL", ref: "Z1", requestId: draft.body.requestId });
  const { requestId } = draft.body;
  assert.ok(!["QP1", "RP1", "Z1", draft.binding.grant].includes(requestId));
  let atSend: ReturnType<typeof flow.attempts> = [];
  live.reply = async body => { atSend = flow.attempts(); return closed(body); };
  const [result, duplicate] = await Promise.all([flow.approve(draft), flow.approve(draft)]);
  assert.deepEqual(duplicate, stopped);
  assert.equal(result.state, "SENT");
  assert.deepEqual(result.outcome, { response: closed(draft.body) });
  assert.equal(result.remaining, 0);
  assert.deepEqual(atSend, [{ attempt: result.attempt, body: draft.body, protectionRequestId: "QP1", protectionReceiptId: "RP1" }]);
  assert.deepEqual(flow.attempts(), [{ ...atSend[0], result }]);
  flow.attempts()[0].body.ref = "Z2";
  assert.deepEqual(flow.attempts()[0].body, draft.body);
  assert.deepEqual(sent, [draft.body]);
  assert.equal(reservations.length, 1);
  assert.deepEqual(reservations[0].body, draft.body);
  assert.equal(reservations[0].tag, input.tag);
  assert.equal(live.releases, 0);
  assert.deepEqual(await flow.approve(draft), stopped);
  assert.equal(flow.prepare(input, true), undefined);
  assert.deepEqual(stages(), ["number", "number", "reservation", "submission"]);
});

test("withdrawal, RESET, superseded approval and altered display cannot reserve or reuse approval", async () => {
  const edits: Array<(draft: Draft) => void> = [
    d => d.binding.answerVersion++, d => d.binding.version++, d => d.binding.grant = "G2",
    d => d.binding.account = "U2", d => d.binding.session = "S2", d => d.binding.target = "Z2",
    d => d.binding.reason = "NCII", d => d.binding.site = "SOCIAL", d => d.body.ref = "Z2",
    d => d.body.requestId = "QC2", d => d.tag = "other", d => d.expiresAt++,
    d => Object.defineProperty(d.body, "ref", { get: () => "Z1" }),
    d => Object.defineProperty(d.binding, "extra", { value: true }),
  ];
  for (const edit of edits) {
    const { prepare, flow, reservations, unsent } = setup();
    const original = prepare();
    const copy = structuredClone(original);
    edit(copy);
    assert.deepEqual(await flow.approve(copy), stopped);
    assert.deepEqual(await flow.approve(original), stopped);
    assert.equal(reservations.length, 0);
    unsent();
  }
  for (const action of ["reset", "withdraw", "replace", "other tab"]) {
    const { prepare, flow, reservations, unsent, reset } = setup();
    const draft = prepare();
    if (action === "reset") reset.abort();
    if (action === "withdraw") flow.withdraw();
    if (action === "replace") prepare();
    assert.deepEqual(await flow.approve(action === "other tab" ? setup().prepare() : draft), stopped);
    assert.equal(reservations.length, 0);
    unsent();
  }
});

test("a consent from before a RESET cannot cancel over the new connection; a new consent can (#111)", async () => {
  const { flow, prepare, reconnect, reservations, sent, unsent } = setup();
  const draft = prepare();
  reconnect();
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.deepEqual(await flow.approve(draft), stopped);
  assert.equal(reservations.length, 0);
  unsent();
  assert.equal((await flow.approve(prepare())).state, "SENT");
  assert.equal(sent.length, 1);
});

test("reservation returned after withdrawal or RESET is released once even after approve has stopped", async () => {
  for (const action of ["withdraw", "reset", "replace"]) {
    const { flow, reset, live, reservations, prepare, unsent } = setup();
    const delay = gate();
    live.before = () => delay.wait;
    const writing = flow.approve(prepare());
    if (action === "reset") reset.abort();
    else if (action === "replace") prepare();
    else flow.withdraw();
    assert.deepEqual(await writing, stopped);
    assert.ok(reservations[0].signal.aborted);
    assert.equal(live.releases, 0);
    delay.resume();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(live.releases, 1);
    unsent();
  }
});

test("same-turn RESET or withdrawal with a successful reservation releases only that reservation", async () => {
  for (const action of ["reset", "withdraw"]) {
    const { flow, reset, live, prepare, unsent } = setup();
    live.before = async () => {
      if (action === "reset") reset.abort();
      else flow.withdraw();
    };
    assert.deepEqual(await flow.approve(prepare()), stopped);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(live.releases, 1);
    unsent();
  }
});

test("re-read session, scope, RP1, generation, tag, draft and expiry after reserving and at R09 debit", async () => {
  for (const change of ["session", "account", "RP1", "both", "pending", "version", "tag", "expired", "draft", "R09"]) {
    const { flow, input, live, prepare, unsent, usage } = setup();
    const draft = prepare();
    const wrap = usage.writeReserve;
    if (change === "R09") usage.writeReserve = (action, reserve) => wrap(action, request => {
      live.session = "S2";
      return reserve(request);
    });
    const writing = flow.approve(draft);
    if (change === "session") live.session = "S2";
    if (change === "account") input.scope.account = "U2";
    if (change === "RP1") input.context.receipt.receiptId = "RP2";
    if (change === "both") input.scope.receiptId = input.context.receipt.receiptId = "RP2";
    if (change === "pending") input.context.pending = true;
    if (change === "version") input.context.version++;
    if (change === "tag") input.tag = "later";
    if (change === "expired") live.expiresAt = Date.now();
    if (change === "draft") draft.body.ref = "Z2";
    assert.deepEqual(await writing, stopped, change);
    assert.equal(live.releases, 1);
    unsent();
  }
});

test("expired approval and refused or failed reservation never spend quota", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  for (const change of ["before", "waiting", "missing", "error"]) {
    const { flow, live, prepare, unsent } = setup();
    const draft = prepare();
    if (change === "before") t.mock.timers.tick(60_000);
    if (change === "waiting") live.before = () => gate().wait;
    if (change === "missing") live.available = false;
    if (change === "error") live.before = async () => { throw Error(); };
    const pending = flow.approve(draft);
    if (change === "waiting") t.mock.timers.tick(60_000);
    assert.deepEqual(await pending, stopped);
    assert.deepEqual(await flow.approve(draft), stopped);
    assert.equal(live.releases, 0);
    unsent();
  }
});

test("withdrawal, RESET, lost reply or session replacement after dispatch retain QC1 without release", async () => {
  for (const change of ["withdraw", "reset", "error", "session"]) {
    const { flow, reset, live, prepare, sent } = setup();
    const draft = prepare();
    live.reply = async body => {
      if (change === "error") throw Error();
      if (change === "session") { live.session = "S2"; return closed(body); }
      if (change === "reset") reset.abort();
      else flow.withdraw();
      return gate().wait;
    };
    const result = await flow.approve(draft);
    assert.equal(result.state, "UNRESOLVED");
    assert.equal(result.requestId, draft.body.requestId);
    assert.deepEqual(flow.attempts()[0].result, result);
    assert.deepEqual(await flow.approve(draft), stopped);
    assert.deepEqual(sent, [draft.body]);
    assert.equal(live.releases, 0);
  }
});

test("only exact direct receipts or explicit stored=0 rejections pass to R10", async () => {
  for (const code of ["INVALID", "CONFLICT", "NOT_FOUND", "IN_PROGRESS"]) {
    const { flow, live, prepare } = setup();
    live.reply = async () => ({ code, stored: 0 });
    const result = await flow.approve(prepare());
    assert.equal(result.state, "SENT");
    assert.ok("state" in result.outcome && result.outcome.state === "REJECTED");
    assert.equal(result.outcome.code, code);
    assert.equal(live.releases, 0);
  }
  const invalid: Array<(body: CancelBody) => unknown> = [
    () => null, () => ({ code: "NOT_FOUND" }), () => ({ error: "CHANGED" }),
    () => ({ code: "INVALID", stored: 1 }), () => ({ code: "NOT_FOUND", stored: 0, site: "VIDEO" }),
    () => ({ code: "CANCEL_NOT_PROCESSED_FINAL", stored: 0 }), () => ({ get code() { return "INVALID"; }, stored: 0 }),
    body => ({ reply: closed(body), stored: 1 }), body => ({ ...closed(body), enabled: true }),
    body => ({ ...closed(body), site: "SOCIAL" }), body => ({ ...closed(body), requestId: "QP1" }),
    body => ({ ...closed(body), receiptId: "invalid receipt" }), body => ({ ...closed(body), registration: "Z2" }),
    body => ({ ...closed(body), revision: 2 }), body => ({ ...closed(body), extra: true }),
    body => Object.defineProperty(closed(body), "extra", { value: true }),
    body => ({ ...closed(body), get enabled() { return false; } }),
  ];
  for (const reply of invalid) {
    const { flow, live, prepare } = setup();
    live.reply = async body => reply(body);
    const result = await flow.approve(prepare());
    assert.equal(result.state, "UNRESOLVED");
    assert.equal(live.releases, 0);
  }
});

test("a real registry receives the three approved fields and only closes the selected protection", async () => {
  const db = new Registry("SOCIAL");
  const one = db.submit("U1", { kind: "PROTECT", ref: "T1", requestId: "QP1" });
  const two = db.submit("U1", { kind: "PROTECT", ref: "T2", requestId: "QP2" });
  assert.ok("reply" in one && "registration" in one.reply && "reply" in two);
  const { flow, live, input } = setup();
  const { site, registration, receiptId } = one.reply;
  live.reply = async body => {
    const reply = db.submit("U1", body);
    return "reply" in reply ? reply.reply : reply;
  };
  const draft = flow.prepare({ ...input, scope: { ...input.scope, site, registration, receiptId },
    context: { ...input.context, receipt: db.status("U1", "QP1") } }, true);
  assert.ok(draft);
  const result = await flow.approve(draft);
  assert.equal(result.state, "SENT");
  assert.deepEqual(result.outcome, { response: db.status("U1", draft.body.requestId) });
  assert.deepEqual(db.status("U1", "QP1"), { ...one.reply, enabled: false });
  assert.deepEqual(db.status("U1", "QP2"), two.reply);
});

test("extending exhausted cancellations neither sends nor renews a spent approval", async () => {
  const { flow, prepare, input, sent } = setup();
  const first = prepare();
  assert.equal((await flow.approve(first)).state, "SENT");
  assert.equal(flow.prepare(input, true), undefined);
  const offer = flow.allowance.extension()!;
  assert.ok(offer.approve());
  assert.equal(offer.approve(), false);
  assert.deepEqual(await flow.approve(first), stopped);
  assert.equal(flow.allowance.remaining(), 1);
  assert.equal(sent.length, 1);
});
