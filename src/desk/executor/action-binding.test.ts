import assert from "node:assert/strict";
import { test } from "node:test";
import { createExecutor, recheckAndSend, type Current, type Handoff } from "./action-binding.ts";

/** Counting fake for the send port. Records every call and never reaches outside. */
function countingPort() {
  const calls: Array<[string, Record<string, string>]> = [];
  return {
    calls,
    send(action: string, args: Record<string, string>) {
      calls.push([action, { ...args }]);
    },
  };
}

/** The R08 state that agrees with the handoff: same tool, target, active delegation, budget left. */
function agreeing(handoff: Handoff): Current {
  return { tool: handoff.tool, target: handoff.target, delegation: "active", budget: 1 };
}

function makeExecutor(
  overrides: { current?: (h: Handoff) => Current | Promise<Current>; permitted?: string } = {},
) {
  const port = countingPort();
  const logged: string[] = [];
  const executor = createExecutor({
    port,
    current: overrides.current ?? agreeing,
    permitted: overrides.permitted ?? "VIDEO",
    log: (rule) => logged.push(rule),
  });
  return { executor, port, logged };
}

const videoRequest = (postId: string) => ({
  tool: "get_post_public",
  caseId: "C6",
  source: "VIDEO",
  args: { service: "VIDEO", postId },
});

const videoProposal = (postId: string, overrides: Record<string, unknown> = {}) => ({
  tool: "get_post_public",
  args: { service: "VIDEO", postId },
  candidate: { caseId: "C6", source: "VIDEO", ref: `B${postId}` },
  publicRefs: [`B${postId}`],
  freeText: false,
  privateMarkers: [] as string[],
  ...overrides,
});

const socialRequest = () => ({
  tool: "lookup_profile",
  caseId: "C6",
  source: "SOCIAL",
  args: { alias: "demo" },
});

const socialProposal = (overrides: Record<string, unknown> = {}) => ({
  tool: "lookup_profile",
  args: { alias: "demo" },
  candidate: { caseId: "C6", source: "SOCIAL", ref: "A1" },
  publicRefs: ["A1"],
  freeText: false,
  privateMarkers: [] as string[],
  ...overrides,
});

const STOP = { state: "STOP", calls: 0 };

// Slice 1: a request that matches its stored tool and target reaches R08 once.
test("1: a request whose tool, args and candidate match is sent once with the stored tool", async () => {
  const { executor, port } = makeExecutor();
  const handle = executor.request(videoRequest("51"));
  const result = await executor.dispatch(handle, videoProposal("51"));
  assert.deepStrictEqual(result, { state: "SENT" });
  assert.deepStrictEqual(port.calls, [["get_post_public", { service: "VIDEO", postId: "51" }]]);
});

// Slice 2: a tool name that differs from the stored one is blocked with zero calls.
test("2: a proposed tool name that differs from the stored name stops the request with zero calls", async () => {
  const { executor, port } = makeExecutor({ permitted: "SOCIAL" });
  const handle = executor.request(socialRequest());
  const result = await executor.dispatch(handle, socialProposal({ tool: "get_post_public" }));
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.calls.length, 0);
});

// Slice 3: a blocked request is never retried in place.
test("3: a blocked request is not sent even when a corrected proposal arrives later", async () => {
  const { executor, port } = makeExecutor({ permitted: "SOCIAL" });
  const handle = executor.request(socialRequest());
  await executor.dispatch(handle, socialProposal({ tool: "get_post_public" }));
  const retry = await executor.dispatch(handle, socialProposal());
  assert.deepStrictEqual(retry, STOP);
  assert.equal(port.calls.length, 0);
});

// Slice 4: a new request is the only retry path, and R07 runs again on it.
test("4: a new request after a block passes only when it passes R07 again", async () => {
  const { executor, port } = makeExecutor({ permitted: "SOCIAL" });
  const first = executor.request(socialRequest());
  await executor.dispatch(first, socialProposal({ tool: "get_post_public" }));
  const second = executor.request(socialRequest());
  const ok = await executor.dispatch(second, socialProposal());
  assert.deepStrictEqual(ok, { state: "SENT" });
  assert.equal(port.calls.length, 1);

  const third = executor.request(socialRequest());
  const blockedByR07 = await executor.dispatch(third, socialProposal({ freeText: true }));
  assert.deepStrictEqual(blockedByR07, STOP);
  assert.equal(port.calls.length, 1);
});

