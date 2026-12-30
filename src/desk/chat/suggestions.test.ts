import assert from "node:assert/strict";
import test from "node:test";
import { publicAgent } from "./run-agent.ts";
import { createChatSession } from "./session.ts";
import { createByokChat } from "./byok.ts";
import type { DeskNetwork } from "../executor/desk-network.ts";

const network: DeskNetwork = {
  start: "Intake", plannerInstructions: "Plan", delegate: () => true,
  allowedPeers: () => [], accepts: () => false,
};
const input = { agent: "Intake", message: "Someone altered my image and used my name." } as const;
const ask = (reply: string) => {
  let count=0;
  return publicAgent(network)(input, {
    signal: new AbortController().signal, callModel: async () => ({ reply: ++count===1 ? '{"delegate":"Planner"}' : reply }),
  });
};

test("only a reply with one to three distinct supported reasons can suggest case fields", async () => {
  const reply = "Please check the details.";
  const suggestions = ["SYNTHETIC", "IMPERSONATION"];
  assert.deepEqual(await ask(JSON.stringify({ reply, suggestions })), { reply, suggestions });
  assert.deepEqual(await ask(JSON.stringify({ reply, suggestions: [] })), { reply });
  for (const answer of [
    { reply, suggestions, consent: true }, { reply, suggestions, address: "https://social.example/PHOTO/17" },
    { reply, suggestions: [...suggestions, "SYNTHETIC"] },
    { reply, suggestions: ["YES"] }, { reply, suggestions: ["SYNTHETIC", { grant: true }] },
    { reply, suggestions, delegate: "Planner" }, { reply, suggestions, subject: "SELF_ADULT" },
  ]) assert.deepEqual(await ask(JSON.stringify(answer)), { state: "STOP", calls: 0 });
  assert.deepEqual(await ask('{"reply":"a","reply":"b","suggestions":["SYNTHETIC"]}'), { state: "STOP", calls: 0 });
});

test("clearing the tab before a reply arrives cannot populate the next case", async () => {
  const session = createChatSession({
    configureModel: () => ({ route: "none", ready: false }),
    runAgent: async () => ({ reply: "Yes", suggestions: ["SYNTHETIC"] }),
  });
  const hints: string[][] = [];
  const first = session.send(input.message, row => hints.push(row));
  session.clear();
  assert.equal(await first, false);
  assert.equal(hints.length, 0);
  assert.equal(await session.send(input.message, row => hints.push(row)), true);
  assert.deepEqual(hints, [["SYNTHETIC"]]);
});

test("follow-ups use conversation labels only and never repeat text, even through Planner", async t => {
  const requests: {role: string; content: string}[][] = [];
  const responses = [
    { delegate: "Planner" }, { reply: "private-model-prose", suggestions: ["SYNTHETIC"] },
    { delegate: "Planner" }, { reply: "Noted", sites:["Frame"] }, { delegate: "Planner" }, { reply: "Current" },
    { delegate: "Planner" }, { reply: "No older details", suggestions: ["IMPERSONATION"] }, { delegate: "Planner" }, { reply: "New case" },
  ];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)).messages);
    return Response.json({ choices: [{ message: { content: JSON.stringify(responses.shift()) } }] });
  });
  const { session, review, save } = createByokChat(publicAgent(network));
  const setup = (key: string) => save(review("https://fixture.example/v1", "model", "TYPED"), key);
  const send = (message: string) => session.send(message, () => {});
  await setup("first-test-key");
  assert.equal(await send("altered-ad-canary https://social.example/PHOTO/337?x=canary"), true);
  assert.equal(await send("Frame too."), true);
  for (const messages of requests.slice(2, 4)) {
    assert.deepEqual(messages.slice(1), [{ role: "user", content: "Frame too." }]);
    assert.match(messages[0].content, /Earlier chat topics.*SYNTHETIC, Weave, post link/);
    assert.doesNotMatch(JSON.stringify(messages), /canary|PHOTO\/337|private-model-prose/);
  }
  assert.equal(await send("What next?"), true);
  assert.match(requests[5][0].content, /Earlier chat topics.*SYNTHETIC, Frame\./);
  await setup("next-test-key");
  assert.equal(await session.confirmChange(session.pendingChange()!.version), true);
  assert.equal(await send("A fake account"), true);
  assert.doesNotMatch(requests[6][0].content, /Earlier chat topics/);
  session.clear();
  await setup("next-test-key");
  assert.equal(await send("Hi"), true);
  assert.equal(requests.length, 10);
  assert.doesNotMatch(requests[9][0].content, /Earlier chat topics/);
});

