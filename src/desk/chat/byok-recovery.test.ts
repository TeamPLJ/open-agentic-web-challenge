import assert from "node:assert/strict";
import { test } from "node:test";
import { Inbox } from "../../platform/inbox/store.ts";
import { caseReport } from "../card/case-report.ts";
import { originalReport, reportReply } from "../card/report-delivery.ts";
import { createPublicLookup } from "../executor/public-lookup.ts";
import { createReadLedger, localLimits } from "../executor/read-ledger.ts";
import { issueGrant } from "../grants/issue-grant.ts";
import { startInvestigation } from "../investigation/investigation.ts";
import { reportStatus } from "../restore/report-status.ts";
import { frame } from "../testing/frame.ts";
import { reportFlow } from "../write/report-flow.ts";

for (const stored of [true, false]) test("BYOK 51 lost " + (stored ? "after save" : "before arrival") +
    " → replace key → original number only → approve 52 separately", async t => {
  const f = await frame(t);
  const { owner, login, model, session, origin } = f;
  const result = startInvestigation({ ...owner, type: "NCII", types: ["NCII"], intimate: true,
    subject: "SELF_ADULT", region: "US", addresses: ["51", "52"].map(id => origin + "/VIDEO/" + id) },
    () => ({ ...owner, ...login }), f.network);
  assert.ok("authorize" in result);
  const desk = result;
  t.after(() => desk.close());
  const ledger = createReadLedger(localLimits(), 3);
  const reads = createPublicLookup(desk, { ledger, ...model });
  const usage = ledger.purposes;
  const reports = reportFlow({ remaining: 2, usage, resetSignal: session.resetSignal, availableMs: ledger.remainingMs });
  const allow = () => reads.approve("VIDEO", origin, { lookup: true, scope: "TARGETS" }, reports.occupied);
  session.onReset(reads.changeSettings);
  assert.ok(allow());
  assert.equal((await reads.step(model.choose)).state, "MATCH");
  assert.deepEqual(f.reads, [{ service: "VIDEO", postId: "51" }]);

  let now = Date.now();
  const inbox = new Inbox(f.db, { now: () => now, schedule() {} });
  t.after(() => inbox.dispose());
  const viewer = { identity: "VIEWER", epoch: 1 } as const;
  const { caseId } = owner;
  const { site, account, space } = login;
  const book = caseReport(caseId, () => login);
  assert.ok(book.bind(site));
  const sent: string[] = [], received: string[] = [];
  function draft(postId: string) {
    const post = inbox.reportContext(viewer)?.posts.find(p => p.postId === postId);
    assert.ok(post && "reportTag" in post && typeof post.reportTag === "string");
    const tag = post.reportTag;
    const ticket = inbox.issueReportNumber(viewer, tag);
    assert.ok(ticket);
    const body = { postId, formId: "Y1", category: "NCII", requestId: ticket.requestId };
    const grant = crypto.randomUUID();
    const grantRecord = issueGrant({ caseId, sites: [site], grant, purposes: ["REPORT"], account,
      session: login.session, consents: { report: true } });
    const binding = { caseId, account, session: login.session, site, origin: new URL(origin).hostname, reason: "NCII",
      grant, purpose: "REPORT", action: "report", target: "VIDEO/" + postId, version: post.version, answerVersion: 1 };
    const { signal } = desk.access(site)!;
    const approve = (once: boolean) => reports.submit(() => ({ approval: { once, binding, body }, grantRecord,
      space, signal, expiresAt: ticket.expiresAt }), async () => async request => {
      sent.push(request.postId);
      if (!stored && postId === "51") return;
      const result = inbox.submitIssued(viewer, request, tag);
      if (!result || !("reply" in result) || result.stored !== 1) return;
      received.push(request.postId);
      if (postId === "52") return result.reply;
      // Drop only the response, after P08 has committed.
    });
    return { approve, ticket };
  }
  const first = draft("51");
  assert.equal((await first.approve(false)).state, "STOP");
  assert.deepEqual(sent, []);
  assert.equal((await first.approve(true)).state, "UNRESOLVED");
  assert.equal(inbox.size, +stored);
  const attempt = reports.attempts()[0];
  let delivery = originalReport(attempt);
  assert.equal(delivery?.entry.code, "UNKNOWN_OUTCOME");
  assert.ok(book.observe(attempt, delivery));
  const before = f.models.length;
  const { requestId } = first.ticket;
  const checked: string[] = [];
  const status = reportStatus({ usage, history: "UNKNOWN", restored: false,
    current: () => ({ ...login, caseId, requestId }),
    open: async () => async id => { checked.push(id); return inbox.status(viewer, id); },
    accept(raw) {
      const next = reportReply({ site, requestId }, delivery, raw, attempt.body);
      if (!next) return false;
      delivery = next;
      return book.observe(attempt, next);
    },
  });
  await f.replace();
  assert.ok(!desk.access(site));
  assert.equal((await first.approve(true)).state, "STOP");
  assert.ok(await session.confirmChange(session.pendingChange()!.version));
  assert.equal(await status.check("auto"), false);
  assert.deepEqual(checked, []);
  assert.ok(await status.check("manual"));
  if (stored) {
    assert.equal(delivery?.entry.code, "PENDING");
    assert.ok(delivery?.entry.receiptId);
    assert.ok(!reports.canRelease(attempt.attempt, delivery.entry));
  } else {
    assert.equal(delivery?.progress, "AWAITING_CLOSE");
    assert.ok(!reports.canRelease(attempt.attempt, delivery.entry));
    now = first.ticket.expiresAt + 5000;
    assert.equal(inbox.status(viewer, requestId).code, "AWAITING_CLOSE");
    for (const alarm of inbox.deliveryAlarms()) inbox.runDelivery(alarm);
    assert.ok(await status.check("manual"));
    assert.equal(delivery?.entry.rejectCode, "NOT_ACCEPTED_FINAL");
    assert.ok(reports.canRelease(attempt.attempt, delivery.entry));
  }
  assert.deepEqual(checked, stored ? [requestId] : [requestId, requestId]);
  assert.ok(allow());
  assert.equal(f.models.length, before);
  assert.ok(before && f.models.slice().every(key => key === "fixture-A"));
  assert.equal(reads.view().clues.length, 1);
  assert.equal((await reads.step(model.choose)).state, "MATCH");
  assert.ok(f.models.length > before && f.models.slice(before).every(key => key === "fixture-B"));
  assert.deepEqual(f.reads, ["51", "52"].map(postId => ({ service: "VIDEO", postId })));
  const second = draft("52");
  assert.notEqual(second.ticket.requestId, requestId);
  assert.equal((await second.approve(false)).state, "STOP");
  assert.deepEqual(sent, ["51"]);
  assert.equal((await second.approve(true)).state, "SENT");
  const end = reports.attempts()[1];
  assert.ok(book.observe(end, originalReport(end)));
  const final = book.snapshot();
  assert.ok("report" in final);
  assert.deepEqual(sent, ["51", "52"]);
  assert.deepEqual(received, stored ? ["51", "52"] : ["52"]);
  assert.deepEqual(inbox.queue({ identity: "OPERATOR", epoch: 1 })?.map(row => row.postId), received);
  assert.equal(inbox.size, received.length);
  assert.equal(final.report.sends?.REPORT?.confirmed, received.length);
});

