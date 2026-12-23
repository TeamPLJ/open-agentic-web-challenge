import assert from "node:assert/strict";
import { test } from "node:test";
import { createSessionTab, runSessionCheckedStatusRead } from "../read/read-session.ts";
import { createStatusTab, runStatusRead, statusRetries } from "../read/read-status.ts";
import { planStatusCheck } from "./plan-status-check.ts";
import { settleStatusReply } from "./settle-status-reply.ts";
import type { History, PlanInput, SessionScope, StatusReply } from "./types.ts";

// R11's plan, R08's read and R11's judgment of the reply, with no field renamed on the way.

const pair = { site: "VIDEO", requestId: "QV1" };
const attempt = { ...pair, caseId: "C6", account: "U1" };
const found: StatusReply = { ...pair, code: "PENDING" };

const scope: SessionScope = {
  ...attempt, session: "S1", remaining: 2, nextAt: 15, expires: 60, enabled: true, interval: 15,
};

const grant = (name: string) => ({
  caseId: "C6", sites: ["VIDEO"], grant: name, active: true, purposes: ["STATUS"], requestIds: ["QV1"],
});

function planInput(overrides: Partial<PlanInput> = {}): PlanInput {
  return {
    ...pair, caseId: "C6", requests: [pair], newGrant: grant("G2"), spent: [], login: true, fresh: true,
    retry: false, history: "UNKNOWN", retries: 0, sameTab: true, ...overrides,
  };
}

/** The R08 input for a plan: what it sends, with the tab's own flags. */
function readInput(input: PlanInput) {
  const plan = planStatusCheck(input);
  assert.ok(!("state" in plan), JSON.stringify(plan));
  return {
    ...plan, retry: input.retry, restored: false, remaining: 0, caseId: input.caseId, grantRecord: input.newGrant,
    spent: input.spent, manifest: true, discovery: true, execute: true, bound: true, active: true, ready: true,
  };
}

/** A remote that answers `reply` and counts its calls. */
function remote(reply: unknown) {
  const calls: unknown[] = [];
  return { calls, callRemote: async (...args: unknown[]) => (calls.push(args), reply) };
}

for (const reply of [found, { code: "NOT_FOUND" }, { code: "LOOKUP_FAILED" }]) {
  test(`a ${reply.code} reply read by R08 is settled as it arrived`, async () => {
    const result = await runStatusRead(readInput(planInput()), remote(reply), createStatusTab(1, []));
    assert.ok("reply" in result);

    const settled = settleStatusReply({ attempt, history: "UNKNOWN", reply: result.reply as StatusReply });

    assert.strictEqual(settled.history, reply.code);
  });
}

test("at `expires` neither R11 nor R08 reads, and one second before both do", async () => {
  const window = { ...scope, remaining: 1 };
  const input = (now: number) => ({
    ...readInput(planInput({ history: "PENDING" })),
    session: "S1", account: "U1", now, sessionScope: window, grantRecord: { ...grant("G2"), sessionScope: window },
  });
  const auto = planInput({
    history: "PENDING", session: "S1", account: "U1", now: 60, sessionScope: window,
    newGrant: { ...grant("G2"), sessionScope: window },
  });
  assert.deepStrictEqual(planStatusCheck(auto), { state: "STOP", calls: 0 });

  const closed = remote(found);
  const tab = createStatusTab(1, []);
  const atExpires = await runSessionCheckedStatusRead(input(60), closed, tab, createSessionTab(window));
  assert.deepStrictEqual(atExpires, { state: "STOP", calls: 0 });
  assert.strictEqual(closed.calls.length, 0);
  assert.strictEqual(tab.statusReads, 1);

  const open = remote(found);
  const before = await runSessionCheckedStatusRead(input(59), open, tab, createSessionTab(window));
  assert.ok("reply" in before);
  assert.strictEqual(open.calls.length, 1);
});

test("the tab keeps the retry count: a second retry is neither planned nor sent", async () => {
  const tab = createStatusTab(3, []);
  const retry = (name: string, retries: number) =>
    planInput({ history: "LOOKUP_FAILED", retry: true, retries, newGrant: grant(name) });
  const first = readInput(retry("G2", statusRetries(tab, "VIDEO", "QV1")));
  // Planned before the first one was sent, so its count is stale.
  const stale = readInput(retry("G3", 0));
  const calls = remote({ code: "LOOKUP_FAILED" });

  await runStatusRead(first, calls, tab);
  assert.strictEqual(statusRetries(tab, "VIDEO", "QV1"), 1);
  assert.deepStrictEqual(planStatusCheck(retry("G4", statusRetries(tab, "VIDEO", "QV1"))), { state: "STOP", calls: 0 });
  assert.deepStrictEqual(await runStatusRead(stale, calls, tab), { state: "STOP", calls: 0 });
  assert.strictEqual(calls.calls.length, 1);

  // A later read that is no retry goes out and does not bring the count back to 0.
  await runStatusRead(readInput(planInput({ newGrant: grant("G5") })), calls, tab);
  assert.strictEqual(calls.calls.length, 2);
  assert.strictEqual(statusRetries(tab, "VIDEO", "QV1"), 1);
});

test("a reply that does not answer the attempt ends CHECKING, so a new consent can look again", () => {
  for (const reply of [{ ...found, requestId: "QV2" }, undefined]) {
    const settled = settleStatusReply({ attempt, history: "CHECKING", reply: reply as StatusReply });

    assert.deepStrictEqual(settled, { history: "UNKNOWN", autoCheck: false, holdSubmit: true });
    assert.ok(!("state" in planStatusCheck(planInput({ history: settled.history as History }))));
  }
});

test("a plan handed to R08 without saying whether it is a retry is not sent", async () => {
  const tab = createStatusTab(1, []);
  const calls = remote(found);
  const { retry: _retry, ...unsaid } = readInput(planInput());

  assert.deepStrictEqual(await runStatusRead(unsaid, calls, tab), { state: "STOP", calls: 0 });
  assert.strictEqual(calls.calls.length, 0);
  assert.strictEqual(tab.statusReads, 1);
});
