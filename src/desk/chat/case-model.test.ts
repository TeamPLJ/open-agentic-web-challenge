import assert from "node:assert/strict";
import { test } from "node:test";
import { nextAction } from "../../runtime/engine/next-action.ts";
import { caseModel, proposal } from "./case-model.ts";
import { publicAgent } from "./run-agent.ts";
import { createChatSession } from "./session.ts";
import type { ChatSession } from "./types.ts";
import type { DeskNetwork } from "../executor/desk-network.ts";

const peer = "https://video.example/VIDEO";
const network: DeskNetwork = {
  start: "Intake", plannerInstructions: "Plan",
  delegate: (from, to) => from === "Intake" ? to === "Planner" : to === "Normalizer",
  allowedPeers: site => site === "VIDEO" ? [peer] : [],
  accepts: () => false,
};
const signal = new AbortController().signal;
const choice = { delegate: peer, clue: "URL", clueRef: "c1" };
const context: Parameters<ReturnType<typeof caseModel>["choose"]>[0] = {
  types: ["NCII"], remaining: 10, candidates: [], publicRefs: [], checks: [],
  history: [{ site: "VIDEO", sent: true, status: "EMPTY", ref: "private-history" }],
  clues: [{ site: "VIDEO", clue: "URL", clueRef: "c1", tried: [] }],
};

function model(answer: unknown) {
  const sent: string[] = [];
  const session: Pick<ChatSession, "askForLookup" | "showState"> = {
    askForLookup: async messages => {
      sent.push(JSON.stringify(messages));
      return { reply: JSON.stringify(answer) };
    },
    showState() { assert.fail(); },
  };
  return { ...caseModel(network, session, () => {}), sent };
}

test("R05 offers scoped actions only and derives the local harm type without exposing it", async () => {
  const agent = model(choice);
  assert.deepEqual(await agent.choose(context, signal),
    { site: "VIDEO", clueRef: "c1", clue: "URL", type: "NCII" });
  assert.match(agent.sent[0], /EMPTY/);
  assert.doesNotMatch(agent.sent[0], /NCII|private-history|remaining/);
  for (const bad of [{ ...choice, clueRef: "c2" }, { ...choice, candidateRef: "c1" },
    { ...choice, delegate: "Drafter" }, { ...choice, clue: "ACCOUNT" }, { ...choice, reply: "done" },
    { ...choice, type: "NCII" }, { ...choice, action: "submit" }, null, "ok"])
    await assert.rejects(model(bad).choose(context, signal));
});

test("R05 original clue allowlist cannot authorize a follow-up candidate or a different clue", () => {
  for (const change of [{ clueRef: "c2" }, { candidateRef: "c1" }, { clue: "PAST" }]) {
    const result = nextAction({ start: "Intake", agent: "Planner", instructions: "Plan", ready: true,
      browser: true, message: "", budgetAllowed: true, allowed: [peer], publicRefs: ["c1"],
      clueRefs: ["c1"], modelAnswer: { ...choice, ...change } });
    assert.deepEqual(result, { state: "INVALID", calls: 0 });
  }
});

test("the last verified result cannot direct a write or impersonate the next site's tool", async () => {
  const item = { status: "MATCH", site: "VIDEO", count: 1 } as const;
  const agent = model({ delegate: "Normalizer" });
  await agent.review(item, signal);
  assert.match(agent.sent[0], /MATCH/);
  await assert.rejects(model({ delegate: "submit" }).review(item, signal));
  await assert.rejects(model({ reply: "submitted" }).review(item, signal));
  await model({ reply: "hold" }).review({ ...item, count: 0, status: "EMPTY" }, signal);
});

test("one JSON fence is transport formatting, never authority for an unlisted action", async () => {
  const wrap = (s: string) => "\x60\x60\x60JSON\r\n" + s + "\r\n\x60\x60\x60";
  const ok = wrap(JSON.stringify(choice));
  const choose = (reply: string) => caseModel(network, {
    askForLookup: async () => ({ reply }), showState() { assert.fail(); },
  }, () => {}).choose(context, signal);
  assert.deepEqual(await choose(ok), { site: "VIDEO", clueRef: "c1", clue: "URL", type: "NCII" });
  for (const raw of ["text " + ok, ok + " text", ok + "\n" + ok, wrap('{"clue":"URL","clue":"URL"}'),
    wrap(JSON.stringify({ ...choice, clueRef: "c2" })), wrap(JSON.stringify({ ...choice, action: "submit" }))])
    await assert.rejects(choose(raw));
});

test("connected public guidance displays inline markup as text without delegating", async () => {
  const agent = publicAgent({ ...network, publicOptions: () => ({ supported: [], investigation: "", status: "" }) });
  const show = (reply: string) => agent({ agent: "Intake", message: "help" },
    { signal, callModel: async () => ({ reply }) });
  const reply = "Choose `New case` [Weave or Frame].";
  assert.deepEqual(await show(reply), { reply });
  for (const invalid of ['{"delegate":"Planner"', '{"reply":"hello"}{}', "```json\nbad\n```"])
    assert.deepEqual(await show(invalid), { state: "STOP", calls: 0 });
});

test("reject duplicate keys, unsupported fences and multiple answers", () => {
  for (const value of ['{"delegate":"x","delegate":"y"}', '{"reply":"hi"}{}', '~~~json{}~~~',
    '{"args":{"postId":"51","postId":"52"}}']) assert.throws(() => proposal(value));
  assert.deepEqual(proposal('{"reply":"Note: a:b"}'), { reply: "Note: a:b" });
});

test("public Intake delegates only the public message once and cannot perform lookups", async () => {
  const run = publicAgent(network);
  for (const response of [{ delegate: "Planner" }, { delegate: peer }, { reply: "ok", delegate: "Planner" }]) {
    const requests: string[] = [];
    const result = await run({ agent: "Intake", message: "help" }, { signal, callModel: async messages => {
      requests.push(messages[1].content);
      return { reply: JSON.stringify(requests.length === 1 ? response : { reply: "guided" }) };
    } });
    if (response.delegate === "Planner" && !response.reply) {
      assert.deepEqual(result, { reply: "guided" });
      assert.deepEqual(requests, ["help", "help"]);
    } else {
      assert.deepEqual(result, { state: "STOP", calls: 0 });
      assert.deepEqual(requests, ["help"]);
    }
  }
});

test("lookup is keyless before setup and cancelled on grant loss even when a reply arrives late", async t => {
  const session = createChatSession({ runAgent: publicAgent(network), configureModel: ({ settings }) =>
    ({ ...settings, route: "BYOK", ready: true }) });
  assert.deepEqual(await session.askForLookup([], signal), { state: "SETUP", calls: 0 });
  await session.saveSettings({ mode: "BYOK", provider: "https://model.example/v1", model: "fixture" });
  await session.saveKey("test-key");
  const stop = new AbortController();
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    stop.abort();
    assert.equal(init.signal?.aborted, true);
    return Response.json({ choices: [{ message: { content: "late" } }] });
  });
  assert.deepEqual(await session.askForLookup([], stop.signal), { state: "STOP", calls: 0 });
  assert.deepEqual(session.view().replies, []);
});

test("a malformed public model reply stops without a transport diagnosis", async () => {
  const result = await publicAgent(network)({ agent: "Intake", message: "help" },
    { signal, callModel: async () => ({ reply: "not JSON" }) });
  assert.deepEqual(result, { state: "STOP", calls: 0 });
});
