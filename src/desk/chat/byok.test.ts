import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createByokChat, deskDestination } from "./byok.ts";
import { INTAKE_INSTRUCTIONS, runAgent } from "./run-agent.ts";

const provider = "https://provider.example/v1";
const destination = provider + "/chat/completions";
const model = "fixture-model";
const key = "fixture-secret";
const answer = () => Response.json({ choices: [{ message: { content: "Public answer" } }] });

function open(t: TestContext, response: () => Response | Promise<Response> = answer) {
  const calls: { url: string; init: RequestInit }[] = [];
  t.mock.method(globalThis, "fetch", (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return response();
  });
  const agent = t.mock.fn(runAgent);
  const chat = createByokChat(agent);
  const setup = (base = provider, name = model, token = key) =>
    chat.save(chat.review(base, name, "TYPED"), token);
  return { ...chat, calls, agent, setup };
}

test("an empty tab, legacy DEFAULT or separate settings/key injection cannot start Intake", async t => {
  const { session, calls, agent } = open(t);
  assert.equal(await session.send("public"), false);
  assert.equal(session.view().error?.display, "SETUP");
  await session.saveSettings({ mode: "DEFAULT" });
  assert.equal(session.view().error?.display, "SETUP");
  await session.saveSettings({ mode: "BYOK", provider, model });
  await session.saveKey(key);
  assert.equal(await session.send("public"), false);
  assert.equal(agent.mock.callCount(), 0);
  assert.equal(calls.length, 0);
});

test("only a direct HTTPS model base can be reviewed, including after URL normalization", () => {
  assert.equal(deskDestination("https://PROVIDER.example:443/v1/"), destination);
  for (const base of ["", "http://localhost/v1", "provider.example", "https://", "https:///other.example",
    "https://u:p@provider.example", "https://provider.example?key=private", "https://provider.example/#fragment",
    "https://desk.example", "https://social.example.:4441/v1", "https://VIDEO.example/mcp",
    "https://provider.example/mcp", "https://provider.example/%6dcp", "https://provider.example\\@evil.example",
    "https://provider.example/\nv1", destination]) {
    assert.equal(deskDestination(base), undefined, base);
  }
});

test("empty, injected and embedded keys or an incomplete pair never reach the model", async t => {
  const { session, calls, setup } = open(t);
  for (const [base, name, token] of [
    [provider, model, " "], [provider, model, "a\r\nX-Test: value"], [provider, key, key],
    [provider + "/" + key, model, key], ["", model, key], [provider, "", key], [provider, "bad\nmodel", key],
  ]) {
    await setup(base, name, token);
    assert.equal(await session.send("hello"), false);
    assert.equal(session.view().keyHeld, false);
  }
  assert.deepEqual(calls, []);
});

for (const origin of ["TYPED", "PRESET", "LINK", "QUERY", "PEER", undefined] as const) {
  test(`${origin}: confirm only the displayed destination, then use the first public reply`, async t => {
    const { session, calls, review, save } = open(t);
    const shown = review(provider, model, origin)!;
    assert.equal(shown.origin, origin);
    assert.equal(shown.destination, destination);
    assert.equal(await session.send("before"), false);
    await save(shown, key);
    assert.equal(calls.length, 0);
    assert.equal(await session.send("Public question"), true);
    assert.deepEqual(session.view().replies, ["Public answer"]);
    assert.equal(calls.length, 1);
    const { url, init } = calls[0]!;
    assert.equal(url, destination);
    assert.equal(init.method, "POST");
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "error");
    assert.equal(init.referrerPolicy, "no-referrer");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer " + key);
    const body = JSON.parse(String(init.body));
    assert.equal(body.model, model);
    assert.ok(body.messages[0].content.startsWith(INTAKE_INSTRUCTIONS));
    assert.deepEqual(body.messages.slice(1), [{ role: "user", content: "Public question" }]);
    assert.ok(!JSON.stringify([body, url, session.view()]).includes(key));
  });
}

