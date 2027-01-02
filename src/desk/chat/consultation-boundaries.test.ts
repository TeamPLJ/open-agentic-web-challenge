import assert from "node:assert/strict";
import test from "node:test";
import { publicAgent } from "./run-agent.ts";
import { selectReview, reviewStatus } from "./review-request.ts";
import { createChatSession } from "./session.ts";
import type { ReviewRequest, RunAgent } from "./types.ts";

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
const reset = {delegate:"Planner", intent:"Remove the earlier filter.", reviewMode:"RESET"};
async function ask(plan: object, context: Partial<Parameters<RunAgent>[1]> = {}, current = message,
  intake:object={delegate:"Planner"}) {
  const outputs = [intake,plan];
  const selections: ReviewRequest[] = [];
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
  for (const intake of [order,noMode]) {
    assert.equal(await change("Photos first.",intake,{...fields,reviewOnly:[]}),false);
    assert.equal(await change("Photos first.",intake,{fields:[],reviewRefs:[]}),false);
    assert.deepEqual(session.reviewRequest?.()?.only,["VIDEO"]);
  }
  assert.ok(await change("All posts, photos first.",reset,{...fields,reviewOnly:[],reviewFirst:"PHOTO"}));
  assert.equal(session.reviewRequest?.()?.first,"PHOTO");
  assert.equal(session.reviewRequest?.()?.only,undefined);
  assert.equal(session.reviewRequest?.()?.[0],"All posts, photos first.");
  assert.ok(await change("Clear the review criteria.",noMode,{fields:[],reviewRefs:[]}));
  assert.equal(session.reviewRequest?.(),undefined);
  assert.equal(actions,0);
  assert.equal(queue.length,0);
});

test("an independent initial plan can omit fixed display hints without accepting unknown controls",async()=>{
  const plan={reply,questions:["subject","sites"],goal:"investigate",search:"method:face"};
  const misplaced={question:"region",reply:"Which country?",actions:[]};
  for(const marker of [{},{kind:"consultation"}]) {
    for(const extra of [{},{language:"en"},{prompt:misplaced}])
      assert.deepEqual((await ask({...plan,...marker,...extra})).result,plan);
    for(const extra of [{language:"submit"},{permission:true},{submit:true},
      {prompt:{...misplaced,reply:"Visit https://example.org"}},{prompt:{...misplaced,grant:true}},
      {prompt:{...prompt,actions:["Yes","No","Submit"]}},{prompt:{...misplaced,question:"approval"}}])
      assert.deepEqual((await ask({...plan,...marker,...extra})).result,stop);
  }
});

test("a filter and a priority can coexist, and lifting one filter preserves other instructions",async()=>{
  const matches={procedure:"matches" as const};
  const fields={fields:[],reviewRefs:[0]};
  const request="Only paid posts. Review photos first.";
  const mixed=await ask({...fields,reviewOnly:["PAID"],reviewFirst:"PHOTO"},matches,request,limit);
  assert.deepEqual(mixed.selections[0].only,["PAID"]);
  assert.equal(mixed.selections[0].first,"PHOTO");
  assert.match((mixed.result as {reply:string}).reply,/photos first.*paid partnerships/);
  const original="Only paid photos. Exclude the family gathering.";
  const prior=selectReview(original,[],[0],["PHOTO","PAID"])!;
  const context={...matches,activeReview:prior};
  const change="Keep photos only, but remove the sponsorship restriction.";
  const update={...fields,reviewOnly:["PHOTO"],reviewRefs:[1,0]};
  const result=await ask(update,context,change,reset);
  assert.deepEqual([...result.selections[0]],[original,change]);
  assert.deepEqual(result.selections[0].only,["PHOTO"]);
  for(const invalid of [{reviewOnly:["VIDEO"]},{reviewOnly:["PHOTO","PAID"]},
    {reviewFirst:"VIDEO"},{reviewRefs:[0]},{reviewRefs:[0,1]},{grant:true}])
    assert.deepEqual((await ask({...update,...invalid},context,change,reset)).result,stop);
  assert.deepEqual((await ask({...fields,reviewOnly:["PHOTO"]},context,change,limit)).result,stop);
  assert.deepEqual((await ask(fields,context,change)).result,stop);
  assert.deepEqual((await ask({...fields,reviewOnly:["PHOTO"],reviewFirst:"VIDEO"},matches,request,limit)).result,stop);
});

