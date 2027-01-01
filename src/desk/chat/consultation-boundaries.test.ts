import assert from "node:assert/strict";
import test from "node:test";
import { publicAgent } from "./run-agent.ts";
import { selectReview, reviewStatus } from "./review-request.ts";
import { createChatSession } from "./session.ts";
import type { RunAgent } from "./types.ts";

const agent = publicAgent({
  start: "Intake", plannerInstructions: "Planner", delegate: () => true,
  allowedPeers: () => [], accepts: () => false,
});
const message = "Check both sites by face. Review ads first, without preparing reports.";
const reply = "We can review the options.";
const prompt = {question:"subject", reply:"Are you at least eighteen and acting for yourself?", actions:["Yes","No"]};
const stop = {state:"STOP", calls:0};
const limit = {delegate:"Planner", intent:"Restrict review.", reviewMode:"LIMIT"};
const order = {delegate:"Planner", intent:"Change review order.", reviewMode:"ORDER"};
async function ask(plan: object, context: Partial<Parameters<RunAgent>[1]> = {}, current = message,
  intake:object={delegate:"Planner"}) {
  const outputs = [intake,plan];
  const selections: (readonly string[])[] = [];
  const invalid: string[] = [];
  const result = await agent({agent:"Intake", message:current}, {
    signal:new AbortController().signal,
    callModel:async () => ({reply:JSON.stringify(outputs.shift())}),
    onInvalidReply:stage => invalid.push(stage),
    onReviewSelection:selection => selections.push(selection),
    ...context,
  });
  return {result, selections, invalid};
}

test("visitor restrictions are bound to originals, separate from search, and do not authorize a draft", async () => {
  const current="Investigate both sites. Only review paid photos.";
  const base={reply,prompt,questions:["subject","method"],search:"sites:both"};
  const initial=await ask({...base,reviewRefs:[0],reviewOnly:["PHOTO","PAID"]},{},current,limit);
  assert.deepEqual(initial.result,base);
  assert.equal(initial.selections[0][0],current);
  const previous=selectReview(current,[],[0],["PHOTO","PAID"])!;
  assert.deepEqual(initial.selections[0],previous);
  assert.ok(Object.isFrozen(previous) && Object.isFrozen(previous.only));
  const update=selectReview("Try recent posts first.",previous,[1,0],undefined);
  assert.deepEqual(update?.only,["PHOTO","PAID"]);
  assert.equal(reviewStatus(update?.only,{service:"VIDEO",tag:"Paid partnership"}),"REVIEW_EXCLUDED");
  assert.equal(reviewStatus(update?.only,{service:"PHOTO",tag:"Paid partnership"}),undefined);
  assert.equal(reviewStatus(update?.only,{service:"PHOTO",tag:"Outdoors"}),"REVIEW_EXCLUDED");
  const change=selectReview("Actually ordinary posts only.",previous,[0],["UNMARKED"])!;
  assert.equal(reviewStatus(change.only,{service:"PHOTO",tag:"Paid partnership"}),"REVIEW_EXCLUDED");
  assert.equal(reviewStatus(change.only,{service:"PHOTO"}),"REVIEW_UNKNOWN");
  assert.equal(reviewStatus(change.only,{service:"PHOTO",tag:"Outside"}),undefined);
  assert.equal(selectReview("Anything, videos first.",change,[0],[])?.only,undefined);
  assert.deepEqual(selectReview("Reset",change,[],undefined),[]);
  for (const fields of [{reviewOnly:["PAID"]}, {reviewRefs:[],reviewOnly:["PHOTO"]},
      ...[["PAID","PAID"],["VIDEO","PHOTO"],["PAID","UNMARKED"],["DRAFT"],"PAID",null]
        .map(reviewOnly=>({reviewRefs:[0],reviewOnly}))]) {
    const answer=await ask({...base,...fields},{},current,limit);
    assert.deepEqual(answer.result,stop);
    assert.deepEqual(answer.selections,[]);
  }
});

