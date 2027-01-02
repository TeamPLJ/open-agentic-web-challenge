import assert from "node:assert/strict";
import test from "node:test";
import { createByokChat } from "./byok.ts";
import { publicAgent, runAgent } from "./run-agent.ts";
import { consultationLedger, turnLimits } from "./session/consultation.ts";
import type { RunAgent } from "./types.ts";
import type { DeskNetwork } from "../executor/desk-network.ts";

const network: DeskNetwork = {
  start: "Intake", plannerInstructions: "verified planner", delegate: () => true,
  allowedPeers: () => [], accepts: () => false,
  publicOptions: () => ({ supported: [], investigation: "guide", status: "status" }),
};
const answer = (content: string) => Response.json({ choices: [{ message: { content } }] });

async function open(agent: RunAgent) {
  const chat = createByokChat(agent);
  const save = (key: string) => chat.save(chat.review("https://fixture.example/v1", "fixture", "TYPED"), key);
  await save("private-key");
  return { session: chat.session, usage: chat.session.consultationUsage!, save };
}

test("R06 counts Intake, tool follow-up and Planner once each and keeps only decision data", async t => {
  const replies = [
    { content: null, tool_calls: [{ id: "tool-id", type: "function", function: { name: "get_desk_options", arguments: "{}" } }] },
    { content: '{"delegate":"Planner"}' }, { content: '{"reply":"provider-text"}' },
  ];
  t.mock.method(globalThis, "fetch", async () => Response.json({ choices: [{ message: replies.shift() }] }));
  const { session, usage, save } = await open(publicAgent(network));
  assert.equal(await session.send("visitor-text"), true);
  assert.equal(usage().attempts, 3);
  assert.deepEqual(usage().decisions.map(({ step, input, sent }) =>
    [step, input.chain.join("/"), input.remoteStep, input.projected.agent, input.projected.remote, sent]), [
      ["model", "Intake", true, 1, 1, true],
      ["get_desk_options", "Intake", false, 1, 1, false],
      ["model", "Intake", true, 2, 2, true],
      ["Planner", "Intake/Planner", false, 3, 2, false],
      ["model", "Intake/Planner", true, 3, 3, true],
    ]);
  assert.doesNotMatch(JSON.stringify(usage()), /private-key|provider-text|visitor-text|tool-id/);
  usage().decisions.length = 0;
  await save("replacement-key");
  assert.ok(await session.confirmChange(session.pendingChange()!.version));
  assert.equal(usage().decisions.length, 5);
  session.clear();
  assert.deepEqual(usage(), { attempts: 0, decisions: [] });
});

test("a fourth model request stops before fetch, and a new turn retains the tab count", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => answer("text"));
  const { session, usage } = await open(async ({ message }, { callModel }) => {
    if (message === "again") return callModel([]);
    for (let i = 0; i < 3; i++) await callModel([]);
    return callModel([]);
  });
  assert.equal(await session.send("begin"), false);
  assert.equal(session.view().error?.display, "OVER_BUDGET");
  assert.equal(session.view().modelFailure, undefined);
  assert.equal(fetch.mock.callCount(), 3);
  assert.equal(usage().decisions.at(-1)?.sent, false);
  assert.equal(usage().decisions.at(-1)?.limit, "agent");
  assert.ok(await session.send("again"));
  assert.equal(usage().attempts, 4);
});

test("failed transport counts, while a rejected request before fetch spends nothing", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error("no transport"); });
  const { session, usage } = await open(runAgent);
  assert.equal(await session.send("private-key"), false);
  assert.equal(usage().attempts, 0);
  assert.equal(await session.send("hello"), false);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(usage().attempts, 1);
});

test("blocked local delegation and cycles cannot spend a provider attempt", async () => {
  const ledger = consultationLedger({ ...turnLimits, depth: 1 });
  const signal = new AbortController().signal;
  const turn = ledger.begin(signal);
  let calls = 0;
  const result = await publicAgent(network)({ agent: "Intake", message: "hello" }, {
    signal, checkStep: turn.check, callModel: async () => {
      calls++;
      return { reply: '{"delegate":"Planner"}' };
    },
  });
  assert.deepEqual(result, { state: "OVER_BUDGET", calls: 0 });
  assert.equal(calls, 1);
  assert.equal(ledger.report().decisions[0].limit, "depth");
  const normal = consultationLedger().begin(signal);
  assert.deepEqual(normal.check("Planner"), { allowed: true, remaining: 0 });
  assert.deepEqual(normal.check("Planner"), { state: "CYCLE" });
});