for (const withdraw of [false, true]) test("BYOK 6 + 2 only once, " +
    (withdraw ? "withdraw while deciding" : "double approval, exhaust, change key"), async t => {
  const f = await frame(t);
  const { owner, login, model, session, origin } = f;
  const desk = startInvestigation({ ...owner, type: "NCII", types: ["NCII"], intimate: true,
    subject: "SELF_ADULT", region: "US", addresses: [51, 52, 53, 54].map(id => origin + "/VIDEO/" + id) },
    () => ({ ...owner, ...login }), f.network);
  assert.ok("authorize" in desk);
  t.after(() => desk.close());
  const config = localLimits();
  config.limits.remote = 6;
  config.maximum.remote = 8;
  const reads = createPublicLookup(desk, { config, ...model });
  const allow = () => reads.approve("VIDEO", origin, { lookup: true, scope: "TARGETS" });
  session.onReset(reads.changeSettings);
  assert.ok(allow());
  assert.equal((await reads.step(model.choose)).state, "MATCH");
  assert.equal(f.calls.length, 6);
  const item = reads.continuation()!;
  assert.deepEqual(item.change, { used: 6, cap: 6, amount: 2, limit: "remote" });
  if (withdraw) reads.withdraw("VIDEO");
  const replies = await Promise.all([reads.resume(item), reads.resume(item)]);
  assert.deepEqual(replies.map(r => r.state), withdraw ? ["STOP", "STOP"] : ["REPLAN", "STOP"]);
  assert.equal(f.calls.length, 6);
  assert.equal(reads.report().remaining, withdraw ? 0 : 2);
  if (!withdraw) {
    for (const total of [7, 8]) {
      await reads.step(model.choose);
      assert.equal(f.calls.length, total);
    }
    assert.equal(reads.continuation(), undefined);
    assert.equal(reads.report().remaining, 0);
    assert.ok(reads.progress().unchecked.length);
    await reads.step(model.choose);
  }
  const count = withdraw ? 6 : 8;
  const modelCount = f.models.length;
  await f.replace();
  assert.ok(await session.confirmChange(session.pendingChange()!.version));
  assert.ok(allow());
  assert.equal((await reads.resume(item)).state, "STOP");
  assert.equal(reads.continuation(), undefined);
  assert.equal(reads.report().used.remote, count);
  assert.equal(reads.report().limits.remote, count);
  assert.equal(f.calls.length, count);
  assert.equal(f.models.length, modelCount);
});
