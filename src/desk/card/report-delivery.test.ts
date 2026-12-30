import assert from "node:assert/strict";
import { test } from "node:test";
import { planStatusCheck } from "../../runtime/recover/plan-status-check.ts";
import { settleStatusReply } from "../../runtime/recover/settle-status-reply.ts";
import { sendWrite } from "../write/send-write.ts";
import { mergeEntry, type Entry } from "./entry.ts";
import { reportCase } from "./report.ts";
import { describeDelivery, originalReport, reportReply } from "./report-delivery.ts";

const pair = { site: "VIDEO", requestId: "QV1" };
const attempt = { caseId: "C6", account: "U1", ...pair, target: "VIDEO/51", purpose: "REPORT" };
const entry: Entry = { ...pair, revision: 0, code: "UNKNOWN_OUTCOME" };
const receipt = { ...pair, revision: 1, code: "PENDING", receiptId: "RV1" };
const body = { requestId: "QV1", postId: "51", category: "NCII", formId: "Y1" };

test("a wrong receipt preserves the original number, a wrong attempt cannot supply one", async () => {
  const grantRecord = { caseId: "C6", grant: "G1", sites: ["VIDEO"], purposes: ["REPORT"], requestIds: [], active: true };
  const current = { ...attempt, action: "report", version: 1, reason: "NCII", answerVersion: 1,
    session: "S", origin: "video.example", grant: "G1" };
  const tab = { grantRecord, restored: false, current, remaining: 2, postVersion: 1, unresolved: [] };
  for (const response of [{...receipt, requestId:"QV2"}, {...receipt,site:"SOCIAL"}, null]) {
    const result = await sendWrite({ ...tab, body, attempted: false, active: true, approval: { once:true, binding: current, body } },
      { readTab: () => tab, reserve: () => ({ remaining:1 }), send: async () => response });
    assert.ok(result.state === "UNRESOLVED");
    assert.deepEqual(originalReport({ attempt, body, result }), { entry });
    assert.equal(originalReport({attempt: {...attempt, account:"U2"}, body, result}), undefined);
    assert.equal(originalReport({attempt, body: {...body, postId:"52"}, result}), undefined);
  }
});

test("only report status can close an unconfirmed attempt, late unknown cannot reopen it", () => {
  const final = { ...pair, code: "NOT_ACCEPTED_FINAL" };
  const waiting = reportReply(pair, {entry}, {...pair, code:"AWAITING_CLOSE", expiresAt:120000});
  const receiving = reportReply(pair, waiting, {...pair, code:"RECEIVING"});
  assert.equal(receiving?.progress, "RECEIVING");
  assert.equal(reportReply(pair, receiving, {...pair, code:"AWAITING_CLOSE", expiresAt:120000}), undefined);
  assert.equal(reportReply(pair, receiving, {code:"NOT_FOUND"}), receiving);
  assert.equal(reportReply(pair, receiving, {...final, receiptId:"RX"}), undefined);
  const done = reportReply(pair, receiving, final)!;
  assert.equal(done.entry.rejectCode, "NOT_ACCEPTED_FINAL");
  assert.deepEqual(mergeEntry([done.entry], entry), [done.entry]);
  assert.equal(reportReply(pair, done, receipt), undefined);
  assert.equal(mergeEntry([done.entry], receipt as Entry), undefined);
  assert.equal(reportReply(pair, {entry:receipt as Entry}, final), undefined);
  const sent = reportCase({caseId:"C6", entries:[done.entry], attempts:[attempt]}, [], []);
  assert.ok("report" in sent);
  assert.deepEqual(sent.report.sends?.REPORT, {sent:1, rejected:1, confirmed:0, unknown:0});
  for (const report of [true,false]) {
    const result = settleStatusReply({ history:"CHECKING", attempt, report, reply: final });
    assert.equal(result.history, report ? "NOT_ACCEPTED_FINAL" : "UNKNOWN");
    assert.equal(result.holdSubmit, !report);
  }
});

test("P09 receipt progression, duplicate, contradiction and a skipped transition", () => {
  const before = reportReply(pair, {entry}, receipt)!;
  assert.ok(before);
  const detail = {...receipt, revision:2, code:"NEED_INFO", service:"VIDEO", postId:"51", missing:["timeRange"]};
  const next = reportReply(pair, before, detail, body)!;
  assert.ok(next);
  assert.deepEqual(reportReply(pair, next, detail, body), next);
  assert.equal(reportReply(pair, next, {...detail, missing:["medium"]}, body), undefined);
  assert.equal(reportReply(pair, next, {...detail, postId:"52"}, body), undefined);
  assert.equal(reportReply(pair, next, {...receipt, revision:3, code:"RESOLVED"}), undefined);
  const done = reportReply(pair, next, {...receipt, revision:4, code:"RESOLVED"})!;
  assert.equal(done.entry.code, "RESOLVED");
  assert.equal(reportReply(pair, done, receipt), undefined);
  assert.equal(reportReply(pair, done, {...receipt,revision:5}), undefined);
  assert.equal(reportReply(pair, next, {...receipt, receiptId:"OTHER", revision:3}), undefined);
});

test("only an explicit one-time check may follow NEED_INFO or an outstanding issuance", () => {
  const plan = { ...attempt, account:"U1", requests:[pair], attempt, login:true, fresh:true,
    spent:[], retry:false, retries:0, newGrant:{ caseId:"C6", sites:["VIDEO"], purposes:["STATUS"],
      requestIds:["QV1"], active:true, grant:"G" } };
  for (const history of ["NEED_INFO", "AWAITING_CLOSE"] as const) {
    const input = {...plan, history, report:true};
    assert.equal("state" in planStatusCheck(input), true);
    assert.equal("action" in planStatusCheck({...input, manualFollowup:true}), true);
    assert.equal("action" in planStatusCheck({...input, manualFollowup:true, report:false}), false);
  }
  assert.equal("action" in planStatusCheck({...plan, report:true, history:"RECEIVING"}), true);
  assert.equal("state" in planStatusCheck({...plan, report:true, history:"NOT_ACCEPTED_FINAL"}), true);
});

test("R11 does not regress verified reports or restart an expired auto-check", () => {
  const waiting = { ...pair, code: "AWAITING_CLOSE", expiresAt: 120000 };
  for (const history of ["PENDING", "NEED_INFO", "RECEIVING"] as const) {
    for (const reply of history === "RECEIVING" ? [waiting] : [waiting, { ...pair, code: "RECEIVING" }, { ...pair, code: "NOT_ACCEPTED_FINAL" }])
      assert.deepEqual(settleStatusReply({ history, attempt, report: true, reply }), { history, autoCheck: false, holdSubmit: true });
  }
  for (const history of ["AWAITING_CLOSE", "NEED_INFO"] as const)
    assert.equal(settleStatusReply({ history, attempt, report: true, reply: receipt }).autoCheck, false);
  assert.equal(reportReply(pair, undefined, { ...receipt, revision: 2, code: "NEED_INFO", service: "VIDEO",
    postId: "51", missing: ["ageAtCreation"] }), undefined);
});

test("an attempt without a receipt stays unconfirmed even while the site is processing it", () => {
  for (const progress of [undefined, "RECEIVING", "AWAITING_CLOSE"] as const) {
    const text = describeDelivery({entry:{...pair, code:"UNKNOWN_OUTCOME", revision:0}, progress});
    assert.match(text, /Delivery unconfirmed.*Do not resend/);
    assert.doesNotMatch(text, /Receipt confirmed|Not sent/);
  }
});
