import test from "node:test";
import { procedureRule } from "./procedure.ts";
import assert from "node:assert/strict";
import { readPlan, safeReply, planControls, type StepContext } from "./conversation-plan.ts";
import { totals } from "./ui/conversation-results.ts";
import { photoSelection } from "./ui/photo-panel.ts";
import { reviewTurn } from "./review-turn.ts";
import { publicAgent } from "./run-agent.ts";
import { questionPlan, nextQuestion } from "./procedure.ts";
import { readFileSync } from "node:fs";
import type { ChatSession } from "./types.ts";
import type { DeskNetwork } from "../executor/desk-network.ts";

const network = {
  start:"Intake",delegate:()=>true,roleInstructions:()=>"Normalizer",
  plannerInstructions: JSON.parse(readFileSync(new URL("../../runtime/public/site/desk/desk.network.json",import.meta.url),"utf8")).tools[1].instructions,
} as unknown as DeskNetwork;
const subject:StepContext = {step:"subject",choices:["Yes","No"],sites:["Weave","Frame"],method:"face"};
const choice = {question:"subject",actions:["Yes","No"],reply:"Are you at least 18 and acting for yourself?"};
const raw=(properties:object)=>JSON.stringify({...choice,...properties});
test("112 current action must be an exact proposal for this question with both alternatives",()=>{
  assert.deepEqual(readPlan(raw({}),subject),choice);
  for(const invalid of [{question:"region"},{actions:["Yes"]},{actions:["Yes","No","submit"]},{actions:["Yes","No","Yes"]},
    {reply:"Visit https://other.test"},{reply:"I already submitted a report."},{reply:"I checked 109 posts."},{args:[]},{actions:1}])
    assert.equal(readPlan(raw(invalid),subject),undefined);
  assert.equal(readPlan("{",subject),undefined);
  assert.equal(safeReply("<button onclick='x'>OK</button>"),false);
});
test("112 same request, one fact changed, actual published Planner gets next state, no raw fields",async()=>{
  const requests:{role:string;content:string}[][]=[];
  const session={pendingChange:()=>undefined,view:()=>({model:{ready:true}}),
    askForLookup:async(messages:{role:string;content:string}[])=>{requests.push(messages);const state=JSON.parse(messages[1].content);
      return {reply:raw({question:state.step,reply:state.step==="region"?"Do you live in the United States?":choice.reply})};}} as unknown as ChatSession;
  const signal=new AbortController();
  const order=["subject","region"];assert.ok(questionPlan(order));
  for(const pending of [true,false]){
    const step=nextQuestion(order,{issue:false,subject:pending,region:true,method:false,sites:false,intimate:false,identity:false})!;
    const data={...subject,step,scopeSource:{sites:"user",method:"NEVER SENT",extra:"NEVER SENT"} as unknown as StepContext["scopeSource"],fields:"NEVER SENT",raw:"NEVER SENT",key:"NEVER SENT"};
    const plan=await planControls(session,network,data,signal.signal);
    assert.equal(plan?.question,pending?"subject":"region");
    assert.match(plan!.reply,pending?/acting/:/United States/);
  }
  for(const req of requests){
    assert.ok(req[0].content.startsWith(network.plannerInstructions));
    assert.doesNotMatch(JSON.stringify(req),/NEVER SENT/);
    assert.deepEqual(JSON.parse(req[1].content).scopeSource,{sites:"user",method:"unknown"});
    for(const id of ["issue","subject","region","intimate","identity","sites","method"])assert.ok(req[0].content.includes(id));
  }
  signal.abort();
  assert.equal(await planControls(session,network,subject,signal.signal),undefined);
  assert.equal(requests.length,2);
});
test("112 explicit goal change proposes consent for the selected site only", async()=>{
  for(const edit of ["draft:Weave","draft:Frame","submit"]){
    let calls=0;
    const result=await publicAgent(network)({agent:"Intake",message:"Please prepare a report on Weave only."},{
      signal:AbortSignal.timeout(1000),procedure:"matches",options:["draft:Weave"],
      callModel:async()=>({reply:JSON.stringify(++calls===1?{delegate:"Planner"}:calls===2?{fields:[],edit}:[]),calls:1})});
    if (edit==="draft:Weave") {
      assert.equal((result as {edit:string}).edit,edit);
      assert.match((result as {reply:string}).reply,/separate site permission/);
    } else assert.deepEqual(result,{state:"STOP",calls:0});
  }
});
test("112 photo selections accept two different pictures and reject mixed, oversized or duplicate inputs",()=>{
  const a={type:"image/jpeg",size:150,name:"a",lastModified:1},b={...a,name:"b"};
  assert.equal(photoSelection([a,b],true),"");
  assert.match(photoSelection([a,a],true),/duplicate/);
  assert.match(photoSelection([a,{...b,type:"text/plain"}],true),/image/);
  assert.match(photoSelection([{...a,size:10*1024*1024+1}],true),/10 MiB/);
  assert.match(photoSelection(Array.from({length:5},(_,i)=>({...a,size:10*1024*1024,name:String(i)})),true),/40 MiB/);
  assert.match(photoSelection([a,b],false),/one copy/);
});
test("112 observed 107 → 129, separate holds and locations, no premature 100%",()=>{
  const example=(count:number,more:boolean,possible=6)=>totals({
    performed:Array.from({length:count},(_,i)=>({candidateRef:"c"+i,result:i<possible?"MATCH":"NO_FACE"})),
    skipped:Array.from({length:8},(_,i)=>({candidateRef:"s"+i,reason:"HOLD"})),
    coverage:[{known:137,checked:count,held:8,moreUnknown:more}],representativeOnly:true,investigated:count,
    unchecked:Array.from({length:8},()=>({reason:"LIST_ONLY"})),
  } as Parameters<typeof totals>[0]);
  assert.equal(example(107,true).percent,undefined);
  assert.deepEqual(example(129,false),{checked:129,possible:6,held:8,known:137,representativeOnly:true,percent:94});
  assert.equal(example(0,true,0).possible,0);
  const ctx:StepContext={...subject,step:"matches",choices:["View investigation"],result:example(129,false)};
  assert.equal(readPlan(raw({question:"matches",reply:"16 held",actions:ctx.choices}),ctx),undefined);
});