test("parallel turns wait, and clearing the tab prevents a waiting call from reaching fetch", async t => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const fetch = t.mock.method(globalThis, "fetch", async () => { await held; return answer("late"); });
  const { session, usage } = await open(runAgent);
  const pending = ["one", "two", "three"].map(text => session.send(text));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fetch.mock.callCount(), turnLimits.parallel);
  session.clear();
  release();
  assert.deepEqual(await Promise.all(pending), [false, false, false]);
  assert.equal(fetch.mock.callCount(), turnLimits.parallel);
  assert.equal(usage().attempts, 0);
});

test("long prose, structured replies and discarded Planner context preserve the action boundary", async () => {
  const reply = "설명입니다. ".repeat(2500);
  const input = { agent: "Intake", message: "절차 설명" } as const;
  const agent = publicAgent(network);
  const signal = new AbortController().signal;
  const delegate = JSON.stringify({ delegate: "Planner" });
  const stop = { state: "STOP", calls: 0 };
  async function run(first: string, second?: string) {
    const turns: string[] = [];
    const result = await agent(input, { signal, callModel: async messages => {
      turns.push(messages[0].content);
      if (turns.length === 1) return { reply: first };
      assert.equal(messages[1].content, input.message); // no delegated context
      return { reply: second ?? assert.fail("unexpected Planner call") };
    } });
    assert.equal(turns.length, second === undefined ? 1 : 2);
    assert.match(turns[0], /You are Intake/);
    if (second !== undefined) assert.ok(turns[1].startsWith(network.plannerInstructions));
    return result;
  }
  for (const length of [6000, 6001, reply.length]) {
    const prose = "a".repeat(length);
    assert.deepEqual(await run(delegate, prose), { reply: prose });
  }
  for (const value of [reply, JSON.stringify({ reply }), JSON.stringify({ reply, suggestions: ["SYNTHETIC"] })]) {
    assert.deepEqual(await run(delegate, value), value === reply ? { reply: reply.trim() } : JSON.parse(value));
  }
  const context = { notes: Array(50).fill("note"), detail: { a: { b: { c: { d: { e: { replyText: reply } } } } } } };
  assert.deepEqual(await run(JSON.stringify({ delegate: "Planner", context }), JSON.stringify({ reply })), { reply });
  const duplicate = '{"reply":' + JSON.stringify(reply) + ',"reply":"again"}';
  for (const value of [JSON.stringify({ reply, delegate: "Planner" }),
    JSON.stringify({ reply, suggestions: ["SYNTHETIC"] }),
    JSON.stringify({ delegate: "Planner", context: { ...context, nested: { action: "send" } } }), duplicate])
    assert.deepEqual(await run(value), stop);
  for (const suffix of ["https://example.test", "<button>send</button>", "I submitted the report."])
    assert.deepEqual(await run(delegate, JSON.stringify({ kind: "explanation", reply: reply + suffix })), stop);
  for (const value of [duplicate, JSON.stringify({ reply, action: "send" }), JSON.stringify({ reply, grant: true })])
    assert.deepEqual(await run(delegate, value), stop);
});

test("elapsed execution time is rechecked after the provider requests a local tool", async t => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    now = 60_001;
    return Response.json({ choices: [{ message: { content: null, tool_calls: [
      { id: "tool-id", type: "function", function: { name: "get_desk_options", arguments: "{}" } },
    ] } }] });
  });
  const { session, usage } = await open(publicAgent(network));
  assert.equal(await session.send("help"), false);
  assert.equal(session.view().error?.display, "OVER_BUDGET");
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(usage().decisions.at(-1)?.limit, "seconds");
  assert.equal(usage().attempts, 1);
});

test("an omitted or empty optional preference cannot swallow the visitor's main answer", async t => {
  for (const preference of [null,{}, { VIDEO: [] }, {PHOTO:[], VIDEO:["SYNTHETIC"]}]) {
    const {session} = await open(publicAgent(network));
    let calls=0;
    const fetch = t.mock.method(globalThis,"fetch",async()=>answer(JSON.stringify(++calls===1 ? {delegate:"Planner"} : {
      reply:"Check altered posts", suggestions:["SYNTHETIC"], preference
    })));
    const suggested: string[] = [];
    try {
      assert.equal(await session.send("An altered ad", types=>suggested.push(...types)),true);
      assert.deepEqual(suggested,["SYNTHETIC"]);
      assert.deepEqual(session.view().priority?.order,["SYNTHETIC"]);
    } finally { fetch.mock.restore(); }
  }
});

