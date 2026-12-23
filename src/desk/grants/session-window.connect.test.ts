import assert from "node:assert/strict";
import { test } from "node:test";
import { createSessionTab, runSessionCheckedStatusRead } from "../../runtime/read/read-session.ts";
import { createStatusTab } from "../../runtime/read/read-status.ts";
import { planStatusCheck } from "../../runtime/recover/plan-status-check.ts";
import type { SessionScope } from "../../runtime/recover/types.ts";
import { issueGrant, type Grant, type IssueInput } from "./issue-grant.ts";

// D05's grant goes to R11 and R08 as it is. The tab keeps one copy of the window and R08 advances it.

const consented = { remaining: 2, nextAt: 15, expires: 60, interval: 15, session: "S1", account: "U1" };

function issue(overrides: Partial<IssueInput> = {}): Grant {
  return issueGrant({
    caseId: "C6", sites: ["VIDEO"], grant: "G1", purposes: ["STATUS"], consents: { statusCheck: true },
    requestIds: ["QV1"], sessionScope: consented, sameTab: true, session: "S1", account: "U1", now: 20, ...overrides,
  });
}

const issued: SessionScope = { ...consented, caseId: "C6", site: "VIDEO", requestId: "QV1", enabled: true };

const pair = { site: "VIDEO", requestId: "QV1" };

/** R11's plan for one auto-check with this grant and the tab's copy of the window. */
function plan(grant: Grant, sessionScope: SessionScope, now: number) {
  return planStatusCheck({
    ...pair, caseId: "C6", requests: [pair], newGrant: grant, spent: [], login: true, fresh: true, retry: false,
    history: "PENDING", retries: 0, sameTab: true, session: "S1", account: "U1", now, sessionScope,
  });
}

test("an auto-check grant carries the window verified at issuance, bound to its request", () => {
  assert.deepStrictEqual(issue().sessionScope, issued);
});

test("only an issued auto-check STATUS grant carries a window", () => {
  assert.strictEqual("sessionScope" in issue({ sessionScope: null }), false);
  assert.strictEqual("sessionScope" in issue({ purposes: ["REPORT"], consents: { report: true }, requestIds: [] }), false);
  assert.strictEqual("sessionScope" in issue({ now: 60 }), false);
});

test("unknown values of the input's window do not reach the grant", () => {
  const sessionScope = { ...consented, extra: 1 };

  assert.deepStrictEqual(issue({ sessionScope }).sessionScope, issued);
});

test("a window of another case, site or request, or one turned off, is not bound to a grant", () => {
  for (const changed of [{ caseId: "C9" }, { site: "SOCIAL" }, { requestId: "QF" }, { enabled: false }, { interval: 0 }]) {
    const grant = issue({ sessionScope: { ...issued, ...changed } });

    assert.strictEqual(grant.active, false, JSON.stringify(changed));
    assert.strictEqual("sessionScope" in grant, false);
  }
  assert.strictEqual(issue({ requestIds: ["QV2"], sessionScope: issued }).active, false);
});

test("R08 does not spend one request's window on another", async () => {
  const grant = issue({ requestIds: ["QV2"] });
  const sessionScope = grant.sessionScope!;
  const sessionTab = createSessionTab(issued);
  const result = await runSessionCheckedStatusRead(
    {
      site: "VIDEO", action: "report_status", args: { requestId: "QV2" }, statusReads: 1, restored: false,
      remaining: 0, caseId: "C6", session: "S1", account: "U1", now: 20, sessionScope, grantRecord: grant, spent: [],
      manifest: true, discovery: true, execute: true, bound: true, active: true, ready: true,
    },
    { callRemote: async () => assert.fail("must not be called") },
    createStatusTab(1, []),
    sessionTab,
  );

  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.deepStrictEqual(sessionTab.sessionScope, issued);
});

test("the grant passes R11 and R08, the next one starts from the spent window, and a third is refused", async () => {
  const statusTab = createStatusTab(2, []);
  const sessionTab = createSessionTab(issued);
  const remote = { callRemote: async () => ({ ...pair, code: "PENDING" }) };

  async function check(name: string, now: number) {
    const grant = issue({ grant: name, now, sessionScope: sessionTab.sessionScope });
    assert.strictEqual(grant.active, true);
    const sessionScope = { ...sessionTab.sessionScope };
    const planned = plan(grant, sessionScope, now);
    assert.ok(!("state" in planned), JSON.stringify(planned));
    return runSessionCheckedStatusRead(
      {
        ...planned, retry: false, restored: false, remaining: 0, caseId: "C6", session: "S1", account: "U1", now,
        sessionScope, grantRecord: grant, spent: [], manifest: true, discovery: true, execute: true, bound: true,
        active: true, ready: true,
      },
      remote,
      statusTab,
      sessionTab,
    );
  }

  assert.ok("reply" in (await check("G1", 20)));
  assert.deepStrictEqual(sessionTab.sessionScope, { ...issued, remaining: 1, nextAt: 35 });
  assert.ok("reply" in (await check("G2", 35)));
  assert.strictEqual(issue({ grant: "G3", now: 50, sessionScope: sessionTab.sessionScope }).active, false);
});

test("R11 stops when the tab's window is of another request than the grant", () => {
  const grant = issue({ requestIds: ["QV2"] });

  assert.deepStrictEqual(plan(grant, issued, 20), { state: "STOP", calls: 0 });
});
