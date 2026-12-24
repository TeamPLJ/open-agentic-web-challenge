import assert from "node:assert/strict";
import { test } from "node:test";
import { issueGrant } from "../../desk/grants/issue-grant.ts";
import { planStatusCheck } from "../recover/plan-status-check.ts";
import { settleStatusReply } from "../recover/settle-status-reply.ts";
import type { PlanInput } from "../recover/types.ts";
import { isCancelContext, isCancelReply, type CancelViewer } from "./cancel-reply.ts";
import { createStatusTab, runStatusRead, type StatusInput } from "./read-status.ts";

const login = { caseId: "C6", account: "U1", session: "S1", epoch: 5, space: 2, site: "VIDEO", registration: "Z1" } as const;
const scope = { ...login, protectionRequestId: "QP1", protectionReceiptId: "RP1", cancelRequestId: "QC1" };
const live: CancelViewer = { ...login, role: "VIEWER", owner: "U1" };
const current = { ...live, version: 7 };
const receipt = { site: "VIDEO", requestId: "QP1", receiptId: "RP1", code: "RESOLVED",
  registration: "Z1", enabled: true, revision: 1 } as const;
const context = { receipt, version: 7, pending: false };
const final = { site: "VIDEO", requestId: "QC1", registration: "Z1", code: "CANCEL_NOT_PROCESSED_FINAL" };
const stop = { state: "STOP", calls: 0 };

function lookup(purpose: "PROTECT" | "CANCEL", grant: string, readOnly = false): PlanInput {
  const { caseId, account, session, site } = login;
  const requestId = purpose === "PROTECT" ? "QP1" : "QC1";
  const pair = { site, requestId };
  const newGrant = issueGrant({ caseId, account, session, grant, purposes: ["STATUS"], sites: [site],
    consents: { statusCheck: true }, requestIds: [requestId] });
  return { ...pair, caseId, account, session, newGrant, cancel: { scope, purpose, readOnly },
    login: true, fresh: true, retry: false, retries: 0, spent: [], sameTab: true,
    history: purpose === "PROTECT" ? "RESOLVED" : "UNKNOWN",
    ...(readOnly ? { requests: [], readOnlyRequests: [pair] } :
      { requests: [pair], attempt: { ...pair, caseId, account, purpose, target: purpose === "CANCEL" ? "Z1" : "T1" } }) };
}

function input(plan: PlanInput): StatusInput {
  const checked = planStatusCheck(plan);
  assert.ok(!("state" in checked));
  return { ...checked, restored: false, retry: plan.retry, remaining: 3, caseId: login.caseId,
    account: login.account, session: login.session, spent: [], grantRecord: plan.newGrant,
    manifest: true, discovery: true, execute: true, bound: true, active: true, ready: true,
    viewer: () => plan.cancel?.purpose === "PROTECT" ? current : live };
}

test("only a fresh owner-bound PROTECT status plan can re-read RESOLVED QP", () => {
  const qp = lookup("PROTECT", "G1");
  const qc = lookup("CANCEL", "G2");
  const grant = qp.newGrant;
  for (const candidate of [
    { ...qp, cancel: undefined }, { ...qp, fresh: false }, { ...qp, spent: ["G1"] },
    { ...qp, cancel: qc.cancel }, { ...qp, attempt: qc.attempt }, { ...qp, report: true },
    { ...qp, newGrant: qc.newGrant }, { ...qp, newGrant: { ...grant, session: undefined } },
    { ...qp, newGrant: { ...grant, account: "U2" } }, { ...qp, newGrant: { ...grant, purposes: ["STATUS", "NOTICE"] } },
    { ...qc, history: "RESOLVED" as const }, { ...qc, history: "CANCEL_NOT_PROCESSED_FINAL" as const },
  ]) assert.deepEqual(planStatusCheck(candidate), stop);
  assert.deepEqual(input(qp).args, { requestId: "QP1" });
});

