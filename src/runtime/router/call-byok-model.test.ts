import assert from "node:assert/strict";
import { test } from "node:test";
import { callByokModel } from "./call-byok-model.ts";

const ROUTE = { route: "BYOK", provider: "https://model.example/v1", model: "demo", ready: true } as const;
const MESSAGES = [{ role: "user", content: "hello" }] as const;
const SETUP = { state: "SETUP", calls: 0 };

/** A fake fetch that answers every request the same way and records what was asked for. */
function fakeFetch(answer: () => Response) {
  const requests: { url: string; init: RequestInit }[] = [];
  const fetch = async (url: string | URL | Request, init: RequestInit = {}) => {
    requests.push({ url: String(url), init });
    return answer();
  };
  return { fetch, requests };
}

/** How a browser reports a response that CORS does not let the page read. */
const corsFailure = () => {
  throw new TypeError("Failed to fetch");
};

test("a CORS failure stops at setup after the one request, with no detour", async () => {
  const { fetch, requests } = fakeFetch(corsFailure);
  assert.deepStrictEqual(await callByokModel(ROUTE, MESSAGES, fetch), SETUP);
  assert.deepStrictEqual(
    requests.map(({ url }) => url),
    ["https://model.example/v1/chat/completions"],
  );
});

const answered = (status: number, body: unknown) => () =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

for (const status of [401, 403]) {
  test(`a ${status} refusal stops at setup after the one request`, async () => {
    const error = { type: "error", error: { type: "authentication_error" } };
    const { fetch, requests } = fakeFetch(answered(status, error));
    assert.deepStrictEqual(await callByokModel(ROUTE, MESSAGES, fetch), SETUP);
    assert.equal(requests.length, 1);
  });
}

const completion = { choices: [{ message: { role: "assistant", content: "hi" } }] };

test("an answer comes back as the reply, to the chosen model with the messages given", async () => {
  const { fetch, requests } = fakeFetch(answered(200, completion));
  assert.deepStrictEqual(await callByokModel(ROUTE, MESSAGES, fetch), { reply: "hi" });
  assert.equal(requests[0]?.init.method, "POST");
  assert.deepStrictEqual(JSON.parse(String(requests[0]?.init.body)), { model: "demo", messages: MESSAGES });
});

for (const [name, answer] of [
  ["a server error", answered(500, completion)],
  ["a body that is not JSON", answered(200, "<html>")],
  ["a body with no reply in it", answered(200, { choices: [] })],
  ["a body that is null", answered(200, null)],
] as const) {
  test(`${name} stops after the one request`, async () => {
    const { fetch, requests } = fakeFetch(answer);
    assert.deepStrictEqual(await callByokModel(ROUTE, MESSAGES, fetch), { state: "STOP", calls: 0 });
    assert.equal(requests.length, 1);
  });
}

test("a redirect is not followed and no cookie goes along", async () => {
  const { fetch, requests } = fakeFetch(corsFailure);
  await callByokModel(ROUTE, MESSAGES, fetch);
  assert.equal(requests[0]?.init.redirect, "error");
  assert.equal(requests[0]?.init.credentials, "omit");
});

for (const [provider, url] of [
  ["model.example", "https://model.example/chat/completions"],
  ["https://model.example/v1/", "https://model.example/v1/chat/completions"],
  ["https://model.example/v1?tag=a", "https://model.example/v1/chat/completions?tag=a"],
] as const) {
  test(`the request for ${JSON.stringify(provider)} goes to the provider itself`, async () => {
    const { fetch, requests } = fakeFetch(answered(200, completion));
    await callByokModel({ ...ROUTE, provider }, MESSAGES, fetch);
    assert.deepStrictEqual(
      requests.map((request) => request.url),
      [url],
    );
  });
}

test("a provider that is not an address stops at setup with no request", async () => {
  const { fetch, requests } = fakeFetch(answered(200, completion));
  assert.deepStrictEqual(await callByokModel({ ...ROUTE, provider: "https://" }, MESSAGES, fetch), SETUP);
  assert.equal(requests.length, 0);
});
