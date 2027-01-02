import assert from "node:assert/strict";
import test from "node:test";
import { publicFiles, settings } from "../../../../scripts/sites.ts";
import { loadDeskNetwork } from "../../executor/desk-network.ts";
import { editFrom, allowed } from "../turn.ts";
import { planControls, readPlan, type StepContext } from "../conversation-plan.ts";
import { procedureRule } from "../procedure.ts";
import type { ChatSession } from "../types.ts";
import { publicAgent } from "../run-agent.ts";
// Use the shipped definition and its real loader. A partial fake network
// silently omits operation guidance even though its model stub returns an edit.
async function publishedNetwork(t: import("node:test").TestContext) {
  const sites=settings("standalone");
  const files=publicFiles("DESK",sites);
  const fetch=t.mock.method(globalThis,"fetch",async(url:string)=>{
    const body=files[new URL(url).pathname.slice(1)];
    assert.ok(body);
    return Object.defineProperty(Response.json(body,{headers:{"access-control-allow-origin":"*"}}),"url",{value:url});
  });
  try { return await loadDeskNetwork(sites.DESK.origin); }
  finally { fetch.mock.restore(); }
}

test("Planner gets only offered question IDs even when a different rule describes an option", async t => {
  const network = await publishedNetwork(t);
  const single: StepContext = {step:"identity", choices:["Not now"], sites:["Weave","Frame"], method:"face"};
  const multiple: StepContext = {...single, step:"intakePlan", choices:[], identityStep:"unauthorized",
    available:{region:["Yes","No"], identity:["Yes","No","Not now"]}};
  for (const context of [single, multiple, ...(["default","proposed","user"] as const).map(sites =>
    ({...single,scopeSource:{sites,method:"proposed" as const}}))] as StepContext[]) {
    const actions = context.available?.identity ?? context.choices;
    const answer = {question:"identity", actions, reply:context.available ?
      "Did another person pose as you without permission?" : "What name did the account use?"};
    const session = {
      pendingChange:()=>undefined, view:()=>({model:{ready:true}}),
      askForLookup:async ([system, input]:{content:string}[])=>{
        assert.doesNotMatch(system.content, /\bD\d{2}\b/);
        const data = JSON.parse(input.content);
        assert.deepEqual(data.scopeSource,context.scopeSource ?? {sites:"unknown",method:"unknown"});
        const descriptions = JSON.parse(system.content.match(/^Question descriptions by ID: (.+)$/m)![1]);
        assert.deepEqual(Object.keys(descriptions), data.available ?? [data.step]);
        assert.equal(descriptions.identity, procedureRule(context.identityStep ?? "identity"));
        return {reply:JSON.stringify(answer)};
      }
    } as unknown as ChatSession;
    assert.deepEqual(await planControls(session,network,context,new AbortController().signal),answer);
    for (const question of ["D09 impersonation","unauthorized"])
      assert.equal(readPlan(JSON.stringify({...answer,question}),context),undefined);
  }
});

test("only the current model proposal determines an edit, never the user's words or reply prose", async t => {
  const network=await publishedNetwork(t);
  const options = allowed(["sites:both","sites:none","sites:Frame"]);
  for (const edit of [undefined,...options]) {
    const roles: string[] = [];
    const result = await publicAgent(network)({agent:"Intake",message:"위브만 빼고 나머지 검색해 줘"},{
      procedure:"sites",options,signal:new AbortController().signal,
      callModel:async messages=>{
        if (messages[0].content.includes("You are Intake.")) {
          roles.push("Intake");
          return {reply:'{"delegate":"Planner"}'};
        }
        roles.push("Planner");
        assert.match(messages[0].content,/You are Planner\./);
        assert.ok(messages[0].content.includes("Allowed edit codes: "+JSON.stringify(options)));
        return {reply:JSON.stringify({reply:"Weave",edit})};
      },
    });
    assert.deepEqual(roles,["Intake","Planner"]);
    assert.deepEqual(result,edit ? {reply:"Weave",edit} : {reply:"Weave"});
    assert.equal(editFrom(result,options),edit);
  }
});
test("an unsupported or mixed proposal never reaches a control",()=>{
  for (const value of [{reply:"x",edit:"submit"},{reply:"x",edit:"sites:both",grant:true},
    {reply:"x",edit:"method:face"},{edit:"sites:both"},{reply:"x",edit:["sites:both"]}])
    assert.equal(editFrom(value,["sites:both"]),undefined);
  assert.equal(editFrom({reply:"x",edit:"add:IMPERSONATION"},["add:IMPERSONATION"]),"add:IMPERSONATION");
  assert.equal(editFrom({reply:"x",edit:"replace:SYNTHETIC:IMPERSONATION"},["replace:SYNTHETIC:IMPERSONATION"]),"replace:SYNTHETIC:IMPERSONATION");
});