test("113 Planner gets verified services without an extra options request during eligibility", async t => {
  const {session} = await open(publicAgent({...network, publicOptions:()=>({
    supported:[{name:"Frame",services:["VIDEO"]}],investigation:"guide",status:"status"
  })}));
  const fetch = t.mock.method(globalThis,"fetch",async (_url:unknown,init:RequestInit)=>{
    const body = JSON.parse(String(init.body));
    assert.equal(body.tools,undefined);
    if (body.messages[0].content.includes("You are Intake.")) assert.doesNotMatch(body.messages[0].content,/Verified public options/);
    else assert.match(body.messages[0].content,/Verified public options.*Frame.*VIDEO/);
    return answer(JSON.stringify({reply:"The relevant service is Frame."}));
  });
  assert.ok(await session.send("왜 이걸 물어봐?",undefined,{step:"region",confirmedMessage:"왜 이걸 물어봐?",current:()=>true,options:[],apply:()=>assert.fail()}));
  assert.equal(fetch.mock.callCount(),2);
});

test("null optional site and focus hints are absent and invalid hints remain rejected", async t => {
  const message = "An altered ad";
  for (const [hints, valid] of [
    [{}, true], [{focus:null}, true], [{sites:null}, true], [{sites:null, focus:null}, true],
    [{sites:["Frame"], focus:null}, true], [{sites:["Unknown"], focus:null}, false],
    [{sites:null, focus:"forged"}, false], [{sites:null, focus:"AD"}, false],
    [{focus:null, grant:true}, false], [{sites:["Frame","Frame"]}, false],
  ] as const) {
    const {session} = await open(publicAgent(network));
    const replies = [{delegate:"Planner", intent:"Altered image"},
      {reply:"Check altered posts", suggestions:["SYNTHETIC"], ...hints}];
    const fetch = t.mock.method(globalThis,"fetch",async()=>answer(JSON.stringify(replies.shift())));
    const proposals: unknown[] = [];
    try {
      assert.equal(await session.send(message, (types, search)=>proposals.push([types, search])), valid, JSON.stringify(hints));
      assert.equal(fetch.mock.callCount(), 2);
      assert.deepEqual(proposals, valid ? [[["SYNTHETIC"], undefined]] : []);
      assert.deepEqual(session.view().priority?.order, valid ? ["SYNTHETIC"] : undefined);
      assert.equal(session.reviewRequest?.(), undefined);
    } finally { fetch.mock.restore(); }
  }
});

test("review criteria come from Planner-selected originals, including requests about ads", async t => {
  const {session} = await open(publicAgent(network));
  const replies = [{delegate:"Planner",intent:"review order"},{reply:"Ads first.",reviewRefs:[0]}];
  t.mock.method(globalThis,"fetch",async()=>answer(JSON.stringify(replies.shift())));
  const message = "Review ads first.";
  assert.ok(await session.send(message, () => assert.fail("not a search")));
  assert.deepEqual(session.reviewRequest?.(), [message]);
});

test("a preference-only correction replaces or clears the active request without taking an action",async t=>{
  const {session}=await open(publicAgent(network));
  const first="Review endorsements first.",next="Focus on impersonation instead.";
  const queue:object[]=[];
  t.mock.method(globalThis,"fetch",async()=>answer(JSON.stringify(queue.shift())));
  const send=(message:string,choice:object)=>{
    queue.push({delegate:"Planner"},choice);
    return session.send(message,undefined,{confirmedMessage:message,step:"matches",current:()=>true,
      result:{checked:6,possible:3,held:1,representativeOnly:false},
      options:["draft:Weave"],apply:()=>assert.fail("a review correction is not an action")});
  };
  queue.push({delegate:"Planner"},{reply:"Understood.",reviewRefs:[0]});
  assert.ok(await session.send(first,()=>assert.fail()));
  assert.deepEqual(session.reviewRequest?.(),[first]);
  for (const invalid of [{reviewRefs:[2]},{reviewRefs:[0,0]},{reviewRefs:[],fields:["held"]},
       {reviewRefs:[],kind:"discussion",reply:"Keep the same request."}]) {
    assert.equal(await send("What’s on hold?",{fields:[],...invalid}),false);
    assert.deepEqual(session.reviewRequest?.(),[first]);
  }
  assert.ok(await send(next,{fields:[],reviewRefs:[0]}));
  assert.deepEqual(session.reviewRequest?.(),[next]);
  assert.match(session.view().replies.at(-1)!,/Review priority updated/);
  assert.ok(await send("Clear that preference.",{fields:[],reviewRefs:[]}));
  assert.equal(session.reviewRequest?.(),undefined);
  assert.match(session.view().replies.at(-1)!,/Review priority cleared/);
});

