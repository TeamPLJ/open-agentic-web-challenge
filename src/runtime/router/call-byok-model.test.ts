import assert from "node:assert/strict";
import { test } from "node:test";
import { callByokModel } from "./call-byok-model.ts";

const ROUTE = { route: "BYOK", provider: "https://model.example/v1", model: "demo", ready: true } as const;
const MESSAGES = [{ role: "user", content: "hello" }] as const;
const SETUP = { state: "SETUP", calls: 0 };
const readKey = () => "sk-marker";
/** These are about the request itself, so the visitor typed the address. */
const TYPED = { origin: "TYPED" } as const;

/** A fake fetch that answers every request the same way and records what was asked for. */
function fakeFetch(answer: () => Response) {
  const requests: { url: string; init: RequestInit }[] = [];
  const fetch = async (url: string | URL | Request, init: RequestInit = {}) => {
    requests.push({ url: String(url), init });
    return answer();
  };
  return { fetch, requests };
}

test("only the public guide can accept a single empty-argument call, never a case action", async () => {
  const name = "get_desk_options";
  const one = { id:"call_1", type:"function", function:{name, arguments:"{}"} };
  for (const list of [[one], [one, one], [{...one, id:readKey()}], [{...one, id:""}],
    [{...one, function:{name:"submit", arguments:"{}"}}], [{...one, function:{name, arguments:'{"site":"VIDEO"}'}}]]) {
    const { fetch, requests } = fakeFetch(() => Response.json({ choices:[{ message:{content:null,tool_calls:list} }] }));
    const result = await callByokModel(ROUTE, MESSAGES, readKey, fetch, TYPED, undefined, undefined, name);
    assert.deepEqual(result, list.length === 1 && list[0] === one
      ? { reply:"", guideCall:"call_1" } : {state:"STOP",calls:0});
    assert.deepEqual(await callByokModel(ROUTE, MESSAGES, readKey, fetch, TYPED), {state:"STOP",calls:0});
    assert.equal(JSON.parse(String(requests[1].init.body)).tools, undefined);
    assert.deepEqual(await callByokModel(ROUTE, MESSAGES, readKey, fetch, TYPED, undefined, undefined, "Planner.initial"),
      {state:"STOP",calls:0});
    assert.equal(JSON.parse(String(requests[2].init.body)).tools, undefined);
  }
});

test("empty public guide arguments and provider IDs with dots or colons stay scoped", async () => {
  const name = "get_desk_options";
  for (const [id, args, ok] of [
    ["call:0.1", "", true], ["call:0.1", " { } ", true],
    ["call\n2", "", false], ["call:0.1", "null", false], ["call:0.1", "[]", false],
    ["call:0.1", '{"site":"VIDEO"}', false], ["x".repeat(129), "", false],
  ] as const) {
    const one = { id, type: "function", function: { name, arguments: args } };
    const { fetch } = fakeFetch(() => Response.json({ choices: [{ message: { tool_calls: [one] } }] }));
    const actual = await callByokModel(ROUTE, MESSAGES, readKey, fetch, TYPED, undefined, undefined, name);
    assert.deepEqual(actual, ok ? { reply: "", guideCall: id } : { state: "STOP", calls: 0 });
    assert.deepEqual(await callByokModel(ROUTE, MESSAGES, readKey, fetch, TYPED), { state: "STOP", calls: 0 });
  }
});

/** How a browser reports a response that CORS does not let the page read. */
const corsFailure = () => {
  throw new TypeError("Failed to fetch");
};

test("a CORS failure stops at setup after the one request, with no detour", async () => {
  const { fetch, requests } = fakeFetch(corsFailure);
  assert.deepStrictEqual(await callByokModel(ROUTE, MESSAGES, readKey, fetch, TYPED), SETUP);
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
    assert.deepStrictEqual(await callByokModel(ROUTE, MESSAGES, readKey, fetch, TYPED), SETUP);
    assert.equal(requests.length, 1);
  });
}

const completion = { choices: [{ message: { role: "assistant", content: "hi" } }] };

