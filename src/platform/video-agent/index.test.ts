import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { planNextAction, type PlanInput } from "../../desk/planner/plan-next-action.ts";
import { selectVideoTool, solve, type VideoRuntime } from "./index.ts";

const definition = JSON.parse(readFileSync(new URL("./video.network.json", import.meta.url), "utf8"));
const agent = definition.tools[0];
const channel = { alias: "demo" };
const video = { service: "VIDEO", postId: "52" };
const lookup = { action: "lookup_profile", args: channel };
const openVideo = { action: "get_post_public", args: video };

function plan(overrides: Partial<PlanInput> = {}) {
  return planNextAction({
    site: "VIDEO", active: true, sites: ["VIDEO"], available: ["VIDEO"], remaining: 3,
    clue: "ACCOUNT", alias: "demo", purposes: ["ACCOUNT", "PUBLIC"], caseId: "C6", ...overrides,
  });
}

function runtime(overrides: Partial<VideoRuntime> = {}): VideoRuntime {
  return {
    agent, mcpUrl: "http://127.0.0.1:4312/mcp",
    available: ["lookup_profile", "get_post_public", "submit_hash", "protect"],
    current: () => true, propose: async () => lookup, ...overrides,
  };
}

// Original #25 cases use a shallow update, so #4 and #5 still have alias.
const original = { site: "VIDEO", action: "lookup_profile", alias: "demo" };
const unsupported = { code: "UNSUPPORTED" };
for (const [name, change, expected] of [
  ["channel", {}, lookup],
  ["wrong site", { site: "SOCIAL" }, unsupported],
  ["hash submission", { action: "submit_hash" }, unsupported],
  ["single video", { action: "get_post_public", service: "VIDEO", postId: "51" },
    { action: "get_post_public", args: { service: "VIDEO", postId: "51" } }],
  ["blank id", { action: "get_post_public", service: "VIDEO", postId: " " }, unsupported],
] as const) {
  test("original #25 fixture: " + name, () => {
    assert.deepEqual(solve({ ...original, ...change }), expected);
  });
}

test("D06 moves from the demo channel to video 52 without disclosing the previous clue", async () => {
  const seen: unknown[] = [];
  const model = runtime({ propose: async request => {
    seen.push(request);
    return "alias" in request.target ? lookup : openVideo;
  } });
  const first = plan();
  const next = plan({ clue: "URL", ...video });
  assert.deepEqual(first, { site: "VIDEO", purpose: "ACCOUNT", remaining: 3, ...channel });
  assert.deepEqual(next, { site: "VIDEO", purpose: "PUBLIC", remaining: 3, ...video });
  assert.deepEqual(await selectVideoTool(first, model), lookup);
  assert.deepEqual(await selectVideoTool(next, model), openVideo);
  assert.deepEqual(seen, [channel, video].map(target => ({
    instructions: agent.instructions, target, tools: ["lookup_profile", "get_post_public"],
  })));
});

test("invalid plans and unavailable authority stop before the proposal", async () => {
  let calls = 0;
  const invoke = (input: unknown, options: Partial<VideoRuntime> = {}) =>
    selectVideoTool(input, runtime({ ...options, propose: async () => { calls++; return lookup; } }));
  const goal = plan({ clue: "URL", ...video });
  for (const bad of [
    null, original, { ...plan(), site: "SOCIAL" }, { ...plan(), answer: "00:12" },
    plan({ alias: "@demo" }), plan({ alias: undefined }), { ...goal, ...channel },
    { ...goal, timestamp: 12 }, { ...goal, service: "PHOTO" }, { ...goal, postId: " " },
    { ...goal, postId: "052" }, { ...goal, postId: 52 }, { ...goal, remaining: 1.1 },
    { ...goal, action: "get_post_public" }, { ...goal, caseId: "C6" },
  ]) assert.deepEqual(await invoke(bad), { code: "INVALID_INPUT" });
  assert.deepEqual(await invoke({ ...goal, remaining: 0 }), { code: "OVER_BUDGET" });
  assert.deepEqual(await invoke(goal, { current: () => false }), { code: "DENIED" });
  for (const broken of [
    { ...agent, name: "SocialAgent" },
    { ...agent, tools: [{ ...agent.tools[0], url: "http://127.0.0.1:4311/mcp" }] },
    { ...agent, tools: [{ ...agent.tools[0], tools: ["protect"] }] },
  ]) assert.deepEqual(await invoke(goal, { agent: broken }), { code: "UNSUPPORTED", reason: "DEFINITION" });
  assert.deepEqual(await invoke(goal, { available: ["submit_hash"] }), { code: "UNSUPPORTED", reason: "NO_TOOL" });
  const noTool = { code: "UNSUPPORTED", reason: "NO_TOOL" };
  assert.deepEqual(await invoke(plan(), { available: ["get_post_public"] }), noTool);
  assert.deepEqual(await invoke(plan({ clue: "URL", ...video }), { available: ["lookup_profile"] }), noTool);
  assert.equal(calls, 0);
});

test("one case candidate cannot expand to a channel, another post, a timestamp or a write", async () => {
  const goal = plan({ clue: "URL", candidateRef: "A2",
    candidates: [{ candidate: "A2", key: ["C6", "VIDEO", "VIDEO", "52"] }] });
  assert.deepEqual(await selectVideoTool(goal, runtime({ propose: async () => openVideo })), openVideo);
  for (const bad of [
    lookup, { ...openVideo, args: { ...video, postId: "51" } },
    { ...openVideo, args: { ...video, service: "PHOTO" } },
    { ...openVideo, args: { ...video, ...channel } }, { ...openVideo, args: { ...video, timestamp: 12 } },
    { ...openVideo, action: "protect" }, { ...openVideo, action: "submit_hash" },
  ]) assert.deepEqual(await selectVideoTool(goal, runtime({ propose: async () => bad })), { code: "INVALID_PROPOSAL" });
});

test("a later target or withdrawal invalidates a pending channel proposal", async () => {
  let current = true;
  const pending = selectVideoTool(plan(), runtime({ current: () => current }));
  current = false;
  assert.deepEqual(await pending, { code: "DENIED" });
});

test("a declined selection and a model failure have different results", async () => {
  assert.deepEqual(await selectVideoTool(plan(), runtime({ propose: async () => null })),
    { code: "UNSUPPORTED", reason: "NO_PROPOSAL" });
  assert.deepEqual(await selectVideoTool(plan(), runtime({ propose: async () => { throw Error("offline"); } })),
    { code: "MODEL_FAILED" });
});