test("09 only the current confirmed question goes out even if an optional device model would veto it",async t=>{
  const saved=Object.getOwnPropertyDescriptor(globalThis,"LanguageModel");
  t.after(()=>{ if(saved) Object.defineProperty(globalThis,"LanguageModel",saved);
    else Reflect.deleteProperty(globalThis,"LanguageModel"); });
  let screens=0;
  const fetch=t.mock.method(globalThis,"fetch",async()=>answer(JSON.stringify({reply:"A general answer."})));
  const message="왜 이걸 물어봐?";
  for (const result of [undefined,"private","invalid","throw","unavailable","public"]) {
    if (!result) Reflect.deleteProperty(globalThis,"LanguageModel");
    else Object.defineProperty(globalThis,"LanguageModel",{configurable:true,value:{
      availability:async()=>result==="unavailable"?"downloadable":"available",
      create:async()=>({prompt:async()=>{
        screens++;
        if(result==="throw") throw Error();
        return result==="invalid"?"?":JSON.stringify({publicOnly:result==="public"});
      },destroy(){}})
    }});
    const {session}=await open(publicAgent(network));
    const turn={step:"region" as const,confirmedMessage:message,current:()=>true,options:[],apply:()=>assert.fail()};
    const count=fetch.mock.callCount();
    assert.equal(await session.send("Yes, "+message,undefined,turn),false);
    assert.equal(await session.send(message,undefined,{...turn,current:()=>false}),false);
    assert.equal(fetch.mock.callCount(),count);
    assert.equal(await session.send(message,undefined,turn),true,result);
    assert.equal(fetch.mock.callCount(),count+2);
  }
  assert.equal(screens,0);
});

test("invalid initial plans record the failed role without committing a proposal", async t => {
  for (const invalid of [
    {goal:"submit"}, {questions:["sites","sites"]},
    {questions:["region"],prompt:{question:"sites",reply:"Which site?",actions:[]}},
    {search:"submit"}, {sites:["Unknown"]},
  ]) {
    const {session} = await open(publicAgent(network));
    const replies = [{delegate:"Planner",intent:"Review"},
      {reply:"Rejected content",reviewRefs:[0],...invalid}];
    const fetch = t.mock.method(globalThis,"fetch",async()=>answer(JSON.stringify(replies.shift())));
    try {
      assert.equal(await session.send("Help",()=>assert.fail("unexpected suggestion")),false);
      assert.equal(fetch.mock.callCount(),2);
      assert.deepEqual(session.view().replies,[]);
      assert.equal(session.reviewRequest?.(),undefined);
      assert.equal(session.view().goal,undefined);
      assert.equal(session.view().error?.display,"PLANNER_FAILED",JSON.stringify(invalid));
    } finally { fetch.mock.restore(); }
  }
});

test("29 planner refusal, malformed response, budget and success produce distinct outcomes",async t=>{
  for(const [mode,display,calls] of [["deny","DELEGATION_DENIED",1],["invalid","INTAKE_FAILED",1],
    ["planner","PLANNER_FAILED",2],["limit","OVER_BUDGET",1],["allow",undefined,2]] as const){
    let checked=0,attempts=0;
    const agent=publicAgent({...network,delegate:()=>{checked++;return mode!=="deny"}});
    const {session,usage}=await open((request,options)=>agent(request,mode==="limit" ?
      {...options,checkStep:consultationLedger({...turnLimits,depth:1}).begin(options.signal).check} : options));
    const fetch=t.mock.method(globalThis,"fetch",async()=>answer(++attempts===1?
      mode==="invalid"?'{"delegate":"Planner","reply":"mixed"}':'{"delegate":"Planner"}':
      mode==="planner"?'{"reply":2}':'{"reply":"planned"}'));
    try {
      assert.equal(await session.send("help"),mode==="allow");
      const view=session.view();
      assert.equal(view.error?.display,display);
      assert.deepEqual(view.replies,mode==="allow"?["planned"]:[]);
      assert.equal(checked,mode==="limit"||mode==="invalid"?0:1);
      assert.equal(fetch.mock.callCount(),calls);
      assert.equal(usage().attempts,calls);
      if(mode==="deny")assert.match(view.error!.text,/not allowed.*No site/i);
      assert.doesNotMatch(view.error?.text??"",/CORS/);
    } finally {fetch.mock.restore()}
  }
});

