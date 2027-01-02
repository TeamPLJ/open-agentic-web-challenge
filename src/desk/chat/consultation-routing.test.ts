import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {publicAgent} from "./run-agent.ts";
import type {DeskNetwork} from "../executor/desk-network.ts";
import type {RunAgent} from "./types.ts";

const source=JSON.parse(readFileSync(new URL("../../runtime/public/site/desk/desk.network.json",import.meta.url),"utf8"));
const network={start:"Intake",plannerInstructions:source.tools[1].instructions,roleInstructions:()=>source.tools[0].instructions,
  operationInstructions:(role:string,op:string)=>source.metadata.operations[role][op],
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
test("Intake uses only current context and Planner combines just the applicable visitor operation",async()=>{
  const {Intake, Planner}=source.metadata.operations;
  for(const procedure of [undefined,"identity","sites","matches","change"] as const) {
    const activeReview=procedure==="change" ? ["earlier request"] : [];
    const {turns}=await exercise({delegate:"Planner",intent:"review"}, {reply:"OK"}, {procedure,activeReview});
    assert.equal(turns.length,2);
    const [first,second]=turns;
    assert.equal(first.system.includes(Intake.review),!!activeReview.length);
    assert.equal(first.system.includes(Intake.caseEvidence),procedure==="change" || procedure==="matches");
    assert.equal(first.system.includes(Intake.followUp),!!procedure);
    const op=!procedure ? "initial" : procedure==="sites" ? "answer" : procedure==="matches" ? "results" : procedure;
    for (const key of ["initial","change","results","identity","answer","continuing"])
      assert.equal(second.system.includes(Planner[key]),key===op || (key==="continuing" && !!procedure && procedure!=="change"),key);
  }
});
const general={reply:"Comparison happens on your device."};
test("the current post question is untrusted data on this turn only, never a form value or permission", async () => {
  const postQuestion="Which detail, if any, was altered in this version?";
  const intake={delegate:"Planner",intent:"Clarify."};
  const planner={kind:"discussion",reply:"You can leave this on hold."};
  for (const procedure of ["change","region","matches",undefined] as const) {
    const {turns}=await exercise(intake,planner,{procedure,postQuestion});
    assert.equal(turns.length,2);
    for(const turn of turns) {
      assert.ok(!turn.system.includes(postQuestion));
      if (procedure==="region") assert.match(turn.system,/Current question: Do you currently live in the United States\?/);
      if (procedure==="change") assert.equal(JSON.parse(turn.input).currentQuestion,postQuestion);
      else assert.ok(!turn.input.includes(postQuestion));
    }
  }
  const unsafe="https://example.test/hidden";
  const {turns}=await exercise(intake,planner,{procedure:"change",postQuestion:unsafe});
  assert.ok(!JSON.stringify(turns).includes(unsafe));
});

test("a bare acknowledgment cannot attest an alteration, and full corrections still reach Planner",async()=>{
  const seen:string[]=[];
  const ask=(message:string,procedure:"change"|"region")=>publicAgent(network)({agent:"Intake",message},{
    procedure,answers:procedure==="region"?["Yes","No"]:[],signal:new AbortController().signal,
    onReviewSelection:()=>assert.fail(),onNameProposal:()=>assert.fail(),
    callModel:async messages=>{
      seen.push(messages[1].content);
      return {reply:JSON.stringify(seen.length%2?{delegate:"Planner"}:procedure==="region"
        ? {reply:"Please check your choice.",answer:"Yes"} : {kind:"discussion",reply:"You can leave it on hold."})};
    },
  });
  for(const word of ["Yes","yes.","NO","ok","네"," ㅇㅇ "]) {
    const result=await ask(word,"change") as {reply:string};
    assert.deepEqual(Object.keys(result),["reply"]);
    assert.match(result.reply,/Nothing was confirmed/);
  }
  assert.equal(seen.length,0);
  await ask("Yes, but I changed the lighting myself.","change");
  assert.equal(seen.length,2);
  const region=await ask("yes","region") as {answer:string};
  assert.equal(region.answer,"Yes");
  assert.equal(seen.length,2);
  await ask("Yes, but I just moved.","region");
  assert.equal(seen.length,4);
});

test("only exact live eligibility choices can be staged locally, without inferring a scope",async()=>{
  for (const procedure of ["subject","region","intimate"] as const) {
    const result=await publicAgent(network)({agent:"Intake",message:" No "},{
      procedure,answers:["Yes","No"],topics:["method:face"],signal:AbortSignal.timeout(1000),
      callModel:()=>assert.fail("local answer"),onReviewSelection:()=>assert.fail(),
    });
    assert.equal((result as {answer:string}).answer,"No");
    assert.deepEqual(Object.keys(result as object).sort(),["answer","reply"]);
    const {turns}=await exercise({delegate:"Planner"},{reply:"Can you clarify?"},{
      procedure,answers:["Yes"],topics:["method:face"]});
    assert.match(turns[0].system,/Current choices: \["Yes"\]/);
    assert.doesNotMatch(turns[0].system,/method:face|Verified public options/);
  }
});

test("fixed Otari routes with known capabilities skip the duplicate service lookup",async()=>{
  const {bases,otariFixedModel,otariAutoModel}=await import("../../runtime/router/model-profiles.ts");
  for (const provider of [bases.otari,bases.eu]) for(const model of [otariFixedModel,otariAutoModel]) {
    for(const empty of [true,false]) {
      const ops:(string|undefined)[]=[];
      const net=empty?{...network,publicOptions:()=>({supported:[],investigation:"Demo",status:"Demo"})}:network;
      await publicAgent(net)({agent:"Intake",message},{
        signal:new AbortController().signal,modelRoute:{route:"BYOK",ready:true,provider,model},
        callModel:async (ms,op)=>{
          ops.push(op);
          if(!empty) assert.ok(ms[0].content.includes("Weave"));
          return {reply:JSON.stringify(ops.length===1?{delegate:"Planner"}:{kind:"explanation",...general})};
        },
      });
      assert.deepEqual(ops,[empty||model===otariAutoModel?"get_desk_options":"Intake.followup","Planner.initial"]);
    }
  }
});
test("open site and method questions do not silently apply suggested search codes",async()=>{
  const plan={kind:"consultation",goal:"investigate",questions:["subject","sites","method"],
    reply:"I can help you check.",prompt:{question:"subject",reply:"Are you 18 or older and acting for yourself?",actions:["Yes","No"]}};
  const ask=async(search:unknown,questions=plan.questions)=>(await exercise({delegate:"Planner"},{...plan,questions,search})).result;
  const pair=["sites:both","method:face"];
  const {kind,...expected}=plan;
  assert.deepEqual(await ask(pair),expected);
  assert.deepEqual(await ask("scope:both:face"),expected);
  assert.deepEqual(await ask("sites:both"),expected);
  assert.deepEqual(await ask("method:face"),expected);
  for (const [questions,search] of [[["subject","method"],"sites:both"],[["subject","sites"],"method:face"],
      [["subject"],"scope:both:face"]] as [string[],string][])
    assert.deepEqual(await ask(pair.toReversed(),questions),{...expected,questions,search});
  for (const bad of ["sites:unknown","method:grant",["sites:Frame","sites:both"],["method:copy","method:face"],["sites:Weave","grant:Weave"],
      ["sites:both","method:face","draft:Weave"]])
    assert.deepEqual(await ask(bad),{state:"STOP",calls:0});
});

test("site questions render only live counters from the named site and explain coverage once",async()=>{
  const frame={site:"Frame" as const,checked:18,possible:2,held:3,reasons:["UNRESOLVED"]};
  const weave={site:"Weave" as const,checked:22,possible:1,held:2,reasons:["PHOTO_EXPIRED"]};
  const result={checked:40,possible:3,held:5,representativeOnly:true,sites:[weave,frame]};
  const ask=async(choice:object,sites:typeof result.sites=result.sites)=>
    (await exercise({delegate:"Planner",intent:"Look at both sites."},choice,{
      procedure:"matches",result:{...result,sites},receiptConfirmed:true,options:["exclude:Frame"]})).result;
  const fields=["checked","possible","held"], facts={site:"Frame",fields,status:true};
  const answer=await ask(facts) as {reply:string};
  assert.match(answer.reply,/Frame — Checked: 18 · Possible matches: 2 · On hold: 3/);
  assert.match(answer.reply,/representative images only.*Video footage remains unchecked/);
  assert.doesNotMatch(answer.reply,/Weave|40|expired|receipt|3 on hold/);
  for (const reply of ["Check all 984 posts.","Only representative images."])
    assert.deepEqual(await ask({...facts,kind:"discussion",reply}),answer);
  const legacy=await ask({kind:"discussion",reply:"I see 984 results.",fields}) as {reply:string};
  assert.match(legacy.reply,/Weave — Checked: 22[\s\S]+Frame — Checked: 18/);
  assert.doesNotMatch(legacy.reply,/984|Checked: 40/);
  for (const bad of [{site:"Elsewhere"},{site:null},{reasons:["PHOTO_EXPIRED"]},{edit:"exclude:Frame"},{checked:77}])
    assert.deepEqual(await ask({...facts,...bad}),{state:"STOP",calls:0});
  for (const sites of [[weave],[frame,frame],[{...frame,earlier:true}]])
    assert.deepEqual(await ask(facts,sites),{state:"STOP",calls:0});
  const why=await ask({kind:"discussion",reply:"A check can be UNRESOLVED."}) as {reply:string};
  assert.match(why.reply,/inconclusive local check/);
  const edit={fields:[],edit:"exclude:Frame"};
  assert.deepEqual(await ask({...edit,kind:"discussion"}), await ask(edit));
  for(const mix of [{reply:"Please remove it."},{edit:"withdraw:Frame"},{edit:"draft:Frame"},{fields:["possible"]}])
    assert.deepEqual(await ask({...edit,kind:"discussion",...mix}),{state:"STOP",calls:0});
});

test("a receipt does not prove delivery of every report, removal or invite a repeat",async()=>{
  const result={checked:9,possible:3,held:5,representativeOnly:true,sites:[
    {site:"Frame" as const,checked:9,possible:3,held:5}]};
  const value=await exercise({delegate:"Planner"},{kind:"discussion",reply:"All posts are down.",status:true},{
    procedure:"delivery",receiptConfirmed:true,result});
  const {reply}=value.result as {reply:string};
  assert.match(reply,/receipt is confirmed.*does not establish delivery of every report or removal/);
  assert.doesNotMatch(reply,/on hold|Frame|posts are down/);
});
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
  const {turns}=await exercise({delegate:"Planner"},general,{...params,procedure:"sites"});
  assert.equal(turns.length,2);
  const eligibility=await exercise({delegate:"Planner"},general,params);
  assert.doesNotMatch(eligibility.turns[0].system,/on-device face comparison/);
  for (const {system} of [...turns,eligibility.turns[1]]) {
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
  assert.match(source.metadata.operations.Planner.summary,/matches stage update has exactly question, actions and fields/);
  assert.doesNotMatch(turns[1].system,/matches stage update has exactly question, actions and fields/);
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

test("a review mode is a cross-check, never a filter, an edit or a grant",async()=>{
  const plan={reply:"I can check those.",goal:"investigate",questions:["subject"],reviewRefs:[0]};
  const limited={...plan,reviewOnly:["PAID"]};
  const intake={delegate:"Planner",intent:"Review marked posts first."};
  for (const [reviewMode,choice] of [["ORDER",limited],["LIMIT",plan]] as const) {
    const {result,turns}=await exercise({...intake,reviewMode},choice,{onReviewSelection:()=>assert.fail()});
    assert.equal(JSON.parse(turns[1].input).reviewMode,reviewMode);
    assert.deepEqual(result,{state:"STOP",calls:0});
  }
  const bad=await exercise({...intake,reviewMode:"Unrecognized concern"},plan);
  assert.doesNotMatch(bad.turns[1].input,/Unrecognized|reviewMode/);
  assert.deepEqual(bad.result,{reply:plan.reply,goal:plan.goal,questions:plan.questions});
  assert.equal((await exercise({...intake,reviewMode:{edit:"exclude:Weave"}},plan)).turns.length,1);
  const seen:(readonly string[])[]=[];
  const ok=await exercise({...intake,reviewMode:"LIMIT"},limited,{onReviewSelection:r=>seen.push(r)});
  assert.deepEqual(ok.result,bad.result);
  assert.ok(Object.isFrozen(seen[0]));
  assert.equal(seen[0][0],message);
});

test("initial consultation marker preserves a complete plan without staging other actions", async () => {
  const plan = {reply:"Let’s check the details.", questions:["region","subject"],
    prompt:{question:"region",reply:"Do you live in the United States?",actions:["No","Yes"]}};
  const ask = async (extra:object, procedure?:"region") => (await exercise({delegate:"Planner"},
    {kind:"consultation",...plan,...extra}, {procedure,onReviewSelection:()=>assert.fail(),onNameProposal:()=>assert.fail()})).result;
  assert.deepEqual(await ask({}),plan);
  for (const extra of [{kind:"explanation"},{reviewRefs:[0]},{nameCandidates:[]},{edit:"sites:none"},
    {answer:"Yes"},{tools:[]},{permission:true},{extra:null},{prompt:null},
    {prompt:{...plan.prompt,question:"Where?"}},{prompt:{...plan.prompt,actions:["Yes"]}}])
    assert.deepEqual(await ask(extra),{state:"STOP",calls:0});
  assert.deepEqual(await ask({},"region"),{state:"STOP",calls:0});
});

test("117 format recovery uses only offered choices and verified controls",async()=>{
 const intake={delegate:"Planner",intent:"A question",context:{topic:"search"},reply:""};
 const params={procedure:"subject" as const,answers:["Yes","No"]};
 const unsure="I’m not sure yet.";
 const defer=await exercise(intake,{...general,answer:"I'm not sure yet."},{procedure:"issue",answers:[unsure]});
 assert.deepEqual(defer.result,{...general,answer:unsure});
 const partial={reply:"Let’s check.",questions:["subject"],prompt:{question:"subject",reply:"Are you an adult acting for yourself?"}};
 const retained=await exercise(intake,{...partial,goal:null,suggestions:null});
 assert.deepEqual(retained.result,{...partial,prompt:{...partial.prompt,actions:[]}});
 assert.deepEqual((await exercise(intake,{kind:"explanation",...general,questions:[]})).result,
   {kind:"explanation",...general});
 const proposal={question:" Subject ",reply:"Check your answer.",answer:" YES ",suggestions:[]};
 assert.deepEqual((await exercise(intake,proposal,params)).result,{reply:proposal.reply,answer:"Yes"});
 for (const bad of [{question:"region"},{kind:"consultation"},{grant:true},{answer:"yes please"}])
   assert.deepEqual((await exercise(intake,{...proposal,...bad},params)).result,{state:"STOP",calls:0});
 for(const edit of ["pause","resume","end","results","revisit"] as const) {
   const input={edit,fields:[],reasons:[],actions:[]};
   const p={procedure:"matches" as const,options:[edit]};
   assert.equal(((await exercise(intake,input,p)).result as {edit:string}).edit,edit);
   assert.deepEqual((await exercise(intake,input,{...p,options:[]})).result,{state:"STOP",calls:0});
 }
 const {result}=await exercise(intake,{status:true},{procedure:"delivery",receiptConfirmed:false});
 assert.match((result as {reply:string}).reply,/cannot verify a receipt/);
});

test("117 site reasons and mixed preparation offers remain separate from execution",async()=>{
  const result={checked:12,held:2,possible:2,representativeOnly:true,revision:"DEVICE_ONLY",
    sites:[{site:"Weave" as const,checked:7,possible:1,held:0,photo:"expired" as const,unchecked:11,
      reasons:["PHOTO_EXPIRED","DEVICE_ONLY"],token:"DEVICE_ONLY"},
      {site:"Frame" as const,checked:5,held:2,possible:1}]};
  const ask=async(plan:object)=>{
    const turn=await exercise({delegate:"Planner"},plan,{procedure:"matches",result,
      options:["renewPhoto:Weave","restartList:Frame","draft:Weave","draft:Frame"]});
    for(const {system} of turn.turns) assert.doesNotMatch(system,/DEVICE_ONLY|no_visible_record/);
    assert.doesNotMatch(turn.turns[0].system,/Case evidence:/);
    assert.match(turn.turns[1].system,/"unchecked":11/);
    return turn.result;
  };
  assert.equal((await ask({fields:[],edit:"restartList:Frame"}) as {edit:string}).edit,"restartList:Frame");
  assert.deepEqual(await ask({fields:[],edit:"restartList:Weave"}),{state:"STOP",calls:0});
  for(const kind of ["discussion",undefined]) for(const fields of [["held"],undefined]) {
    const answer=await ask({kind,reply:"You can check the remaining access.",fields,reasons:["PHOTO_EXPIRED"]});
    assert.match((answer as {reply:string}).reply,/You can check.*[\s\S]*Weave — Photo access expired/);
  }
  const status=await ask({fields:["held"],status:true,reasons:["PHOTO_EXPIRED"]}) as {reply:string};
  assert.match(status.reply,/Weave — 11 unchecked, photo access expired/);
  assert.doesNotMatch(status.reply,/Drafter/);
  const question="Which service should we start with?";
  assert.deepEqual(await ask({kind:"verified",edit:"draft:Weave",fields:["checked"],question,status:true}),
    {reviewSites:[],reply:question});
  const reviewSites=["Frame","Weave"];
  assert.deepEqual(await ask({reviewSites,question,reviewRefs:[0]}),{reviewSites,reply:question});
  for(const plan of [{reviewSites:["Weave","Weave"]},{reviewSites:["unknown"]},{reviewSites,edit:"resume"},
    {fields:["held"],status:"resumed",actions:["draft:Weave","draft:Frame"]},{fields:[],edit:"renewPhoto:Frame"}])
    assert.deepEqual(await ask(plan),{state:"STOP",calls:0});
  assert.equal((await ask({fields:[],edit:"renewPhoto:Weave"}) as {edit:string}).edit,"renewPhoto:Weave");
});

test("a site review proposal keeps the order and discards accompanying commentary",async()=>{
  const result={checked:6,possible:2,held:0,representativeOnly:true,sites:[
    {site:"Frame" as const,checked:3,possible:1,held:0},
    {site:"Weave" as const,checked:3,possible:1,held:0}]};
  const ask=async(plan:object,context:Partial<Parameters<RunAgent>[1]>={})=>
    (await exercise({delegate:"Planner"},plan,{procedure:"matches",result,...context})).result;
  for(const reviewSites of [["Weave","Frame"],["Frame","Weave"]]) {
    const proposal={reviewSites,reviewRefs:[0]};
    const canonical=await ask(proposal);
    const mixed={...proposal,kind:"discussion",reply:"There are 400 items to consider."};
    assert.deepEqual(await ask(mixed),canonical);
    assert.deepEqual(await ask({...proposal,reply:mixed.reply}),canonical);
    assert.deepEqual((canonical as {reviewSites:string[]}).reviewSites,reviewSites);
    assert.doesNotMatch((canonical as {reply:string}).reply,/400/);
    const stop={state:"STOP",calls:0};
    for(const extra of [{kind:"statement"},{kind:"explanation"},{kind:"priority"},{reply:"I sent a report."},
        {reply:"https://example.org/"},{reply:null},{edit:"draft:Weave"},{actions:["Review"]},{answer:"Yes"},
        {status:true},{fields:["held"]},{grant:true},{reviewRefs:[1]},{reviewRefs:[0,0]},
        {reviewSites:["Weave","Weave"]},{reviewSites:["Frame","Elsewhere"]}])
      assert.deepEqual(await ask({...mixed,...extra}),stop);
    assert.deepEqual(await ask(mixed,{procedure:"change"}),stop);
    for(const unavailable of [{earlier:true},{possible:0}])
      assert.deepEqual(await ask(mixed,{result:{...result,sites:[result.sites[0],{...result.sites[1],...unavailable}]}}),stop);
  }
});

test("matches can carry verified count keys with a current review proposal, never extra decisions",async()=>{
  const result={checked:9,possible:3,held:1,representativeOnly:true,sites:[
    {site:"Weave" as const,checked:4,possible:1,held:1,reasons:["LIST_ONLY"]},
    {site:"Frame" as const,checked:5,possible:2,held:0}]};
  const ask=async(plan:object,context:Partial<Parameters<RunAgent>[1]>={})=>
    (await exercise({delegate:"Planner"},plan,{procedure:"matches",result,...context})).result;
  const proposal={reviewSites:["Frame","Weave"],reviewRefs:[0]};
  const mixed={...proposal,kind:"discussion",reply:"There are 900 posts.",
    fields:["possible","held"],reasons:["LIST_ONLY"]};
  const canonical=await ask(proposal);
  assert.deepEqual((canonical as {reviewSites:string[]}).reviewSites,proposal.reviewSites);
  const selected:string[][]=[];
  assert.deepEqual(await ask(mixed,{onReviewSelection:rows=>selected.push([...rows])}),canonical);
  assert.deepEqual(selected,[[message]]);
  assert.deepEqual(await ask({...mixed,reasons:undefined,fields:["possible"]}),canonical);
  assert.deepEqual(await ask({...mixed,reviewSites:["Frame"]}),await ask({...proposal,reviewSites:["Frame"]}));
  assert.doesNotMatch((canonical as {reply:string}).reply,/900/);
  const stop={state:"STOP",calls:0};
  for(const extra of [{question:"Which post?"},{edit:"draft:Frame"},{answer:"Yes"},{status:true},
      {actions:[]},{grant:true},{kind:"statement"},{reply:"I sent a report."},{reply:"https://example.org/"},
      {fields:["held"]},{fields:["possible","possible"]},{fields:["possible","other"]},
      {reasons:["UNRESOLVED"]},{reasons:["LIST_ONLY","LIST_ONLY"]},{reasons:null},
      {reviewRefs:[]},{reviewRefs:undefined},{reviewRefs:[1]},{reviewRefs:[0,1]},
      {reviewSites:[]},{reviewSites:["Frame","Frame"]},{reviewSites:["Elsewhere"]}])
    assert.deepEqual(await ask({...mixed,...extra},{activeReview:["old"]}),stop);
  for(const unavailable of [{earlier:true},{possible:0},{photo:"withdrawn" as const}])
    assert.deepEqual(await ask(mixed,{options:["draft:Weave"],result:{...result,
      sites:[{...result.sites[0],...unavailable},result.sites[1]]}}),stop);
  const expired={...result,sites:[{...result.sites[0],photo:"expired" as const},result.sites[1]]};
  assert.deepEqual(await ask(mixed,{result:expired,options:["renewPhoto:Weave","draft:Frame"]}),stop);
  assert.deepEqual(await ask(mixed,{result:expired,options:["draft:Weave"]}),canonical);
  for(const procedure of ["change","progress"] as const) assert.deepEqual(await ask(mixed,{procedure}),stop);
});

test("one search proposal binds the offered label, edit and combined scope together",async()=>{
  const intake={delegate:"Planner",intent:"Check both sites by face.",reviewMode:"LIMIT"};
  const reply="Review the search before connecting.";
  const stop={state:"STOP",calls:0};
  const params={procedure:"sites" as const,answers:["Weave","Both sites","No public search"],
    options:["sites:Weave","sites:both","scope:both:face","scope:Frame:copy","sites:Frame","method:face","method:copy","review","withdraw:Frame"] as const};
  const ask=async(value:object,perTurn:Partial<Parameters<RunAgent>[1]>={})=>
    (await exercise(intake,{reply,...value},{...params,options:[...params.options],...perTurn})).result;
  for (const answer of ["Both sites","both sites"]) {
    for (const edit of ["method:face","scope:both:face"])
      assert.deepEqual(await ask({kind:"reply",reply:"Which sites?",answer,edit}),{reply:"Review your search plan — Both sites · Face photos.",edit:"scope:both:face"});
    assert.deepEqual(await ask({answer,edit:"sites:both"}),{reply,answer:"Both sites"});
  }
  const method={procedure:"method" as const,answers:["Face photos","A shared copy"]};
  assert.deepEqual(await ask({answer:"A shared copy",edit:"sites:Frame"},method),{reply:"Review your search plan — Frame · A shared copy.",edit:"scope:Frame:copy"});
  assert.deepEqual(await ask({answer:"Face photos",edit:"scope:Frame:copy"},method),stop);
  const pair={kind:"reply",answer:"Both sites",edit:"scope:both:face"};
  for(const bad of [{answer:"Weave"},{answer:"Frame"},{answer:"No public search"},{answer:"verbatim"},
      {kind:"statement"},{grant:true},{edit:"review"},{edit:"withdraw:Frame"},{edit:"sites:Weave"},{edit:"method:copy"}])
    assert.deepEqual(await ask({...pair,...bad}),stop);
  assert.deepEqual(await ask(pair,{answers:["Weave"]}),stop);
  assert.deepEqual(await ask(pair,{options:["sites:both"]}),stop);
  assert.deepEqual(await ask(pair,{procedure:"connect"}),stop);
});

test("choosing an intake question is distinct from reviewing lookup results",async()=>{
  const edit={reply:"Check the plan.",edit:"scope:Frame:copy"};
  for (const procedure of ["intakePlan","plan"] as const) {
    const {result,turns}=await exercise({delegate:"Planner"},edit,{procedure,options:["scope:Frame:copy"]});
    const {Planner}=source.metadata.operations;
    assert.ok(turns[1].system.includes(procedure==="intakePlan" ? Planner.answer : Planner.results));
    assert.deepEqual(result,procedure==="intakePlan" ? edit : {state:"STOP",calls:0});
  }
});

test("a post hold can only point to the current hold button for confirmation",async()=>{
  const ask=async(value:object,offered=true)=>(await exercise({delegate:"Planner"},value,
    {procedure:"change",options:offered ? ["hold"] : [],result:{checked:4,possible:1,held:0,representativeOnly:false}})).result;
  const hold={fields:[],edit:"hold"};
  assert.deepEqual(await ask(hold),{edit:"hold",reply:"Use the hold control to confirm leaving this item unresolved."});
  for(const sample of [{fields:["checked"]},{status:true},{kind:"statement"},{grant:true}])
    assert.deepEqual(await ask({...hold,...sample}),{state:"STOP",calls:0});
  assert.deepEqual(await ask(hold,false),{state:"STOP",calls:0});
});