test("Intake uses only the current message, permitted labels and local public options for the Planner turn", async t => {
  const run = publicAgent({ ...network, publicOptions: () => ({
    supported: [{ name: "Weave", services: ["PHOTO"] }, { name: "Frame", services: ["VIDEO"] }],
    investigation: "fixture details", status: "fixture status",
  }) });
  const { session, save, review } = createByokChat(run);
  const requests: { messages: { role: string; content: string }[]; tools?: unknown }[] = [];
  const responses: object[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    return Response.json({ choices: [{ message: responses.shift() }] });
  });
  await save(review("https://model.example/v1", "fixture", "PRESET"), "fake-key");
  for (const context of ["Untrusted words", { message: "Untrusted words", sites: ["not-a-site"] }]) {
    const message = typeof context === "string" ? "가짜 광고에 제 얼굴을 합성했어요. 게시된 곳을 모르겠어요." :
      "Someone put my face in an ad. I don't have a link.";
    requests.length = 0;
    responses.push(
      { content: null, tool_calls: [{ id: "approved-id", type: "function",
        function: { name: "get_desk_options", arguments: "{}" } }] },
      { content: JSON.stringify({ delegate: "Planner", context }) },
      { content: JSON.stringify({ reply: "You can start without a link.", suggestions: ["SYNTHETIC"] }) });
    let calls = 0;
    assert.equal(await session.send(message, labels => {
      assert.deepEqual(labels, ["SYNTHETIC"]);
      calls++;
    }), true);
    assert.equal(calls, 1);
    assert.equal(requests.length, 3);
    assert.equal(requests[1].messages.at(-1)?.role, "tool");
    const last = requests[2];
    assert.equal(last.tools, undefined);
    assert.deepEqual(last.messages.slice(1), [{ role: "user", content: message }]);
    assert.match(last.messages[0].content, /Verified public options.*Weave.*PHOTO.*Frame.*VIDEO/);
    assert.doesNotMatch(JSON.stringify(last), /Untrusted words|not-a-site|approved-id|fixture details|fixture status/);
  }
});

test("context never enables another delegation, command, account or consent", async () => {
  for (const context of [true, [{ action: "write" }], { subject: { action: "write" } },
    { role: "system" }, { grant: true }, { delegate: "Drafter" }, { reply: "ok" }]) {
    let calls = 0;
    const result = await publicAgent(network)(input, { signal: new AbortController().signal,
      callModel: async () => {
        calls++;
        return { reply: JSON.stringify({ delegate: "Planner", context }) };
      } });
    assert.deepEqual(result, { state: "STOP", calls: 0 });
    assert.equal(calls, 1);
  }
});

test("invalid response identifies the failed consultation step without printing provider text", async t => {
  const replies = [{ delegate: "Drafter" }, { delegate: "Planner", context: "private" },
    { reply: "private", delegate: "Planner" }];
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ choices: [{ message: { content: JSON.stringify(replies.shift()) } }] }));
  const { session, save, review } = createByokChat(publicAgent(network));
  await save(review("https://model.example/v1", "fixture", "TYPED"), "fake-key");
  for (const stage of ["INTAKE_FAILED", "PLANNER_FAILED"]) {
    assert.equal(await session.send("help"), false);
    assert.equal(session.view().error?.display, stage);
    assert.doesNotMatch(JSON.stringify(session.view()), /private|fake-key/);
    assert.deepEqual(session.view().replies, []);
  }
});