test("an answer comes back as the reply, to the chosen model with the messages given", async () => {
  const { fetch, requests } = fakeFetch(answered(200, completion));
  assert.deepStrictEqual(await callByokModel(ROUTE, MESSAGES, readKey, fetch, TYPED), { reply: "hi" });
  assert.equal(requests[0]?.init.method, "POST");
  assert.deepStrictEqual(JSON.parse(String(requests[0]?.init.body)), { model: "demo", messages: MESSAGES });
});

for (const [name, answer] of [
  ["a server error", answered(500, completion)],
  ["a body that is not JSON", answered(200, "<html>")],
  ["a body with no reply in it", answered(200, { choices: [] })],
  ["a blank reply", answered(200, { choices: [{ message: { content: " " } }] })],
  ["a choices object posing as a list", answered(200, { choices: { 0: completion.choices[0] } })],
  ["a body that is null", answered(200, null)],
] as const) {
  test(`${name} stops after the one request`, async () => {
    const { fetch, requests } = fakeFetch(answer);
    assert.deepStrictEqual(await callByokModel(ROUTE, MESSAGES, readKey, fetch, TYPED), { state: "STOP", calls: 0 });
    assert.equal(requests.length, 1);
  });
}

test("a redirect is not followed and no cookie goes along", async () => {
  const { fetch, requests } = fakeFetch(corsFailure);
  await callByokModel(ROUTE, MESSAGES, readKey, fetch, TYPED);
  assert.equal(requests[0]?.init.redirect, "error");
  assert.equal(requests[0]?.init.credentials, "omit");
  assert.equal(requests[0]?.init.referrerPolicy, "no-referrer");
});

for (const [provider, url] of [
  ["model.example", "https://model.example/chat/completions"],
  ["https://model.example/v1/", "https://model.example/v1/chat/completions"],
  ["https://model.example/v1?tag=a", "https://model.example/v1/chat/completions?tag=a"],
] as const) {
  test(`the request for ${JSON.stringify(provider)} goes to the provider itself`, async () => {
    const { fetch, requests } = fakeFetch(answered(200, completion));
    await callByokModel({ ...ROUTE, provider }, MESSAGES, readKey, fetch, TYPED);
    assert.deepStrictEqual(
      requests.map((request) => request.url),
      [url],
    );
  });
}

test("a provider that is not an address stops at setup with no request", async () => {
  const { fetch, requests } = fakeFetch(answered(200, completion));
  assert.deepStrictEqual(await callByokModel({ ...ROUTE, provider: "https://" }, MESSAGES, readKey, fetch, TYPED), SETUP);
  assert.equal(requests.length, 0);
});

test("the key goes to the provider in the authorization header and nowhere else in the request", async () => {
  const { fetch, requests } = fakeFetch(answered(200, completion));
  await callByokModel(ROUTE, MESSAGES, readKey, fetch, TYPED);
  assert.deepStrictEqual(requests[0]?.init.headers, {
    authorization: "Bearer sk-marker",
    "content-type": "application/json",
  });
  const { headers: _, ...rest } = requests[0]!.init;
  assert.ok(!JSON.stringify([requests[0]!.url, rest]).includes("sk-marker"));
});

test("with no key held, no model is called", async () => {
  const { fetch, requests } = fakeFetch(answered(200, completion));
  assert.deepStrictEqual(await callByokModel(ROUTE, MESSAGES, () => undefined, fetch, TYPED), SETUP);
  assert.equal(requests.length, 0);
});

/** A real failure or an echoing provider may put the key in what it says. */
for (const [name, answer] of [
  [
    "a failure that names the request",
    () => {
      throw new TypeError("Failed to fetch with Bearer sk-marker");
    },
  ],
  ["a refusal that echoes the key", answered(401, { error: "bad key sk-marker" })],
  ["a server error that echoes the key", answered(500, "sk-marker")],
  ["an unreadable body with the key in it", answered(200, "sk-marker")],
  ["a completion that echoes the key", answered(200, { choices: [{ message: { content: "sk-marker" } }] })],
] as const) {
  test(`${name} leaves the key out of the result and the console`, async (context) => {
    const written: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug", "trace"] as const) {
      context.mock.method(console, method, (...args: unknown[]) => void written.push(args));
    }
    const result = await callByokModel(ROUTE, MESSAGES, readKey, fakeFetch(answer).fetch, TYPED);
    assert.ok("state" in result && result.calls === 0);
    assert.ok(!JSON.stringify(result).includes("sk-marker"));
    assert.deepStrictEqual(written, []);
  });
}