test("a new exclusion needs both an Intake limit and a Planner restriction tied to this message", async () => {
  const current="Check both sites. Start with ordinary posts, then look at ads.";
  const plan={reply,search:"scope:both:face",questions:["subject","region"],prompt};
  const mixed={...plan,reviewRefs:[0],reviewOnly:["UNMARKED"]};
  const rejected={result:stop,selections:[],invalid:["Planner"]};
  for (const intake of [{delegate:"Planner"}, {delegate:"Planner",intent:"Review posts."},
    {...order,reviewMode:null}, {...order,reviewMode:"OTHER"}, order]) {
    assert.deepEqual(await ask(mixed,{},current,intake),rejected);
  }
  const prior=selectReview("Photos only.",[],[0],["PHOTO"])!;
  for (const reviewRefs of [undefined,[],[1]]) {
    const proposed={...plan,reviewRefs};
    assert.deepEqual(await ask(proposed,{activeReview:prior},current,order),rejected);
    assert.deepEqual(await ask({...proposed,reviewOnly:["VIDEO"]},{activeReview:prior},current,limit),rejected);
  }
  assert.deepEqual(await ask({...plan,reviewRefs:[0]},{},current,order),
    {result:plan,selections:[[current]],invalid:[]});
  assert.deepEqual(await ask({...plan,reviewRefs:[0]},{},current,limit),rejected);
  // The same rule applies to ordinary edits and to legacy mixed review offers.
  const options = ["sites:Frame","draft:Frame"] as const;
  const restriction={reviewRefs:[0],reviewOnly:["UNMARKED"]};
  assert.deepEqual(await ask({...restriction,reply,edit:"sites:Frame"},{procedure:"sites",options}),rejected);
  assert.deepEqual(await ask({...restriction,kind:"discussion",reply,reviewSites:["Frame"]},
    {procedure:"matches",options}),rejected);
  const post={procedure:"change" as const,activeReview:prior,options:["refocus"] as const};
  assert.deepEqual(await ask({kind:"priority",reply,edit:"refocus",reviewRefs:[1]},post,current,order),rejected);
  assert.deepEqual(await ask({kind:"statement",reply,reviewRefs:[1]},post,"The background changed.",order),
    {result:{reply,statement:true},selections:[],invalid:[]});
});

test("a conflicting review plan asks for clarification without changing an existing selection or starting a draft", async () => {
  const queue:object[]=[];
  const session=createChatSession({
    configureModel:()=>({route:"BYOK",ready:true}),
    runAgent:(input,context)=>agent(input,{...context,callModel:async()=>({reply:JSON.stringify(queue.shift())})}),
  });
  await session.saveSettings({mode:"BYOK",model:"fixture",provider:"https://fixture.example/v1"});
  const first="Review only photos.";
  queue.push(limit,{reply,reviewRefs:[0],reviewOnly:["PHOTO"]});
  assert.ok(await session.send(first,()=>{}));
  const previous=session.reviewRequest?.();
  assert.deepEqual(previous?.only,["PHOTO"]);
  let actions=0;
  const unexpected=()=>{actions++;return false;};
  const change=(current:string,intake:object,response:object)=>{
    queue.push(intake,response);
    return session.send(current,undefined,{confirmedMessage:current,step:"matches",current:()=>true,
      options:["draft:Frame"],apply:unexpected,offerDraft:unexpected,offerReview:unexpected});
  };
  const before=[...session.view().replies];
  const noMode={delegate:"Planner"};
  const fields={fields:[],reviewRefs:[0]};
  for (const [intake,response] of [
    [noMode,{...fields,reviewOnly:["UNMARKED"]}], [order,{reviewSites:["Frame"]}],
    [order,{fields:[],reviewRefs:[]}], [limit,{...fields,reviewOnly:[]}],
  ]) {
    assert.equal(await change("Ordinary posts first, then ads.",intake,response),false);
    assert.equal(session.view().error?.display,"PLANNER_FAILED");
    assert.equal(session.view().error?.action,"priority");
    assert.equal(session.reviewRequest?.(),previous);
    assert.deepEqual(session.view().replies,before);
  }
  assert.equal(await change("Only videos.",limit,{...fields,reviewOnly:["VIDEO"],grant:true}),false);
  assert.equal(session.reviewRequest?.(),previous);
  assert.ok(await change("Ads first.",order,{fields:[],reviewRefs:[1,0]}));
  assert.deepEqual(session.reviewRequest?.()?.only,["PHOTO"]);
  assert.ok(await change("Only videos.",limit,{...fields,reviewOnly:["VIDEO"]}));
  assert.deepEqual(session.reviewRequest?.()?.only,["VIDEO"]);
  assert.ok(await change("All posts, photos first.",order,{...fields,reviewOnly:[]}));
  assert.equal(session.reviewRequest?.()?.only,undefined);
  assert.equal(session.reviewRequest?.()?.[0],"All posts, photos first.");
  assert.ok(await change("Clear the review criteria.",noMode,{fields:[],reviewRefs:[]}));
  assert.equal(session.reviewRequest?.(),undefined);
  assert.equal(actions,0);
  assert.equal(queue.length,0);
});

