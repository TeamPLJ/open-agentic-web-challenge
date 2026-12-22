import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { planNextAction, type PlanInput } from "../../desk/planner/plan-next-action.ts";
import { selectSocialTool, solve, type SocialRuntime } from "./index.ts";

const definition = JSON.parse(readFileSync(new URL("./social.network.json", import.meta.url), "utf8"));
const agent = definition.tools[0];
const account = { alias: "demo" };
const photo = { service: "PHOTO", postId: "17" };
const profile = { service: "PROFILE", postId: "17" };
const lookup = { action: "lookup_profile", args: account };
const openPhoto = { action: "get_post_public", args: photo };

function plan(overrides: Partial<PlanInput> = {}) {
  return planNextAction({
    site: "SOCIAL", active: true, sites: ["SOCIAL"], available: ["SOCIAL"],
    clue: "ACCOUNT", alias: "demo", purposes: ["ACCOUNT", "PUBLIC"], remaining: 3,
    caseId: "C6", ...overrides,
  });
}
function runtime(overrides: Partial<SocialRuntime> = {}): SocialRuntime {
  return {
    agent, mcpUrl: "http://127.0.0.1:4311/mcp",
    available: ["lookup_profile", "get_post_public", "submit_hash"],
    current: () => true,
    propose: async () => lookup,
    ...overrides,
  };
}

// Preserve the original #24 values separately from the new purpose-based flow.
const original = { site: "SOCIAL", action: "get_post_public", ...profile, version: 2 };
const unsupported = { code: "UNSUPPORTED" };
for (const [name, change, expected] of [
  ["profile", {}, { action: "get_post_public", args: profile }],
  ["wrong service", { service: "VIDEO" }, unsupported],
  ["wrong site", { site: "VIDEO" }, unsupported],
  ["alias only", { action: "lookup_profile", alias: "demo" }, lookup],
  ["blank id", { postId: " " }, unsupported],
] as const) {
  test("original #24 fixture: " + name, () => {
    assert.deepEqual(solve({ ...original, ...change }), expected);
  });
}

test("D06 gives a goal, the agent sees just the public target and permitted tools", async () => {
  const goal = plan();
  assert.deepEqual(goal, { site: "SOCIAL", purpose: "ACCOUNT", remaining: 3, alias: "demo" });
  let received;
  const result = await selectSocialTool(goal, runtime({
    available: ["lookup_profile", "protect"],
    propose: async request => { received = request; return lookup; },
  }));
  assert.deepEqual(received, { instructions: agent.instructions, target: account, tools: ["lookup_profile"] });
  assert.deepEqual(result, lookup);
  assert.deepEqual(goal, { site: "SOCIAL", purpose: "ACCOUNT", remaining: 3, alias: "demo" });
});

test("D06 candidate references keep PROFILE/17 separate from PHOTO/17 even in parallel", async () => {
  const candidates = [
    { candidate: "A1", key: ["C6", "SOCIAL", "PROFILE", "17"] },
    { candidate: "A2", key: ["C6", "SOCIAL", "PHOTO", "17"] },
  ];
  const follow = (candidateRef: string) => plan({ clue: "URL", candidates, candidateRef, alias: undefined });
  let resolve!: (proposal: unknown) => void;
  const pending = new Promise<unknown>(done => { resolve = done; });
  const first = selectSocialTool(follow("A1"), runtime({ propose: () => pending }));
  const second = await selectSocialTool(follow("A2"), runtime({ propose: async () => openPhoto }));
  resolve({ action: "get_post_public", args: profile });
  assert.deepEqual(second, openPhoto);
  for (const args of [profile, { ...photo, postId: "18" }, { ...photo, caseId: "C6" }]) {
    assert.deepEqual(await selectSocialTool(follow("A2"), runtime({
      propose: async () => ({ action: "get_post_public", args }),
    })), { code: "INVALID_PROPOSAL" });
  }
  assert.deepEqual(await first, { action: "get_post_public", args: profile });
  assert.deepEqual(await selectSocialTool(follow("A1"), runtime({ propose: async () => openPhoto })),
    { code: "INVALID_PROPOSAL" });
});