test("an explanation cannot change review scope even when Intake requests a change",async()=>{
  const plan={kind:"explanation",reply:"You can choose to review one group first."};
  for(const intake of [order,limit,reset]) {
    for(const procedure of [undefined,"matches","change"] as const) {
      const result=await ask(plan,{procedure},"What does reviewing photos first mean?",intake);
      assert.deepEqual(result,{result:procedure ? {reply:plan.reply} : plan,selections:[],invalid:[]});
    }
  }
});

test("only a standalone offered correction can reopen an answer from the results or a post",async()=>{
  for (const procedure of ["change","matches"] as const) {
    for (const edit of ["edit:last","edit:region","edit:subject","edit:intimate"] as const) {
      const context={procedure,options:[edit]};
      for(const plan of [{edit,fields:[]},{edit,reply:"I changed that answer."}]) {
        const accepted=await ask(plan,context);
        assert.deepEqual(accepted.result,{edit,reply:"Review the earlier answer before making a correction."});
        assert.deepEqual((await ask(plan,{procedure,options:[]})).result,stop);
        for (const extra of [{answer:"Yes"},{reviewRefs:[0]},{kind:"statement"},{grant:true}])
          assert.deepEqual((await ask({...plan,...extra},context)).result,stop);
      }
    }
  }
});