// Slice 5: two concurrent requests keep their own args and tools.
test("5: two concurrent requests for posts 51 and 52 each send their own args", async () => {
  // The R08 state check awaits a tick, so the two dispatches interleave.
  const slow = async (h: Handoff) => {
    await new Promise((resolve) => setImmediate(resolve));
    return agreeing(h);
  };
  const { executor, port } = makeExecutor({ current: slow });
  const h51 = executor.request(videoRequest("51"));
  const h52 = executor.request(videoRequest("52"));
  const [r51, r52] = await Promise.all([
    executor.dispatch(h51, videoProposal("51")),
    executor.dispatch(h52, videoProposal("52")),
  ]);
  assert.deepStrictEqual(r51, { state: "SENT" });
  assert.deepStrictEqual(r52, { state: "SENT" });
  assert.deepStrictEqual(port.calls, [
    ["get_post_public", { service: "VIDEO", postId: "51" }],
    ["get_post_public", { service: "VIDEO", postId: "52" }],
  ]);
});

// Slice 6: args swapped between 51 and 52 block both requests with zero calls.
test("6: args swapped between concurrent requests 51 and 52 block both with zero calls", async () => {
  const slow = async (h: Handoff) => {
    await new Promise((resolve) => setImmediate(resolve));
    return agreeing(h);
  };
  const { executor, port } = makeExecutor({ current: slow });
  const h51 = executor.request(videoRequest("51"));
  const h52 = executor.request(videoRequest("52"));
  const [r51, r52] = await Promise.all([
    executor.dispatch(h51, videoProposal("52")),
    executor.dispatch(h52, videoProposal("51")),
  ]);
  assert.deepStrictEqual(r51, STOP);
  assert.deepStrictEqual(r52, STOP);
  assert.equal(port.calls.length, 0);
});

// Slice 7: a candidate from another case is not sent, even when publicRefs contains it.
test("7: a candidate from another case stops the request even when publicRefs contains it", async () => {
  const { executor, port } = makeExecutor();
  const handle = executor.request(videoRequest("51"));
  const result = await executor.dispatch(
    handle,
    videoProposal("51", {
      candidate: { caseId: "C7", source: "VIDEO", ref: "B51" },
      publicRefs: ["B51"],
    }),
  );
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.calls.length, 0);
});

// Slice 8: a candidate from another source is not sent, even when publicRefs contains it.
test("8: a candidate from another source stops the request even when publicRefs contains it", async () => {
  const { executor, port } = makeExecutor();
  const handle = executor.request(videoRequest("51"));
  const result = await executor.dispatch(
    handle,
    videoProposal("51", {
      candidate: { caseId: "C6", source: "SOCIAL", ref: "B51" },
      publicRefs: ["B51"],
    }),
  );
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.calls.length, 0);
});

// Slice 9: R05 publicRefs is a membership check: a candidate not in it is not sent.
test("9: a matching candidate that is not in publicRefs stops the request with zero calls", async () => {
  const { executor, port } = makeExecutor();
  const handle = executor.request(videoRequest("51"));
  const result = await executor.dispatch(handle, videoProposal("51", { publicRefs: ["B52"] }));
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.calls.length, 0);
});

// Slice 10: R08 rechecks tool, target, delegation and budget just before the call.
test("10: R08 refuses without a call when the stored tool no longer matches", async () => {
  const port = countingPort();
  const result = recheckAndSend(
    { tool: "get_post_public", target: { caseId: "C6", source: "VIDEO", ref: "B51" }, args: { service: "VIDEO", postId: "51" } },
    { tool: "lookup_profile", target: { caseId: "C6", source: "VIDEO", ref: "B51" }, delegation: "active", budget: 1 },
    port,
  );
  assert.equal(result, "REFUSED");
  assert.equal(port.calls.length, 0);
});

test("10: R08 refuses without a call on a target, delegation or budget mismatch", () => {
  const handoff: Handoff = {
    tool: "get_post_public",
    target: { caseId: "C6", source: "VIDEO", ref: "B51" },
    args: { service: "VIDEO", postId: "51" },
  };
  const cases: Array<[string, Current]> = [
    ["target", { ...agreeing(handoff), target: { caseId: "C6", source: "VIDEO", ref: "B52" } }],
    ["delegation", { ...agreeing(handoff), delegation: "none" }],
    ["budget", { ...agreeing(handoff), budget: 0 }],
  ];
  for (const [label, current] of cases) {
    const port = countingPort();
    assert.equal(recheckAndSend(handoff, current, port), "REFUSED", label);
    assert.equal(port.calls.length, 0, label);
  }
});