import { clearResults, currentSummary, publishResults, summaryText, previousMatches } from "./ui/conversation-results.ts";
test("112 expired review retains 97/5/6, discards old details and switches to the six remaining locations",()=>{
 const owner={access:()=>undefined,candidateVersions:()=>[],closed:new AbortController().signal} as unknown as Parameters<typeof publishResults>[0];
 const result=(known:number,checked:number,held:number,matched:number)=>({
  coverage:[{site:"SOCIAL",known,checked,held,unchecked:0,moreUnknown:false}],investigated:checked,
  performed:Array.from({length:checked},(_,i)=>({candidateRef:String(i),result:i<matched?"MATCH":"NO_MATCH"})),
  skipped:[],unchecked:[],representativeOnly:false
 }) as unknown as Parameters<typeof publishResults>[1];
 const prior=(site:string)=>site==="SOCIAL"?{checked:97,matches:5}:undefined;
 const expected={checked:97,possible:5,held:6,representativeOnly:false};
 const summary=()=>{
   const {sites,revision,reasons,...counts}=currentSummary()!;
   if (reasons) assert.deepEqual(reasons,["SESSION_LOST"]);
   assert.ok(revision);assert.equal(sites?.[0].site,"Weave");
   return counts;
 };
 publishResults(owner,result(103,97,6,5),false,true);
 assert.deepEqual(summary(),expected);
 publishResults(owner,result(0,0,0,0),false,false,undefined,prior);
 assert.deepEqual(summary(),expected);assert.match(summaryText(),/97 checked of 103, 6 on hold/);
 assert.equal(previousMatches(),5);assert.match(summaryText(),/counts only/);
 publishResults(owner,result(6,0,6,0),false,true,undefined,prior);
 assert.deepEqual(summary(),expected);assert.match(summaryText(),/0 checked of 6/);
 publishResults(owner,result(0,0,0,0),false,false);
 assert.equal(currentSummary()?.checked,0);assert.doesNotMatch(summaryText(),/earlier possible|97 checked/);
 clearResults();assert.equal(currentSummary(),undefined);
});