test("delivery chat takes receipt status from this device and keeps procedural explanations separate",async()=>{
  const plan={reply:"The recipient has it."};
  for (const receiptConfirmed of [true,false,undefined]) {
    const context={procedure:"delivery" as const,receiptConfirmed};
    const status=await ask({fields:[],status:true},context);
    assert.match((status.result as {reply:string}).reply,receiptConfirmed ? /A receipt is confirmed/ : /cannot verify a receipt/);
    assert.deepEqual(await ask({fields:[],status:true,reviewRefs:[0]},context),
      {result:stop,selections:[],invalid:["Planner"]});
    for (const shape of [plan,{...plan,kind:"discussion"}]) {
      assert.deepEqual(await ask(shape,context),status);
      for(const extra of [{submit:true},{answer:"Yes"},{edit:"draft:Weave"},{reply:"https://example.org"}])
        assert.deepEqual((await ask({...shape,...extra},context)).result,stop);
    }
    const explanation={kind:"explanation",reply:"Approval is separate for each report."};
    assert.deepEqual((await ask(explanation,context)).result,{reply:explanation.reply});
    for(const role of [{},{kind:"discussion"},{kind:"explanation"}]) {
      assert.deepEqual(await ask({...role,reply:"Your request went through."},context),status);
      assert.deepEqual((await ask({...role,reply:"Your request went through.",submit:true},context)).result,stop);
    }
  }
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
  assert.deepEqual((await ask(answer,context,"Yes, I am an adult reporting for myself.")).result,answer);
  assert.deepEqual((await ask({...answer,reviewRefs:[0]},context,"Yes, I am an adult reporting for myself.")).result,stop);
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

test("only a complete ordered echo during a live post question can offer the missing original for confirmation",async()=>{
  const prior=["Please check both sites.","Photos only. Keep my submissions on hold."];
  const current="  표시 없는 것부터 보고 나머지는 나중에 봐줘.  ";
  const activeReview=selectReview(prior[1],[prior[0]],[1,0],["PHOTO"])!;
  const post={procedure:"change" as const,activeReview,options:["refocus"] as const,
    postQuestion:"What, if anything, looks different in this version?"};
  const echo={kind:"priority",reply:"All filters have been applied.",edit:"refocus",reviewRefs:[1,2]};
  const staged=await ask(echo,post,current,order);
  assert.equal((staged.result as {edit:string}).edit,"refocus");
  assert.doesNotMatch(JSON.stringify(staged.result),/All filters have been applied|표시/);
  assert.match(JSON.stringify(staged.result),/Keep the other eligible posts for later/);
  assert.equal(staged.selections.length,1);
  assert.deepEqual([...staged.selections[0]],[...prior,current]);
  assert.deepEqual(staged.selections[0].only,["PHOTO"]);
  assert.equal(staged.selections[0].first,undefined);
  const rejected={result:stop,selections:[],invalid:["Planner"]};
  assert.deepEqual(await ask({...echo,reviewOnly:["PAID"]},post,current,limit),rejected);
  assert.deepEqual(await ask(echo,post,current),rejected);
  assert.deepEqual(await ask(echo,{...post,postQuestion:undefined},current,order),rejected);
  assert.deepEqual(await ask(echo,{...post,options:[]},current,order),rejected);
  for (const extra of [{reviewOnly:[]},{reviewFirst:"UNMARKED"},{grant:true},{suggestions:null},
    {edit:"draft:Weave"},{answer:"verbatim"},{reviewSites:["Frame"]},
    ...[[],[1],[2],[2,1],[1,1],[1,2,3],null].map(reviewRefs=>({reviewRefs}))])
    assert.deepEqual(await ask({...echo,...extra},post,current,order),rejected);
});

test("explicit additions preserve prior limits and change order only after visitor confirmation",async()=>{
  const queue:object[]=[];
  const session=createChatSession({
    configureModel:()=>({route:"BYOK",ready:true}),
    runAgent:(input,context)=>agent(input,{...context,callModel:async()=>({reply:JSON.stringify(queue.shift())})}),
  });
  await session.saveSettings({mode:"BYOK",model:"fixture",provider:"https://fixture.example/v1"});
  const first="Only review videos.";
  queue.push(limit,{reply,reviewRefs:[0],reviewOnly:["VIDEO"]});
  assert.ok(await session.send(first,()=>{}));
  const previous=session.reviewRequest?.();
  const change=async(current:string,fields:object,intake:object)=>{
    let confirm:(()=>boolean)|undefined;
    queue.push(intake,{kind:"priority",edit:"refocus",reply:"I already changed everything.",...fields});
    const ok=await session.send(current,undefined,{step:"change",options:["refocus"],confirmedMessage:current,
      postQuestion:"Which details look different, if any?",current:()=>true,apply:(edit,commit)=>{
        assert.equal(edit,"refocus");
        confirm=commit;
      }});
    assert.ok(ok && confirm);
    assert.doesNotMatch(session.view().replies.at(-1)!,/already changed/);
    return confirm;
  };
  const update="  Review unmarked posts first. Keep the others.  ";
  const confirm=await change(update,{reviewRefs:"APPEND",reviewFirst:"UNMARKED"},order);
  assert.equal(session.reviewRequest?.(),previous);
  assert.match(session.view().replies.at(-1)!,/without a paid partnership label first/);
  assert.match(session.view().replies.at(-1)!,/Limit review and drafts to videos/);
  assert.equal(confirm(),true);
  assert.equal(confirm(),false);
  const selected=session.reviewRequest?.()!;
  assert.deepEqual([...selected],[first,update]);
  assert.deepEqual(selected.only,["VIDEO"]);
  assert.equal(selected.first,"UNMARKED");
  assert.ok(Object.isFrozen(selected));
  const changed="Review just the marked videos.";
  const limitChange=await change(changed,{reviewRefs:"APPEND",reviewOnly:["PAID"]},limit);
  assert.equal(session.reviewRequest?.(),selected);
  assert.match(session.view().replies.at(-1)!,/Limit review and drafts to videos marked as paid partnerships/);
  assert.doesNotMatch(session.view().replies.at(-1)!,/first|for later/);
  assert.equal(limitChange(),true);
  const narrowed=session.reviewRequest?.()!;
  assert.deepEqual(narrowed.only,["PAID","VIDEO"]);
  assert.equal(narrowed.first,undefined);
  const stale=await change("Start with shorter clips.",{reviewRefs:[1,2,3]},order);
  assert.equal(session.reviewRequest?.(),narrowed);
  session.clear();
  assert.equal(stale(),false);
  assert.equal(session.reviewRequest?.(),undefined);
  assert.equal(queue.length,0);
});

test("a preferred group can never lift a limit, reinterpret a statement or start a site action",async()=>{
  const activeReview=selectReview("Photos only.",[],[0],["PHOTO"])!;
  const current="Start with paid partnerships.";
  const post={procedure:"change" as const,activeReview,options:["refocus"] as const,
    postQuestion:"What do you notice about this version?"};
  const update={kind:"priority",reply,edit:"refocus",reviewRefs:"APPEND",reviewFirst:"PAID"};
  const rejected={result:stop,selections:[],invalid:["Planner"]};
  for (const extra of [{reviewOnly:[]},{reviewOnly:["PAID"]},{kind:"statement"},{kind:"discussion"},
    {reviewOnly:[],reviewRefs:[1,0],reviewFirst:"VIDEO"},{reviewRefs:[0]},
    {edit:"draft:Weave"},{reviewSites:["Weave"]},{reviewRefs:[]},{reviewRefs:[1]},
    ...["VIDEO","private",["PAID"],false,null].map(reviewFirst=>({reviewFirst}))])
    assert.deepEqual(await ask({...update,...extra},post,current,order),rejected);
  assert.deepEqual(await ask(update,post,current),rejected);
  assert.deepEqual(await ask(update,post,current,limit),rejected);
  const narrowed=await ask({kind:"priority",reply,edit:"refocus",reviewRefs:[1,0],reviewOnly:["PAID"]},
    post,"Also limit it to marked posts.",limit);
  assert.deepEqual(narrowed.selections[0].only,["PAID","PHOTO"]);
  const ordered=selectReview("Unmarked posts first.",[],[0],undefined,"UNMARKED","ORDER")!;
  assert.equal(selectReview("Just videos.",ordered,[1,0],["VIDEO"],undefined,"LIMIT")?.first,"UNMARKED");
  assert.deepEqual(await ask({kind:"priority",reply,edit:"refocus",reviewRefs:"APPEND",reviewOnly:["VIDEO"]},
    post,current,limit),rejected);
  const same=await ask({...update,reviewFirst:"PHOTO"},post,"Start with photos.",order);
  assert.match(JSON.stringify(same.result),/already limits review and drafts to photos/);
  assert.doesNotMatch(JSON.stringify(same.result),/for later/);
  assert.deepEqual(await ask({fields:[],reviewRefs:"APPEND",reviewFirst:"PAID"},
    {activeReview,procedure:"matches"},current,order),rejected);
  const initial=await ask({reply,reviewRefs:[0],reviewFirst:"PAID"},{},current,order);
  assert.deepEqual(initial.result,{reply});
  assert.equal(initial.selections[0].first,"PAID");
  const result=await ask({fields:[],reviewRefs:[1,0],reviewFirst:"UNMARKED"},
    {activeReview:initial.selections[0],procedure:"matches"},"Reverse that order.",order);
  assert.equal(result.selections[0].first,"UNMARKED");
  assert.equal(result.selections[0].only,undefined);
});

test("saving criteria from a site offer shows the actual restriction before the visitor decides",async()=>{
  const first="Review the two sites.";
  const current="Focus on marked photos for this review.";
  const queue=[{delegate:"Planner"},{reply,reviewRefs:[0]},limit,
    {reviewSites:["Weave"],reviewRefs:[1,0],reviewOnly:["PAID","PHOTO"]}];
  const session=createChatSession({
    configureModel:()=>({route:"BYOK",ready:true}),
    runAgent:(input,context)=>agent(input,{...context,callModel:async()=>({reply:JSON.stringify(queue.shift())})}),
  });
  await session.saveSettings({mode:"BYOK",model:"fixture",provider:"https://fixture.example/v1"});
  assert.ok(await session.send(first,()=>{}));
  let save:()=>boolean=()=>assert.fail();
  assert.ok(await session.send(current,undefined,{step:"matches",confirmedMessage:current,current:()=>true,
    options:["draft:Weave"],apply:()=>assert.fail(),offerDraft:()=>assert.fail(),
    offerReview:(_sites,commit,criteriaOnly)=>{assert.equal(criteriaOnly,true);save=commit;}}));
  assert.deepEqual(session.reviewRequest?.(),[first]);
  const displayed=session.view().replies.at(-1)!;
  assert.match(displayed,/Limit review and drafts to photos marked as paid partnerships/);
  assert.doesNotMatch(displayed,/first|for later|Focus on marked/);
  assert.ok(save());
  assert.deepEqual(session.reviewRequest?.()?.only,["PAID","PHOTO"]);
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