test("a key in the URL, model or public message is never sent", async () => {
  const { fetch, requests } = fakeFetch(answered(200, completion));
  const secret = readKey();
  await callByokModel({ ...ROUTE, provider: ROUTE.provider + "/" + secret }, MESSAGES, readKey, fetch, TYPED);
  await callByokModel({ ...ROUTE, model: secret }, MESSAGES, readKey, fetch, TYPED);
  await callByokModel(ROUTE, [{ role: "user", content: "my key " + secret }], readKey, fetch, TYPED);
  assert.equal(requests.length, 0);
});

for (const host of ["localhost:8080", "127.0.0.1", "[::1]:8080"]) {
  test(`plain HTTP to this machine is used: ${host}`, async () => {
    const { fetch, requests } = fakeFetch(answered(200, completion));
    const route = { ...ROUTE, provider: `http://${host}/v1` };
    assert.deepStrictEqual(await callByokModel(route, MESSAGES, readKey, fetch, TYPED), { reply: "hi" });
    assert.equal(requests.length, 1);
  });
}

for (const provider of [
  "http://model.example/v1",
  "http://localhost.example/v1",
  "http://127.0.0.1.example/v1",
  "http://192.168.0.2/v1",
  "ftp://model.example/v1",
]) {
  test(`no key is sent without encryption to another machine: ${provider}`, async () => {
    const { fetch, requests } = fakeFetch(answered(200, completion));
    assert.deepStrictEqual(await callByokModel({ ...ROUTE, provider }, MESSAGES, readKey, fetch, TYPED), SETUP);
    assert.equal(requests.length, 0);
  });
}

test("a signal given with the call cancels its request, which stops", async () => {
  const call = new AbortController();
  let given: AbortSignal | null | undefined;
  const fetch = async (_url: string | URL | Request, init: RequestInit = {}) => {
    given = init.signal;
    call.abort();
    throw new DOMException("aborted", "AbortError");
  };
  const result = await callByokModel(ROUTE, MESSAGES, readKey, fetch, TYPED, call.signal);
  assert.equal(given, call.signal);
  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
});

test("a call that is already cancelled sends nothing", async () => {
  const { fetch, requests } = fakeFetch(answered(200, completion));
  const result = await callByokModel(ROUTE, MESSAGES, readKey, fetch, TYPED, AbortSignal.abort());
  assert.deepStrictEqual(result, { state: "STOP", calls: 0 });
  assert.equal(requests.length, 0);
});

test("partial, refused, ambiguous and contradictory completions cannot answer or authorize a tool", async () => {
  const message = { role: "assistant", content: '{"reply":"status"}' };
  const tool = { content: null, tool_calls: [{ id:"tool", type:"function",
    function:{ name:"get_desk_options", arguments:"{}" } }] };
  for (const choices of [
    [{ finish_reason: "length", message }], [{ finish_reason: "content_filter", message }],
    [{ finish_reason: "tool_calls", message }], [{ finish_reason: null, message }],
    [{ message: { ...message, refusal: "no" } }], [{ message: { ...message, role: "user" } }],
    [{ message }, { message }], [{ finish_reason: "stop", message: tool }],
    [{ finish_reason: "length", message: tool }], [{ message: { ...message, function_call: {} } }],
  ]) {
    const { fetch, requests } = fakeFetch(() => Response.json({choices}));
    assert.deepEqual(await callByokModel(ROUTE, MESSAGES, readKey, fetch, TYPED, undefined,
      undefined, "get_desk_options"), { state: "STOP", calls: 0 });
    assert.equal(requests.length, 1);
  }
});

test("117 a single text part cannot smuggle a second answer or a tool",async()=>{
 const part={type:"text",text:"one answer"};
 for(const content of [[part],[part,part],[{...part,action:"send"}],[{...part,type:"image"}]]) {
   const {fetch}=fakeFetch(()=>Response.json({choices:[{message:{content}}]}));
   assert.deepEqual(await callByokModel(ROUTE,MESSAGES,readKey,fetch,TYPED),
     content.length===1 && content[0]===part ? {reply:part.text} : {state:"STOP",calls:0});
 }
});