test("112 render verified counts by field even if the model interchanges values in prose",()=>{
 const ctx:StepContext={...subject,step:"matches",choices:["Review possible matches","View investigation"],
   result:{checked:127,possible:7,held:10,representativeOnly:true}};
 const answer=(text:string)=>raw({question:"matches",actions:ctx.choices,reply:text});
 const observed="I checked 127 items on Weave and Frame; 7 were possible matches and 10 were held. The images are representative only, and a possible match is not proof.";
 // Even previously accepted prose is untrusted. Keep the same 127/7/10 scenario.
 assert.equal(readPlan(answer(observed),ctx),undefined);
 const plan=(fields:unknown,extra:object={})=>JSON.stringify({question:"matches",actions:ctx.choices,fields,...extra});
 assert.equal(readPlan(plan(["checked","possible","held"]),ctx)?.reply,"Checked: 127 · Possible matches: 7 · On hold: 10.");
 for (const bad of ["I checked 127 items. 10 possible matches, 7 held.", "열 건 일치", "Nine matches", ["held","held","checked"], ["checked","possible"], ["checked",7,10], ["possible","held","checked","unknown"]])
   assert.equal(readPlan(plan(bad),ctx),undefined);
 for (const extra of [{explanation:"후보 열 건, 보류 일곱 건"},{explanation:"10 confirmed harm"},{reply:observed},{held:7},{actions:["send"]}])
   assert.equal(readPlan(plan(["held","possible","checked"],extra),ctx),undefined);
 for (const checked of [0,1,18,44,128,129,293]) {
   const possible=Math.floor(checked/7);
   for (const held of [0,possible,9,checked]) {
     const result={checked,possible,held,representativeOnly:false};
     for (const order of [["possible","held","checked"],["held","checked","possible"]]) {
       const rendered=readPlan(plan(order),{...ctx,result})!.reply.split("\n")[0];
       assert.ok(rendered.includes("Possible matches: "+possible+" ") || rendered.endsWith("Possible matches: "+possible+"."));
       assert.match(rendered,new RegExp("On hold: "+held+"(?: |\\.)"));
       assert.match(rendered,new RegExp("Checked: "+checked+"(?: |\\.)"));
       assert.equal(rendered.startsWith("On hold"),order[0]==="held");
     }
   }
 }
 for(const invalid of [observed.replace("127","128"),observed.replace("127","7"),"I checked 127 items. I submitted a report.","I checked 127 items. Visit https://other.test", "10 confirmed harm"])
   assert.equal(readPlan(answer(invalid),ctx),undefined);
 assert.equal(readPlan(answer(observed),{...ctx,result:undefined}),undefined);
 assert.equal(safeReply(observed),false);
 assert.equal(readPlan(raw({question:"STEP"}),subject),undefined);
});