test("a changed preview, peer override or clear cannot reuse a pending confirmation", async t => {
  const { session, review, save, setup, calls } = open(t);
  const first = review(provider, model, "PRESET");
  review("https://other.example", model, "TYPED");
  await save(first, key);
  assert.equal(await session.send("stale"), false);
  await setup();
  const sending = session.send("pending");
  await session.notePeerChange();
  assert.equal(await sending, false);
  assert.equal(session.view().error?.display, "STOP");
  assert.equal(await session.send("after peer override"), false);
  const saving = setup();
  session.clear();
  await saving;
  assert.equal(session.view().keyHeld, false);
  assert.equal(session.view().model, null);
  assert.deepEqual(calls, []);
});

test("each replacement needs a fresh save, never sends on save and uses only that pair", async t => {
  const { session, calls, review, save, setup } = open(t);
  await setup();
  for (const [base, name, token] of [
    [provider, model, "fixture-next"], [provider, "second", "fixture-next"],
    ["https://other.example", "second", "fixture-other"],
  ]) {
    const before = calls.length;
    const shown = review(base, name, "PRESET");
    assert.equal(await session.send("not approved"), false);
    await save(shown, token);
    assert.equal(calls.length, before);
    const pending = session.pendingChange();
    assert.ok(pending?.canConfirm);
    assert.equal(await session.send("before fresh consent"), false);
    assert.equal(await session.confirmChange(pending.version), true);
    assert.equal(calls.length, before);
    assert.equal(await session.send("approved"), true);
    assert.equal(calls.length, before + 1);
    const { url, init } = calls.at(-1)!;
    assert.equal(url, base + "/chat/completions");
    assert.equal(JSON.parse(String(init.body)).model, name);
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer " + token);
  }
  await setup(provider, model, " ");
  assert.equal(session.view().keyHeld, false);
  assert.equal(await session.send("blank replacement"), false);
  assert.equal(calls.length, 3);
});

test("changing the key during preset confirmation blocks both keys on the old call", async t => {
  const { session, review, save, calls } = open(t);
  await save(review(provider, model, "PRESET"), key);
  const pending = session.send("old message");
  const replacing = save(review(provider, model, "PRESET"), "fixture-replacement");
  assert.equal(await pending, false);
  await replacing;
  assert.equal(calls.length, 0);
  assert.equal(await session.send("old conversation"), false);
  assert.equal(await session.confirmChange(session.pendingChange()!.version), true);
  assert.equal(await session.send("new message"), true);
  assert.equal(calls.length, 1);
  assert.equal(new Headers(calls[0]!.init.headers).get("authorization"), "Bearer fixture-replacement");
  assert.ok(!String(calls[0]!.init.body).includes("old message"));
});

for (const [status, state, kind] of [
  [401, "SETUP", "REFUSED"], [403, "SETUP", "REFUSED"], [429, "STOP", "LIMIT"],
  [503, "STOP", "PROVIDER"], [200, "STOP", "RESPONSE"], [0, "SETUP", "DIRECT"],
] as const) {
  test(`provider failure ${status} records only a local category and never retries`, async t => {
    const { session, setup, calls } = open(t, () => {
      if (!status) throw new TypeError(key);
      return new Response(key, { status });
    });
    await setup();
    assert.equal(await session.send("public"), false);
    assert.equal(calls.length, 1);
    assert.equal(session.view().error?.display, state);
    assert.deepEqual(session.view().modelFailure, { attempted: true, kind });
    assert.ok(!JSON.stringify(session.view()).includes(key));
    session.clear();
    assert.equal(session.view().modelFailure, undefined);
  });
}

