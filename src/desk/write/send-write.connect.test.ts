import assert from "node:assert/strict";
import { test } from "node:test";
import { updateCard } from "../card/update-card.ts";
import { sendWrite, type TabOriginal, type WriteInput } from "./send-write.ts";

// The caller puts `outcome` on the card as it is, and only when the call was made: a STOP has no
// outcome, so it is never counted as unknown.

const binding = {
  reason: "NCII", caseId: "C6", site: "VIDEO", account: "U1", origin: "video.example", session: "S1",
  grant: "G1", purpose: "REPORT", action: "report", target: "VIDEO/51", version: 1, answerVersion: 1,
};
const body = { postId: "51", formId: "Y1", category: "NCII", requestId: "QV1" };
const pair = { site: "VIDEO", requestId: "QV1" };

/** One report sent with `reply` as the site's answer, against a tab holding `unresolved`. */
function send(reply: unknown, unresolved: unknown[] = [], attempted = false) {
  const grantRecord = { caseId: "C6", sites: ["VIDEO"], grant: "G1", purposes: ["REPORT"], active: true, requestIds: [] };
  const input: WriteInput = {
    restored: false, grantRecord, postVersion: 1, approval: { once: true, binding, body }, body,
    active: true, current: binding, attempted, unresolved, remaining: 2,
  };
  const tab: TabOriginal = { restored: false, grantRecord, postVersion: 1, current: binding, unresolved, remaining: 2 };
  return sendWrite(input, { readTab: () => tab, reserve: () => ({ remaining: 1 }), send: async () => reply });
}

function put(outcome: object) {
  return updateCard({ caseId: "C6", accountVerified: true, entries: [], attempts: [pair], sites: ["VIDEO"], waiting: [], ...outcome });
}

const card = (...entries: unknown[]) => ({ caseId: "C6", entries, waiting: [], deletionVerified: false });

test("a confirmed receipt from the send becomes the card's receipt entry", async () => {
  const receipt = { ...pair, receiptId: "RV1", code: "PENDING", revision: 1 };
  const result = await send(receipt);
  assert.ok(result.state === "SENT");
  assert.deepStrictEqual(put(result.outcome), card(receipt));
});

test("another number's receipt stays UNKNOWN_OUTCOME on the card under the original number, and blocks a resend", async () => {
  const result = await send({ ...pair, requestId: "QV2", receiptId: "RV2", code: "PENDING", revision: 1 });
  assert.ok(result.state === "UNRESOLVED");
  assert.deepStrictEqual(put(result.outcome), card({ ...pair, code: "UNKNOWN_OUTCOME", revision: 0 }));
  assert.deepStrictEqual(await send(null, [result.attempt]), { state: "STOP", attempted: false, calls: 0 });
});

test("a rejection from the send stays on the card under its number, with its code", async () => {
  const result = await send({ code: "CONFLICT", stored: 0 });
  assert.ok(result.state === "SENT");
  assert.deepStrictEqual(put(result.outcome), { ...card({ ...pair, code: "REJECTED", rejectCode: "CONFLICT", revision: 0 }), state: "REJECTED", code: "CONFLICT", requests: [pair], write: false });
});

test("a stop before the call carries no outcome, even when the input says an attempt was made", async () => {
  assert.deepStrictEqual(await send(null, [], true), { state: "STOP", attempted: true, calls: 0 });
});