const messageFor = async (message:string,choice:unknown,procedure:"change"|"matches"="change")=>{
 let calls=0;
 return publicAgent(network)({agent:"Intake",message},{
   signal:AbortSignal.timeout(1000),procedure,options:["refocus","draft:Weave","edit:subject"],
   result:{checked:128,possible:7,held:9,representativeOnly:true,reasons:["LIST_ONLY"]},
   callModel:async()=>({reply:JSON.stringify(++calls===1?{delegate:"Planner"}:calls===2?choice:assert.fail("unexpected additional call")),calls:1})});
};
test("112 alteration declaration never binds a different operation or substitutes the statement",async()=>{
 const stop={state:"STOP",calls:0};
 for(const text of ["My face was pasted into a photo without my permission.","제 얼굴이 합성됐어요.","My voice was cloned."]){
   for(const invalid of [
     {edit:"refocus",reply:"I’ll focus on photo-based material. Are you 18 or older?"},
     {kind:"priority",edit:"refocus"},{kind:"statement",edit:"refocus"},
     {kind:"statement",reply:"Confirm your age again.",edit:"edit:subject"},
     {kind:"statement",reply:"다시 나이를 알려 주세요",edit:"refocus"}
   ]) assert.deepEqual(await messageFor(text,invalid),stop);
   const accepted=await messageFor(text,{kind:"statement",reply:"Please check this wording."});
   assert.deepEqual(accepted,{reply:"Please check this wording.",statement:true});
   assert.ok(!("edit" in accepted));
 }
 for (const text of ["Is this altered?", "I did not see any changes.", "제가 사진을 수정했어요."])
   {
     assert.deepEqual(await messageFor(text,{kind:"statement"}),stop);
     const proposal=await messageFor(text,{kind:"statement",reply:"Check the statement."});
     assert.deepEqual(proposal,{reply:"Check the statement.",statement:true}); // a wrong proposal still requires explicit human confirmation
     for (const bad of [{kind:"discussion",edit:"edit:subject"},{kind:"statement",extra:true},{edit:"hold"}])
       assert.deepEqual(await messageFor(text,{...bad,reply:"Check the statement."}),stop);
   }
 const question="Does this mean someone altered it?";
 const reply="Resemblance cannot establish a change.";
 assert.deepEqual(await messageFor(question,{kind:"discussion",reply}),{reply});
 const priority=await messageFor("Review videos first.",{kind:"priority",reply:"Change order?",edit:"refocus",reviewRefs:[0]}) as {edit:string};
 assert.equal(priority.edit,"refocus");
 assert.deepEqual(await messageFor("Review ads first.",{kind:"priority",reply:"Change order?",edit:"focus:AD"}),stop);
});
test("112 result follow-up cannot invent figures via the conversational route",async()=>{
 const ask=(choice:unknown)=>messageFor("What was held?",choice,"matches");
 for (const choice of [{reply:"7 are on hold."},{fields:["held"],explanation:"Nine matches. Seven held."},
   {fields:["held","9"]},{fields:["held"],edit:"draft:Frame"},{fields:["held","held"]},{fields:["held"],reasons:["LIMIT"]}])
   assert.deepEqual(await ask(choice),{state:"STOP",calls:0});
 const mixed={fields:["held"],reply:"후보 아홉, 보류 일곱"};
 // The raw response is still invalid. Only the verified fields can be salvaged.
 assert.equal(reviewTurn("matches",mixed,[],{checked:128,possible:7,held:9,representativeOnly:true}),undefined);
 assert.deepEqual(await ask(mixed),await ask({fields:["held"]}));
 assert.deepEqual(await ask({fields:["held","possible"]}),{reply:"On hold: 9 · Possible matches: 7.\nThe summary has no verified reason for the holds.\nA possible match does not establish harm.\nFrame covers representative images only."});
});

test("112 result follow-ups retain the same evidence when reconnecting or reviewing a report",async()=>{
  const result={checked:36,possible:4,held:9,representativeOnly:false};
  for (const procedure of ["connect","prepare","approval","delivery"] as const) {
    const ask=(choice:object)=>{
      const queue=[{delegate:"Planner"},choice];
      return publicAgent(network)({agent:"Intake",message:"How many did you find?"},{
        signal:AbortSignal.timeout(1000),procedure,result,
        callModel:async()=>({reply:JSON.stringify(queue.shift()),calls:1})});
    };
    const fallback=procedure==="delivery" ? await ask({fields:[],status:true}) : {state:"STOP",calls:0};
    for(const reply of ["후보 아홉 건, 보류 네 건이에요.","신고가 접수되었습니다."])
      assert.deepEqual(await ask({reply}),fallback);
    assert.deepEqual(await ask({fields:["held","possible"]}),
      {reply:"On hold: 9 · Possible matches: 4.\nThe summary has no verified reason for the holds.\nA possible match does not establish harm."});
    assert.ok("reply" in (await ask({fields:[],status:true}) as object));
  }
});

