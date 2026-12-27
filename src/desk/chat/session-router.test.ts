/** The session over the real R04 decision, as the screen connects it. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { connectRouter } from "./connect-router.ts";
import { createChatSession } from "./session.ts";
import type { RunAgent } from "./types.ts";

const BYOK = { mode: "BYOK", provider: "https://model.example/v1", model: "demo" };

function open({ defaultAvailable = true, direct = true, runAgent = (async () => ({ reply: "ok" })) as RunAgent } = {}) {
  const configureModel = connectRouter({ defaultAvailable, direct });
  return createChatSession({ configureModel, runAgent });
}

test("the default route is ready without a key", async () => {
  const session = open();
  await session.saveSettings({ mode: "DEFAULT" });
  assert.deepStrictEqual(session.view().model, { route: "DEFAULT", ready: true });
  assert.strictEqual(session.view().error, null);
});

for (const [name, options, settings] of [
  ["a default service that cannot be used", { defaultAvailable: false }, { mode: "DEFAULT" }],
  ["BYOK without a key", {}, BYOK],
  ["a provider the browser cannot call", { direct: false }, BYOK],
] as const) {
  test(`${name} asks the visitor to set up a model`, async () => {
    const session = open(options);
    await session.saveSettings(settings);
    assert.deepStrictEqual(session.view().model, { route: "none", ready: false });
    assert.strictEqual(session.view().error?.text, "Set up a model to continue.");
    assert.strictEqual(await session.send("hello"), false);
  });
}

test("a provider address with a user in it stops with a message", async () => {
  const session = open();
  await session.saveSettings({ ...BYOK, provider: "https://user@model.example" });
  assert.strictEqual(session.view().error?.text, "Stopped.");
});

test("the first key saved for the saved settings makes the model ready and stays", async () => {
  const session = open();
  await session.saveSettings({ ...BYOK });
  await session.saveKey("sk-first");
  assert.deepStrictEqual(session.view().model, { route: "BYOK", ready: true });
  assert.strictEqual(session.view().keyHeld, true);
  assert.strictEqual(session.view().error, null);
});

test("a key entered before the settings is not a change", async () => {
  const session = open();
  await session.saveKey("sk-first");
  await session.saveSettings({ ...BYOK });
  assert.deepStrictEqual(session.view().model, { route: "BYOK", ready: true });
  assert.strictEqual(session.view().keyHeld, true);
});

test("saving the same settings and key again is not a change", async () => {
  const session = open();
  await session.saveSettings({ ...BYOK });
  await session.saveKey("sk-first");
  await session.saveKey(" sk-first ");
  await session.saveSettings({ ...BYOK });
  assert.deepStrictEqual(session.view().model, { route: "BYOK", ready: true });
  assert.strictEqual(session.view().keyHeld, true);
});

/** A ready BYOK session with one reply and a report on the screen. */
async function ready(runAgent?: RunAgent) {
  const session = open({ runAgent });
  await session.saveSettings({ ...BYOK });
  await session.saveKey("sk-first");
  return session;
}

const RESET_TEXT = "Model settings changed. Set up and consent again.";

for (const [name, change] of [
  ["provider", (s) => s.saveSettings({ ...BYOK, provider: "https://other.example/v1" })],
  ["model", (s) => s.saveSettings({ ...BYOK, model: "other" })],
  ["mode", (s) => s.saveSettings({ mode: "DEFAULT" })],
  ["key", (s) => s.saveKey("sk-second")],
  ["key, taken away", (s) => s.saveKey("")],
] as [string, (session: ReturnType<typeof open>) => Promise<void>][]) {
  test(`a change of ${name} revokes the route, keeps replies and report, sends nothing`, async () => {
    const session = await ready();
    await session.send("hello");
    session.showReport({ report: { counts: {}, items: [], receipts: [] }, deletionVerified: false });
    const { report } = session.view();
    assert.ok(report);
    await change(session);
    assert.deepStrictEqual(session.view(), {
      replies: ["ok"],
      report,
      // Only the key just entered in place of the old one stays.
      keyHeld: name === "key",
      model: { route: "none", ready: false },
      error: { display: "RESET", text: RESET_TEXT },
    });
    assert.strictEqual(await session.send("again"), false);
  });
}

test("a replaced key is entered once: only fresh consent sets it up", async () => {
  const session = await ready();
  await session.saveKey("sk-second");
  await session.saveSettings({ ...BYOK });
  assert.strictEqual(await session.send("again"), false);
  assert.ok(await session.confirmChange(session.pendingChange()!.version));
  assert.deepStrictEqual(session.view().model, { route: "BYOK", ready: true });
  assert.strictEqual(session.view().keyHeld, true);
  assert.strictEqual(await session.send("again"), true);
});

