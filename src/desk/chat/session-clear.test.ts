import assert from "node:assert/strict";
import { test } from "node:test";
import { createChatSession } from "./session.ts";
import type { ConfigureModel, ModelRoute, RunAgent } from "./types.ts";

const BYOK = { mode: "BYOK", provider: "https://model.example/v1", model: "demo" };
const EMPTY = { replies: [], error: null, report: null, model: null, keyHeld: false };
const REPORT = {
  counts: { READY: 1 },
  items: [{ target: "post-marker", outcome: "READY", reasonCode: "MATCH" }],
  receipts: [],
};

/** An answer that arrives when the test says so. */
function later<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** A session over fake R04 and R05 that records the readers of the key R04 was given. */
function open(runAgent: RunAgent = async () => ({ reply: "reply-marker" }), route?: () => Promise<ModelRoute>) {
  const readers: (() => string | undefined)[] = [];
  const configureModel: ConfigureModel = ({ readKey }) => {
    readers.push(readKey);
    return route ? route() : { route: "direct", ready: true };
  };
  return { session: createChatSession({ runAgent, configureModel }), readers };
}

test("clear leaves no reply, report, model or error, and readKey gives no key", async () => {
  const { session, readers } = open();
  session.saveKey("sk-marker");
  await session.saveSettings({ ...BYOK });
  await session.send("message-marker");
  session.showReport({ report: REPORT, deletionVerified: false });
  session.showState({ state: "REJECTED", code: "code-marker" });
  session.clear();
  assert.deepStrictEqual(session.view(), EMPTY);
  assert.strictEqual(readers[0]!(), undefined);
});

test("a reader of the key given before clear does not give a key saved after it", async () => {
  const { session, readers } = open();
  await session.saveSettings({ ...BYOK });
  session.clear();
  session.saveKey("sk-next");
  assert.strictEqual(readers[0]!(), undefined);
  await session.saveSettings({ ...BYOK });
  assert.strictEqual(readers[1]!(), "sk-next");
});

for (const [name, settle] of [
  ["a reply", (answer) => answer.resolve({ reply: "late-marker" })],
  ["a state", (answer) => answer.resolve({ state: "REJECTED", code: "late-marker" })],
  ["something unusable", (answer) => answer.resolve(undefined)],
  ["a failure", (answer) => answer.reject(new TypeError("Failed to fetch"))],
] as [string, (answer: ReturnType<typeof later>) => void][]) {
  test(`${name} from R05 that arrives after clear is not shown`, async () => {
    const answer = later();
    const { session } = open(() => answer.promise);
    await session.saveSettings({ ...BYOK });
    const sent = session.send("hello");
    session.clear();
    settle(answer);
    await sent;
    assert.deepStrictEqual(session.view(), EMPTY);
  });
}

for (const [name, settle] of [
  ["a ready route", (answer) => answer.resolve({ route: "direct", ready: true })],
  ["a route that is not ready", (answer) => answer.resolve({ route: "none", ready: false, state: "SETUP" })],
  ["something unusable", (answer) => answer.resolve({} as ModelRoute)],
  ["a failure", (answer) => answer.reject(new TypeError("Failed to fetch"))],
] as [string, (answer: ReturnType<typeof later<ModelRoute>>) => void][]) {
  test(`${name} from R04 that arrives after clear is not shown`, async () => {
    const answer = later<ModelRoute>();
    const { session } = open(undefined, () => answer.promise);
    const saved = session.saveSettings({ ...BYOK });
    session.clear();
    settle(answer);
    await saved;
    assert.deepStrictEqual(session.view(), EMPTY);
  });
}

test("the chat works again after clear", async () => {
  const { session } = open();
  await session.send("first");
  session.clear();
  await session.send("second");
  assert.deepStrictEqual(session.view(), { ...EMPTY, replies: ["reply-marker"] });
});

test("clear forgets the address, so a later failure does not speak of it", async () => {
  const { session } = open(async () => {
    throw new TypeError("Failed to fetch");
  });
  await session.saveSettings({ ...BYOK });
  session.clear();
  await session.send("hello");
  assert.deepStrictEqual(session.view().error, { display: "STOP", text: "Stopped." });
});