test("site selection has no send, automatic window, recheck after a miss or cross-case delivery", async () => {
  const selected = lookup("CANCEL", "G1", true);
  const qp = lookup("PROTECT", "G2", true);
  const actual = lookup("CANCEL", "G3");
  assert.deepEqual(planStatusCheck({ ...selected, readOnlyRequests: [] }), stop);
  assert.deepEqual(planStatusCheck({ ...selected, attempt: actual.attempt }), stop);
  assert.deepEqual(planStatusCheck({ ...selected, requests: actual.requests }), stop);
  assert.deepEqual(planStatusCheck({ ...selected, history: "NOT_FOUND", manualRecheck: true }), stop);
  const tab = createStatusTab(2, []);
  const calls: unknown[] = [];
  const deps = { callRemote: async (_: string, args: Record<string, unknown>) => {
    calls.push(args);
    return args.requestId === "QC1" ? final : context;
  } };
  const qcRead = await runStatusRead(input(selected), deps, tab);
  const qpRead = await runStatusRead(input(qp), deps, tab);
  assert.ok("reply" in qcRead && isCancelReply(qcRead.reply, scope, live));
  assert.ok("reply" in qpRead && isCancelContext(qpRead.reply, scope, current));
  const result = settleStatusReply({ scope, readOnly: true, history: "UNKNOWN", registration: "Z1",
    viewer: live, currentViewer: current, account: "U1", protectionRequestId: "QP1", protectionReceiptId: "RP1",
    cancelSequence: 3, contextSequence: 4, reply: qcRead.reply, current: qpRead.reply });
  assert.equal(result.history, final.code);
  assert.equal(result.holdCancel, false);
  assert.equal(result.autoCheck, false);
  assert.deepEqual(result.deliver, []);
  assert.deepEqual(selected.requests, []);
  assert.equal(selected.attempt, undefined);
  assert.equal(qpRead.remaining, 3);
  assert.equal(tab.statusReads, 0);
  assert.deepEqual(tab.spent, ["G1", "G2"]);
  assert.deepEqual(await runStatusRead(input(actual), deps, tab), stop);
  assert.deepEqual(calls, [{ requestId: "QC1" }, { requestId: "QP1" }]);
});

test("context shape, live generation and RP are independent of receipt revision", () => {
  assert.equal(isCancelContext({ ...context, pending: true }, scope, current), true);
  assert.equal(isCancelContext({ ...context, receipt: { ...receipt, enabled: false } }, scope, current), true);
  for (const raw of [receipt, final, { ...context, version: 1 }, { ...context, pending: 0 },
    { ...context, owner: "U1" }, { ...context, receipt: { ...receipt, receiptId: "RP2" } },
    { ...context, receipt: { ...receipt, site: "SOCIAL" } }, { ...context, receipt: { ...receipt, requestId: "QC1" } },
    { ...context, receipt: { ...receipt, registration: "Z2" } }, { ...context, receipt: { ...receipt, extra: true } },
    { ...context, get pending() { throw Error(); } }]) assert.equal(isCancelContext(raw, scope, current), false);
  for (const version of [undefined, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])
    assert.equal(isCancelContext({ ...context, version }, scope, { ...current, version }), false);
  assert.equal(isCancelReply({ ...final, code: "NOT_ACCEPTED_FINAL" }, scope, live), false);
  assert.equal(isCancelReply(final, { ...scope, cancelRequestId: "QP1" }, live), false);
  assert.equal(isCancelReply(final, { ...scope, registration: "REG-A" }, live), false);
  assert.equal(isCancelReply(final, { ...scope, cancelRequestId: "RQ_ABC" }, live), false);
});

