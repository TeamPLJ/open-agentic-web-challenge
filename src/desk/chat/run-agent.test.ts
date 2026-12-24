import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { connectRouter } from "./connect-router.ts";
import { INTAKE_INSTRUCTIONS, runAgent } from "./run-agent.ts";
import { createChatSession } from "./session.ts";
import type { RunAgent } from "./types.ts";

const BYOK = { mode: "BYOK", provider: "https://model.example/v1", model: "demo" };
const DESTINATION = "https://model.example/v1/chat/completions";
const answer = (content: string) => Response.json({ choices: [{ message: { content } }] });

type Call = { url: string; init: RequestInit };

/** A ready tab over the real R04, with a provider that answers as `reply` says. */
async function open(t: TestContext, options: { agent?: RunAgent; reply?: (call: Call) => Response | Promise<Response> } = {}) {
  const calls: Call[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return options.reply ? options.reply({ url, init }) : answer("Noted.");
  });
  const session = createChatSession({ runAgent: options.agent ?? runAgent,
    configureModel: connectRouter({ defaultAvailable: false, direct: true }) });
  await session.saveSettings({ ...BYOK });
  await session.saveKey("sk-fake");
  return { session, calls };
}

const bodyOf = (call: Call) => JSON.parse(call.init.body as string);
const headersOf = (call: Call) => call.init.headers as Record<string, string>;

test("a message makes one request to the typed provider with the Intake instructions", async t => {
  const { session, calls } = await open(t);
  assert.equal(calls.length, 0);
  assert.equal(await session.send("Where do I start?"), true);
  assert.deepEqual(session.view().replies, ["Noted."]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, DESTINATION);
  assert.equal(headersOf(calls[0]!).authorization, "Bearer sk-fake");
  assert.equal(bodyOf(calls[0]!).model, "demo");
  const [system, user] = bodyOf(calls[0]!).messages;
  assert.equal(system.role, "system");
  assert.ok(system.content.startsWith(INTAKE_INSTRUCTIONS));
  assert.deepEqual(user, { role: "user", content: "Where do I start?" });
});

test("the Intake instructions are the published ones", () => {
  const network = JSON.parse(readFileSync(new URL("../../runtime/public/site/desk/desk.network.json", import.meta.url), "utf8"));
  assert.equal(INTAKE_INSTRUCTIONS, network.tools[0].instructions);
});

test("the agent gets no key, and every call it makes takes the caller's provider and model", async t => {
  let given: unknown;
  const { session, calls } = await open(t, { agent: async (_input, options) => {
    given = JSON.stringify(options);
    await options.callModel([{ role: "system", content: "parent" }]);
    return options.callModel([{ role: "system", content: "sub-agent" }]);
  } });
  await session.send("hello");
  assert.doesNotMatch(given as string, /sk-fake|readKey/);
  assert.deepEqual(calls.map(call => [call.url, bodyOf(call).model]), [[DESTINATION, "demo"], [DESTINATION, "demo"]]);
});

for (const [status, state] of [[401, "SETUP"], [500, "STOP"]] as const) {
  test(`after a ${status} the message stops with ${state} and nothing is asked again`, async t => {
    const results: unknown[] = [];
    const { session, calls } = await open(t, { reply: () => new Response("", { status }),
      agent: async (_input, options) => {
        results.push(await options.callModel([]));
        results.push(await options.callModel([]));
        return results[1];
      } });
    assert.equal(await session.send("hello"), false);
    assert.equal(calls.length, 1);
    assert.deepEqual(results, [{ state, calls: 0 }, { state, calls: 0 }]);
    assert.equal(session.view().error?.display, state);
    assert.deepEqual(session.view().replies, []);
  });
}

test("a change of model aborts the request on its way, drops its answer and ends the caller's calls", async t => {
  let arrived!: () => void, release!: () => void;
  const sent = new Promise<void>(resolve => { arrived = resolve; });
  const held = new Promise<void>(resolve => { release = resolve; });
  let call: (() => Promise<unknown>) | undefined;
  const { session, calls } = await open(t, {
    reply: async () => { arrived(); await held; return answer("late"); },
    agent: (input, options) => {
      call = () => options.callModel([]);
      return runAgent(input, options);
    } });
  const pending = session.send("hello");
  await sent;
  await session.saveSettings({ ...BYOK, model: "other" });
  assert.equal(calls[0]!.init.signal?.aborted, true);
  release();
  assert.equal(await pending, false);
  assert.deepEqual(session.view().replies, []);
  await session.saveSettings({ ...BYOK, model: "other" });
  await session.saveKey("sk-second");
  assert.deepEqual(await call!(), { state: "STOP", calls: 0 });
  assert.equal(calls.length, 1);
});

test("a finished message cannot call the model again", async t => {
  let call: (() => Promise<unknown>) | undefined;
  const { session, calls } = await open(t, { agent: async (input, options) => {
    call = () => options.callModel([]);
    return runAgent(input, options);
  } });
  await session.send("hello");
  assert.deepEqual(await call!(), { state: "STOP", calls: 0 });
  assert.equal(calls.length, 1);
});
