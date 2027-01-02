import assert from "node:assert/strict";
import { test } from "node:test";
import { nextAction } from "../../runtime/engine/next-action.ts";
import { caseModel, proposal } from "./case-model.ts";
import { publicAgent } from "./run-agent.ts";
import { createChatSession } from "./session.ts";
import { selectReview } from "./review-request.ts";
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

test("even a single choice can be declined or end discovery after a verified result", async () => {
  const single = { ...context, clues: context.clues.slice(0, 1) };
  const agent = model(choice);
  assert.deepEqual(await agent.choose(single, signal),
    { site: "VIDEO", clueRef: "c1", clue: "URL", type: "NCII" });
  assert.equal(agent.sent.length, 1);
  assert.deepEqual(await agent.choose({ ...context, clues: [] }, signal), { finish: true });
  await assert.rejects(agent.choose(single, AbortSignal.abort()));
  assert.equal(agent.sent.length, 1);
  const start = { ...single, history: [] };
  await assert.rejects(model({ reply: "finish" }).choose(start, signal));
  assert.deepEqual(await model({ reply: "hold" }).choose(start, signal), { hold: true });
  for (const status of ["MATCH", "EMPTY", "CHANGED", "DENIED", "UNSUPPORTED", "LOOKUP_FAILED"] as const) {
    const finish = model({ reply: "finish" });
    const history = [{ ...single.history[0], status, sent: status !== "UNSUPPORTED" }];
    assert.deepEqual(await finish.choose({ ...single, history }, signal), { finish: true });
    assert.deepEqual(JSON.parse(JSON.parse(finish.sent[0])[1].content).history, [{ site: "VIDEO", status }]);
  }
});