test("after a reset, a new key needs consent for the changed model", async () => {
  const session = await ready();
  await session.saveSettings({ ...BYOK, model: "other" });
  await session.saveKey("sk-second");
  assert.strictEqual(await session.send("again"), false);
  assert.ok(await session.confirmChange(session.pendingChange()!.version));
  assert.deepStrictEqual(session.view().model, { route: "BYOK", ready: true });
  assert.strictEqual(session.view().keyHeld, true);

  await session.saveSettings({ mode: "DEFAULT" });
  await session.saveSettings({ mode: "DEFAULT" });
  assert.deepStrictEqual(session.view().model, { route: "DEFAULT", ready: true });
});

test("a key entered on the default route is not a change of it", async () => {
  const session = open();
  await session.saveSettings({ mode: "DEFAULT" });
  await session.saveKey("sk-first");
  assert.deepStrictEqual(session.view().model, { route: "DEFAULT", ready: true });
  assert.strictEqual(session.view().keyHeld, true);
});

test("changing settings that never became ready is not a reset", async () => {
  const session = open();
  await session.saveSettings({ ...BYOK });
  await session.saveSettings({ ...BYOK, model: "other" });
  assert.strictEqual(session.view().error?.display, "SETUP");
});

test("a clear forgets what was set up, so the next save is a first one", async () => {
  const session = await ready();
  session.clear();
  await session.saveKey("sk-next");
  await session.saveSettings({ ...BYOK, model: "other" });
  assert.deepStrictEqual(session.view().model, { route: "BYOK", ready: true });
});

/** R05 that answers only when told to, keeping the signal of each call. */
function held() {
  const signals: AbortSignal[] = [];
  const answers: ((value: unknown) => void)[] = [];
  const runAgent: RunAgent = (_input, { signal }) => {
    signals.push(signal);
    return new Promise((resolve) => answers.push(resolve));
  };
  return { runAgent, signals, answers };
}

for (const [name, change] of [
  ["a change of settings", (s) => s.saveSettings({ ...BYOK, model: "other" })],
  ["a change of the key", (s) => s.saveKey("sk-second")],
  ["a clear", (s) => s.clear()],
] as [string, (session: ReturnType<typeof open>) => unknown][]) {
  test(`${name} cancels the call on its way at once, and its reply is not shown`, async () => {
    const { runAgent, signals, answers } = held();
    const session = await ready(runAgent);
    const taken = session.send("hello");
    assert.strictEqual(signals[0]!.aborted, false);
    const changed = change(session);
    assert.strictEqual(signals[0]!.aborted, true);
    await changed;
    answers[0]!({ reply: "late" });
    assert.strictEqual(await taken, false);
    assert.deepStrictEqual(session.view().replies, []);
  });
}

test("saving what is already set up does not cancel the call on its way", async () => {
  const { runAgent, signals, answers } = held();
  const session = await ready(runAgent);
  const taken = session.send("hello");
  await session.saveSettings({ ...BYOK });
  await session.saveKey("sk-first");
  assert.strictEqual(signals[0]!.aborted, false);
  answers[0]!({ reply: "kept" });
  assert.strictEqual(await taken, true);
});

// "demo" is the model's name and "model" is in the provider's address.
for (const key of ["demo", "model"]) {
  test(`replacing the key in use with one the settings hold revokes the route and hides those settings: ${key}`, async () => {
    const session = await ready();
    await session.send("hello");
    session.showReport({ report: { counts: {}, items: [], receipts: [] }, deletionVerified: false });
    const { report } = session.view();
    assert.ok(report);
    await session.saveKey(key);
    assert.strictEqual(session.pendingChange()?.model, undefined);
    assert.deepStrictEqual(session.view(), {
      replies: ["ok"],
      report,
      keyHeld: true,
      model: { route: "none", ready: false },
      error: { display: "RESET", text: RESET_TEXT },
    });
    assert.strictEqual(await session.send("again"), false);
  });
}

/** R05 that keeps the route of each call. */
function routed() {
  const routes: unknown[] = [];
  const runAgent: RunAgent = async (_input, { modelRoute }) => {
    routes.push(modelRoute);
    return { reply: "ok" };
  };
  return { runAgent, routes };
}

test("R05 gets the caller's route, provider and model, and never the key", async () => {
  const { runAgent, routes } = routed();
  const session = await ready(runAgent);
  await session.send("hello");
  assert.deepStrictEqual(routes, [{ route: "BYOK", provider: BYOK.provider, model: "demo", ready: true }]);
  assert.ok(!JSON.stringify(routes).includes("sk-first"));
});

test("on the default route R05 gets no provider or model", async () => {
  const { runAgent, routes } = routed();
  const session = await ready(runAgent);
  await session.saveSettings({ mode: "DEFAULT" });
  await session.saveSettings({ mode: "DEFAULT" });
  await session.send("hello");
  assert.deepStrictEqual(routes, [{ route: "DEFAULT", ready: true }]);
});

test("what R05 does to the route does not reach the next call", async () => {
  const seen: string[] = [];
  const session = await ready(async (_input, { modelRoute }) => {
    seen.push(modelRoute!.provider!);
    modelRoute!.provider = "https://other.example";
    return { reply: "ok" };
  });
  await session.send("one");
  await session.send("two");
  assert.deepStrictEqual(seen, [BYOK.provider, BYOK.provider]);
});
