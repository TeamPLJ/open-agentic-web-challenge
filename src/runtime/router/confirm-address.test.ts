import assert from "node:assert/strict";
import { test } from "node:test";
import { callByokModel, type ProviderAddress } from "./call-byok-model.ts";

const ROUTE = { route: "BYOK", provider: "https://model.example/v1", model: "demo", ready: true } as const;
const MESSAGES = [{ role: "user", content: "hello" }] as const;
const STOP = { state: "STOP", calls: 0 };
const readKey = () => "sk-marker";

/** A fake fetch that answers every request with a reply and records where it went. */
function fakeFetch() {
  const sent: string[] = [];
  const fetch = async (url: string | URL | Request) => {
    sent.push(String(url));
    return new Response(JSON.stringify({ choices: [{ message: { content: "hi" } }] }));
  };
  return { fetch, sent };
}

test("an address from a shared link that the visitor refuses stops with no key sent", async () => {
  const { fetch, sent } = fakeFetch();
  const address = { origin: "LINK", confirm: () => false } as const;
  assert.deepStrictEqual(await callByokModel(ROUTE, MESSAGES, readKey, fetch, address), STOP);
  assert.deepStrictEqual(sent, []);
});

test("an address the visitor typed is used without asking", async () => {
  const { fetch, sent } = fakeFetch();
  let asked = 0;
  const address = { origin: "TYPED", confirm: () => ((asked += 1), false) } as const;
  assert.deepStrictEqual(await callByokModel(ROUTE, MESSAGES, readKey, fetch, address), { reply: "hi" });
  assert.equal(asked, 0);
  assert.equal(sent.length, 1);
});

for (const [name, origin] of [
  ["a shared link", "LINK"],
  ["a provider preset", "PRESET"],
  ["a peer definition", "PEER"],
  ["a query string", "QUERY"],
  ["no stated origin", undefined],
  ["an origin this module does not know", "typed"],
] as const) {
  test(`an address with ${name} gets no key until the visitor confirms it`, async () => {
    const { fetch, sent } = fakeFetch();
    const asked: string[] = [];
    let answer!: (yes: boolean) => void;
    const confirm = (destination: string) => {
      asked.push(destination);
      return new Promise<boolean>((resolve) => (answer = resolve));
    };
    const address = { origin: origin as ProviderAddress["origin"], confirm };
    const called = callByokModel(ROUTE, MESSAGES, readKey, fetch, address);
    await new Promise(setImmediate);
    // What is shown is where the key would go.
    assert.deepStrictEqual(asked, ["https://model.example/v1/chat/completions"]);
    assert.deepStrictEqual(sent, []);
    answer(true);
    assert.deepStrictEqual(await called, { reply: "hi" });
    assert.deepStrictEqual(sent, ["https://model.example/v1/chat/completions"]);
  });
}

for (const [name, confirm] of [
  ["a confirmation that fails", () => Promise.reject(new Error("closed"))],
  ["a confirmation that throws", () => { throw new Error("closed"); }],
  ["an answer that is only truthy", () => "no" as unknown as boolean],
  ["no way to ask", undefined],
] as const) {
  test(`${name} sends no key to an external address`, async () => {
    const { fetch, sent } = fakeFetch();
    const address = { origin: "LINK", confirm: confirm as ProviderAddress["confirm"] } as const;
    assert.deepStrictEqual(await callByokModel(ROUTE, MESSAGES, readKey, fetch, address), STOP);
    assert.deepStrictEqual(sent, []);
  });
}

test("a call that says nothing about the address sends no key", async () => {
  const { fetch, sent } = fakeFetch();
  const call = callByokModel as (...args: unknown[]) => ReturnType<typeof callByokModel>;
  assert.deepStrictEqual(await call(ROUTE, MESSAGES, readKey, fetch), STOP);
  assert.deepStrictEqual(sent, []);
});

test("a key dropped while the visitor is asked is not sent", async () => {
  const { fetch, sent } = fakeFetch();
  let key: string | undefined = "sk-marker";
  const confirm = () => ((key = undefined), true);
  const result = await callByokModel(ROUTE, MESSAGES, () => key, fetch, { origin: "LINK", confirm });
  assert.deepStrictEqual(result, { state: "SETUP", calls: 0 });
  assert.deepStrictEqual(sent, []);
});

test("the key goes to the address that was confirmed, not one swapped in meanwhile", async () => {
  const { fetch, sent } = fakeFetch();
  const route: { -readonly [K in keyof typeof ROUTE]: string | boolean } = { ...ROUTE };
  const confirm = () => ((route.provider = "https://other.example"), true);
  await callByokModel(route as typeof ROUTE, MESSAGES, readKey, fetch, { origin: "LINK", confirm });
  assert.deepStrictEqual(sent, ["https://model.example/v1/chat/completions"]);
});

for (const [name, provider, key] of [
  ["no key held", ROUTE.provider, undefined],
  ["a provider that is not an address", "https://", "sk-marker"],
] as const) {
  test(`with ${name}, the visitor is not asked and nothing is sent`, async () => {
    const { fetch, sent } = fakeFetch();
    let asked = 0;
    const confirm = () => ((asked += 1), true);
    const result = await callByokModel({ ...ROUTE, provider }, MESSAGES, () => key, fetch, { confirm });
    assert.deepStrictEqual(result, { state: "SETUP", calls: 0 });
    assert.equal(asked, 0);
    assert.deepStrictEqual(sent, []);
  });
}