test("a mixed draft reply preserves review scope until an explicit valid retry",async t=>{
  const {session}=await open(publicAgent(network));
  const initial="Review ads first.";
  const message="Prepare a draft for alterations on Weave.";
  const delegate={delegate:"Planner"};
  const draft={fields:["possible","held"],reasons:["UNRESOLVED"],status:true,
    edit:"draft:Weave:SYNTHETIC",reviewRefs:[0]};
  const replies=[delegate,{reply:"Let’s review.",reviewRefs:[0]},delegate,{...draft,reply:"Here are the results."},delegate,draft];
  const fetch=t.mock.method(globalThis,"fetch",async()=>answer(JSON.stringify(replies.shift())));
  assert.ok(await session.send(initial,()=>assert.fail()));
  const applied:string[]=[];
  const step:import("./turn.ts").Turn={confirmedMessage:message,step:"matches",current:()=>true,
    result:{checked:20,possible:3,held:1,representativeOnly:false,reasons:["UNRESOLVED"]},
    options:["draft:Weave:SYNTHETIC"],apply:(edit:string)=>{applied.push(edit);}};
  assert.equal(await session.send(message,undefined,step),false);
  assert.equal(fetch.mock.callCount(),4);
  assert.equal(session.view().error?.display,"PLANNER_FAILED");
  assert.deepEqual(applied,[]);
  assert.deepEqual(session.reviewRequest?.(),[initial]);
  assert.ok(await session.send(message,undefined,step));
  assert.deepEqual(applied,[draft.edit]);
  assert.deepEqual(session.reviewRequest?.(),[message]);
});

test("mixed draft offer is local, single-use and bound to the live review",async t=>{
  const {session}=await open(publicAgent(network));
  const initial="Review short clips first.",message="Prepare an alteration draft for Weave.";
  const delegate={delegate:"Planner"}, draft={fields:["possible"],edit:"draft:Weave:SYNTHETIC",
    reviewRefs:[0],reply:"Here are 900 results."};
  const replies=[delegate,{reply:"Let’s review.",reviewRefs:[0]},delegate,draft,delegate,draft];
  const fetch=t.mock.method(globalThis,"fetch",async()=>answer(JSON.stringify(replies.shift())));
  assert.ok(await session.send(initial,()=>assert.fail()));
  const applied:string[]=[];
  for (const stale of [true,false]) {
    let live=true, confirm:()=>boolean=()=>assert.fail("no offer");
    assert.ok(await session.send(message,undefined,{confirmedMessage:message,step:"matches",current:()=>live,
      result:{checked:20,possible:3,held:1,representativeOnly:false},
      options:["draft:Weave:SYNTHETIC"],apply:edit=>{applied.push(edit);},
      offerDraft:(code,apply)=>{assert.equal(code,draft.edit);confirm=apply;}}));
    assert.deepEqual(applied,[]);
    assert.deepEqual(session.reviewRequest?.(),[initial]);
    assert.doesNotMatch(session.view().replies.at(-1)!,/900/);
    live=!stale;
    assert.equal(confirm(),!stale);
    assert.equal(confirm(),false);
  }
  assert.equal(fetch.mock.callCount(),6);
  assert.deepEqual(applied,[draft.edit]);
  assert.deepEqual(session.reviewRequest?.(),[message]);
});

test("117 an unconfirmed choice does not announce the next question or an eligibility decision",async t=>{
  const {session}=await open(publicAgent(network));
  const delegate={delegate:"Planner"};
  const answerData={reply:"You are eligible. Which site?",answer:"Yes"};
  const consultation="Your provider may charge for calls.";
  const replies=[delegate,answerData,delegate,{...answerData,consultation}];
  t.mock.method(globalThis,"fetch",async()=>answer(JSON.stringify(replies.shift())));
  const step:import("./turn.ts").Turn={confirmedMessage:"Yes",step:"subject",current:()=>true,
    options:[],answers:["Yes","No"],accept:()=>true,apply:()=>assert.fail()};
  assert.ok(await session.send("Yes",undefined,step));
  assert.equal(replies.length,4);
  assert.match(session.view().replies.at(-1)!,/confirm or change/);
  for (const message of ["Yes, I am an adult acting for myself.", "Yes, and what does this cost?"]) {
    assert.ok(await session.send(message,undefined,{...step,confirmedMessage:message}));
    if (replies.length) assert.match(session.view().replies.at(-1)!,/confirm or change/);
  }
  assert.equal(session.view().replies.at(-1),consultation);
  assert.doesNotMatch(session.view().replies.join(" "),/eligible|Which site/);
});