test("bad input, expired authority, wrong definition and missing tools never invoke the model", async () => {
  let calls = 0;
  const invoke = (input: unknown, options: Partial<SocialRuntime> = {}) =>
    selectSocialTool(input, runtime({ ...options, propose: async () => { calls++; return lookup; } }));
  for (const bad of [
    null, plan({ alias: undefined }), plan({ alias: "@demo" }), plan({ clue: "URL" }),
    plan({ clue: "URL", service: "VIDEO", postId: "17" }),
    plan({ clue: "URL", service: "PHOTO", postId: "017" }),
    { ...plan(), action: "lookup_profile" }, { ...plan(), ...photo },
    { ...plan(), site: "VIDEO" }, { ...plan(), remaining: "3" }, { ...plan(), caseId: "C6" },
  ]) assert.deepEqual(await invoke(bad), { code: "INVALID_INPUT" });
  assert.deepEqual(await invoke({ ...plan(), remaining: 0 }), { code: "OVER_BUDGET" });
  assert.deepEqual(await invoke(plan(), { current: () => false }), { code: "DENIED" });
  for (const broken of [
    null, { ...agent, name: "VideoAgent" }, { ...agent, instructions: "" }, { ...agent, tools: [] },
    { ...agent, tools: [{ ...agent.tools[0], url: "https://other.example/mcp" }] },
    ...[["search_user"], ["submit_hash"], ["lookup_profile", "lookup_profile"]].map(tools =>
      ({ ...agent, tools: [{ ...agent.tools[0], tools }] })),
  ]) assert.deepEqual(await invoke(plan(), { agent: broken }), { code: "UNSUPPORTED", reason: "DEFINITION" });
  assert.deepEqual(await invoke(plan(), { available: ["protect"] }), { code: "UNSUPPORTED", reason: "NO_TOOL" });
  const noTool = { code: "UNSUPPORTED", reason: "NO_TOOL" };
  assert.deepEqual(await invoke(plan(), { available: ["get_post_public"] }), noTool);
  assert.deepEqual(await invoke(plan({ clue: "URL", ...photo }), { available: ["lookup_profile"] }), noTool);
  assert.equal(calls, 0);
});

test("never repair a proposal that adds data, changes the target or requests a write", async () => {
  for (const bad of [
    undefined, { ...lookup, caseId: "C6" }, { ...lookup, args: { ...account, caseId: "C6" } },
    { ...lookup, args: { alias: "tide" } }, { action: "submit_hash", args: account }, openPhoto,
  ]) {
    const result = await selectSocialTool(plan(), runtime({ propose: async () => bad }));
    assert.deepEqual(result, { code: "INVALID_PROPOSAL" });
  }
});

test("mutating the model's copy cannot remove a permitted tool", async () => {
  const result = await selectSocialTool(plan(), runtime({
    available: ["lookup_profile"],
    propose: async request => {
      request.tools.length = 0;
      return lookup;
    },
  }));
  assert.deepEqual(result, lookup);
});

test("model cannot expand the tool set or edit the original goal", async () => {
  const result = await selectSocialTool(plan(), runtime({
    available: ["lookup_profile"],
    propose: async request => {
      request.tools.push("get_post_public");
      return openPhoto;
    },
  }));
  assert.deepEqual(result, { code: "INVALID_PROPOSAL" });
  const changed = await selectSocialTool(plan(), runtime({
    propose: async request => {
      Object.assign(request.target, { alias: "tide" });
      return { action: "lookup_profile", args: request.target };
    },
  }));
  assert.deepEqual(changed, { code: "INVALID_PROPOSAL" });
});

test("withdrawal during a proposal blocks the result", async () => {
  let active = true;
  const result = await selectSocialTool(plan(), runtime({
    current: () => active,
    propose: async () => { active = false; return lookup; },
  }));
  assert.deepEqual(result, { code: "DENIED" });
});

test("a declined proposal and a failed model are distinct from a user's denial", async () => {
  assert.deepEqual(await selectSocialTool(plan(), runtime({ propose: async () => null })),
    { code: "UNSUPPORTED", reason: "NO_PROPOSAL" });
  assert.deepEqual(await selectSocialTool(plan(), runtime({ propose: async () => { throw Error("offline"); } })),
    { code: "MODEL_FAILED" });
});
