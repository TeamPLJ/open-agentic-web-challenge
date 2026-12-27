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
    runAgent: async (input, options) => {
      sent.push(input);
      return agent(input, options);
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

test("only the new reader gives the key saved last, and none for a blank one", async () => {
  const { session, configured } = open();
  await session.saveSettings({ ...BYOK });
  const readKey = configured[0]!.readKey;
  assert.strictEqual(readKey(), undefined);
  session.saveKey(" sk-second \n");
  assert.strictEqual(readKey(), undefined);
  const current = configured.at(-1)!.readKey;
  assert.strictEqual(current(), "sk-second");
  session.saveKey("  ");
  assert.strictEqual(current(), undefined);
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

/** R04 whose answers arrive when the test gives them, in any order. */
function held() {
  const answers: ((route: ModelRoute) => void)[] = [];
  const opened = open(() => new Promise<ModelRoute>((resolve) => answers.push(resolve)));
  return { ...opened, answers };
}

const DIRECT = { route: "direct", ready: true };
const NOT_READY = { route: "none", ready: false, state: "SETUP" };

test("an earlier R04 answer that comes last does not replace the later one", async () => {
  const { session, answers } = held();
  const first = session.saveSettings({ mode: "DEFAULT" });
  const second = session.saveSettings({ ...BYOK });
  answers[1]!(DIRECT);
  await second;
  answers[0]!(NOT_READY);
  await first;
  assert.deepStrictEqual(session.view().model, DIRECT);
  assert.strictEqual(session.view().error, null);
});

test("a key saved while the first save waits has R04 asked again", async () => {
  const { session, configured, answers } = held();
  const saved = session.saveSettings({ ...BYOK });
  const keyed = session.saveKey("sk-marker");
  assert.strictEqual(configured.length, 2);
  assert.deepStrictEqual(configured[1]!.settings, BYOK);
  assert.strictEqual(configured[1]!.readKey(), "sk-marker");
  answers[0]!(NOT_READY);
  answers[1]!(DIRECT);
  await Promise.all([saved, keyed]);
  assert.deepStrictEqual(session.view().model, DIRECT);
});

test("a key saved before any settings calls nothing", async () => {
  const { session, configured } = open();
  await session.saveKey("sk-marker");
  assert.deepStrictEqual(configured, []);
});

test("nothing is sent to R05 while a save waits for R04", async () => {
  const { session, sent, answers } = held();
  const saved = session.saveSettings({ ...BYOK });
  assert.strictEqual(await session.send("hello"), false);
  assert.deepStrictEqual(sent, []);
  assert.strictEqual(session.view().error?.display, "SETUP");
  answers[0]!(DIRECT);
  await saved;
  assert.strictEqual(session.view().error, null);
  assert.strictEqual(await session.send("hello"), true);
  assert.strictEqual(sent.length, 1);
});

/** A saved model and one message still waiting for R05. */
async function waiting() {
  let answer!: (value: unknown) => void;
  let fail!: (reason: unknown) => void;
  const opened = open(undefined, () => new Promise((resolve, reject) => ([answer, fail] = [resolve, reject])));
  await opened.session.saveSettings({ ...BYOK });
  const taken = opened.session.send("hello");
  return { ...opened, taken, answer: (value: unknown) => answer(value), fail: (reason: unknown) => fail(reason) };
}

for (const [name, settle] of [
  ["a reply", ({ answer }) => answer({ reply: "old" })],
  ["a state", ({ answer }) => answer({ state: "CYCLE" })],
  ["a failure", ({ fail }) => fail(new TypeError("Failed to fetch"))],
] as [string, (of: Awaited<ReturnType<typeof waiting>>) => void][]) {
  test(`${name} to a message sent under other settings is dropped`, async () => {
    const opened = await waiting();
    await opened.session.saveSettings({ ...BYOK, model: "other" });
    settle(opened);
    assert.strictEqual(await opened.taken, false);
    assert.deepStrictEqual(opened.session.view().replies, []);
    assert.strictEqual(opened.session.view().error?.display, "RESET");
  });
}

test("saving the same settings or a key again keeps the reply on its way", async () => {
  const { session, taken, answer } = await waiting();
  await session.saveSettings({ ...BYOK });
  await session.saveKey("sk-marker");
  answer({ reply: "kept" });
  assert.strictEqual(await taken, true);
  assert.deepStrictEqual(session.view().replies, ["kept"]);
});

test("a change of settings leaves the replies and the report already shown", async () => {
  const { session } = open();
  await session.saveSettings({ ...BYOK });
  await session.send("hello");
  session.showReport({ report: { counts: {}, items: [], receipts: [] }, deletionVerified: false });
  const { report } = session.view();
  await session.saveSettings({ mode: "DEFAULT" });
  assert.deepStrictEqual(session.view().replies, ["ok"]);
  assert.deepStrictEqual(session.view().report, report);
});

const ELSEWHERE = { ...BYOK, provider: "https://other.example/v1" };

test("another provider drops the key, and no earlier reader gives the next one", async () => {
  const { session, configured } = open();
  await session.saveSettings({ ...BYOK });
  await session.saveKey("sk-first");
  assert.strictEqual(session.view().keyHeld, true);
  await session.saveSettings(ELSEWHERE);
  assert.strictEqual(session.view().keyHeld, false);
  assert.strictEqual(configured.at(-1)!.readKey(), undefined);
  await session.saveKey("sk-second");
  assert.strictEqual(configured.at(-1)!.readKey(), undefined);
  assert.ok(await session.confirmChange(session.pendingChange()!.version));
  assert.strictEqual(configured.at(-1)!.readKey(), "sk-second");
  for (const { readKey, settings } of configured) {
    if (settings.provider === BYOK.provider) assert.strictEqual(readKey(), undefined);
  }
});

test("a model change invalidates old readers even when explicitly saving the same key", async () => {
  const { session, configured } = open();
  await session.saveSettings({ ...BYOK });
  await session.saveKey("sk-marker");
  const before = configured.at(-1)!.readKey;
  await session.saveSettings({ ...BYOK, model: "other" }, "sk-marker");
  assert.strictEqual(configured[0]!.readKey(), undefined);
  assert.strictEqual(before(), undefined);
  assert.ok(await session.confirmChange(session.pendingChange()!.version));
  assert.strictEqual(configured.at(-1)!.readKey(), "sk-marker");
  assert.strictEqual(session.view().keyHeld, true);
});

test("a mode change cannot silently reuse the key at either provider", async () => {
  const { session, configured } = open();
  await session.saveSettings({ ...BYOK });
  await session.saveKey("sk-marker");
  await session.saveSettings({ mode: "DEFAULT" });
  await session.saveSettings({ ...BYOK });
  assert.strictEqual(configured.at(-1)!.readKey(), undefined);
  await session.saveSettings({ mode: "DEFAULT" });
  await session.saveSettings(ELSEWHERE);
  assert.strictEqual(configured.at(-1)!.readKey(), undefined);
});

test("a key entered before the first provider is kept for it", async () => {
  const { session, configured } = open();
  await session.saveKey("sk-marker");
  await session.saveSettings({ ...BYOK });
  assert.strictEqual(configured[0]!.readKey(), "sk-marker");
});

for (const [name, settings] of [
  ["the model name", { ...BYOK, model: "sk-marker" }],
  ["the address", { ...BYOK, provider: "https://model.example/v1?key=sk-marker" }],
  ["another provider's address", { ...BYOK, provider: "https://other.example/sk-marker" }],
] as const) {
  test(`settings with the held key in ${name} are not given to R04`, async () => {
    const { session, configured } = open();
    await session.saveKey("sk-marker");
    await session.saveSettings(settings);
    assert.deepStrictEqual(configured, []);
    assert.strictEqual(session.view().error?.display, "STOP");
    assert.strictEqual(session.view().keyHeld, true);
  });
}

test("a key that turns out to be among the saved settings ends their use", async () => {
  const { session, configured, sent } = open();
  await session.saveSettings({ ...BYOK, model: "sk-marker" });
  await session.saveKey("sk-marker");
  assert.strictEqual(configured.length, 1);
  assert.strictEqual(session.view().error?.display, "STOP");
  assert.strictEqual(await session.send("hello"), false);
  assert.deepStrictEqual(sent, []);
});