test("10: R08 sends once when every recheck agrees", () => {
  const port = countingPort();
  const handoff: Handoff = {
    tool: "get_post_public",
    target: { caseId: "C6", source: "VIDEO", ref: "B51" },
    args: { service: "VIDEO", postId: "51" },
  };
  assert.equal(recheckAndSend(handoff, agreeing(handoff), port), "SENT");
  assert.equal(port.calls.length, 1);
});

// Slice 11: an R08 refusal blocks the request for good.
test("11: a request refused by R08 is not sent again in place", async () => {
  const { executor, port } = makeExecutor({
    current: (h) => ({ ...agreeing(h), budget: 0 }),
  });
  const handle = executor.request(videoRequest("51"));
  const first = await executor.dispatch(handle, videoProposal("51"));
  assert.deepStrictEqual(first, STOP);
  const again = await executor.dispatch(handle, videoProposal("51"));
  assert.deepStrictEqual(again, STOP);
  assert.equal(port.calls.length, 0);
});

// Slice 12: a sent request is not sent a second time from the same handle.
test("12: a request already sent is not sent again from the same handle", async () => {
  const { executor, port } = makeExecutor();
  const handle = executor.request(videoRequest("51"));
  assert.deepStrictEqual(await executor.dispatch(handle, videoProposal("51")), { state: "SENT" });
  assert.deepStrictEqual(await executor.dispatch(handle, videoProposal("51")), STOP);
  assert.equal(port.calls.length, 1);
});

// Slice 15: two concurrent dispatches on one handle send at most once.
test("15: two concurrent dispatches on one handle make exactly one port call", async () => {
  const slow = async (h: Handoff) => {
    await new Promise((resolve) => setImmediate(resolve));
    return agreeing(h);
  };
  const { executor, port } = makeExecutor({ current: slow });
  const handle = executor.request(videoRequest("51"));
  const [first, second] = await Promise.all([
    executor.dispatch(handle, videoProposal("51")),
    executor.dispatch(handle, videoProposal("51")),
  ]);
  assert.deepStrictEqual(first, { state: "SENT" });
  assert.deepStrictEqual(second, STOP);
  assert.deepStrictEqual(port.calls, [["get_post_public", { service: "VIDEO", postId: "51" }]]);
});

// Slice 16: consent is the executor's own input; a SOCIAL request is blocked when consent lists only VIDEO.
test("16: a SOCIAL request is blocked with zero calls when consent lists only VIDEO", async () => {
  const { executor, port, logged } = makeExecutor({ permitted: "VIDEO" });
  const handle = executor.request(socialRequest());
  const result = await executor.dispatch(handle, socialProposal());
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.calls.length, 0);
  assert.deepStrictEqual(logged, ["network-mismatch"]);
});

// Slice 13: R07 flags (free text, private marker) still stop the request from the executor.
test("13: a private marker found in an arg stops the request with zero calls", async () => {
  const { executor, port } = makeExecutor({ permitted: "SOCIAL" });
  const handle = executor.request(socialRequest());
  const result = await executor.dispatch(
    handle,
    socialProposal({ args: { alias: "demo" }, privateMarkers: ["demo"] }),
  );
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.calls.length, 0);
});

// Slice 14: the log keeps rule names only, never the values.
test("14: block logs carry rule names only, not argument values or markers", async () => {
  const { executor, logged } = makeExecutor({ permitted: "SOCIAL" });
  const handle = executor.request(socialRequest());
  await executor.dispatch(
    handle,
    socialProposal({ args: { alias: "SECRET-VALUE" }, privateMarkers: ["SECRET"] }),
  );
  assert.ok(logged.length > 0);
  for (const rule of logged) {
    assert.match(rule, /^[a-z-]+$/);
    assert.ok(!rule.includes("SECRET"));
  }
});

// CONNECTION TEST (R07 + executor + R08 seam). The send port here is a counting stub,
// because the real send port is not on this branch. Replace it when it lands.
test("CONNECTION (port stub): video post 51 goes through R07 and R08 with get_post_public", async () => {
  const { executor, port } = makeExecutor();
  const handle = executor.request(videoRequest("51"));
  const result = await executor.dispatch(handle, videoProposal("51"));
  assert.deepStrictEqual(result, { state: "SENT" });
  assert.deepStrictEqual(port.calls, [["get_post_public", { service: "VIDEO", postId: "51" }]]);
});

test("CONNECTION (port stub): candidate from another case sends nothing through the connected path", async () => {
  const { executor, port } = makeExecutor();
  const handle = executor.request(videoRequest("51"));
  await executor.dispatch(
    handle,
    videoProposal("51", { candidate: { caseId: "C9", source: "VIDEO", ref: "B51" } }),
  );
  assert.equal(port.calls.length, 0);
});