test("editing a saved destination aborts an in-flight reply before replacement is saved", async t => {
  let finish!: (r: Response) => void;
  const wait = new Promise<Response>(resolve => { finish = resolve; });
  const { session, save, review, calls } = open(t, () => wait);
  await save(review(provider, model, "PRESET"), key);
  const sending = session.send("public description");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1);
  review("https://replacement.example/v1", model, "TYPED");
  assert.equal(session.view().keyHeld, false);
  assert.equal(calls[0].init.signal?.aborted, true);
  finish(answer());
  assert.equal(await sending, false);
  assert.equal(session.view().replies.length, 0);
});

test("a 429 retains the route for a manual retry, honoring a visible Retry-After", async t => {
  const start = Date.UTC(2026, 11, 28);
  let now = start;
  t.mock.method(Date, "now", () => now);
  for (const header of [null, "30", new Date(start + 30_000).toUTCString()]) {
    now = start;
    let next = 0;
    const { session, setup, calls } = open(t, () =>
      next++ ? answer() : new Response("", { status: 429, headers: header ? { "Retry-After": header } : {} }));
    await setup();
    assert.equal(await session.send("question"), false);
    assert.equal(session.view().model?.ready, true);
    assert.equal(session.view().keyHeld, true);
    if (header) {
      assert.equal(session.view().modelFailure?.retryAt, now + 30_000);
      assert.equal(await session.send("question"), false);
      assert.equal((await session.askForLookup([], new AbortController().signal) as { state: string }).state, "STOP");
      now += 30_000;
    }
    assert.equal(calls.length, 1);
    assert.equal(await session.send("question"), true);
    assert.equal(calls.length, 2);
    assert.equal(session.view().modelFailure, undefined);
    assert.equal(session.pendingChange(), undefined);
  }
});

test("a refused credential is dropped and cannot be retried as a temporary limit", async t => {
  const { session, setup, calls } = open(t, () => new Response("", { status: 401 }));
  await setup();
  assert.equal(await session.send("question"), false);
  assert.equal(session.view().keyHeld, false);
  assert.equal(session.view().model?.ready, false);
  assert.equal(await session.send("question"), false);
  assert.equal(calls.length, 1);
});

test("OpenRouter requires an explicit upstream provider and never requests a fallback", async t => {
  const { review, save, session, calls } = open(t);
  const relay = "https://openrouter.ai/api/v1";
  const id = "vendor/fixture";
  for (const url of [relay + "/other", "https://api.openrouter.ai/v1", "https://openrouter.ai./api/v1",
      "https://api.otari.ai/api/v1", "https://eu.api.otari.ai/api/v1"]) {
    assert.equal(deskDestination(url), undefined);
  }
  for (const upstream of [undefined, "two providers", "a,b", key])
    assert.equal(review(relay, id, "TYPED", key, upstream), undefined);
  assert.equal(review(relay, "openrouter/auto", "TYPED", key, "vendor"), undefined);
  assert.equal(review(provider, id, "TYPED", key, "vendor"), undefined);
  const old = review(relay, id, "TYPED", key, "old");
  const choice = review(relay, id, "TYPED", key, "vendor");
  assert.ok(choice && old);
  await save(old, key);
  assert.equal(session.view().keyHeld, false);
  await save(choice, key);
  assert.equal(calls.length, 0);
  await session.askForLookup([{role:"user",content:"test"}], new AbortController().signal);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, relay + "/chat/completions");
  assert.deepEqual(JSON.parse(String(calls[0].init.body)).provider, {only:["vendor"], allow_fallbacks:false});
  assert.equal(new Headers(calls[0].init.headers).has("anthropic-dangerous-direct-browser-access"), false);
});

test("the direct browser header is limited to the exact Anthropic endpoint", async t => {
  const { setup, session, calls } = open(t);
  assert.equal(deskDestination("https://api.anthropic.com/v2"), undefined);
  await setup("https://api.anthropic.com/v1");
  await session.askForLookup([{role:"user",content:"test"}], new AbortController().signal);
  assert.equal(calls.length, 1);
  assert.equal(new Headers(calls[0].init.headers).get("anthropic-dangerous-direct-browser-access"), "true");
});