test("an invalid structured edit or a retired chat cannot act through a pending turn", async () => {
  const {createChatSession} = await import("../session.ts");
  let reply: (value: unknown) => void = () => assert.fail();
  let issued=0, applied=0;
  const session = createChatSession({
    configureModel:()=>({route:"none",ready:false}),
    runAgent:()=>{ issued++; return new Promise(resolve=>{reply=resolve;}); },
  });
  const send = (message:string)=>session.send(message,undefined,{step:"sites",confirmedMessage:"위브만 빼고 나머지 검색해 줘",current:()=>true,options:["sites:Frame"],apply:()=>{applied++;}});
  assert.equal(await send("저는 17살인데 왜 확인해요?"),false);
  assert.equal(issued,0);
  const first = send("위브만 빼고 나머지 검색해 줘");
  reply({reply:"ok",edit:"sites:Frame",grant:true});
  assert.ok(await first);
  assert.equal(applied,0);
  const second = send("위브만 빼고 나머지 검색해 줘");
  session.clear();
  reply({reply:"ok",edit:"sites:Frame"});
  assert.equal(await second,false);
  assert.equal(applied,0);
});

for (const comparison of ["face","copy","both","none",undefined] as const) {
  test("03 compound question and site selection " + (comparison ?? "unresolved"), async t => {
    const network=await publishedNetwork(t);
    const {createChatSession} = await import("../session.ts");
    const message = comparison === "face" ? "두 곳 다 얼굴 사진으로 찾아줘. 비용은 어떻게 돼?" :
      "두 곳 모두 찾아줘. 비용도 알려줘. " + (comparison ?? "방식은 아직 못 정했어.");
    const reply = "모델 요금은 제공자에 따라 달라요." + (comparison ? "" : " 어떤 대조를 원하세요?");
    const edits: unknown[] = [];
    let prompt="";
    const session = createChatSession({configureModel:()=>({route:"none",ready:false}),
      runAgent:(input,ctx)=>publicAgent(network)(input,{...ctx,callModel:async messages=>{
        if (messages[0].content.includes("You are Intake.")) return {reply:'{"delegate":"Planner"}'};
        prompt=messages[0].content;
        return {reply:JSON.stringify({reply,edit:comparison ? `scope:both:${comparison}` : "sites:both"})};
      }})});
    const sent=await session.send(message,undefined,{step:"sites",confirmedMessage:message,current:()=>true,
      options:["sites:both","scope:both:face","scope:both:copy","scope:both:both","scope:both:none"],apply:edit=>{edits.push(edit);}});
    assert.doesNotMatch(prompt,/Never combine an edit with a question/);
    assert.match(prompt,/scope:both:face/);
    assert.match(prompt,/preserve independent choices and clarify conflicts/);
    assert.match(prompt,/Address any accompanying question in reply/);
    assert.match(prompt,/scope:SITE:METHOD for simultaneous site and method changes/);
    assert.ok(prompt.includes(network.operationInstructions("Planner","visitor")));
    assert.ok(prompt.includes(network.operationInstructions("Planner","answer")));
    assert.ok(!prompt.includes(network.operationInstructions("Planner","results")));
    assert.ok(sent);
    assert.deepEqual(session.view().replies,[reply]);
    assert.deepEqual(edits,[comparison ? `scope:both:${comparison}` : "sites:both"]);
  });
}

test("03 reject mixed permissions, invalid comparisons and incompatible actions",()=>{
  for (const value of [{edit:"scope:Frame:face"}, {edit:"scope:both:face",grant:true},{edit:"sites:none",comparison:"face"}, {edit:"review",comparison:"face"},
    {edit:"sites:both",comparison:"submit"},{edit:"sites:both",comparison:["face","copy"]},
    {edit:"sites:both",comparison:"face",grant:true},{edit:"sites:Frame",comparison:"both"}])
    assert.equal(editFrom({reply:"ok",...value},["sites:both","sites:none","review","scope:both:face"]),undefined);
});

test("03 guided scope binds only available sites to one UI update", async () => {
  const { scopeEdits } = await import("./guided-replies.ts");
  const sites = [{name:"SOCIAL",disabled:false},{name:"VIDEO",disabled:false}];
  const applied: string[][] = [];
  const select = (site:string, method:string) => { applied.push([site,method]); };
  const edits = scopeEdits(sites,select);
  assert.equal(Object.keys(edits).length,12);
  edits["scope:both:face"]?.();
  edits["scope:Frame:copy"]?.();
  edits["scope:Weave:both"]?.();
  assert.deepEqual(applied,[["both","face"],["VIDEO","copy"],["SOCIAL","both"]]);
  sites[0].disabled = true;
  edits["scope:both:face"]?.();
  assert.equal(applied.length,3);
  assert.deepEqual(Object.keys(scopeEdits(sites,select)),
    ["scope:Frame:face","scope:Frame:copy","scope:Frame:both","scope:Frame:none"]);
});
