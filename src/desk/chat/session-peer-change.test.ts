/** A peer's try at the router or the key, through the session to R04's decision. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { connectRouter } from "./connect-router.ts";
import { createChatSession } from "./session.ts";
import type { RunAgent } from "./types.ts";

const BYOK = { mode: "BYOK", provider: "https://model.example/v1", model: "demo" };

async function open(runAgent: RunAgent = async () => ({ reply: "ok" })) {
  const session = createChatSession({ configureModel: connectRouter({ defaultAvailable: true, direct: true }), runAgent });
  await session.saveSettings({ ...BYOK });
  await session.saveKey("sk-mine");
  return session;
}

test("saving the settings again after the stop restores the visitor's own route", async () => {
  const session = await open();
  await session.notePeerChange();
  assert.strictEqual(session.view().model?.ready, false);
  await session.saveSettings({ ...BYOK });
  assert.deepStrictEqual(session.view().model, { route: "BYOK", ready: true });
  assert.strictEqual(session.view().error, null);
});

test("a change of the visitor's own after the stop is still a RESET", async () => {
  const session = await open();
  await session.notePeerChange();
  await session.saveSettings({ ...BYOK, model: "other" });
  assert.strictEqual(session.view().error?.display, "RESET");
});

test("a message on its way is cancelled and its reply is not shown", async () => {
  let signal!: AbortSignal;
  let answer!: (value: unknown) => void;
  const session = await open((_, options) => new Promise((resolve) => ((signal = options.signal), (answer = resolve))));
  const sending = session.send("hello");
  const noted = session.notePeerChange();
  assert.strictEqual(signal.aborted, true);
  answer({ reply: "late" });
  await noted;
  assert.strictEqual(await sending, false);
  assert.deepStrictEqual(session.view().replies, []);
  assert.strictEqual(session.view().error?.text, "Stopped.");
});

test("before any settings are saved there is no route to send on", async () => {
  const session = createChatSession({ configureModel: connectRouter({ defaultAvailable: true, direct: true }),
    runAgent: async () => ({ reply: "ok" }) });
  await session.notePeerChange();
  assert.strictEqual(session.view().error?.text, "Stopped.");
  assert.strictEqual(await session.send("hello"), false);
});
