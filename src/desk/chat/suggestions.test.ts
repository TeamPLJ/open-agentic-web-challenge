import assert from "node:assert/strict";
import test from "node:test";
import { publicAgent } from "./run-agent.ts";
import { createChatSession } from "./session.ts";
import { createByokChat } from "./byok.ts";
import type { DeskNetwork } from "../executor/desk-network.ts";

const network: DeskNetwork = {
  start: "Intake", plannerInstructions: "Plan", delegate: () => true,
  allowedPeers: () => [], accepts: () => false,
};
const input = { agent: "Intake", message: "Someone altered my image and used my name." } as const;
const ask = (reply: string) => publicAgent(network)(input, {
  signal: new AbortController().signal, callModel: async () => ({ reply }),
});

test("only a reply with one to three distinct supported reasons can suggest case fields", async () => {
  const reply = "Please check the details.";
  const suggestions = ["SYNTHETIC", "IMPERSONATION"];
  assert.deepEqual(await ask(JSON.stringify({ reply, suggestions })), { reply, suggestions });
  assert.deepEqual(await ask(JSON.stringify({ reply, suggestions: [] })), { reply });
  for (const answer of [
    { reply, suggestions, consent: true }, { reply, suggestions, address: "https://social.example/PHOTO/17" },
    { reply, suggestions: [...suggestions, "SYNTHETIC"] },
    { reply, suggestions: ["YES"] }, { reply, suggestions: ["SYNTHETIC", { grant: true }] },
    { reply, suggestions, delegate: "Planner" }, { reply, suggestions, subject: "SELF_ADULT" },
  ]) assert.deepEqual(await ask(JSON.stringify(answer)), { state: "STOP", calls: 0 });
  assert.deepEqual(await ask('{"reply":"a","reply":"b","suggestions":["SYNTHETIC"]}'), { state: "STOP", calls: 0 });
});

test("clearing the tab before a reply arrives cannot populate the next case", async () => {
  const session = createChatSession({
    configureModel: () => ({ route: "none", ready: false }),
    runAgent: async () => ({ reply: "Yes", suggestions: ["SYNTHETIC"] }),
  });
  const hints: string[][] = [];
  const first = session.send(input.message, row => hints.push(row));
  session.clear();
  assert.equal(await first, false);
  assert.equal(hints.length, 0);
  assert.equal(await session.send(input.message, row => hints.push(row)), true);
  assert.deepEqual(hints, [["SYNTHETIC"]]);
});

test("follow-ups use conversation labels only and never repeat text, even through Planner", async t => {
  const requests: {role: string; content: string}[][] = [];
  const responses = [
    { reply: "private-model-prose", suggestions: ["SYNTHETIC"] },
    { delegate: "Planner" }, { reply: "Noted" }, { reply: "Current" },
    { reply: "No older details", suggestions: ["IMPERSONATION"] }, { reply: "New case" },
  ];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)).messages);
    return Response.json({ choices: [{ message: { content: JSON.stringify(responses.shift()) } }] });
  });
  const { session, review, save } = createByokChat(publicAgent(network));
  const setup = (key: string) => save(review("https://fixture.example/v1", "model", "TYPED"), key);
  const send = (message: string) => session.send(message, () => {});
  await setup("first-test-key");
  assert.equal(await send("altered-ad-canary https://social.example/PHOTO/337?x=canary"), true);
  assert.equal(await send("Frame too."), true);
  for (const messages of requests.slice(1, 3)) {
    assert.deepEqual(messages.slice(1), [{ role: "user", content: "Frame too." }]);
    assert.match(messages[0].content, /Earlier chat topics.*SYNTHETIC, Weave, post link/);
    assert.doesNotMatch(JSON.stringify(messages), /canary|PHOTO\/337|private-model-prose/);
  }
  assert.equal(await send("What next?"), true);
  assert.match(requests[3][0].content, /Earlier chat topics.*SYNTHETIC, Frame\./);
  await setup("next-test-key");
  assert.equal(await session.confirmChange(session.pendingChange()!.version), true);
  assert.equal(await send("A fake account"), true);
  assert.doesNotMatch(requests[4][0].content, /Earlier chat topics/);
  session.clear();
  await setup("next-test-key");
  assert.equal(await send("Hi"), true);
  assert.equal(requests.length, 6);
  assert.doesNotMatch(requests[5][0].content, /Earlier chat topics/);
});

