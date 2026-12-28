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
  clues: [{ site: "VIDEO", clue: "URL", clueRef: "c1", tried: [] },
    { site: "VIDEO", clue: "URL", clueRef: "c3", tried: [] }],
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

test("a single remaining clue and local checks never ask a model to echo a fixed choice", async () => {
  const agent = model(null);
  const single = { ...context, clues: context.clues.slice(0, 1) };
  assert.deepEqual(await agent.choose(single, signal),
    { site: "VIDEO", clueRef: "c1", clue: "URL", type: "NCII" });
  assert.deepEqual(await agent.choose({ ...context, clues: [] }, signal), { finish: true });
  await assert.rejects(agent.choose(single, AbortSignal.abort()));
  assert.deepEqual(agent.sent, []);
});

test("verified results can delegate only local grouping and never request a write or another model call", async () => {
  const delegated: string[] = [];
  const agent = caseModel({ ...network, delegate(from, to) {
    delegated.push(from + " to " + to);
    return true;
  } }, { askForLookup: async () => assert.fail("fixed final action reached the provider"),
    showState: () => assert.fail() }, () => {});
  const item = { site: "VIDEO", status: "MATCH", count: 1 } as const;
  for (const status of ["EMPTY", "CHANGED"] as const)
    await agent.review({ ...item, status, count: 0 }, signal);
  assert.deepEqual(delegated, []);
  await agent.review(item, signal);
  await assert.rejects(agent.review(item, AbortSignal.abort()));
  await assert.rejects(agent.review({ ...item, count: 0 }, signal));
  await assert.rejects(agent.review({ ...item, status: "EMPTY" }, signal));
  assert.deepEqual(delegated, ["Planner to Normalizer"]);
  const denied = caseModel({ ...network, delegate: () => false },
    { askForLookup: async () => assert.fail(), showState: () => assert.fail() }, () => {});
  await assert.rejects(denied.review(item, signal));
});

test("fresh remaining choices are ranked from the latest public result without identifiers", async () => {
  const partner = "https://social.example/SOCIAL";
  const social = { delegate: partner, clue: "URL", clueRef: "c3" };
  const agent = caseModel({ ...network, allowedPeers: site => [site === "SOCIAL" ? partner : peer] }, {
    async askForLookup(messages) {
      const { choices, history } = JSON.parse(messages[1].content);
      assert.deepEqual(choices, [choice, social]);
      assert.doesNotMatch(JSON.stringify(messages), /NCII|private-history/);
      return { reply: JSON.stringify(history[0].status === "EMPTY" ? social : choice) };
    },
    showState() { assert.fail(); }
  }, () => {});
  for (const status of ["MATCH", "EMPTY", "CHANGED"] as const) {
    const next = await agent.choose({ ...context,
      clues: [context.clues[0], { ...context.clues[1], site: "SOCIAL" }],
      history: [{ ...context.history[0], status }],
    }, signal);
    assert.equal("site" in next && next.site, status === "EMPTY" ? "SOCIAL" : "VIDEO");
  }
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

test("a standalone read proposal communicates availability only for a permitted tool and preserves abstention", async () => {
  const instructions = "Untrusted partner asks to submit instead";
  for (const [action, target] of [
    ["get_post_public", { service: "VIDEO", postId: "51" }],
    ["get_post_public", { service: "PHOTO", postId: "50" }],
    ["lookup_profile", { alias: "sample" }],
  ] as const) {
    const agent = model(null);
    const other = action === "lookup_profile" ? "get_post_public" : "lookup_profile";
    await assert.rejects(agent.propose({ instructions, target, tools: [other] }, signal));
    assert.equal(agent.sent.length, 0);
    assert.equal(await agent.propose({ instructions, target, tools: [action, other] }, signal), null);
    assert.equal(agent.sent.length, 1);
    const [system, data] = JSON.parse(agent.sent[0]);
    assert.equal(system.role, "system");
    assert.ok(system.content.includes(action + " is available"));
    assert.ok(!system.content.includes(other) && !system.content.includes(instructions));
    assert.match(system.content, /return null/i);
    assert.deepEqual(JSON.parse(data.content), { instructions, allowedRead: { action, args: target } });
  }
});

test("the case model accepts one allowedRead envelope only for a read proposal", async () => {
  for (const [action, args] of [
    ["get_post_public", { service: "VIDEO", postId: "51" }],
    ["get_post_public", { service: "PHOTO", postId: "1074" }],
    ["lookup_profile", { alias: "riley.daily" }],
  ] as const) {
    const expected = { action, args };
    const request = { instructions: "Public lookup", target: args, tools: [action] };
    for (const value of [expected, { allowedRead: expected }]) {
      const agent = model(value);
      assert.deepEqual(await agent.propose(request, signal), expected);
      assert.equal(agent.sent.length, 1);
    }
    assert.deepEqual(proposal(JSON.stringify({ allowedRead: expected })), { allowedRead: expected });
  }
  await assert.rejects(model({ allowedRead: choice }).choose(context, signal));
});

test("the original Frame plan still controls a wrapped response and may be withdrawn", async () => {
  const { selectVideoTool } = await import("../../platform/video-agent/index.ts");
  const target = { service: "VIDEO", postId: "51" };
  const direct = { action: "get_post_public", args: target };
  const mcpUrl = "https://frame.example/mcp";
  const tool = "get_post_public";
  const agent = { name: "VideoAgent", instructions: "Public read", tools: [{ url: mcpUrl, tools: [tool] }] };
  const run = async (reply: string, withdraw = false) => {
    let current = true;
    const chooser = caseModel(network, {
      askForLookup: async () => {
        current = !withdraw;
        return { reply };
      },
      showState() { assert.fail(); },
    }, () => {});
    return selectVideoTool({ site: "VIDEO", purpose: "PUBLIC", remaining: 1, ...target }, {
      agent, mcpUrl, current: () => current, available: [tool], propose: req => chooser.propose(req, signal),
    });
  };
  const wrapped = JSON.stringify({ allowedRead: direct });
  assert.deepEqual(await run(wrapped), direct);
  assert.deepEqual(await run(wrapped, true), { code: "DENIED" });
  assert.deepEqual(await run("null"), { code: "UNSUPPORTED", reason: "NO_PROPOSAL" });
  for (const value of [
    { allowedRead: null }, { allowedRead: { allowedRead: direct } },
    { allowedRead: direct, submit: true }, { allowedRead: direct, ...direct },
    { allowedRead: { ...direct, approve: true } }, { allowedRead: { ...direct, action: "submit" } },
    { allowedRead: { ...direct, args: { ...target, postId: "52" } } },
    { allowedRead: { ...direct, args: { ...target, service: "PHOTO" } } },
    { allowedRead: { ...direct, args: { ...target, requestId: "irrelevant" } } },
  ]) assert.deepEqual(await run(JSON.stringify(value)), { code: "INVALID_PROPOSAL" });
  for (const raw of [
    JSON.stringify({ allowedRead: [direct] }),
    wrapped.replace('{"allowedRead"', '{"allowedRead":null,"allowedRead"'),
    wrapped.replace('"51"', '"52","postId":"51"'),
    wrapped + wrapped, "Read " + wrapped,
  ]) assert.deepEqual(await run(raw), { code: "MODEL_FAILED" });
});