test("112 result references during reconnection and receipt assertions without a summary",async()=>{
  const facts={checked:19,possible:2,held:3,representativeOnly:false};
  for (const procedure of ["waiting","progress","paused","resume","limit","plan","prepare","approval","delivery"] as const) {
    const ask=(choice:object,result?:typeof facts & {receiptConfirmed?:boolean})=>{
      const queue=[{delegate:"Planner"},choice];
      return publicAgent(network)({agent:"Intake",message:"What is the latest?"},{
        signal:AbortSignal.timeout(1000),procedure,result,
        callModel:async()=>({reply:JSON.stringify(queue.shift()),calls:1})});
    };
    const fallback=procedure==="delivery" ? await ask({fields:[],status:true}) : {state:"STOP",calls:0};
    assert.deepEqual(await ask({reply:"후보 3건"},facts),fallback);
    assert.deepEqual(await ask({fields:["checked"]},facts),{reply:"Checked: 19."});
    if(procedure==="approval" || procedure==="delivery" || procedure==="prepare"){
      assert.deepEqual(await ask({reply:"접수됐어요."}),fallback);
      assert.deepEqual(await ask({fields:["held"]}),{state:"STOP",calls:0});
      const status={fields:[],status:true};
      const line=async(data?:typeof facts & {receiptConfirmed?:boolean})=>(await ask(status,data) as {reply:string}).reply;
      assert.match(await line({...facts,receiptConfirmed:true}),/A receipt is confirmed/);
      assert.doesNotMatch(await line({...facts,receiptConfirmed:false}),/A receipt is confirmed/);
      assert.doesNotMatch(await line(),/A receipt is confirmed/);
    }
  }
});

test("112 receipt independent of an unavailable summary across status turns",async()=>{
 for(const procedure of ["connect","waiting","progress","paused","resume","limit","plan","prepare","approval","delivery"] as const){
  async function ask(choice:object, receiptConfirmed?:boolean){
   const queue=[{delegate:"Planner"},choice];
   return publicAgent(network)({agent:"Intake",message:"Was it received?"},{
    signal:AbortSignal.timeout(1000),procedure,receiptConfirmed,
    callModel:async messages=>{
      assert.doesNotMatch(JSON.stringify(messages),/receiptConfirmed/);
      return {reply:JSON.stringify(queue.shift()),calls:1};
    }});
  }
  const status={fields:[],status:true};
  const fallback=procedure==="delivery" ? await ask(status,false) : {state:"STOP",calls:0};
  for(const bad of [{reply:"Submitted."},{reply:"후보 3건"}])
   assert.deepEqual(await ask(bad,false),fallback);
  assert.deepEqual(await ask({fields:["held"]},false),{state:"STOP",calls:0});
  assert.match((await ask(status,true) as {reply:string}).reply,/A receipt is confirmed/);
  if(procedure!=="delivery")assert.doesNotMatch((await ask(status) as {reply:string}).reply,/sending again|cannot verify a receipt/);
  assert.match((await ask(status,false) as {reply:string}).reply,/cannot verify a receipt/);
 }
});