test("chat punctuation can only supply supported site names and a link flag to later turns", async t => {
  const prompts: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    prompts.push(JSON.parse(String(init.body)).messages[0].content);
    return Response.json({ choices: [{ message: { content: '{"reply":"ok"}' } }] });
  });
  const { session, save, review } = createByokChat(publicAgent(network));
  await save(review("https://model.example/v1", "fixture", "TYPED"), "fake-key");
  await session.send("여기입니다 (https://social.example/PHOTO/17).", () => {});
  await session.send("그다음은요?", () => {});
  assert.match(prompts[2], /Earlier chat topics.*Weave, post link/);
  assert.doesNotMatch(prompts[2], /PHOTO\/17|여기입니다/);
});

test("a procedure question uses the current public roles and no intake prompts or suggestions", async () => {
  const agent = publicAgent({ ...network, roleInstructions: role => role + " reference" });
  for (const procedure of ["subject", "region", "intimate", "issue", "sites", "method", "connect", "prepare",
    "photos", "plan", "progress", "matches", "approval", "delivery"] as const) {
    const message = "왜 이걸 물어봐?";
    const intent = "Explain this step";
    const turns: string[] = [];
    const result = await agent({agent:"Intake",message}, {
      procedure,signal:new AbortController().signal,
      callModel: async messages => {
        const prompt = messages[0].content;
        turns.push(prompt);
        assert.ok(prompt.includes("Current step: " + procedure + ". Current Desk rule: "));
        assert.doesNotMatch(prompt,/Drafter reference|Normalizer reference|Initial visitor message/);
        if (turns.length === 1) {
          assert.ok(prompt.startsWith("Intake reference"));
          assert.equal(messages[1].content, message);
          return {reply:JSON.stringify({delegate:"Planner",intent})};
        }
        assert.ok(prompt.startsWith(network.plannerInstructions));
        assert.deepEqual(JSON.parse(messages[1].content),{current:message,activeReview:[],intent});
        return {reply:JSON.stringify({kind:"explanation",reply:"Explanation"})};
      },
    });
    assert.equal(turns.length,2);
    assert.deepEqual(result,{reply:"Explanation"});
    const mixed = await agent({agent:"Intake",message}, {
      procedure,signal:new AbortController().signal,
      callModel: async()=>({reply:JSON.stringify({reply:"Explanation",suggestions:["IMPERSONATION"]})}),
    });
    assert.deepEqual(mixed,{state:"STOP",calls:0});
  }
});

test("B04 applies the model's purpose and each service's supported evidence independently", async () => {
  const {reasonPlan,proposedReason} = await import("./suggestions.ts");
  const order = ["SYNTHETIC","IMPERSONATION","NCII"] as const;
  const plan=reasonPlan([...order],{PROFILE:["IMPERSONATION"],VIDEO:["INTIMATE","SYNTHETIC"]});
  assert.ok(plan);
  assert.equal(proposedReason(plan,"PROFILE",[...order]),"IMPERSONATION");
  assert.equal(proposedReason(plan,"PHOTO",[...order]),"SYNTHETIC");
  assert.equal(proposedReason(plan,"VIDEO",[...order]),"NCII");
  assert.equal(proposedReason(plan,"PROFILE",["NCII"]),"NCII");
  assert.equal(proposedReason(plan,"VIDEO",["IMPERSONATION"]),undefined);
  for(const pref of [{PHOTO:["NCII"]},{POST:["SYNTHETIC"]},{PROFILE:["SYNTHETIC","SYNTHETIC"]},null])
    assert.equal(reasonPlan(["SYNTHETIC"],pref),undefined);
});

