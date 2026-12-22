import assert from "node:assert/strict";
import { test } from "node:test";
import { createChatSession } from "./session.ts";
import type { ChatDependencies } from "./types.ts";

/** A session over fake R04 and R05 that records what R05 was given. */
function open(answer: (message: string) => unknown = () => ({ reply: "Which account is it?" })) {
  const calls: unknown[] = [];
  const deps: ChatDependencies = {
    async runAgent(input) {
      calls.push(input);
      return answer(input.message);
    },
    configureModel: () => ({ route: "fake", ready: true }),
  };
  return { session: createChatSession(deps), calls };
}

const STOPPED = { display: "STOP", text: "Stopped." };

test("send gives the trimmed message to Intake alone and shows the reply", async () => {
  const { session, calls } = open();
  await session.send("  find the account first \n");
  assert.deepStrictEqual(calls, [{ agent: "Intake", message: "find the account first" }]);
  assert.deepStrictEqual(session.view().replies, ["Which account is it?"]);
  assert.strictEqual(session.view().error, null);
});

test("a blank message calls nothing and says it stopped", async () => {
  const { session, calls } = open();
  await session.send("  ");
  assert.deepStrictEqual(calls, []);
  assert.deepStrictEqual(session.view().error, STOPPED);
});

test("an error is gone once the next message is sent", async () => {
  const { session } = open();
  await session.send(" ");
  await session.send("again");
  assert.strictEqual(session.view().error, null);
});

for (const [name, answer] of [
  ["nothing", () => undefined],
  ["a string", () => "Hello"],
  ["an empty reply", () => ({ reply: "" })],
  ["neither reply nor state", () => ({})],
  ["a state", () => ({ state: "REPLAN", reply: "Hello" })],
  ["an error", () => Promise.reject(new Error("network"))],
] as const) {
  test(`an agent answering ${name} adds no reply and stops`, async () => {
    const { session, calls } = open(answer);
    await session.send("hello");
    assert.strictEqual(calls.length, 1);
    assert.deepStrictEqual(session.view().replies, []);
    assert.deepStrictEqual(session.view().error, STOPPED);
  });
}

test("what an agent sends besides reply and state is not used", async () => {
  const { session } = open(() => ({ reply: "ok", settings: { mode: "DEFAULT" }, report: {}, public: false }));
  await session.send("hello");
  assert.deepStrictEqual(session.view().replies, ["ok"]);
  assert.strictEqual(session.view().report, null);
});

test("a view is a copy", async () => {
  const { session } = open();
  session.view().replies.push("made up");
  assert.deepStrictEqual(session.view().replies, []);
});