test("both initial plan formats keep unanswered search choices open, even with site hints", async () => {
  for (const marker of [{}, {kind:"consultation"}]) {
    for (const search of ["scope:both:face", ["method:face","sites:both"]]) {
      for (const sites of [undefined, ["Weave","Frame"], ["Frame"]]) {
        const plan = {reply,prompt,questions:["subject","sites"],...(sites && {sites})};
        assert.deepEqual((await ask({...marker,...plan,search})).result, {...plan,search:"method:face"});
        const both = {...plan, questions:["subject","sites","method"]};
        assert.deepEqual((await ask({...marker,...both,search})).result, both);
      }
    }
    const unchosen = {reply,prompt,questions:["subject","method"]};
    assert.deepEqual((await ask({...marker,...unchosen,search:"scope:Frame:face"})).result,
      {...unchosen,search:"sites:Frame"});
    assert.deepEqual((await ask({...marker,...unchosen,search:"method:copy"})).result,unchosen);
  }
});

test("conflicting site mentions cannot broaden a scope or select a site in place of a search code", async () => {
  const plan = {reply,sites:["Frame"],suggestions:["IMPERSONATION","SYNTHETIC"]};
  for (const search of ["scope:both:face","scope:Weave:face"])
    assert.deepEqual((await ask({...plan,search})).result,{...plan,search:"method:face"});
  assert.deepEqual((await ask({...plan,search:"sites:Weave"})).result,plan);
  const selected = {...plan,sites:["Weave","Frame"],search:"scope:Frame:copy"};
  assert.deepEqual((await ask(selected)).result,selected);
  for (const invalid of [{sites:["Unknown"]},{sites:["Frame","Frame"]},{search:"sites:Unknown"},
    {search:["sites:Frame","sites:both"]},{search:["sites:Frame","method:grant"]},{grant:true}])
    assert.deepEqual((await ask({...plan,questions:["sites"],search:"scope:both:copy",...invalid})).result,stop);
});

test("a personal question cannot replace, reorder or clear the original review requests", async () => {
  const activeReview = ["Review ads first.","Include unpaid posts too."];
  for (const procedure of ["subject","region","intimate","identity","self","operator","unauthorized",
    "captureOther","description","private","ageAtCreation","consent","medium","timeRange",
    "accounts","capture","answers"] as const) {
    for (const reviewRefs of [[0],[2,1],[]]) {
      const rejected = await ask({reply,reviewRefs},{procedure,activeReview},"I am unsure.");
      assert.deepEqual(rejected,{result:stop,selections:[],invalid:["Planner"]},procedure);
    }
  }
  const context = {procedure:"subject" as const,activeReview,answers:["Yes","No"]};
  const answer = {reply:"Please confirm.",answer:"Yes"};
  assert.deepEqual((await ask(answer,context,"Yes")).result,answer);
  assert.deepEqual((await ask({...answer,reviewRefs:[0]},context,"Yes")).result,stop);
  assert.deepEqual(await ask({kind:"explanation",reply,reviewRefs:[]},context),
    {result:{reply},selections:[],invalid:[]});
});

test("initial review selection and confirmed per-post changes remain separate from personal answers", async () => {
  const plan = {reply,suggestions:["IMPERSONATION","SYNTHETIC"],goal:"investigate",search:"scope:both:face",
    questions:["subject","region"],prompt};
  assert.deepEqual(await ask({...plan,reviewRefs:[0]}),{result:plan,selections:[[message]],invalid:[]});
  const context = {procedure:"change" as const,activeReview:[message],options:["refocus" as const]};
  const statement = await ask({kind:"statement",reply,reviewRefs:[1]},context,"The background changed.");
  assert.deepEqual(statement,{result:{reply,statement:true},selections:[],invalid:[]});
  const revision = "Review only paid posts.";
  const priority = await ask({kind:"priority",reply,edit:"refocus",reviewRefs:[0]},context,revision);
  assert.deepEqual(priority,{result:{reply,edit:"refocus"},selections:[[revision]],invalid:[]});
});

test("ongoing corrections require offered edits, never display a dropped suggestion as success", async () => {
  const context = {procedure:"region" as const,options:["replace:IMPERSONATION:SYNTHETIC" as const]};
  const correction = "Only check altered material.";
  const mislabeled = {reply:"I will consider only alterations.",suggestions:["SYNTHETIC"]};
  assert.deepEqual(await ask(mislabeled,context,correction),{result:stop,selections:[],invalid:["Planner"]});
  const scope = {procedure:"sites" as const,options:["sites:Frame" as const],activeReview:[message]};
  assert.deepEqual(await ask({...mislabeled,reviewRefs:[0]},scope,correction),
    {result:stop,selections:[],invalid:["Planner"]});
  const site = {reply,edit:"sites:Frame"};
  assert.deepEqual(await ask({...site,reviewRefs:[1]},scope,"Frame only."),
    {result:site,selections:[[message]],invalid:[]});
  const edit = {reply,edit:context.options[0]};
  assert.deepEqual((await ask(edit,context,correction)).result,edit);
  assert.deepEqual((await ask(edit,{...context,options:[]},correction)).result,stop);
  for (const suggestions of [null,[]])
    assert.deepEqual((await ask({reply,suggestions},context)).result,{reply});
});
