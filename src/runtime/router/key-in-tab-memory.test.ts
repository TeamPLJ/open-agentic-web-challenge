/** R04-03: the key from the tab session (D17) through the router to the one request. */

import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createChatSession } from "../../desk/chat/session.ts";
import type { ConfigureModel } from "../../desk/chat/types.ts";
import { callByokModel } from "./call-byok-model.ts";

const BYOK = { mode: "BYOK", provider: "https://model.example/v1", model: "demo" } as const;
const ROUTE = { route: "BYOK", provider: BYOK.provider, model: BYOK.model, ready: true } as const;
/** The key tests are about an address the visitor typed. */
const TYPED = { origin: "TYPED" } as const;

/** Records every write to the places that outlive the tab's memory. */
function fakeStores(context: TestContext) {
  const written: unknown[] = [];
  const storage = () => ({
    getItem: () => null,
    setItem: (...args: unknown[]) => void written.push(args),
    removeItem: () => {},
  });
  const cookies = Object.defineProperty({}, "cookie", { get: () => "", set: (value) => void written.push(value) });
  for (const [name, value] of Object.entries({ localStorage: storage(), sessionStorage: storage(), document: cookies })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    context.after(() => {
      if (before) Object.defineProperty(globalThis, name, before);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  return written;
}

/** A session over a fake R04 that keeps the reader it was given and answers as told. */
function open(answer: () => unknown = () => ({ route: "BYOK", ready: true })) {
  const readers: (() => string | undefined)[] = [];
  const configureModel = (({ readKey }) => {
    readers.push(readKey);
    return answer();
  }) as ConfigureModel;
  const session = createChatSession({ runAgent: async () => ({ reply: "ok" }), configureModel });
  return { session, readKey: () => readers.at(-1)!() };
}

function fakeFetch() {
  const requests: string[] = [];
  const fetch = async (url: string | URL | Request) => {
    requests.push(String(url));
    return new Response(JSON.stringify({ choices: [{ message: { content: "hi" } }] }));
  };
  return { fetch, requests };
}

test("a key entered in the tab is sent to the provider and written to no store", async (context) => {
  const written = fakeStores(context);
  const { session, readKey } = open();
  await session.saveKey("sk-marker");
  await session.saveSettings({ ...BYOK });
  const { fetch, requests } = fakeFetch();
  assert.deepStrictEqual(await callByokModel(ROUTE, [], readKey, fetch, TYPED), { reply: "hi" });
  assert.deepStrictEqual(requests, ["https://model.example/v1/chat/completions"]);
  assert.ok(!JSON.stringify(session.view()).includes("sk-marker"));
  session.clear();
  assert.deepStrictEqual(written, []);
});

test("after the tab is cleared there is no key and no model call", async () => {
  const { session, readKey } = open();
  await session.saveKey("sk-marker");
  await session.saveSettings({ ...BYOK });
  session.clear();
  const { fetch, requests } = fakeFetch();
  assert.deepStrictEqual(await callByokModel(ROUTE, [], readKey, fetch, TYPED), { state: "SETUP", calls: 0 });
  assert.deepStrictEqual(requests, []);
});

test("after R04 answers RESET there is no key and no model call", async () => {
  let reset = false;
  const { session, readKey } = open(() =>
    reset
      ? { state: "RESET", active: false, cleared: ["session", "grant", "approval", "key"], calls: 0 }
      : { route: "BYOK", ready: true },
  );
  await session.saveKey("sk-marker");
  await session.saveSettings({ ...BYOK });
  reset = true;
  await session.saveSettings({ ...BYOK, model: "other" });
  assert.equal(session.view().keyHeld, false);
  assert.equal(session.view().error?.display, "RESET");
  assert.strictEqual(await session.send("hello"), false);
  const { fetch, requests } = fakeFetch();
  assert.deepStrictEqual(await callByokModel(ROUTE, [], readKey, fetch, TYPED), { state: "SETUP", calls: 0 });
  assert.deepStrictEqual(requests, []);
});
