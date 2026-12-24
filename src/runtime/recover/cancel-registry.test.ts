import assert from "node:assert/strict";
import { test } from "node:test";
import { Registry } from "../../platform/registry/store.ts";
import { isCancelContext, isCancelReply } from "../read/cancel-reply.ts";
import { settleStatusReply } from "./settle-status-reply.ts";

test("an expired unused reservation needs QC final then fresh QP; a received one never expires into a refusal", () => {
  let now = 1000;
  const registry = new Registry("VIDEO", () => now);
  const checked = new Set<string>();
  const { account, caseId, site, session, epoch, space } = {
    account: "U1", caseId: "C6", site: "VIDEO", session: "S1", epoch: 3, space: 1,
  } as const;
  const enrolled = registry.submit(account, { kind: "PROTECT", ref: "T1", requestId: "QP1" });
  assert.ok("reply" in enrolled && "registration" in enrolled.reply);
  const { registration, requestId: protectionRequestId, receiptId: protectionReceiptId } = enrolled.reply;
  const pinned = { account, site, caseId, session, epoch, space, registration };
  const viewer = { ...pinned, role: "VIEWER" as const, owner: account };
  const scope = { ...pinned, protectionRequestId, protectionReceiptId, cancelRequestId: "QC1" };
  const attempt = { account, site, caseId, purpose: "CANCEL", target: registration, requestId: "QC1" };
  const initial = registry.cancelContext(account, "QP1", checked)!.view;
  const reservation = registry.reserveCancel(account, { ref: registration, requestId: "QC1" }, initial.version)!;
  now = reservation.view.expiresAt;
  const before = registry.cancelContext(account, "QP1", checked)!.view;
  assert.equal(before.pending, true);
  assert.equal(registry.status(account, "QC1").code, "AWAITING_CLOSE");
  assert.equal(registry.expireCancel(account, "QC1"), true);
  const reply = registry.status(account, "QC1");
  assert.ok(isCancelReply(reply, scope, viewer));
  assert.equal(reply.code, "CANCEL_NOT_PROCESSED_FINAL");
  const input = { attempt, scope, account, registration, protectionRequestId, protectionReceiptId, viewer,
    history: "UNKNOWN" as const, cancelSequence: 4, contextSequence: 5, reply };
  assert.equal(settleStatusReply(input).holdCancel, true);
  checked.add("QC1");
  const after = registry.cancelContext(account, "QP1", checked)!.view;
  assert.ok(after.version > before.version);
  const currentViewer = { ...viewer, version: after.version };
  assert.ok(isCancelContext(after, scope, currentViewer));
  assert.equal(settleStatusReply({ ...input, currentViewer, current: initial }).holdCancel, true);
  assert.equal(settleStatusReply({ ...input, currentViewer, current: after }).holdCancel, false);

  const pair = { requestId: "QC2", ref: registration };
  const second = registry.reserveCancel(account, pair, after.version)!;
  registry.receiveCancel(account, { kind: "CANCEL", ...pair }, second.generation, () => "UNKNOWN");
  now = second.view.expiresAt + 1;
  assert.equal(registry.expireCancel(account, "QC2"), false);
  const latest = registry.cancelContext(account, "QP1", checked)!.view;
  assert.equal(latest.pending, true);
  const changed = { ...viewer, version: latest.version };
  assert.equal(settleStatusReply({ ...input, currentViewer: changed, current: after }).holdCancel, true);
  assert.equal(settleStatusReply({ ...input, currentViewer: changed, current: latest }).holdCancel, true);
  const unresolved = settleStatusReply({ ...input, scope: { ...scope, cancelRequestId: "QC2" },
    attempt: { ...attempt, requestId: "QC2" }, currentViewer: changed, current: latest,
    reply: registry.status(account, "QC2") });
  assert.equal(unresolved.holdCancel, true);
  assert.equal(unresolved.rejection, undefined);
});
