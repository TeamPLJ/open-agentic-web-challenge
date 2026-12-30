import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {publicAgent} from "./run-agent.ts";
import type {DeskNetwork} from "../executor/desk-network.ts";
import type {RunAgent} from "./types.ts";

const source=JSON.parse(readFileSync(new URL("../../runtime/public/site/desk/desk.network.json",import.meta.url),"utf8"));
const network={start:"Intake",plannerInstructions:source.tools[1].instructions,roleInstructions:()=>source.tools[0].instructions,
  delegate:()=>true,publicOptions:()=>({supported:[{name:"Weave",services:["PHOTO"]},{name:"Frame",services:["VIDEO"]}]})} as unknown as DeskNetwork;
const message="얼굴 대조는 어떻게 작동하나요?";
async function exercise(intake:object,planner:object,params:Partial<Parameters<RunAgent>[1]>={},net=network) {
  const turns:{system:string;input:string}[]=[], checks:string[]=[];
  const result =await publicAgent(net)({agent:"Intake",message},{
    signal: AbortSignal.timeout(1000),
    callModel:async messages=>{
      turns.push({system:messages[0].content,input:messages.at(-1)!.content});
      return {reply:JSON.stringify(turns.length===1?intake:planner)};
    },
    checkStep:step=>{checks.push(step);return {allowed:true,remaining:1};},...params,
  });
  return {result,turns,checks};
}
const general={reply:"Comparison happens on your device."};
test("113 connected consultation passes even an Intake-only explanation to Planner",async()=>{
 const {result,turns,checks}=await exercise({reply:"Legacy explanation."},general);
 assert.equal(turns.length,2);
 assert.deepEqual(checks,["Planner"]);
 assert.equal(turns[0].input,message);
 assert.match(turns[0].system,/Verified public options/);
 assert.ok(turns[1].input.includes(message));
 assert.deepEqual(result,general);
});
test("113 verified call, untrusted intent, denial, and standalone preview stay separate",async()=>{
 const intent="General inquiry, no change";
 const {result,turns}=await exercise({delegate:"Planner",intent},general);
 assert.deepEqual(JSON.parse(turns[1].input),{current:message,activeReview:[],intent});
 assert.deepEqual(result,general);
 const denied=await exercise({reply:"Legacy explanation."},general,{}, {...network,delegate:()=>false});
 assert.equal(denied.turns.length,1); assert.deepEqual(denied.result,{state:"STOP",calls:0});
 const blocked=await exercise({delegate:"Planner"},general,{checkStep:()=>({state:"OVER_BUDGET",limit:"agent"})});
 assert.equal(blocked.turns.length,1);
 const invalid=await exercise({delegate:"Planner",action:"send"},general);
 assert.equal(invalid.turns.length,1);assert.deepEqual(invalid.result,{state:"STOP",calls:0});
 const preview=await exercise(general,{}, {}, {...network,preview:true});
 assert.equal(preview.turns.length,1); assert.deepEqual(preview.result,general);
});
test("113 general explanations in results do not replace local facts or perform an edit",async()=>{
 const params={procedure:"matches" as const,result:{checked:11,possible:2,held:3,representativeOnly:false}};
 const ask=async(answer:object)=>(await exercise({delegate:"Planner"},answer,params)).result;
 assert.deepEqual(await ask({kind:"explanation",...general}),general);
 assert.deepEqual(await ask({fields:["checked"]}),{reply:"Checked: 11."});
 for(const bad of [{kind:"explanation",...general,edit:"draft:Weave"},{kind:"explanation",...general,fields:["held"]},{reply:"Possible matches: 123."},{kind:"explanation",reply:"I submitted a report."}])
   assert.deepEqual(await ask(bad),{state:"STOP",calls:0});
});
test("113 one proposed private choice can accompany a scope change, never a grant or a review selection",async()=>{
 const proposal={reply:"Your provider may charge for model calls.",answer:"Yes",edit:"scope:Weave:face"};
 for (const procedure of ["subject","region","intimate"] as const) {
   const ask=async(answer:object)=>(await exercise({delegate:"Planner"},answer,{
    procedure,options:["scope:Weave:face","withdraw:Frame","review","draft:Weave"],answers:["Yes","No"],
   })).result;
   assert.deepEqual(await ask(proposal),proposal);
   for(const change of [{answer:"verbatim"},{answer:"Maybe"},{edit:"scope:Frame:copy"},{edit:"withdraw:Frame"},
     {edit:"review"},{edit:"draft:Weave"},{reviewRefs:[0]}])
      assert.deepEqual(await ask({...proposal,...change}),{state:"STOP",calls:0});
 }
});