test("final decisions use only verified outcome summaries and available local roles", async () => {
  const match = { status: "MATCH", count: 1 } as const;
  const normalizer = model({ delegate: "Normalizer" });
  assert.equal(await normalizer.review(match, signal), "NORMALIZE");
  assert.equal(await model({ reply: "hold" }).review(match, signal), "HOLD");
  for (const status of ["EMPTY", "CHANGED", "DENIED", "UNSUPPORTED", "LOOKUP_FAILED"] as const) {
    const outcome = { status, count: 0 };
    const finish = model({ reply: "finish" });
    const history = [{ site: "VIDEO" as const, ...outcome, ref: "private-history" }];
    assert.equal(await finish.review(outcome, signal, history), "FINISH");
    assert.deepEqual(JSON.parse(JSON.parse(finish.sent[0])[1].content),
      { ...outcome, history: [{ site: "VIDEO", ...outcome }] });
    await assert.rejects(normalizer.review(outcome, signal));
  }
  assert.equal(await model({reply:"finish"}).review(match,signal),"FINISH");
  for (const invalid of [{ delegate: "Drafter" }, { delegate: "Normalizer", submit: true },
    { delegate: "Normalizer", reply: "hold" }, { action: "get_post_public" }, match, null]) {
    await assert.rejects(model(invalid).review(match, signal));
  }
  const before = normalizer.sent.length;
  await assert.rejects(normalizer.review(match, AbortSignal.abort()));
  await assert.rejects(normalizer.review({ ...match, count: 0 }, signal));
  await assert.rejects(normalizer.review({ ...match, status: "EMPTY" }, signal));
  assert.equal(normalizer.sent.length, before);
  const denied = caseModel({ ...network, delegate: () => false },
    { askForLookup: async () => assert.fail(), showState: () => assert.fail() }, () => {});
  await assert.rejects(denied.review(match, signal));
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
    assert.deepEqual(JSON.parse(data.content), { instructions, target });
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

test("extra fields on public targets never reach the provider", async () => {
  const agent = model(null);
  for (const target of [{ alias: "sample", answer: "private" }, { service: "VIDEO" as const, postId: "52", grant: "private" }]) {
    await assert.rejects(agent.propose({ instructions: "Public read", target,
      tools: ["lookup_profile", "get_post_public"] }, signal));
  }
  assert.deepEqual(agent.sent, []);
});

test("Normalizer can prioritize only a current anonymous public group, not an individual post or a fact",async()=>{
  const groups = [
    {ref:crypto.randomUUID(),service:"PHOTO",advertised:true,hasContext:true,caption:"PRIVATE-CAPTION",target:"PHOTO/123"},
    {ref:crypto.randomUUID(),service:"VIDEO",advertised:false,hasContext:true,caption:"PRIVATE-CAPTION",target:"VIDEO/123"},
  ] as const;
  const agent=model({ref:groups[0].ref});
  assert.deepEqual(await agent.prioritize(groups,"AD",signal),{ref:groups[0].ref});
  assert.deepEqual(await model({choice:2,order:["SYNTHETIC"]}).prioritize(groups,"AD",signal),
    {ref:groups[1].ref,order:["SYNTHETIC"]});
  for (const bad of [{choice:0},{choice:3},{choice:"1"},{choice:1,order:["SUBMIT"]},{choice:1,approved:true}])
    await assert.rejects(model(bad).prioritize(groups,"AD",signal));
  assert.doesNotMatch(agent.sent[0],/PRIVATE-CAPTION|PHOTO\/123|VIDEO\/123/);
  assert.deepEqual(JSON.parse(JSON.parse(agent.sent[0])[1].content),{goal:"AD",groups:groups.map(({ref,advertised,service,hasContext})=>({ref,advertised,service,hasContext}))});
  for (const invalid of [{ref:"PHOTO/123"},{ref:crypto.randomUUID()},{ref:groups[0].ref,approved:true},null])
    await assert.rejects(model(invalid).prioritize(groups,"AD",signal));
  assert.equal(await model({reply:"hold"}).prioritize(groups,"AD",signal),undefined);
  await assert.rejects(agent.prioritize([groups[0],groups[0]],"PHOTO",signal));
  await assert.rejects(agent.prioritize(groups,"VIDEO",AbortSignal.abort()));
  assert.equal(agent.sent.length,1);
});

test("Planner may select only a one-based position in this turn's pending reads", async () => {
  assert.deepEqual(await model({choice:2}).choose(context,signal),
    {site:"VIDEO",clueRef:"c3",clue:"URL",type:"NCII"});
  for (const choice of [0,-1,1.5,3,"1",null,true,{},[]]) {
    await assert.rejects(model({choice}).choose(context,signal));
  }
  await assert.rejects(model({choice:1,action:"submit"}).choose(context,signal));
  await assert.rejects(model({choice:1,delegate:peer}).choose(context,signal));
  await assert.rejects(model({choice:2}).choose({...context,clues:context.clues.slice(0,1)},signal));
});

test("10 same choices reflect only public goals and current candidate check status",async()=>{
  let goal="IMPERSONATION";
  const inputs:unknown[]=[];
  const session={
    publicGoals:()=>[goal,"private-answer"],
    showState(){assert.fail()},
    async askForLookup(messages:readonly {content:string}[]){
      const input=JSON.parse(messages[1].content);
      inputs.push(input);
      assert.doesNotMatch(JSON.stringify(messages),/private-|NCII|NO_CONSENT|0\.995/);
      const answer=input.evidence?.[0].checks[0]?.status==="HOLD" ? {reply:"hold"} :
        {choice:input.goals?.[0]==="IMPERSONATION"?2:1};
      return {reply:JSON.stringify(answer)};
    }
  };
  const planner=caseModel(network,session,()=>{});
  const run=(status:string)=>{
    const candidateRef="private-location";
    const data={...context,types:["SYNTHETIC","IMPERSONATION","NCII"] as typeof context.types,
      clues:[context.clues[0],{...context.clues[1],clue:"ACCOUNT" as const}],
      candidates:[{candidateRef,site:"VIDEO" as const},{candidateRef:"private-stale",site:"VIDEO" as const}],
      publicRefs:[candidateRef],statement:"private-answer",checks:[
        {candidateRef,kind:"COPY" as const,status,score:0.995},
        {candidateRef:"private-stale",kind:"COPY" as const,status:"PENDING"}]};
    return planner.choose(data,signal);
  };
  assert.equal((await run("CHECKED") as {clue:string}).clue,"ACCOUNT");
  goal="SYNTHETIC";
  assert.equal((await run("CHECKED") as {clue:string}).clue,"URL");
  assert.deepEqual(await run("HOLD"),{hold:true});
  await run("NO_CONSENT");
  assert.deepEqual(inputs.map((v:any)=>v.evidence),["CHECKED","CHECKED","HOLD","UNAVAILABLE"].map(state=>
    [{site:"VIDEO",checks:[{kind:"COPY",status:state}]}]));
  assert.ok(inputs.every((v:any)=>JSON.stringify(v.choices)===JSON.stringify((inputs[0] as any).choices)));
});

test("11 order-independent selection binds one eligible public goal without dropping other checks",async()=>{
  for (const reverse of [false,true]) for (const selected of [1,2]) for (const kind of ["ACCOUNT","URL"]) {
    const goals=["SYNTHETIC","IMPERSONATION"];
    const data={...context,types:["IMPERSONATION","SYNTHETIC"] as typeof context.types,
      clues:[context.clues[0],{...context.clues[1],clue:"ACCOUNT" as const}],
      checks:[{candidateRef:"p",kind:"COPY" as const,status:"PENDING"}]};
    if(reverse)data.clues.reverse();
    const snapshot=structuredClone(data);
    const agent=caseModel(network,{publicGoals:()=>goals,showState:()=>assert.fail(),
      async askForLookup(messages){
        const input=JSON.parse(messages[1].content);
        return {reply:JSON.stringify({choice:1+input.choices.findIndex((v:{clue:string})=>v.clue===kind),goal:reverse?goals[selected-1]:selected})};
      }},()=>{});
    const decision=await agent.choose(data,signal);
    assert.ok("type" in decision && "clue" in decision);
    assert.equal(decision.type,goals[selected-1]);
    assert.equal(decision.clue,kind);
    assert.deepEqual(data,snapshot);
    assert.deepEqual(await agent.choose({...data,clues:[]},signal),{candidateRef:"p",kind:"COPY"});
  }
});
test("11 a sole account or address still requires evaluation and cannot grant another goal",async()=>{
  for(const clue of ["ACCOUNT","URL"] as const){
    const single={...context,clues:[{...context.clues[0],clue}],history:[]};
    for(const [answer,valid] of [[{reply:"hold"},true],[{choice:1,goal:1},false],[{choice:1,goal:2},false],[{choice:1,goal:0},false]] as const){
      const m=caseModel(network,{publicGoals:()=>["SYNTHETIC"],showState:()=>assert.fail(),
        askForLookup:async()=>({reply:JSON.stringify(answer)})},()=>{});
      if(valid) assert.deepEqual(await m.choose(single,signal),{hold:true});
      else await assert.rejects(m.choose(single,signal));
    }
  }
});

test("12 Planner can switch sites after confirmed refusal, and rejects an invented detail",async()=>{
  const details=(["VIDEO","SOCIAL"] as const).map(site=>({site,type:"IMPERSONATION" as const,candidateRef:"private-"+site}));
  const data={...context,clues:[],details,publicRefs:details.map(x=>x.candidateRef),history:context.history};
  const agent=caseModel(network,{showState:()=>assert.fail(),askForLookup:async messages=>{
    const {details,history}=JSON.parse(messages[1].content);
    assert.equal(details.length,2);
    assert.doesNotMatch(messages[1].content,/private-|cursor/);
    return {reply:JSON.stringify({choice:history[0].status==="DENIED"?2:1})};
  }},()=>{});
  assert.deepEqual(await agent.choose(data,signal),details[0]);
  assert.deepEqual(await agent.choose({...data,history:[{...data.history[0],status:"DENIED"}]},signal),details[1]);
  for(const answer of [{choice:3},{choice:0},{choice:1,postId:"51"},{choice:1.5}]){
    await assert.rejects(model(answer).choose(data,signal));
  }
});

test("13 no history reference can invent shared support across failed or unknown attempts",async()=>{
  const agent=model({delegate:"Normalizer"});
  const outcome={status:"MATCH" as const,count:1};
  const rows=[{...outcome,site:"VIDEO" as const},{status:"CHANGED" as const,count:0,site:"VIDEO" as const}];
  for(const groups of [[[1,1]],[[1,2]],[[1,3]],[[0,1]],[[1]]])
    await assert.rejects(agent.review(outcome,signal,rows,groups));
  assert.equal(agent.sent.length,0);
});

test("15 Normalizer sees all candidate states while only question groups are selectable",async()=>{
  const coverage=["READY","EXCLUDED","QUESTION","OCCUPIED","HELD","UNVERIFIED","QUESTION"].map((state,i)=>({
    state,service:i%2?"PHOTO":"VIDEO",ref:"private-"+i,target:"secret",claim:"secret",version:7}));
  const groups=[{ref:crypto.randomUUID(),service:"PHOTO" as const,advertised:true,hasContext:true},
    {ref:crypto.randomUUID(),service:"VIDEO" as const,advertised:false,hasContext:false}];
  const agent=model({choice:2});
  assert.deepEqual(await agent.prioritize(groups,undefined,signal,coverage),{ref:groups[1].ref});
  const sent=JSON.parse(JSON.parse(agent.sent[0])[1].content);
  assert.deepEqual(sent.candidates,coverage.map(({service,state})=>({service,state})));
  assert.doesNotMatch(JSON.stringify(sent),/secret|private-|version/);
  await assert.rejects(model({ref:coverage[1].ref}).prioritize(groups,undefined,signal,coverage));
  await assert.rejects(model({choice:3}).prioritize(groups,undefined,signal,coverage));
});

test("17 a single pending group is assessed without ranking or assuming a report",async()=>{
  const group={ref:crypto.randomUUID(),service:"PHOTO" as const,advertised:false,hasContext:true};
  const agent=model({reply:"ask"});
  assert.deepEqual(await agent.prioritize([group],undefined,signal),{ref:group.ref});
  assert.doesNotMatch(JSON.parse(agent.sent[0])[0].content,/one-based position|Only choose the order of questions/);
  assert.equal(await model({reply:"hold"}).prioritize([group],undefined,signal),undefined);
  for(const bad of [{reply:"submit"},{reply:"ask",grant:true},{choice:1},{choice:1,order:["NCII"]},{choice:2}]){
    await assert.rejects(model(bad).prioritize([group],undefined,signal));
  }
  await assert.rejects(agent.prioritize([],undefined,signal));
  assert.equal(agent.sent.length,1);
});

test("the complete review must classify every question exactly once",async()=>{
  const groups=[true,false].map(advertised=>({ref:crypto.randomUUID(),service:"PHOTO" as const,advertised,hasContext:true}));
  const plan=[{choice:2,action:"ASK"},{choice:1,action:"GOAL"}];
  const checked=(output:unknown)=>model(output).prioritize(groups,"PHOTO",signal,[],true);
  assert.deepEqual(await checked({plan}),{plan,ref:groups[1].ref,order:undefined});
  assert.deepEqual(await checked({plan:[{choice:2,action:"FACT"},plan[1]]}),
    {plan:[{choice:2,action:"FACT"},plan[1]],hold:"FACT"});
  for(const x of [{choice:1},{plan:[]},{plan:[plan[0]]},{plan:[plan[0],plan[0]]},
      {plan:[{choice:3,action:"ASK"},plan[0]]},{plan:[plan[0],{...plan[1],extra:true}]},
      {plan:[{choice:1,action:"REPORT"},plan[0]]},{plan,approve:true}]) await assert.rejects(checked(x));
});

test("21 hold reasons are bounded and cannot substitute an action",async()=>{
  const group={ref:crypto.randomUUID(),service:"PHOTO" as const,advertised:false,hasContext:false};
  for(const reason of ["CONTEXT","GOAL","FACT"]){
    assert.deepEqual(await model({reply:"hold",reason}).prioritize([group],undefined,signal),{hold:reason});
  }
  for(const bad of [{reason:"free text"},{reason:"FACT",choice:1},{reason:"GOAL",submit:true}]){
    await assert.rejects(model({reply:"hold",...bad}).prioritize([group],undefined,signal));
  }
});

test("27 public hints can be empty without licensing a mixed action",async()=>{
  const run=publicAgent({...network,publicOptions:()=>({supported:[],investigation:"guide",status:"ready"})});
  async function ask(raw:string, fromPlanner=false){
    let calls=0;
    const result=await run({agent:"Intake",message:"Where?"},{signal,callModel:async()=>({
      reply: ++calls===1 && fromPlanner ? '{"delegate":"Planner"}' : raw
    })});
    assert.equal(calls,fromPlanner?2:1);
    return result;
  }
  for(const sites of [["Frame"],[],undefined]){
    const expected={reply:"Public guidance",...(sites&&{sites})};
    for(const hints of [{},{suggestions:[]},{suggestions:[],focus:null,preference:{PHOTO:[]}}]){
      assert.deepEqual(await ask(JSON.stringify({...expected,...hints}),true),expected);
    }
  }
  for(const raw of ['{"reply":"ok","reply":"ignored","suggestions":[],"sites":[]}',
    '{"delegate":"Planner","reply":"ok"}','{"delegate":"Planner","action":"read"}',
    ...[{suggestions:["UNKNOWN"]},{suggestions:[],submit:true},{suggestions:[],edit:"sites:both"},
      {suggestions:[],delegate:"Planner"},{suggestions:[],search:"sites:Frame"},{suggestions:[],sites:["Bad"]},
      {suggestions:[],preference:{PHOTO:["SYNTHETIC"]}}].map(h=>JSON.stringify({reply:"ok",sites:["Frame"],...h}))]){
    assert.deepEqual(await ask(raw),{state:"STOP",calls:0});
  }
  await assert.rejects(model({reply:"hold",delegate:"Normalizer"}).review({status:"MATCH",count:1},signal));
});

test("112 Planner cannot silently choose the first of competing eligible purposes", async()=>{
  const data={...context,types:["IMPERSONATION","SYNTHETIC"] as typeof context.types};
  for (const types of [data.types,data.types.toReversed()]) {
    await assert.rejects(model({choice:1}).choose({...data,types},signal));
    assert.deepEqual(await model({reply:"hold"}).choose({...data,types},signal),{hold:true});
  }
});

test("112 guided Normalizer ranks distinct anonymous items and owns grouping without sharing facts", async()=>{
  const {reviewQueue}=await import("./ui/scoped-answers.ts");
  const rows=[1,2].map(i=>({ref:"private-ref"+i,target:"PHOTO/"+i,version:1,matchedCopy:false,
    post:{service:"PHOTO",caption:"private-caption"+i}}));
  for(const pick of [1,2])for (const shared of [true,false]){
    const queue=reviewQueue();
    const draw=()=>queue.next(rows,()=>{},true);
    const active=draw();
    assert.equal(active.selected,undefined);
    const proposal=active.proposal!;
    assert.equal(proposal.facts.length,2);
    const agent=model({plan:[{choice:pick,action:"ASK",group:1},{choice:3-pick,action:"FACT",group:shared?1:2}]});
    const result=await agent.prioritize(proposal.facts,undefined,signal,[],true);
    assert.ok(result && "plan" in result && result.plan && "ref" in result && result.ref);
    assert.doesNotMatch(agent.sent[0],/private-|PHOTO\/|matchedCopy/);
    const grant=new AbortController();
    assert.equal(proposal.apply(result.ref,undefined,grant.signal,result.plan),true);
    const task=draw();
    assert.equal(task.selected,rows[pick-1]);
    assert.equal(task.text!.includes("Model review group"),shared);
    assert.equal(queue.disposition(rows[2-pick].ref,1),"FACT");
    grant.abort();
    assert.equal(draw().selected,undefined);
    assert.equal(queue.disposition(rows[2-pick].ref,1),undefined);
    assert.equal(proposal.apply(result.ref),false);
  }
});

test("112 guided review on hold exposes no default selection and permits explicit private recovery",async()=>{
  const {reviewQueue}=await import("./ui/scoped-answers.ts");
  const rows=[1,2].map(i=>({ref:"p"+i,version:i,matchedCopy:false,post:{service:"VIDEO"}}));
  const queue=reviewQueue();
  const draw=()=>queue.next(rows,()=>{},true);
  const proposal=draw().proposal!;
  const plan=[{choice:1,action:"CONTEXT",group:1},{choice:2,action:"GOAL",group:2}];
  const result=await model({plan}).prioritize(proposal.facts,undefined,signal,[],true);
  assert.ok(result && "plan" in result && result.plan);
  assert.ok(proposal.apply("",undefined,undefined,result.plan));
  const held=draw();
  assert.equal(held.selected,undefined);
  held.open!("p2");
  assert.equal(draw().selected,rows[1]);
  for(const group of [0,true,"A",-4,{},0.5]){
    await assert.rejects(model({plan:[plan[0],{...plan[1],group}]}).prioritize(proposal.facts,undefined,signal,[],true));
  }
});

test("112 explicit same-medium refocus leaves the next post to Normalizer, including hold",async()=>{
  const {reviewQueue}=await import("./ui/scoped-answers.ts");
  const rows=[1,2,3].map(i=>({ref:"p"+i,version:i,matchedCopy:false,post:{service:"PHOTO",sponsored:true}}));
  for(const list of [rows,rows.toReversed()])for(const next of [2,3,undefined]){
    const queue=reviewQueue();
    const draw=()=>queue.next(list,()=>{},true);
    const first=draw().proposal!;
    assert.ok(first.apply(first.facts[0].ref));
    const current=draw().proposal!;
    const agent=model({plan:list.map((_,i)=>({choice:i+1,action:i+1===next?"ASK":"CONTEXT",group:1}))});
    const choice=await agent.prioritize(current.facts,"AD",signal,[],true);
    assert.equal(JSON.parse(JSON.parse(agent.sent[0])[1].content).goal,"AD");
    assert.ok(choice && "plan" in choice && choice.plan);
    assert.ok(current.apply("ref" in choice && choice.ref ? choice.ref:"",undefined,undefined,choice.plan));
    assert.equal(draw().selected,next ? list[next-1]:undefined);
  }
});

test("112 masked bio needs a delegated decision and rejects missing markers", async () => {
  const sent:string[]=[];
  const advisor=caseModel({...network,roleInstructions:()=>"Normalizer"},{
    askForLookup:async messages=>{
      sent.push(JSON.stringify(messages));
      return {reply:JSON.stringify({selfClaim:true})};
    },showState(){assert.fail()}
  },()=>{});
  await assert.rejects(advisor.bio("I am Example Person",signal));
  assert.equal(await advisor.bio("i am [identity]",signal),true);
  assert.equal(sent.length,1);
  assert.match(sent[0], /i am \[identity\]/);
  assert.doesNotMatch(sent[0], /Example Person/);
});

test("public review keeps full coverage counts separate and Planner authors the bound question",async()=>{
  const {reviewQueue}=await import("./ui/scoped-answers.ts");
  const rows=[1,2].map(i=>({ref:"private-"+i,target:"PHOTO/"+i,version:1,matchedCopy:false,
    post:{service:"PHOTO",caption:"Summer exhibit "+i}}));
  const coverage=["QUESTION","EXCLUDED","HELD","QUESTION"].map(state=>({service:"PHOTO",state}));
  for(const choice of [2,1,5]){
    const queue=reviewQueue();
    const draw=()=>queue.next(rows,()=>{},true);
    const p=draw().proposal!;
    const normal=model({plan:[1,2].map(choice=>({choice,action:"ASK"}))});
    const result=await normal.prioritize(p.facts,"PHOTO",signal,coverage,true,true);
    const data=JSON.parse(JSON.parse(normal.sent[0])[1].content);
    assert.deepEqual(data.referenceOnly,{counts:[{service:"PHOTO",state:"QUESTION",count:2},
      {service:"PHOTO",state:"EXCLUDED",count:1},{service:"PHOTO",state:"HELD",count:1}]});
    assert.deepEqual(data.reviewTargets.map((r:any)=>r.choice),[1,2]);
    assert.equal(data.reviewTargets[0].publicText,"“Summer exhibit 1”");
    assert.doesNotMatch(normal.sent[0],/private-|PHOTO\/|matchedCopy/);
    assert.ok(result && "plan" in result && result.plan);
    const question=choice===1?"Is this a photograph you recognize?":"What, if anything, was changed in this scene?";
    const planner=model({choice,question});
    const run=()=>planner.postQuestion(p.facts,result.plan!,"PHOTO",signal);
    if(choice===5){await assert.rejects(run()); continue;}
    const picked=await run();
    assert.ok(picked);
    assert.equal(JSON.parse(JSON.parse(planner.sent[0])[1].content).requestedFact,"change");
    assert.ok(p.apply(picked.ref,undefined,signal,result.plan,picked.question));
    assert.equal(draw().selected,rows[choice-1]);
    assert.ok(draw().text!.includes(question));
    assert.equal(draw().postQuestion,question);
    assert.ok(!draw().text!.includes("What, if anything, was altered in this post?"));
  }
});

test("unexplained holds on eligible versions go back to Planner without becoming findings or answers",async()=>{
  const rows=Array.from({length:5},(_,i)=>({ref:crypto.randomUUID(),service:"PHOTO" as const,
    advertised:i===4,hasContext:true,publicText:"Exhibit "+i}));
  const coverage=Array.from({length:137},(_,i)=>i<5 ? {service:"PHOTO",state:"QUESTION"} :
    {service:"VIDEO",state:"HELD",ref:"NEVER_SHARED"});
  const plan=rows.map((_,i)=>({choice:i+1,action:i===2 ? "CONTEXT":"GOAL",group:i+1}));
  const goal=["Check where my picture appears.","Help me prepare requests. Ask before sending."];
  const normal=model({plan});
  const result=await normal.prioritize(rows,goal,signal,coverage,true,true);
  assert.ok(result && "plan" in result && result.plan && !("ref" in result));
  assert.deepEqual(result.plan.map(item=>item.action),["FACT","FACT","CONTEXT","FACT","FACT"]);
  const data=JSON.parse(JSON.parse(normal.sent[0])[1].content);
  assert.deepEqual(data.referenceOnly,{counts:[{service:"PHOTO",state:"QUESTION",count:5},
    {service:"VIDEO",state:"HELD",count:132}]});
  assert.doesNotMatch(normal.sent[0],/NEVER_SHARED/);
  assert.equal(data.reviewTargets.length,5);
  const question="What, if anything, looks changed in this picture?";
  const writer=model({choice:1,question});
  assert.deepEqual(await writer.postQuestion(rows,result.plan,goal,signal),{ref:rows[0].ref,question});
  assert.deepEqual(JSON.parse(JSON.parse(writer.sent[0])[1].content).goal,goal);
  assert.equal(await model({hold:true}).postQuestion(rows,result.plan,goal,signal),undefined);
  const mixed=await model({plan:plan.map((row,i)=>i===4 ? row : {...row,action:"ASK"})})
    .prioritize(rows,goal,signal,coverage,true,true);
  assert.ok(mixed && "plan" in mixed && mixed.plan && "ref" in mixed);
  assert.equal(mixed.ref,rows[0].ref);
  assert.equal(mixed.plan.at(-1)?.action,"FACT");
  const button=await model({plan}).prioritize(rows,undefined,signal,coverage,true,true);
  assert.ok(button && "plan" in button && button.plan);
  assert.deepEqual(button.plan,result.plan);
});

test("review respects quoted exclusions and leaves incomplete checks, label-only and unshared posts on hold",async()=>{
  const {reviewQueue}=await import("./ui/scoped-answers.ts");
  const rows=[{caption:"Winter fair"},{caption:"Second exhibit"},{tag:"Paid partnership"},{}]
    .map((post,i)=>({ref:"private-"+i,version:1,matchedCopy:false,followUp:i===1,post:{...post,service:"PHOTO"}}));
  const {facts}=reviewQueue().next(rows,()=>{},true).proposal!;
  const restriction="겨울 축제 게시물은 제외해 주세요";
  const goal=["사진을 검토해 주세요. "+restriction+"."];
  const plan=facts.map(({followUp,hasContext},i)=>followUp || !hasContext ?
    {choice:i+1,action:"CONTEXT"} : {choice:i+1,action:"GOAL",restriction});
  const result=await model({plan}).prioritize(facts,goal,signal,[],true,true);
  assert.ok(result && "plan" in result && result.plan);
  assert.deepEqual(result.plan.map(row=>row.action),plan.map(row=>row.action));
  assert.equal(result.plan.filter(row=>row.action==="GOAL").length,1);
  assert.doesNotMatch(JSON.stringify(result),/겨울|restriction/);
  await assert.rejects(model({hold:true}).postQuestion(facts,result.plan,goal,signal));
  for(const patch of [{restriction:"Winter fair"},{restriction:""},{restriction:"."},{action:"ASK"},{restriction:null},{site:"Frame"}]){
    const bad=plan.map(row=>row.action==="GOAL" ? {...row,...patch}:row);
    await assert.rejects(model({plan:bad}).prioritize(facts,goal,signal,[],true,true));
  }
  const legacy=model({plan:plan.map(({choice,action})=>({choice,action}))});
  const withheld=await legacy.prioritize(facts,goal,signal,[],true,false);
  assert.ok(withheld && "plan" in withheld && withheld.plan?.every(row=>row.action!=="FACT"));
  assert.doesNotMatch(legacy.sent[0],/겨울|Winter fair|Second exhibit/);
});

test("an all-context hold lets Planner consider every eligible version once and still decline",async()=>{
  const {reviewQueue}=await import("./ui/scoped-answers.ts");
  const goal=selectReview("Start with marked posts, then keep the others.",["Skip the parade."],[1,0],undefined,"PAID","ORDER")!;
  const rows=[{caption:"Station walk"},{title:"Summer sale",sponsored:true},{caption:"Parade"},
    {body:"An unfinished check"},{caption:"…",tag:"Paid partnership"},{tag:"Free"},{caption:"Later"}]
    .map((post,i)=>({ref:"private-"+i,version:1,matchedCopy:false,followUp:i===3,post:{...post,service:"VIDEO"}}));
  const queue=reviewQueue();
  const draw=()=>queue.next(rows,()=>{},true);
  draw().open!(rows.at(-1)!.ref);
  draw().hold!();
  const {facts}=draw().proposal!;
  const plan=facts.map(({publicText},i)=>publicText?.includes("Parade") ?
    {choice:i+1,action:"GOAL",restriction:"Skip the parade."} : {choice:i+1,action:"CONTEXT"});
  const normal=model({plan});
  const result=await normal.prioritize(facts,goal,signal,[],true,true);
  assert.ok(result && "plan" in result && result.plan && !("ref" in result));
  assert.equal(normal.sent.length,1);
  assert.doesNotMatch(normal.sent[0],/Later|private-/);
  assert.equal(result.plan.filter(p=>p.action==="GOAL").length,1);
  const eligible=["Summer sale","Station walk"].map(text=>facts.findIndex(f=>f.publicText?.includes(text))+1);
  const question="What looks different in this version, if anything?";
  const planner=model({choice:eligible[1],question});
  assert.deepEqual(await planner.postQuestion(facts,result.plan,goal,signal),{ref:facts[eligible[1]-1].ref,question});
  assert.equal(planner.sent.length,1);
  const input=JSON.parse(JSON.parse(planner.sent[0])[1].content);
  assert.deepEqual(input.questionOptions.map((item:{choice:number;action:string})=>[item.choice,item.action]),
    eligible.map(choice=>[choice,"FACT"]));
  assert.equal(input.reviewFirst,"PAID");
  assert.doesNotMatch(planner.sent[0],/unfinished|Paid partnership|Free|Later|private-/);
  assert.equal(await model({hold:true}).postQuestion(facts,result.plan,goal,signal),undefined);
  for(const {choice} of plan) if(!eligible.includes(choice))
    await assert.rejects(model({choice,question}).postQuestion(facts,result.plan,goal,signal));
  const withheld=await model({plan:plan.map(({choice})=>({choice,action:"CONTEXT"}))})
    .prioritize(facts,goal,signal,[],true,false);
  assert.ok(withheld && "plan" in withheld && withheld.plan);
  await assert.rejects(model({choice:eligible[1],question}).postQuestion(facts,withheld.plan,goal,signal));
});

test("a fragment or an order is not enough to exclude a version from clarification",async()=>{
  const rows=[{ref:crypto.randomUUID(),service:"PHOTO" as const,advertised:false,hasContext:true,publicText:"New exhibit"}];
  const goal="Start with paid posts, then the others.";
  const ordered=selectReview(goal,[],[0],undefined,"PAID","ORDER")!;
  for (const restriction of ["a","then the others",goal]) {
    const result=await model({plan:[{choice:1,action:"GOAL",restriction}]})
      .prioritize(rows,restriction===goal ? ordered : [goal],signal,[],true,true);
    assert.ok(result && "plan" in result && result.plan);
    assert.equal(result.plan[0].action,"FACT");
  }
  const plan=[{choice:1,action:"ASK" as const}];
  const question="Was this photo changed?";
  const answer={choice:1,question,reason:"The visitor can clarify."};
  assert.deepEqual(await model(answer).postQuestion(rows,plan,ordered,signal),{ref:rows[0].ref,question});
  for(const extra of [{reason:true},{submit:true},{question:"The platform took it down. Was this altered?"},
      {question:"We confirmed your photo was edited. What changed?"},
      {question:"What changed from the picture you first uploaded?"},
      {question:"Is this the clip you originally published?"},
      {question:"How does this compare with the picture on your profile?"}]) {
    await assert.rejects(model({...answer,...extra}).postQuestion(rows,plan,ordered,signal));
  }
});

test("a group preference keeps every eligible version and cannot transfer category advice to another one",async()=>{
  const groups=([
    {service:"PHOTO",advertised:false,unknownLabel:true},
    {service:"PHOTO",advertised:true},
    {service:"VIDEO",advertised:false},
    {service:"VIDEO",advertised:true},
  ] as const).map((post,i)=>({...post,ref:crypto.randomUUID(),hasContext:true,publicText:"Public detail "+i}));
  const plan=groups.map((_,i)=>({choice:i+1,action:"ASK",group:i+1}));
  for (const [first,expected] of [["PAID",[2,4,1,3]],["UNMARKED",[3,1,2,4]],
    ["VIDEO",[3,4,1,2]],["PHOTO",[1,2,3,4]]] as const) {
    const request=selectReview("Start with "+first+". Keep the others.",[],[0],undefined,first,"ORDER")!;
    const normal=model({plan,order:["SYNTHETIC"]});
    const result=await normal.prioritize(groups,request,signal,[],true,true);
    assert.ok(result && "plan" in result && result.plan && "ref" in result);
    assert.deepEqual(result.plan.map(row=>row.choice),expected);
    assert.ok(result.plan.every(row=>row.action==="ASK"));
    assert.equal(result.ref,groups[expected[0]-1].ref);
    assert.deepEqual(result.order,first==="PHOTO" ? ["SYNTHETIC"] : undefined);
    const writer=model({choice:expected[0],question:"How does this version look different, if at all?"});
    assert.equal((await writer.postQuestion(groups,result.plan,request,signal))?.ref,result.ref);
    for (const agent of [normal,writer]) {
      const data=JSON.parse(JSON.parse(agent.sent[0])[1].content);
      assert.equal(data.reviewFirst,first);
      assert.equal(data.reviewOnly,undefined);
      assert.deepEqual(data.goal,[...request]);
    }
  }
  const request=selectReview("Marked partnerships first.",[],[0],undefined,"PAID","ORDER")!;
  const held=plan.map(row=>groups[row.choice-1].advertised ? {...row,action:"GOAL"}:row);
  const result=await model({plan:held}).prioritize(groups,request,signal,[],true,true);
  assert.ok(result && "plan" in result && result.plan);
  assert.deepEqual(result.plan.map(row=>row.choice),[2,4,1,3]);
  assert.deepEqual(result.plan.map(row=>row.action),["FACT","FACT","ASK","ASK"]);
  const question="Which details, if any, look different?";
  const fallback=model({choice:1,question});
  assert.equal((await fallback.postQuestion(groups,result.plan,request,signal))?.ref,groups[0].ref);
  assert.deepEqual(JSON.parse(JSON.parse(fallback.sent[0])[1].content).questionOptions.map((row:{choice:number})=>row.choice),[2,1]);
  await assert.rejects(model({choice:3,question}).postQuestion(groups,result.plan,request,signal));
  assert.equal((await model({choice:2,question}).postQuestion(groups,result.plan,request,signal))?.ref,groups[1].ref);
  await assert.rejects(model({hold:true}).postQuestion(groups,result.plan,request,signal));
});

test("a selected review request binds Planner to the first ASK, preserving choice and category rank",async()=>{
  const groups=[false,true].map(advertised=>({ref:crypto.randomUUID(),service:"PHOTO" as const,
    advertised,hasContext:true,publicText:advertised?"paid option":"OTHER_CAPTION"}));
  const goal=["Review the paid posts first. Keep the rest."];
  const question="What, if anything, looks different?";
  for (const action of ["ASK","FACT","GOAL","CONTEXT"]) {
    const plan=[{choice:2,group:1,action:"ASK"},{choice:1,group:2,action}];
    const result=await model({plan,order:["SYNTHETIC"]}).prioritize(groups,goal,signal,[],true,true);
    assert.ok(result && "plan" in result && result.plan && "ref" in result);
    assert.deepEqual(result.order,["SYNTHETIC"]);
    const writer=model({choice:2,question});
    const got=await writer.postQuestion(groups,result.plan,goal,signal);
    assert.equal(got?.ref,result.ref);
    assert.doesNotMatch(writer.sent[0],/OTHER_CAPTION|PHOTO\//);
    await assert.rejects(model({choice:1,question}).postQuestion(groups,result.plan,goal,signal));
    await assert.rejects(model({hold:true}).postQuestion(groups,result.plan,goal,signal));
  }
  const facts=[{choice:2,action:"FACT" as const},{choice:1,action:"FACT" as const}];
  assert.equal(await model({hold:true}).postQuestion(groups,facts,goal,signal),undefined);
  await assert.rejects(model({choice:1,question}).postQuestion(groups,facts,goal,signal));
});

test("112 case context: the actual review request reaches both agents unchanged",async()=>{
 const groups=[{ref:crypto.randomUUID(),service:"PHOTO",advertised:true,hasContext:true,publicText:"caption"}] as const;
 for (const request of ["광고부터 확인해줘. 다른 사진도 봐줘.", "광고만 확인해줘.", "  Videos first.\nThen photos.  ",undefined]){
   const plan=[{choice:1,group:1,action:"ASK" as const}];
   const normal=model({plan}),planner=model({choice:1,question:"What changed?"});
   await normal.prioritize(groups,request,signal,[],true,true);
   await planner.postQuestion(groups,plan,request,signal);
   for(const agent of [normal,planner]){
     const messages=JSON.parse(agent.sent[0]);
     assert.equal(JSON.parse(messages[1].content).goal,request);
     if(request) assert.ok(!messages[0].content.includes(request));
     assert.ok(!agent.sent[0].includes(groups[0].ref));
   }
 }
});

test("112 review wording stays in its active session, not in the public view or topic list",async()=>{
 const request="  광고부터 검토하고 다른 게시물도 봐 주세요.  ";
 let planning=true;
 let answer:object={reply:"I can start with ads."};
 const session=createChatSession({runAgent:async(_input,turn)=>{if(planning) turn.onReviewSelection?.([_input.message]);return answer;},configureModel:({settings})=>({...settings,route:"BYOK",ready:true})});
 await session.saveSettings({mode:"BYOK",provider:"https://model.example/v1",model:"fixture"});
 await session.saveKey("test-key");
 assert.equal(await session.send(request,()=>{}),true);
 assert.deepEqual(session.reviewRequest?.(),[request]);
 assert.ok(!JSON.stringify(session.view()).includes(request));
 assert.ok(!JSON.stringify(session.publicGoals?.()).includes(request));
 planning=false;
 answer={reply:"You can ask about privacy."};
 assert.equal(await session.send("Do you keep my pictures?",()=>{}),true);
 assert.deepEqual(session.reviewRequest?.(),[request]);
 session.clear();
 assert.equal(session.reviewRequest?.(),undefined);
});

test("112 accepted preparation keeps the visitor's wording, never a rejected proposal or the model's paraphrase",async()=>{
 const session=createChatSession({runAgent:async(input,turn)=>{turn.onReviewSelection?.([input.message]);return {reply:"Check the site permission.",edit:"draft:Weave:SYNTHETIC"};},
   configureModel:({settings})=>({...settings,route:"BYOK",ready:true})});
 await session.saveSettings({mode:"BYOK",provider:"https://model.example/v1",model:"fixture"});
 await session.saveKey("test-key");
 const ask=(message:string,accepted:boolean)=>session.send(message,undefined,{step:"matches",options:["draft:Weave:SYNTHETIC"],
   confirmedMessage:message,current:()=>true,apply:()=>accepted});
 await ask("Weave, please review only ads.",false);
 assert.equal(session.reviewRequest?.(),undefined);
 const message="Weave 합성 신고를 준비해줘. 광고만 확인해줘.";
 assert.equal(await ask(message,true),true);
 assert.deepEqual(session.reviewRequest?.(),[message]);
 session.retire();
 assert.equal(session.reviewRequest?.(),undefined);
});

test("112 selected originals: Intake intent, correction, site preparation and permitted review",async t=>{
 const session=createChatSession({runAgent:publicAgent(network),configureModel:({settings})=>({...settings,route:"BYOK",ready:true})});
 await session.saveSettings({mode:"BYOK",provider:"https://model.example/v1",model:"fixture"});
 await session.saveKey("test-key");
 const queue:object[]=[];
 const sent:{role:string;content:string}[][]=[];
 t.mock.method(globalThis,"fetch",async(_url:unknown,init?:RequestInit)=>{
   sent.push(JSON.parse(String(init?.body)).messages);
   return Response.json({choices:[{message:{content:JSON.stringify(queue.shift())}}]});
 });
 t.after(()=>session.clear());
 const describe="제 사진이 허락 없이 쓰였어요.";
 const first="광고부터 검토해줘.";
 const corrected="이제 사진만 보고 Weave 신고를 준비해줘.";
 const siteOnly="Please prepare a report on Weave.";
 const edit="draft:Weave:SYNTHETIC";
 const initial=(message:string)=>session.send(message,()=>{});
 const next=(message:string,accepted=true)=>session.send(message,undefined,{step:"matches",options:[edit],
   confirmedMessage:message,current:()=>true,apply:()=>accepted});
 const select=(intent:string,answer:object)=>queue.push({delegate:"Planner",intent},answer);
 select("피해 설명",{reply:"I can help with that.",questions:["subject"]});
 assert.ok(await initial(describe));
 assert.equal(session.reviewRequest?.(),undefined);
 select("검토 순서 요청",{reply:"I can start with ads.",reviewRefs:[0]});
 assert.ok(await initial(first));
 assert.deepEqual(session.reviewRequest?.(),[first]);
 select("이전 범위를 정정하고 준비 요청",{fields:[],edit,reviewRefs:[0]});
 assert.ok(await next(corrected));
 assert.deepEqual(JSON.parse(sent.at(-2)![1].content),{current:corrected,activeReview:[{id:1,original:first}]});
 assert.deepEqual(JSON.parse(sent.at(-1)![1].content),{current:corrected,activeReview:[{id:1,original:first}],intent:"이전 범위를 정정하고 준비 요청"});
 assert.deepEqual(session.reviewRequest?.(),[corrected]);
 select("일반 문의",{reply:"Your provider receives your chat message."});
 assert.ok(await initial("일반 질문"));
 select("준비 요청",{fields:[],edit,reviewRefs:[1,0]});
 assert.ok(await next(siteOnly));
 assert.deepEqual(session.reviewRequest?.(),[corrected,siteOnly]);
 const targets=[{ref:crypto.randomUUID(),service:"PHOTO",advertised:false,hasContext:true,publicText:"public"}] as const;
 const plan=[{choice:1,group:1,action:"ASK" as const}];
 const verify=async(expected:string[]|undefined)=>{
   const normal=model({plan}),planner=model({choice:1,question:"What changed?"});
   await normal.prioritize(targets,session.reviewRequest?.(),signal,[],true,true);
   await planner.postQuestion(targets,plan,session.reviewRequest?.(),signal);
   for(const agent of [normal,planner]){
     const messages=JSON.parse(agent.sent[0]);
     assert.deepEqual(JSON.parse(messages[1].content).goal,expected);
     assert.doesNotMatch(agent.sent[0],/일반 질문|허락 없이|광고부터|이전 범위를 정정/);
   }
 };
 await verify([corrected,siteOnly]);
 const more="  날짜가 보이면 최근 글부터.\n나머지도 검토해줘.  ";
 select("추가 기준",{fields:[],edit,reviewRefs:[1,0,2]});
 assert.ok(await next(more));
 await verify([corrected,more,siteOnly]);
 select("기준 정정",{fields:[],edit,reviewRefs:[0]});
 await next("거절한 요청",false);
 assert.deepEqual(session.reviewRequest?.(),[corrected,more,siteOnly]);
 for(const refs of [[4],[1,1],[-1],["현재 문장"],[0.2]]){
   select("정정",{fields:[],edit,reviewRefs:refs});
   assert.equal(await next("범위를 바꿔줘."),false);
   assert.deepEqual(session.reviewRequest?.(),[corrected,more,siteOnly]);
 }
 select("단순 준비",{fields:[],edit,reviewRefs:[2]});
 assert.ok(await next(siteOnly));
 assert.deepEqual(session.reviewRequest?.(),[more]);
 const replacement="최근 순서는 취소하고 편집된 사진을 우선 검토해줘.";
 select("검토 기준만 교체",{fields:[],reviewRefs:[0]});
 assert.ok(await next(replacement));
 await verify([replacement]);
 select("검토 기준만 지우기",{fields:[],reviewRefs:[]});
 assert.ok(await next("우선순위만 전부 지워줘."));
 await verify(undefined);
 select("다시 기준 지정",{fields:[],reviewRefs:[0]});
 assert.ok(await next(more));
 assert.deepEqual(session.reviewRequest?.(),[more]);
 await session.saveSettings({mode:"BYOK",provider:"https://other.example/v1",model:"fixture"});
 assert.equal(session.reviewRequest?.(),undefined);
 assert.equal(queue.length,0);
});

test("112 selected originals: a refocus is pending until confirmed, revoked signals cannot revive it",async t=>{
 const session=createChatSession({runAgent:publicAgent(network),configureModel:({settings})=>({...settings,route:"BYOK",ready:true})});
 await session.saveSettings({mode:"BYOK",provider:"https://model.example/v1",model:"fixture"});
 await session.saveKey("test-key");
 const queue:object[]=[];
 t.mock.method(globalThis,"fetch",async()=>Response.json({choices:[{message:{content:JSON.stringify(queue.shift())}}]}));
 const first="먼저 공개된 것부터 봐줘.";
 queue.push({delegate:"Planner",intent:"review order"},{reply:"I can do that.",reviewRefs:[0]});
 assert.ok(await session.send(first,()=>{}));
 const change=async(message:string,reviewRefs?:number[])=>{
   let confirm:(()=>boolean)|undefined;
   queue.push({delegate:"Planner",intent:"change"},{kind:"priority",edit:"refocus",reply:"Change order?",reviewRefs});
   const ok=await session.send(message,undefined,{step:"change",options:["refocus"],confirmedMessage:message,
     current:()=>true,apply:(_edit,apply)=>{confirm=apply;}});
   return {ok,confirm};
 };
 assert.equal((await change("빠진 참조")).ok,false);
 const updated="  캡션이 다른 게시물만 검토해줘.  ";
 const action=await change(updated,[0]);
 assert.ok(action.ok);
 assert.deepEqual(session.reviewRequest?.(),[first]);
 assert.ok(action.confirm?.());
 assert.deepEqual(session.reviewRequest?.(),[updated]);
 const reset=await change("우선순위 취소",[]);
 assert.ok(reset.confirm?.());
 assert.equal(session.reviewRequest?.(),undefined);
 const stale=await change(first,[0]);
 assert.ok(stale.confirm);
 session.clear();
 assert.equal(stale.confirm(),false);
 assert.equal(session.reviewRequest?.(),undefined);
});

test("113 Planner can clarify missing facts without promoting unrelated or user-held posts",async()=>{
  const {reviewQueue}=await import("./ui/scoped-answers.ts");
  const rows=[1,2,3,4,5].map(i=>({ref:"private-"+i,version:1,matchedCopy:false,
    post:{service:"PHOTO",caption:"Public scene "+i}}));
  const queue=reviewQueue();
  const draw=()=>queue.next(rows,()=>{},true);
  const p=draw().proposal!;
  const plan=rows.map((_,i)=>({choice:i+1,action:"FACT" as const,group:i+1}));
  const result=await model({plan}).prioritize(p.facts,undefined,signal,[],true,true);
  assert.ok(result && "plan" in result && result.plan);
  const question="What do you know about this version of the photo?";
  const planner=model({choice:4,question});
  const picked=await planner.postQuestion(p.facts,result.plan,undefined,signal);
  assert.ok(picked);
  const input=JSON.parse(JSON.parse(planner.sent[0])[1].content);
  assert.deepEqual(input.questionOptions.map((v:{action:string})=>v.action),Array(5).fill("FACT"));
  assert.doesNotMatch(planner.sent[0],/private-|PHOTO\/|matchedCopy/);
  assert.ok(!p.apply(p.facts[3].ref,undefined,signal,result.plan));
  assert.ok(p.apply(picked.ref,undefined,signal,result.plan,picked.question));
  const task=draw();
  assert.equal(task.selected,rows[3]);
  assert.ok(task.text?.includes(question));
  assert.equal(queue.disposition(rows[3].ref,1),"FACT");
  task.hold!();
  const next=draw().proposal!;
  assert.equal(next.facts.length,4);
  assert.ok(!next.facts.some(item=>item.publicText?.includes("scene 4")));
  const rest=[{choice:1,action:"GOAL"},{choice:2,action:"CONTEXT"},{choice:3,action:"FACT"},{choice:4,action:"FACT"}] as const;
  for (const choice of [1,2,5]){
    await assert.rejects(model({choice,question}).postQuestion(next.facts,rest,undefined,signal));
  }
  await assert.rejects(model({hold:true,choice:4}).postQuestion(next.facts,rest,undefined,signal));
  assert.equal(await model({hold:true}).postQuestion(next.facts,rest,undefined,signal),undefined);
  const held=model({hold:true,reason:"More facts needed."});
  assert.equal(await held.postQuestion(next.facts,rest,undefined,signal),undefined);
  await assert.rejects(held.postQuestion(next.facts,[{choice:1,action:"ASK"}],undefined,signal));
  await assert.rejects(model({hold:true,choice:1,reason:"More facts needed."}).postQuestion(next.facts,rest,undefined,signal));
  assert.ok(next.apply("",undefined,signal,rest));
  assert.equal(draw().selected,undefined);
  assert.ok(draw().open);
});

test("117 preserve only accountable investigation and review decisions",async()=>{
  assert.equal((await model({choice:2,goal:null}).choose(context,signal) as {clueRef:string}).clueRef,"c3");
  assert.deepEqual(await model({reply:"hold",reason:"Not enough evidence."}).choose(context,signal),{hold:true});
  const ref=crypto.randomUUID();
  const groups=[{ref,service:"PHOTO" as const,advertised:false,hasContext:true}];
  const plan=[{choice:1,action:"ASK" as const}];
  for(const input of [plan,{plan:[{...plan[0],group:null}],order:[]}])
    assert.deepEqual(await model(input).prioritize(groups,undefined,signal,[],true),{ref,plan,order:undefined});
  const question="What changed?";
  assert.deepEqual(await model({choice:1,reply:question,hold:false}).postQuestion(groups,plan,undefined,signal),{ref,question});
  for(const extra of [{choice:"1"},{hold:true},{reply:"Something different?"},{approve:true}])
    await assert.rejects(model({choice:1,question,...extra}).postQuestion(groups,plan,undefined,signal));
});

test("an ordinary FACT cannot crowd an eligible preferred CONTEXT out of Planner",async()=>{
  const request=selectReview("Prioritize sponsored posts. Keep the rest.",[],[0],undefined,"PAID","ORDER")!;
  const question="Is anything different in this version?";
  for (const flag of ["eligible","followUp","unknownLabel","noContext"]) {
    const groups=[false,true].map(advertised=>({ref:crypto.randomUUID(),service:"PHOTO" as const,advertised,
      hasContext:flag!=="noContext",publicText:flag==="noContext" ? "" : "A public caption",
      followUp:flag==="followUp",unknownLabel:flag==="unknownLabel"}));
    const plan=[{choice:1,action:"FACT"},{choice:2,action:"CONTEXT"}];
    const result=await model({plan}).prioritize(groups,request,signal,[],true,true);
    assert.ok(result && "plan" in result && result.plan);
    const preferred=flag==="eligible";
    const planner=model({choice:preferred ? 2 : 1,question});
    assert.equal((await planner.postQuestion(groups,result.plan,request,signal))?.ref,groups[preferred ? 1 : 0].ref);
    assert.equal(await model({hold:true}).postQuestion(groups,result.plan,request,signal),undefined);
  }
});