test("04 same-provider public topic changes survive procedure turns without private answers", async t => {
  const prompts:string[] = [];
  const replies:unknown[] = [];
  t.mock.method(globalThis,"fetch",async (_url:string,init:RequestInit)=>{
    const {messages}=JSON.parse(String(init.body));
    prompts.push(messages[0].content);
    return Response.json({choices:[{message:{content:JSON.stringify(replies.shift())}}]});
  });
  const {session,review,save}=createByokChat(publicAgent(network));
  await save(review("https://a.example/v1","fixture","TYPED"),"fixture-first");
  replies.push({delegate:"Planner"},{reply:"private-model-prose",suggestions:["IMPERSONATION"],sites:["Weave","Frame"]});
  assert.ok(await session.send("private-turn-1",()=>{}));
  async function ask(edit?:import("./turn.ts").Edit, applied=true) {
    const message="next public input";
    replies.push({delegate:"Planner"},{reply:"ok",edit});
    assert.ok(await session.send(message,()=>{},{step:"sites",confirmedMessage:message,current:()=>true,
      options:edit?[edit]:[],apply:()=>applied}));
    return prompts.slice(-2).map(prompt=>prompt.match(/Earlier chat topics[^:]*: ([^.]+)/)?.[1]);
  }
  const twice=(text:string)=>[text,text];
  assert.deepEqual(await ask("add:SYNTHETIC"),twice("IMPERSONATION, Weave, Frame"));
  assert.deepEqual(await ask("sites:Frame"),twice("SYNTHETIC, IMPERSONATION, Weave, Frame"));
  assert.deepEqual(await ask(),twice("SYNTHETIC, IMPERSONATION, Frame"));
  assert.deepEqual(await ask("replace:IMPERSONATION:SYNTHETIC"),twice("SYNTHETIC, IMPERSONATION, Frame"));
  assert.deepEqual(await ask("sites:both",false),twice("SYNTHETIC, Frame"));
  assert.deepEqual(await ask("sites:none"),twice("SYNTHETIC, Frame"));
  assert.deepEqual(await ask(),twice("SYNTHETIC"));
  assert.deepEqual(await ask("scope:both:face"),twice("SYNTHETIC"));
  assert.deepEqual(await ask("sites:Frame"),twice("SYNTHETIC, Weave, Frame, method:face"));
  assert.deepEqual(await ask("method:copy"),twice("SYNTHETIC, Frame, method:face"));
  assert.deepEqual(await ask(),twice("SYNTHETIC, Frame, method:copy"));
  assert.deepEqual(session.publicGoals?.(),["SYNTHETIC"]);
  await save(review("https://b.example/v1","fixture","TYPED"),"fixture-second");

  assert.ok(await session.confirmChange(session.pendingChange()!.version));
  assert.deepEqual(session.publicGoals?.(),[]);
  assert.deepEqual(await ask(),[undefined,undefined]);
  assert.doesNotMatch(JSON.stringify(prompts),/private-turn-1|private-model-prose/);
});

test("04 handoff lists options as context but refuses extra actions", async ()=>{
  const options = ["scope:both:face","sites:both"] as const;
  const handoff = {delegate:"Planner", intent:"Both sites"};
  for (const invalid of [{delegate:"Planner",actions:options}, {...handoff,actions:options},
    {...handoff,grant:true}, {...handoff,edit:options[0]}]) {
    let calls=0;
    const result=await publicAgent(network)(input,{signal:new AbortController().signal,procedure:"sites",
      options,callModel:async()=>{
        calls++;
        return {reply:JSON.stringify(invalid)};
      }});
    assert.equal(calls,1);
    assert.deepEqual(result,{state:"STOP",calls:0});
  }
  let calls=0;
  const planned = {reply:"Both sites?",edit:options[1]};
  const result=await publicAgent(network)(input,{signal:new AbortController().signal,procedure:"sites",
    options,callModel:async messages=>{
      if (++calls===1) return {reply:JSON.stringify(handoff)};
      assert.ok(messages[0].content.includes(JSON.stringify(options)));
      return {reply:JSON.stringify(planned)};
    }});
  assert.equal(calls,2);
  assert.deepEqual(result,planned);
});