test("a site offer during a correction can save the criteria alone once without starting review", async t=>{
  const {session}=await open(publicAgent(network));
  const first="Review ordinary posts first.",change="Change just the order. Paid posts first.";
  const intake={delegate:"Planner",intent:"Change the order.",reviewMode:"ORDER"};
  const responses=[intake,{reply:"I can help.",reviewRefs:[0]},
    intake,{reviewRefs:[1,0],reviewSites:["Weave"]}];
  t.mock.method(globalThis,"fetch",async()=>answer(JSON.stringify(responses.shift())));
  assert.ok(await session.send(first,()=>{}));
  let save:()=>boolean=()=>assert.fail();
  assert.ok(await session.send(change,undefined,{confirmedMessage:change,step:"matches",current:()=>true,
    options:["draft:Weave"],apply:()=>assert.fail(),offerDraft:()=>assert.fail(),
    offerReview:(sites,accept,canSaveCriteria)=>{
      assert.deepEqual(sites,["Weave"]);
      assert.equal(canSaveCriteria,true);
      save=accept;
    }}));
  assert.deepEqual(session.reviewRequest?.(),[first]);
  assert.equal(save(),true);
  assert.equal(save(),false);
  assert.deepEqual(session.reviewRequest?.(),[first,change]);
  assert.equal(responses.length,0);
});

test("117 both-site offer waits for one current confirmation and never runs a site edit",async t=>{
  const {session}=await open(publicAgent(network));
  const message="Review the two sites.",reviewSites=["Frame","Weave"];
  const delegate={delegate:"Planner"},plan={reviewSites,reviewRefs:[0],question:"Where should we begin?"};
  const replies=[delegate,plan,delegate,plan];
  t.mock.method(globalThis,"fetch",async()=>answer(JSON.stringify(replies.shift())));
  for(const stale of [true,false]) {
    let live=true,confirm:()=>boolean=()=>assert.fail();
    assert.ok(await session.send(message,undefined,{confirmedMessage:message,step:"matches",current:()=>live,
      options:["draft:Weave","draft:Frame"],apply:()=>assert.fail(),
      offerReview:(sites,accept)=>{assert.deepEqual(sites,reviewSites);confirm=accept;}}));
    assert.deepEqual(session.reviewRequest?.()??[],[]);
    live=!stale;
    assert.equal(confirm(),!stale);
    assert.equal(confirm(),false);
  }
  assert.deepEqual(session.reviewRequest?.(),[message]);
});

test("a conversational site offer commits only the selected originals after a live choice",async t=>{
  const {session}=await open(publicAgent(network));
  const initial="Prioritize clips.", message="Start with Frame and include both services.";
  const delegate={delegate:"Planner"},reviewSites=["Frame","Weave"];
  const plan={kind:"discussion",reply:"I suggest starting with the other service.",reviewSites,reviewRefs:[1,0]};
  const replies=[delegate,{reply:"Understood.",reviewRefs:[0]},delegate,plan,delegate,plan];
  const fetch=t.mock.method(globalThis,"fetch",async()=>answer(JSON.stringify(replies.shift())));
  assert.ok(await session.send(initial,()=>assert.fail()));
  for (const stale of [true,false]) {
    let live=true,confirm:()=>boolean=()=>assert.fail();
    assert.ok(await session.send(message,undefined,{confirmedMessage:message,step:"matches",current:()=>live,
      options:["draft:Frame","draft:Weave"],apply:()=>assert.fail(),offerDraft:()=>assert.fail(),
      offerReview:(sites,accept)=>{assert.deepEqual(sites,reviewSites);confirm=accept;}}));
    assert.doesNotMatch(session.view().replies.at(-1)!,/other service/);
    assert.deepEqual(session.reviewRequest?.(),[initial]);
    live=!stale;
    assert.equal(confirm(),!stale);
    assert.equal(confirm(),false);
  }
  assert.deepEqual(session.reviewRequest?.(),[initial,message]);
  assert.equal(fetch.mock.callCount(),6);
});