test("112 dialogue: the same fields render the initial result and the visitor follow-up",async()=>{
 const fields=["possible","held","checked"];
 const context:StepContext={step:"matches",sites:["Weave","Frame"],choices:["Review possible matches","View investigation"],
   result:{checked:128,possible:7,held:9,representativeOnly:true}};
 const session={pendingChange:()=>undefined,view:()=>({model:{ready:true}}),
   askForLookup:async(messages:{content:string}[])=>{
     assert.doesNotMatch(messages[0].content,/fieldOrder/);
     return {reply:JSON.stringify({question:"matches",actions:context.choices,fields})};
   }} as unknown as ChatSession;
 const first=await planControls(session,network,context,AbortSignal.timeout(1000));
 assert.equal(first?.reply,"Possible matches: 7 · On hold: 9 · Checked: 128.");
 assert.deepEqual(first.actions,context.choices);
 const ask=(answer:object)=>messageFor("Which results were possible matches and which were held?",answer,"matches");
 const mixed={fields,reply:"후보 아홉, 보류 일곱"};
 assert.equal(reviewTurn("matches",mixed,[],context.result),undefined);
 for(const answer of [{fields},{question:"matches",actions:[],fields},mixed])
   assert.equal((await ask(answer) as {reply:string}).reply.split("\n")[0],first.reply);
 for(const answer of [{question:"matches",actions:["submit"],fields},{question:"approval",actions:[],fields},
   {fields:["held","held"]},{fields:["possible",9]}])
   assert.deepEqual(await ask(answer),{state:"STOP",calls:0});
});

test("113 dialogue: Planner explains without proposing an action",async()=>{
 const source=JSON.parse(readFileSync(new URL("../../runtime/public/site/desk/desk.network.json",import.meta.url),"utf8"));
 const connected={...network,roleInstructions:()=>source.tools[0].instructions};
 const reply="Photos are compared on your device. A report requires your separate approval.";
 for(const procedure of ["matches","connect","waiting","progress","paused","resume","limit","plan","prepare","approval","delivery"] as const){
   const ask=async(answer:object)=>{
     let calls=0;
     return publicAgent(connected)({agent:"Intake",message:"Would my photos be attached to a report?"},{
       signal:AbortSignal.timeout(1000),procedure,options:["draft:Weave"],receiptConfirmed:true,
       result:{checked:128,possible:7,held:9,representativeOnly:true},
       callModel:async messages=>{
         assert.ok(++calls<=2);
         assert.doesNotMatch(JSON.stringify(messages),/receiptConfirmed|ALL messages with a Current step/);
         if (calls===1) assert.doesNotMatch(messages[0].content,/Case evidence:/);
         else assert.match(messages[0].content,/"receipt":"confirmed"/);
         return {reply:JSON.stringify(calls===1 ? {delegate:"Planner"} : {kind:"explanation",...answer}),calls:1};
       }});
   };
   assert.deepEqual(await ask({reply}),{reply});
   const claim=await ask({reply:"I submitted a report."});
   if(procedure==="delivery") {
     assert.match((claim as {reply:string}).reply,/A receipt is confirmed/);
     assert.doesNotMatch((claim as {reply:string}).reply,/I submitted/);
   } else assert.deepEqual(claim,{state:"STOP",calls:0});
   for(const bad of [{reply,edit:"draft:Weave"},{reply,fields:["checked"]},{reply,status:true}])
     assert.deepEqual(await ask(bad),{state:"STOP",calls:0});
 }
});

test("112 case context: only Planner sees local evidence without receipt identifiers",async()=>{
 for (const [receiptConfirmed,expected] of [[true,"confirmed"],[false,"unconfirmed"],[undefined,"no_visible_record"]] as const){
   for (const summary of [true,false]){
     const result=summary?{checked:128,possible:7,held:9,representativeOnly:true,reasons:["UNRESOLVED"],requestId:"RQ_not_for_ai",receiptId:"REC_not_for_ai"}:undefined;
     const prompts:string[]=[];
     const turn=await publicAgent(network)({agent:"Intake",message:"내 신고 접수됐어?"},{
       signal:AbortSignal.timeout(1000),procedure:"delivery",receiptConfirmed,result,
       callModel:async messages=>{
         prompts.push(messages[0].content);
         return {reply:JSON.stringify(prompts.length===1?{delegate:"Planner"}:{fields:[],status:true}),calls:1};
       }});
     assert.equal(prompts.length,2);
     assert.doesNotMatch(prompts[0],/Case evidence:|RQ_not_for_ai|REC_not_for_ai/);
     {
       const prompt=prompts[1];
       const facts=JSON.parse(prompt.split("\nCase evidence: ")[1].split("\n")[0]);
       assert.equal(facts.receipt,expected);
       assert.equal(facts.results?.possible,summary?7:undefined);
       assert.equal(facts.results?.held,summary?9:undefined);
       assert.doesNotMatch(prompt,/RQ_not_for_ai|REC_not_for_ai/);
     }
     assert.equal((turn as {reply:string}).reply.includes("A receipt is confirmed"),receiptConfirmed===true);
   }
 }
});

