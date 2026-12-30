import assert from "node:assert/strict";
import test from "node:test";
import { createChatSession } from "./session.ts";
import { publicAgent } from "./run-agent.ts";
import type { DeskNetwork } from "../executor/desk-network.ts";

const message = "I think someone might be using my photos without my permission.";
const reply = "I can help you check.";
const fixture = {start:"Intake", plannerInstructions:"Planner", delegate:()=>true} as unknown as DeskNetwork;

async function ask(response:object, clear = false) {
  const seen:unknown[] = [];
  const calls:string[] = [];
  const session = createChatSession({
    configureModel: () => ({ route: "none", ready: false }),
    runAgent: (input, step) => publicAgent(fixture)(input, {...step,callModel: async () => {
      const stage = calls.length ? "Planner" : "Intake";
      calls.push(stage);
      return { reply: JSON.stringify(stage === "Planner" ? {reply, ...response} : {delegate:"Planner"}) };
    }}),
  });
  const sent = session.send(message, (...args) => seen.push(args));
  if (clear) session.clear();
  const ok = await sent;
  return {ok, seen, calls, replies:session.view().replies};
}

test("113 deliver a question without a type or search, exactly once", async () => {
  assert.deepEqual(await ask({questions:["subject"]}), {
    ok:true, seen:[[[],undefined,["subject"]]], calls:["Intake","Planner"], replies:[reply],
  });
});
test("113 prose, empty lists, invalid actions and a cleared turn open no question", async () => {
  for (const response of [{}, {questions:[]}]) {
    const result = await ask(response);
    assert.equal(result.ok,true);
    assert.deepEqual(result.seen,[]);
    assert.deepEqual(result.replies,[reply]);
  }
  for (const questions of [["submit"],["subject","subject"]]) {
    const result=await ask({questions});
    assert.equal(result.ok,false);
    assert.deepEqual(result.seen,[]);
  }
  const late=await ask({questions:["subject"]},true);
  assert.equal(late.ok,false);
  assert.deepEqual(late.seen,[]);
  assert.deepEqual(late.replies,[]);
});
test("113 keep combined and search-only proposals intact", async () => {
  assert.deepEqual((await ask({suggestions:["SYNTHETIC"],questions:["subject"]})).seen,
    [[["SYNTHETIC"],undefined,["subject"]]]);
  assert.deepEqual((await ask({search:"scope:Frame:face"})).seen,[[[],"scope:Frame:face",undefined]]);
});

test("113 request acceptance precedes dispatch and never runs on refusal", async () => {
  const events:string[] = [];
  const session = createChatSession({
    configureModel: () => ({route:"none",ready:false}),
    runAgent: async () => { events.push("sent"); return {state:"STOP"}; },
  });
  const submit = (value:string) => session.send(value, undefined, undefined, () => events.push("accepted"));
  assert.equal(await submit(""), false);
  assert.deepEqual(events, []);
  const done = submit(message);
  assert.deepEqual(events, ["accepted","sent"]);
  assert.equal(await done, false);
  assert.deepEqual(events, ["accepted","sent"]);
});