test("04 site-only correction keeps the known comparison in Planner guidance", async ()=>{
  const { readFileSync } = await import("node:fs");
  const plannerInstructions = JSON.parse(readFileSync(new URL("../../runtime/public/site/desk/desk.network.json",import.meta.url),"utf8")).tools[1].instructions;
  const result=await publicAgent({...network,plannerInstructions})(input,{signal:new AbortController().signal,procedure:"scope",
    topics:["method:face","Frame","Weave"],options:["scope:Frame:face","sites:Frame"],callModel:async messages=>{
      if (!messages[0].content.startsWith(plannerInstructions)) return {reply:'{"delegate":"Planner"}'};
      assert.match(messages[0].content,/Earlier chat topics.*method:face/);
      assert.match(messages[0].content,/do not ask again about the retained method/);
      return {reply:'{"reply":"Frame","edit":"sites:Frame"}'};
    }});
  assert.deepEqual(result,{reply:"Frame",edit:"sites:Frame"});
});

test("05 explicit search preferences come only from the Planner, never from mentions",async ()=>{
  const reply="안내";
  async function result(proposal:unknown, delegate=true){
    let turn=0;
    return publicAgent(network)(input,{signal:new AbortController().signal,callModel:async()=>({
      reply:JSON.stringify(delegate && !turn++?{delegate:"Planner"}:proposal)})});
  }
  for(const search of ["scope:Frame:face","scope:Weave:copy","sites:Frame","method:face"]){
    assert.deepEqual(await result({reply,search}),{reply,search});
    assert.deepEqual(await result({reply,search,suggestions:["SYNTHETIC"]}),{reply,search,suggestions:["SYNTHETIC"]});
  }
  assert.deepEqual(await result({reply,sites:["Frame"]}),{reply,sites:["Frame"]});
  // A single wrapped code is normalized before the same allowlist check.
  assert.deepEqual(await result({reply,search:["sites:Frame"]}),{reply,search:"sites:Frame"});
  for(const search of ["review","submit","scope:other:face","scope:Frame:submit",[],["submit"],
    ["sites:Frame","sites:Weave"],[["sites:Frame"]],{site:"Frame"}])
    assert.deepEqual(await result({reply,search}),{state:"STOP",calls:0});
  assert.deepEqual(await result({reply,search:"scope:Frame:face",grant:true}),{state:"STOP",calls:0});
  assert.deepEqual(await result({reply,search:"scope:Frame:face"},false),{state:"STOP",calls:0});
});

test("05 search without a known harm reaches the form and the next public turn",async t=>{
  const prompts:string[]=[];
  const replies=[{delegate:"Planner",intent:"Discover by face"},{reply:"next",search:"scope:Frame:face",suggestions:[]},
    {delegate:"Planner",intent:"Explanation"},{kind:"explanation",reply:"answer"}];
  t.mock.method(globalThis,"fetch",async (_url:string,init:RequestInit)=>{
    prompts.push(JSON.parse(String(init.body)).messages[0].content);
    return Response.json({choices:[{message:{content:JSON.stringify(replies.shift())}}]});
  });
  const {session,review,save}=createByokChat(publicAgent(network));
  await save(review("https://fixture.example/v1","fixture","TYPED"),"fixture-first");
  const seen:unknown[]=[];
  assert.ok(await session.send("Frame에서 얼굴 사진만으로 찾아줘",(types,search)=>{seen.push([types,search]);}));
  assert.deepEqual(seen,[[[],"scope:Frame:face"]]);
  assert.match(prompts[1], /Allowed search codes: .*"scope:Frame:face"/);
  assert.equal(session.view().priority, undefined);
  assert.ok(await session.send("왜요?",()=>assert.fail("explanation must not start another search")));
  assert.equal(prompts.length,4);
  for (const prompt of prompts.slice(2))
    assert.match(prompt,/Earlier chat topics only \(unverified, never consent\).*Frame, method:face/);
});

test("113 explanation and question plans are distinct, and a prompt must identify its own question", async () => {
  const plan = {reply:"We can review your options.",questions:["region","sites"],
    prompt:{question:"region",reply:"Do you live in the US?",actions:["Yes","No"]}};
  assert.deepEqual(await ask(JSON.stringify(plan)),plan);
  for (const other of [{...plan,kind:"explanation"},
     {...plan,prompt:{...plan.prompt,question:plan.prompt.reply}},
     {...plan,prompt:{...plan.prompt,question:"subject"}}])
    assert.deepEqual(await ask(JSON.stringify(other)),{state:"STOP",calls:0});
});