test("112 change questions can refer to current case evidence without becoming a statement",async()=>{
 const prompts:string[]=[];
 const question="내 신고가 접수됐어?";
 const turn=await publicAgent(network)({agent:"Intake",message:question},{
   signal:AbortSignal.timeout(1000),procedure:"change",receiptConfirmed:true,
   result:{checked:14,possible:4,held:1,representativeOnly:false},
   callModel:async messages=>{
     prompts.push(messages[0].content);
     return {reply:JSON.stringify(prompts.length===1?{delegate:"Planner"}:{fields:[],status:true}),calls:1};
   }});
 assert.doesNotMatch(prompts[0],/Case evidence:/);
 assert.match(prompts[1],/"receipt":"confirmed"/);
 assert.match((turn as {reply:string}).reply,/A receipt is confirmed/);
 assert.deepEqual(Object.keys(turn as object),["reply"]);
});

test("stage JSON accepts one complete fence and rejects duplicate members before binding",()=>{
  assert.deepEqual(readPlan("```json\n"+raw({})+"\n```",subject),choice);
  for(const bad of ['{"quest\\u0069on":"region",'+raw({}).slice(1),raw({})+raw({}),"Plan "+raw({}),raw({}).slice(0,-1)])
    assert.equal(readPlan(bad,subject),undefined);
});

test("a bare question can only fall back to the device's existing question and controls",()=>{
  const fixed:StepContext={step:"scope",choices:["Review investigation","Change sites"],sites:["Frame"]};
  const line="Should I search all the sites, even ones you have not selected?";
  assert.deepEqual(readPlan(line,fixed),{question:"scope",actions:fixed.choices,reply:"",fallback:true});
  for (const ctx of [
    {...fixed,choices:[]}, {...fixed,choices:["Send"]}, {...fixed,choices:["Weave","Weave"]},
    {...fixed,step:"intakePlan",available:{region:["Yes","No"],subject:["Yes","No"]}},
    {...fixed,step:"matches"}, {...fixed,step:"approval"}, {...fixed,step:"identity"},
  ] as StepContext[]) assert.equal(readPlan(line,ctx),undefined);
  for(const invalid of ["Where? Or here?", "I have sent a report. Continue?", "Try https://other.test?",
    '{"reply":"Ready?', 'Use {"edit":"resume"}?', 'Would you like to\ncontinue?', "Just a statement."])
    assert.equal(readPlan(invalid,fixed),undefined);
});

test("only the repeated question is removed from the introduction",async()=>{
  const {withoutRepeatedQuestion:trim}=await import("./ui/chat-panel.ts");
  assert.equal(trim("I can help. First, are you an adult? No upload yet.","Are you an adult?"),
    "I can help. No upload yet.");
  assert.equal(trim("Do you live in the US?","Do you live in the US?"),"");
  assert.equal(trim("If you live elsewhere, are you an adult?","Are you an adult?"),
    "If you live elsewhere, are you an adult?");
  assert.equal(trim("Did you see a copy? I can help.","Where was it?"),"Did you see a copy? I can help.");
});

test("blocked browser responses do not assert a network outage or a rejected key",async()=>{
  const {modelHints}=await import("./ui/error-panel.ts");
  assert.match(modelHints.DIRECT,/key is still valid/);
  assert.match(modelHints.DIRECT,/may have reached/);
  assert.doesNotMatch(modelHints.DIRECT,/401|refused access/);
  assert.match(modelHints.REFUSED,/refused access/);
});

