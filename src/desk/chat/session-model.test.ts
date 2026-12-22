import assert from "node:assert/strict";
import { test } from "node:test";
import { createChatSession } from "./session.ts";
import type { ConfigureModel, ModelRoute, RunAgent } from "./types.ts";

const BYOK = { mode: "BYOK", provider: "https://model.example/v1", model: "demo" };
const CORS = /allows direct calls from a browser \(CORS\)/;

/** A session over fake R04 and R05 that records what each was given. */
function open(route: () => unknown = () => ({ route: "direct", ready: true }), agent: RunAgent = async () => ({ reply: "ok" })) {
  const configured: Parameters<ConfigureModel>[0][] = [];
  const sent: unknown[] = [];
  const session = createChatSession({
    configureModel: async (input) => {
      configured.push(input);
      return route() as ModelRoute;
    },
    runAgent: async (input) => {
      sent.push(input);
      return agent(input);
    },
  });
  return { session, configured, sent };
}

const offline: RunAgent = async () => {
  throw new TypeError("Failed to fetch");
};

test("R04 gets the settings and a reader of the key, never the key itself", async () => {
  const { session, configured } = open();
  session.saveKey("sk-marker");
  await session.saveSettings({ ...BYOK });
  assert.deepStrictEqual(configured[0]?.settings, BYOK);
  assert.strictEqual(configured[0]?.readKey(), "sk-marker");
  assert.deepStrictEqual(session.view().model, { route: "direct", ready: true });
  assert.strictEqual(session.view().error, null);
  assert.ok(!JSON.stringify(session.view()).includes("sk-marker"));
});

test("the reader gives the key saved last, and none for a blank one", async () => {
  const { session, configured } = open();
  await session.saveSettings({ ...BYOK });
  const readKey = configured[0]!.readKey;
  assert.strictEqual(readKey(), undefined);
  session.saveKey(" sk-second \n");
  assert.strictEqual(readKey(), "sk-second");
  session.saveKey("  ");
  assert.strictEqual(readKey(), undefined);
});

test("settings that carry a key are not given to R04", async () => {
  const { session, configured } = open();
  await session.saveSettings({ mode: "BYOK", key: "marker" });
  assert.deepStrictEqual(configured, []);
  assert.notStrictEqual(session.view().error, null);
  assert.strictEqual(session.view().model, null);
});

test("a route that is not ready shows an error, and nothing is sent to R05", async () => {
  const { session, sent } = open(() => ({ route: "none", ready: false, state: "SETUP" }));
  await session.saveSettings({ mode: "DEFAULT" });
  assert.deepStrictEqual(session.view().model, { route: "none", ready: false });
  assert.notStrictEqual(session.view().error, null);
  await session.send("hello");
  assert.deepStrictEqual(sent, []);
  assert.notStrictEqual(session.view().error, null);
});

for (const [name, answer] of [
  ["nothing", () => undefined],
  ["no ready", () => ({ route: "direct" })],
  ["ready as a string", () => ({ route: "direct", ready: "true" })],
  ["an error", () => Promise.reject(new Error("broken"))],
] as const) {
  test(`R04 answering ${name} leaves no model and shows an error`, async () => {
    const { session } = open(answer);
    await session.saveSettings({ mode: "DEFAULT" });
    assert.strictEqual(session.view().model, null);
    assert.notStrictEqual(session.view().error, null);
  });
}

test("a failed call to the visitor's own address mentions CORS", async () => {
  const { session } = open(undefined, offline);
  await session.saveSettings({ ...BYOK });
  await session.send("hello");
  assert.match(session.view().error!.text, CORS);
});

test("R04 failing on the visitor's own address mentions CORS", async () => {
  const { session } = open(() => Promise.reject(new TypeError("Failed to fetch")));
  await session.saveSettings({ ...BYOK });
  assert.match(session.view().error!.text, CORS);
});

test("a failed call on the default route does not mention CORS", async () => {
  const { session } = open(undefined, offline);
  await session.saveSettings({ mode: "DEFAULT" });
  await session.send("hello");
  assert.doesNotMatch(session.view().error!.text, CORS);
});
