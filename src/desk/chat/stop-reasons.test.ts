import assert from "node:assert/strict";
import { test } from "node:test";
import { handleChat } from "./handle-chat.ts";
import { createChatSession } from "./session.ts";

const BASE = { start: true, public: true, message: " 계정명부터 찾기 " };
const STOP = { state: "STOP", calls: 0 };

test("case 7: over budget is displayed", () => {
  assert.deepStrictEqual(handleChat({ ...BASE, state: "OVER_BUDGET" }), { display: "OVER_BUDGET" });
});

test("case 8: a reset is displayed", () => {
  assert.deepStrictEqual(handleChat({ ...BASE, state: "RESET" }), { display: "RESET" });
});

for (const state of ["REPLAN", "SOMETHING_NEW", ""]) {
  test(`state "${state}" with a message is displayed, not sent`, () => {
    assert.deepStrictEqual(handleChat({ ...BASE, state }), { display: state });
  });
}

for (const [name, input] of [
  ["a state that is not a string", { ...BASE, state: 7 }],
  ["a null state", { ...BASE, state: null }],
  ["a state that is not public", { ...BASE, public: false, state: "REPLAN" }],
  ["public as a string", { ...BASE, public: "true", state: "REPLAN" }],
] as const) {
  test(`stops on ${name}`, () => assert.deepStrictEqual(handleChat(input), STOP));
}

for (const state of ["REJECTED", "VERIFY_ACCOUNT", "RETRY_CHECK"]) {
  test(`${state} comes with its code`, () => {
    assert.deepStrictEqual(handleChat({ ...BASE, state, code: "E42" }), { display: state, code: "E42" });
  });

  test(`${state} without a usable code has none`, () => {
    assert.deepStrictEqual(handleChat({ ...BASE, state }), { display: state });
    assert.deepStrictEqual(handleChat({ ...BASE, state, code: { n: 1 } }), { display: state });
  });
}

test("no other state comes with a code", () => {
  assert.deepStrictEqual(handleChat({ ...BASE, state: "CYCLE", code: "E42" }), { display: "CYCLE" });
});

function open(answer: unknown = { reply: "ok" }) {
  const calls: unknown[] = [];
  const session = createChatSession({
    async runAgent(input) {
      calls.push(input);
      return answer;
    },
    configureModel: () => ({ route: "fake", ready: true }),
  });
  return { session, calls };
}

for (const [state, text] of [
  ["SETUP", "Set up a model to continue."],
  ["RESET", "Model settings changed. Set up and consent again."],
  ["STOP", "Stopped."],
  ["INVALID", "That response could not be used."],
  ["OVER_BUDGET", "Run limit reached."],
  ["CYCLE", "Stopped: the agents would have looped."],
  ["REPLAN", "Nothing found. Try another clue."],
  ["REJECTED", "The site rejected the request."],
  ["VERIFY_ACCOUNT", "Check which account is signed in."],
  ["RETRY_CHECK", "Status check failed. You can try again."],
  ["SOMETHING_NEW", "Stopped."],
  ["constructor", "Stopped."],
] as const) {
  test(`${state} reads as "${text}"`, () => {
    const { session } = open();
    session.showState({ state });
    assert.deepStrictEqual(session.view().error, { display: state, text });
  });
}

test("the view keeps the code of a rejection", () => {
  const { session } = open();
  session.showState({ state: "REJECTED", code: "E42" });
  assert.deepStrictEqual(session.view().error, { display: "REJECTED", code: "E42", text: "The site rejected the request." });
});

test("a state that is not a string reads as stopped", () => {
  const { session } = open();
  session.showState({ state: { toString: () => "REPLAN" } });
  assert.deepStrictEqual(session.view().error, { display: "STOP", text: "Stopped." });
});

test("an agent that stops is called once and its reason is shown", async () => {
  const { session, calls } = open({ state: "VERIFY_ACCOUNT", code: "E7", reply: "Hello" });
  await session.send("hello");
  assert.strictEqual(calls.length, 1);
  assert.deepStrictEqual(session.view().replies, []);
  assert.deepStrictEqual(session.view().error, {
    display: "VERIFY_ACCOUNT",
    code: "E7",
    text: "Check which account is signed in.",
  });
});
