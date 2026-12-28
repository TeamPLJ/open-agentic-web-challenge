import assert from "node:assert/strict";
import { test } from "node:test";
import { settleStatusReply } from "../../../runtime/recover/settle-status-reply.ts";
import { readReceipt } from "../../card/entry.ts";
import { cancellationReceipt, cancellationWait } from "./protection-panel.ts";

test("a parsable cancellation receipt cannot override the resolver or another attempt", () => {
  const receipt = { site: "SOCIAL", requestId: "QC1", receiptId: "RC1", revision: 1, code: "RESOLVED" };
  const reply = { ...receipt, registration: "G1", enabled: false };
  assert.deepEqual(readReceipt(reply), receipt);
  const settled = settleStatusReply({ history: "UNKNOWN", registration: "G2", reply });
  assert.equal(settled.history, "UNKNOWN");
  assert.equal(cancellationReceipt(settled.history, reply), undefined);
  assert.equal(cancellationWait(settled.history), "Result unconfirmed. Do not resend.");
  assert.equal(cancellationWait("PENDING"), "Cancellation pending. Do not resend.");
  assert.equal(cancellationReceipt("AWAITING_CLOSE", reply), undefined);
  assert.equal(cancellationReceipt("DECLINED", reply), undefined);
  for (const code of ["RESOLVED", "DECLINED", "PENDING"] as const)
    assert.deepEqual(cancellationReceipt(code, { ...reply, code }), { ...receipt, code });
});