test("a rejected listing is an unknown total, not proof that the posts changed",()=>{
  const owner={access:()=>undefined,candidateVersions:()=>[],closed:new AbortController().signal} as unknown as Parameters<typeof publishResults>[0];
  const report={coverage:[{site:"SOCIAL",known:4,checked:0,held:0,unchecked:4,moreUnknown:true,cursorRejected:true}],
    investigated:0,performed:[],skipped:[],unchecked:[{site:"SOCIAL",reason:"LIST_REJECTED"}],representativeOnly:false
  } as unknown as Parameters<typeof publishResults>[1];
  try {
    publishResults(owner,report,false,true);
    assert.match(summaryText(),/set aside until rechecked/);
    assert.match(summaryText(),/at least 4 unchecked/);
    assert.doesNotMatch(summaryText(),/changed/i);
    assert.deepEqual(currentSummary()?.reasons,["LIST_REJECTED","LIST_PENDING"]);
  } finally {clearResults();}
});
test("matches stage discards incidental prose but rejects edits",()=>{
  const ctx:StepContext={step:"matches",sites:[],choices:["View investigation"],
    result:{checked:12,possible:3,held:1,representativeOnly:false}};
  const fields=["possible","checked","held"];
  const update={fields,question:"matches",actions:ctx.choices,reply:"Review possible matches carefully."};
  assert.equal(readPlan(JSON.stringify(update),ctx)?.reply,"Possible matches: 3 · Checked: 12 · On hold: 1.");
  assert.equal(readPlan(JSON.stringify({...update,edit:"draft:Weave"}),ctx),undefined);
});

test("117 fixed stage owns its controls but a choice of stages still belongs to Planner",()=>{
  const actionless={reply:"Are you acting for yourself and at least 18?"};
  assert.deepEqual(readPlan(JSON.stringify(actionless),subject),{...choice,...actionless});
  for (const step of ["subject","region"] as const) {
    const copy={...choice,question:step,reply:procedureRule(step)};
    assert.equal(readPlan(JSON.stringify(copy),{...subject,step})?.fallback,true);
  }
  const sentence={...choice,question:choice.reply};
  assert.equal(readPlan(JSON.stringify(sentence),subject)?.fallback,true);
  assert.equal(readPlan(JSON.stringify({...sentence,edit:"resume"}),subject),undefined);
  const plan:StepContext={...subject,step:"intakePlan",available:{subject:subject.choices,region:subject.choices}};
  assert.equal(readPlan(JSON.stringify(sentence),plan),undefined);
  for (const step of ["region","subject"]) {
    assert.equal(readPlan(JSON.stringify({...actionless,actions:subject.choices,step}),plan)?.question,step);
    assert.equal(readPlan(JSON.stringify({...actionless,actions:subject.choices,step,question:"sites"}),plan),undefined);
  }
});

test("117 summary keys can be projected from an object, never its untrusted counts",()=>{
  const result={checked:26,possible:3,held:4,representativeOnly:false};
  const ctx:StepContext={step:"matches",sites:["Frame"],choices:["View investigation"],result};
  const summary=(fields:unknown,extra:object={})=>readPlan(JSON.stringify({
    step:"matches",question:"View some findings.",actions:ctx.choices,fields,...extra}),ctx);
  const fields={held:4,possible:3,checked:26,reasons:["UNRESOLVED"]};
  assert.equal(summary(fields)?.reply,"On hold: 4 · Possible matches: 3 · Checked: 26.");
  for(const changed of [{held:-9},{held:99},{held:true},{newKey:"fake"}])
    assert.equal(summary({...fields,...changed})?.reply,"Checked: 26 · Possible matches: 3 · On hold: 4.");
  assert.equal(summary(fields,{question:"subject"}),undefined);
  assert.equal(summary(fields,{actions:["submit"]}),undefined);
});