test("R08 stops stale or unbound STATUS before spend and discards late or wrong-purpose replies after spend", async () => {
  const qc = input(lookup("CANCEL", "G1"));
  const grant = qc.grantRecord!;
  const tab = createStatusTab(3, []);
  const never = { callRemote: async () => assert.fail() };
  for (const changes of [
    { viewer: undefined }, { viewer: () => ({ ...live, epoch: 6 }) }, { restored: true },
    { args: { requestId: "QC1", registration: "Z1" } }, { cancel: input(lookup("PROTECT", "G2")).cancel },
    { grantRecord: { ...grant, requestIds: ["QC1", "QP1"] } }, { grantRecord: { ...grant, session: undefined } },
    { grantRecord: { ...grant, account: undefined } }, { grantRecord: { ...grant, purposes: ["STATUS", "PROTECT"] } },
    { grantRecord: { ...grant, sessionScope: {} } },
  ]) assert.deepEqual(await runStatusRead({ ...qc, ...changes }, never, tab), stop);
  assert.equal(tab.statusReads, 3);
  let active = live;
  const first = await runStatusRead({ ...qc, viewer: () => active }, {
    async callRemote() { active = { ...live, epoch: 6 }; return final; },
  }, tab);
  const second = await runStatusRead(input(lookup("CANCEL", "G2")), { callRemote: async () => context }, tab);
  const third = await runStatusRead(input(lookup("PROTECT", "G3")), { callRemote: async () => final }, tab);
  for (const result of [first, second, third]) {
    assert.ok("reply" in result);
    assert.equal(result.reply, undefined);
  }
  assert.deepEqual(tab.spent, ["G1", "G2", "G3"]);
  assert.equal(tab.statusReads, 0);
});

test("manual and failure retries each spend at most once even with stale concurrent plans", async () => {
  for (const history of ["NOT_FOUND", "LOOKUP_FAILED"] as const) {
    const tab = createStatusTab(3, []);
    const plan = (id: string) => input({ ...lookup("CANCEL", id), history,
      manualRecheck: history === "NOT_FOUND", retry: history === "LOOKUP_FAILED" });
    const deps = { callRemote: async () => ({ code: history }) };
    const reads = await Promise.all([runStatusRead(plan("G1"), deps, tab), runStatusRead(plan("G2"), deps, tab)]);
    assert.deepEqual(reads.map(r => r.calls), [1, 0]);
    assert.equal(tab.statusReads, 2);
  }
});

test("generic status transport cannot surface private cancellation-only responses", async () => {
  const plan = lookup("CANCEL", "G1");
  assert.deepEqual(planStatusCheck({ ...plan, cancel: undefined }), stop);
  for (const raw of [context, final]) {
    const { cancel: _, viewer: __, ...plain } = input(plan);
    const result = await runStatusRead(plain, { callRemote: async () => raw }, createStatusTab(1, []));
    assert.ok("reply" in result);
    assert.equal(result.reply, undefined);
    assert.equal(result.statusReads, 0);
  }
});

test("a reserved QC waits through a delayed alarm without using a NOT_FOUND recheck", async () => {
  const tab = createStatusTab(3, []);
  const wait = { site: "VIDEO", requestId: "QC1", code: "AWAITING_CLOSE", expiresAt: 120000 };
  for (const bad of [{...wait, expiresAt: 0}, {...wait, receiptId: "R"}, {...wait, requestId: "QP1"}])
    assert.equal(isCancelReply(bad, scope, live), false);
  for (const t of [115, 121, 125]) {
    const plan = lookup("CANCEL", "G" + t, true);
    const read = await runStatusRead(input({ ...plan, history: t === 115 ? "UNKNOWN" : "AWAITING_CLOSE" }),
      { callRemote: async () => t === 125 ? final : wait }, tab);
    assert.ok("reply" in read && isCancelReply(read.reply, scope, live));
    const result = settleStatusReply({ scope, readOnly: true, history: "UNKNOWN", registration: "Z1",
      viewer: live, account: "U1", protectionRequestId: "QP1", protectionReceiptId: "RP1", reply: read.reply });
    assert.equal(result.history, t === 125 ? final.code : wait.code);
    assert.equal(result.autoCheck, false);
    assert.equal(result.holdCancel, true);
  }
  assert.equal(tab.statusReads, 0);
  assert.deepEqual(Object.keys(tab.rechecked ?? {}), []);
});
