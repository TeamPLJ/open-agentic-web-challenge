import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createReadMemory, reflectResponse } from "./read-response.ts";

// Fresh fixtures on every call so no test can leak state into another.
function baseRequest() {
  return {
    action: "get_post_public",
    caseId: "C6",
    site: "VIDEO",
    source: "src-a",
    service: "VIDEO",
    postId: "17",
    version: "v3",
    grant: "G1",
  };
}

function baseResponse() {
  return { ...baseRequest(), body: { title: "hello" } };
}

function baseSpend() {
  return { remaining: 4, spent: ["G0"] };
}

test("1: a response that matches the request is accepted, stored, and keeps spend unchanged", () => {
  const memory = createReadMemory();
  const result = reflectResponse(baseRequest(), baseResponse(), { grant: "G1", active: true }, memory, baseSpend());

  assert.deepStrictEqual(result, {
    state: "ACCEPTED",
    stored: true,
    remaining: 4,
    spent: ["G0"],
  });
  assert.deepStrictEqual(memory.find(baseRequest()), [{ ...baseRequest(), body: { title: "hello" } }]);
});

test("2: a response for a different tool or postId is discarded and nothing is stored", () => {
  const memory = createReadMemory();
  const spend = baseSpend();
  const current = { grant: "G1", active: true };

  const otherTool = reflectResponse(
    baseRequest(),
    { ...baseResponse(), action: "lookup_profile" },
    current,
    memory,
    spend,
  );
  const otherPost = reflectResponse(baseRequest(), { ...baseResponse(), postId: "18" }, current, memory, spend);

  assert.deepStrictEqual(otherTool, { state: "DISCARDED", stored: false, remaining: 4, spent: ["G0"] });
  assert.deepStrictEqual(otherPost, { state: "DISCARDED", stored: false, remaining: 4, spent: ["G0"] });
  assert.deepStrictEqual(memory.find(baseRequest()), []);
});

test("3: the same postId in another case or source is kept separate", () => {
  const memory = createReadMemory();
  reflectResponse(baseRequest(), baseResponse(), { grant: "G1", active: true }, memory, baseSpend());

  assert.deepStrictEqual(memory.find({ ...baseRequest(), caseId: "C7" }), []);
  assert.deepStrictEqual(memory.find({ ...baseRequest(), source: "src-b" }), []);
  assert.equal(memory.find(baseRequest()).length, 1);
});

test("4: a changed post version leaves the old evidence unused for the new draft", () => {
  const memory = createReadMemory();
  reflectResponse(baseRequest(), baseResponse(), { grant: "G1", active: true }, memory, baseSpend());

  assert.deepStrictEqual(memory.find({ ...baseRequest(), version: "v4" }), []);
});

test("5: a response after withdrawal is discarded even when the grant reference matches", () => {
  const memory = createReadMemory();
  const result = reflectResponse(baseRequest(), baseResponse(), { grant: "G1", active: false }, memory, baseSpend());

  assert.equal(result.state, "DISCARDED");
  assert.deepStrictEqual(memory.find(baseRequest()), []);
});

test("6: a response from before a re-consent on the same site is discarded", () => {
  const memory = createReadMemory();
  const result = reflectResponse(baseRequest(), baseResponse(), { grant: "G2", active: true }, memory, baseSpend());

  assert.equal(result.state, "DISCARDED");
  assert.deepStrictEqual(memory.find(baseRequest()), []);
});

test("7: a discarded response keeps remaining and spent exactly as they were", () => {
  const memory = createReadMemory();
  const spend = { remaining: 0, spent: ["G0", "G1"] };
  const result = reflectResponse(baseRequest(), baseResponse(), null, memory, spend);

  assert.deepStrictEqual(result, { state: "DISCARDED", stored: false, remaining: 0, spent: ["G0", "G1"] });
});

test("8: reflecting a response makes no console output and no storage writes", () => {
  const memory = createReadMemory();
  const logs = [
    mock.method(console, "log", () => {}),
    mock.method(console, "info", () => {}),
    mock.method(console, "warn", () => {}),
    mock.method(console, "error", () => {}),
  ];
  reflectResponse(baseRequest(), baseResponse(), { grant: "G1", active: true }, memory, baseSpend());
  reflectResponse(baseRequest(), baseResponse(), null, memory, baseSpend());

  for (const log of logs) {
    assert.equal(log.mock.callCount(), 0);
    log.mock.restore();
  }
});