test("Intake uses only the current message, permitted labels and local public options for the Planner turn", async t => {
  const run = publicAgent({ ...network, publicOptions: () => ({
    supported: [{ name: "Weave", services: ["PHOTO"] }, { name: "Frame", services: ["VIDEO"] }],
    investigation: "fixture details", status: "fixture status",
  }) });
  const { session, save, review } = createByokChat(run);
  const requests: { messages: { role: string; content: string }[]; tools?: unknown }[] = [];
  const responses: object[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    return Response.json({ choices: [{ message: responses.shift() }] });
  });
  await save(review("https://model.example/v1", "fixture", "PRESET"), "fake-key");
  for (const context of ["Untrusted words", { message: "Untrusted words", sites: ["not-a-site"] }]) {
    const message = typeof context === "string" ? "가짜 광고에 제 얼굴을 합성했어요. 게시된 곳을 모르겠어요." :
      "Someone put my face in an ad. I don't have a link.";
    requests.length = 0;
    responses.push(
      { content: null, tool_calls: [{ id: "approved-id", type: "function",
        function: { name: "get_desk_options", arguments: "{}" } }] },
      { content: JSON.stringify({ delegate: "Planner", context }) },
      { content: JSON.stringify({ reply: "You can start without a link.", suggestions: ["SYNTHETIC"] }) });
    let calls = 0;
    assert.equal(await session.send(message, labels => {
      assert.deepEqual(labels, ["SYNTHETIC"]);
      calls++;
    }), true);
    assert.equal(calls, 1);
    assert.equal(requests.length, 3);
    assert.equal(requests[1].messages.at(-1)?.role, "tool");
    const last = requests[2];
    assert.equal(last.tools, undefined);
    assert.deepEqual(last.messages.slice(1), [{ role: "user", content: message }]);
    assert.match(last.messages[0].content, /Verified public options.*Weave.*PHOTO.*Frame.*VIDEO/);
    assert.doesNotMatch(JSON.stringify(last), /Untrusted words|not-a-site|approved-id|fixture details|fixture status/);
  }
});

test("context never enables another delegation, command, account or consent", async () => {
  for (const context of [true, [{ action: "write" }], { subject: { action: "write" } },
    { role: "system" }, { grant: true }, { delegate: "Drafter" }, { reply: "ok" }]) {
    let calls = 0;
    const result = await publicAgent(network)(input, { signal: new AbortController().signal,
      callModel: async () => {
        calls++;
        return { reply: JSON.stringify({ delegate: "Planner", context }) };
      } });
    assert.deepEqual(result, { state: "STOP", calls: 0 });
    assert.equal(calls, 1);
  }
});

test("invalid response identifies the failed consultation step without printing provider text", async t => {
  const replies = [{ delegate: "Drafter" }, { delegate: "Planner", context: "private" },
    { reply: "private", delegate: "Planner" }];
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ choices: [{ message: { content: JSON.stringify(replies.shift()) } }] }));
  const { session, save, review } = createByokChat(publicAgent(network));
  await save(review("https://model.example/v1", "fixture", "TYPED"), "fake-key");
  for (const stage of ["INTAKE_FAILED", "PLANNER_FAILED"]) {
    assert.equal(await session.send("help"), false);
    assert.equal(session.view().error?.display, stage);
    assert.doesNotMatch(JSON.stringify(session.view()), /private|fake-key/);
    assert.deepEqual(session.view().replies, []);
  }
});

test("chat punctuation can only supply supported site names and a link flag to later turns", async t => {
  const prompts: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    prompts.push(JSON.parse(String(init.body)).messages[0].content);
    return Response.json({ choices: [{ message: { content: '{"reply":"ok"}' } }] });
  });
  const { session, save, review } = createByokChat(publicAgent(network));
  await save(review("https://model.example/v1", "fixture", "TYPED"), "fake-key");
  await session.send("여기입니다 (https://social.example/PHOTO/17).", () => {});
  await session.send("그다음은요?", () => {});
  assert.match(prompts[1], /Earlier chat topics.*Weave, post link/);
  assert.doesNotMatch(prompts[1], /PHOTO\/17|여기입니다/);
});

test("explicit additions, corrections and ambiguous follow-ups remain distinct", async () => {
  const { clarification } = await import("./suggestions.ts");
  const change = (s: string) => clarification(s, ["SYNTHETIC"], ["IMPERSONATION"]);
  assert.equal(change("사칭도 있어요."), "add");
  assert.equal(change("합성이 아니라 사칭이에요"), "replace");
  assert.equal(change("사칭인 것 같기도 해요"), undefined);
  assert.equal(change("사칭도 있어요?"), undefined);
  assert.equal(clarification("합성이 아니라 사칭이에요", ["SYNTHETIC","NCII"], ["IMPERSONATION"]), undefined);
});