test("113 public media types describe posts and both roles know the local comparison boundary",async()=>{
  const params={procedure:"subject" as const,options:["scope:both:face" as const],answers:["Yes","No"]};
  const {turns}=await exercise({delegate:"Planner"},general,params);
  assert.equal(turns.length,2);
  for (const {system} of turns) {
    assert.match(system,/services describe post types/);
    assert.match(system,/Weave.*on-device face comparison/);
    assert.match(system,/Frame.*on-device face comparison.*representative images only/);
  }
  const onlyWeave={...network,publicOptions:()=>({supported:[{name:"Weave",services:["PHOTO"]},{name:"Frame",services:["PHOTO"]}]})} as unknown as DeskNetwork;
  for (const {system} of (await exercise({delegate:"Planner"},general,params,onlyWeave)).turns)
    assert.doesNotMatch(system,/Frame supports on-device face comparison/);
});

test("113 Planner separates verified matches controls and visitor result edits from prose",async()=>{
  const params:Partial<Parameters<RunAgent>[1]>={procedure:"matches",options:["draft:Frame:SYNTHETIC"],
    result:{checked:23,possible:5,held:2,representativeOnly:true,reasons:["UNRESOLVED"]}};
  const request={fields:["possible","held"],reasons:["UNRESOLVED"],edit:"draft:Frame:SYNTHETIC",reviewRefs:[0]};
  const ask=(output:object)=>exercise({delegate:"Planner"},output,params);
  const {turns,result}=await ask(request);
  assert.equal((result as {edit?:string}).edit,request.edit);
  assert.match((result as {reply:string}).reply,/Possible matches: 5/);
  for (const extra of [{reply:"Check the findings."},{actions:["View investigation"]},{fields:["fake"]},{reviewRefs:[3]}])
    assert.deepEqual((await ask({...request,...extra})).result,{state:"STOP",calls:0});
  assert.match(turns[1].system,/matches stage update has exactly question, actions and fields/);
  assert.match(turns[1].system,/result edits.*omit reply/);
});

test("113 active review is context only for a per-post statement",async()=>{
 const seen:unknown[]=[];
 const procedure="change" as const, options=["refocus" as const],activeReview=["Please review the photos first."];
 const ask=(answer:object)=>exercise({delegate:"Planner",intent:"A clarification of the current post."},answer,
   {procedure,options,activeReview,onReviewSelection:refs=>seen.push(refs)});
 const statement={reply:"Please confirm your own words.",kind:"statement"};
 for (const reviewRefs of [[1],[1,0],[0],[]]) {
   const mixed=await ask({...statement,reviewRefs});
   assert.deepEqual(mixed.result,{reply:statement.reply,statement:true});
   assert.equal(mixed.turns.length,2);
   assert.deepEqual((await ask({...statement,kind:"discussion",reviewRefs})).result,{reply:statement.reply});
 }
 for (const extra of [{reviewRefs:[2]}, {reviewRefs:[1,1]}, {reviewRefs:[-1]}, {reviewRefs:[0.5]},
    {reviewRefs:["1"]}, {reviewRefs:null}, {edit:"refocus"}, {answer:"verbatim"},
    {actions:["submit"]}, {reply:""}, {kind:"priority"}]) {
   assert.deepEqual((await ask({...statement,reviewRefs:[1],...extra})).result,{state:"STOP",calls:0});
 }
 const {result,turns}=await ask(statement);
 assert.deepEqual(result,{reply:statement.reply,statement:true});
 assert.deepEqual(seen,[]);
 assert.match(turns[1].system,/Only priority can contain reviewRefs/);
 assert.match(turns[1].system,/statement and discussion have exactly kind and reply/);
 assert.equal(JSON.parse(turns[1].input).activeReview[0].original,activeReview[0]);
 const priority={kind:"priority",edit:"refocus",reply:"Change priority?",reviewRefs:[0]};
 assert.equal(((await ask(priority)).result as {edit:string}).edit,"refocus");
 assert.deepEqual(seen,[[message]]);
});
