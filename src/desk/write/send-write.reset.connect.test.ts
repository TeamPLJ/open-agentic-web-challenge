/** R04's decision, through the chat session, to the write path's `reset` port. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { connectRouter } from "../chat/connect-router.ts";
import { createChatSession } from "../chat/session.ts";
import type { ChatSession } from "../chat/types.ts";
import { sendWrite, type ResetSignal, type TabOriginal, type WriteInput } from "./send-write.ts";

const BYOK = { mode: "BYOK", provider: "https://model.example/v1", model: "demo" };

const binding = {
  reason: "NCII", caseId: "C6", site: "VIDEO", account: "U1", origin: "video.example", session: "S1",
  grant: "G1", purpose: "REPORT", action: "report", target: "VIDEO/51", version: 1, answerVersion: 1,
};
const body = { postId: "51", formId: "Y1", category: "NCII", requestId: "QV1" };

async function open(): Promise<ChatSession> {
  const configureModel = connectRouter({ defaultAvailable: true, direct: true });
  const session = createChatSession({ configureModel, runAgent: async () => ({ reply: "ok" }) });
  await session.saveSettings({ ...BYOK });
  await session.saveKey("sk-first");
  assert.strictEqual(session.view().model?.ready, true);
  return session;
}

/** One approved report over `reset`, with a site that answers only when `reply` is given. */
function report(reset: ResetSignal, reply?: unknown) {
  const grantRecord = { caseId: "C6", sites: ["VIDEO"], grant: "G1", purposes: ["REPORT"], active: true, requestIds: [] };
  const input: WriteInput = {
    restored: false, grantRecord, postVersion: 1, approval: { once: true, binding, body }, body,
    active: true, current: binding, attempted: false, unresolved: [], remaining: 2,
  };
  const tab: TabOriginal = { restored: false, grantRecord, postVersion: 1, current: binding, unresolved: [], remaining: 2 };
  const log: string[] = [];
  const result = sendWrite(input, {
    reset,
    readTab: () => tab,
    reserve: () => (log.push("reserve"), { remaining: 1 }),
    send: () => (log.push("send"), reply === undefined ? new Promise<never>(() => {}) : Promise.resolve(reply)),
    cancel: async (requestId) => void log.push(`cancel:${requestId}`),
    invalidate: () => void log.push("invalidate"),
  });
  return { result, log };
}

const CHANGES: [string, (session: ChatSession) => unknown][] = [
  ["a new provider", (s) => s.saveSettings({ ...BYOK, provider: "https://other.example/v1" })],
  ["a new model", (s) => s.saveSettings({ ...BYOK, model: "other" })],
  ["a new key", (s) => s.saveKey("sk-second")],
  ["a removed key", (s) => s.saveKey("")],
  ["clearing the tab", (s) => s.clear()],
];

for (const [name, change] of CHANGES) {
  test(`${name} before the send makes no call`, async () => {
    const session = await open();
    const reset = session.resetSignal();
    await change(session);
    const { result, log } = report(reset);
    assert.deepStrictEqual(await result, { state: "STOP", attempted: false, calls: 0 });
    assert.deepStrictEqual(log, ["invalidate"]);
  });

  test(`${name} during the send cancels it and keeps the request number`, { timeout: 1000 }, async () => {
    const session = await open();
    const { result, log } = report(session.resetSignal());
    await change(session);
    const settled = await result;
    assert.ok(settled.state === "UNRESOLVED");
    assert.strictEqual(settled.requestId, "QV1");
    assert.strictEqual(settled.calls, 1);
    assert.deepStrictEqual(log, ["reserve", "send", "cancel:QV1", "invalidate"]);
  });
}

test("the signal fires as the change is saved, before R04 has answered", async () => {
  const session = await open();
  const reset = session.resetSignal();
  const saving = session.saveSettings({ ...BYOK, model: "other" });
  assert.strictEqual(reset.fired(), true);
  await saving;
});

test("saving the same settings and key again, or sending a message, does not fire it", async () => {
  const session = await open();
  const reset = session.resetSignal();
  await session.saveSettings({ ...BYOK });
  await session.saveKey("sk-first");
  await session.send("hello");
  assert.strictEqual(reset.fired(), false);
});

test("a write approved after the change goes out over the new connection", async () => {
  const session = await open();
  await session.saveKey("sk-second");
  await session.saveSettings({ ...BYOK });
  const { result, log } = report(session.resetSignal(), {
    site: "VIDEO", requestId: "QV1", receiptId: "RV1", code: "PENDING", revision: 1,
  });
  assert.strictEqual((await result).state, "SENT");
  assert.deepStrictEqual(log, ["reserve", "send"]);
});

test("a same-turn site response cannot override an already fired setting reset", async () => {
  const session = await open();
  const { result, log } = report(session.resetSignal(), {
    site: "VIDEO", requestId: "QV1", receiptId: "RV1", code: "PENDING", revision: 1,
  });
  await session.saveKey("sk-next");
  const settled = await result;
  assert.ok(settled.state === "UNRESOLVED");
  assert.equal(settled.requestId, "QV1");
  assert.deepEqual(log, ["reserve", "send", "cancel:QV1", "invalidate"]);
});
