import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createByokChat } from "../byok.ts";
import { publicAgent } from "../run-agent.ts";
import { createReadLedger, localLimits } from "../../executor/read-ledger.ts";
import { siteOrigin } from "../../executor/public-lookup.ts";
import { startInvestigation } from "../../investigation/investigation.ts";
import { currentSummary, publishResults } from "./conversation-results.ts";
import { guidedReplies } from "./guided-replies.ts";
import { exclusion } from "./lookup-command.ts";
import { lookupPanel, type Runtime } from "./lookup-panel.ts";

// Use the actual lookup run, site grant, question, model parser and session.
// The provider and DOM are local fixtures. Hold a single read open while typing.
class Control extends EventTarget {
  dataset: Record<string,string> = {};
  style = {};
  children: Control[] = [];
  hidden = false;
  disabled = false;
  isConnected = true;
  value = "";
  className = "";
  textContent = "";
  get ownerDocument() { return document; }
  querySelector(selector:string) { return this.children.find(c => "." + c.className === selector); }
  querySelectorAll() { return []; }
  setAttribute() {}
  toggleAttribute() {}
  hasAttribute() { return false; }
  before() {}
  append(...items:Control[]) { this.children.push(...items.filter(item=>item instanceof Control)); }
  replaceChildren(...items:Control[]) {
    for (const child of this.children) child.isConnected=false;
    this.children=[];
    this.append(...items);
  }
  child(name:string) {
    const child = new Control();
    child.className = name;
    this.append(child);
    return child;
  }
}

async function setup(t:TestContext) {
  const roots=new Map<string,Control>();
  function field(selector:string) {
    if (!roots.has(selector)) roots.set(selector,new Control());
    return roots.get(selector)!;
  }
  const globals = {
    document:{querySelector:field,createElement:()=>new Control()},
    MutationObserver:class {observe() {}}, HTMLButtonElement:Control, HTMLSelectElement:Control,
    HTMLInputElement:Control, requestAnimationFrame:()=>{},
  };
  for (const [key,value] of Object.entries(globals)) {
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>{if (old) Object.defineProperty(globalThis,key,old); else Reflect.deleteProperty(globalThis,key);});
  }
  field("main").dataset.thread="true";
  for (const id of ["#intake","#account-review","#exclusion-editor","#device-edit"]) field(id).hidden=true;
  const track=field("#local-reply").child("post-track");
  track.child("post-fill");
  track.child("post-scale");
  field("#local-reply").child("checked-count");
  const owner={caseId:"fixture",person:"person"};
  const login={...owner,site:"SOCIAL" as const,origin:siteOrigin("SOCIAL"),account:"U1",space:1,
    session:"session",tab:"tab",expires:Date.now()+60_000};
  const input={...owner,type:"NCII",types:["NCII"],subject:"SELF_ADULT",region:"US",
    intimate:true,addresses:[siteOrigin("SOCIAL")+"/PHOTO/17"]};
  const desk=startInvestigation(input,site=>site==="SOCIAL"?login:undefined);
  assert.ok("authorize" in desk);
  t.mock.method(desk,"eligibility",()=>undefined);
  let release!:()=>void;
  const delay=new Promise<void>(finish=>{release=finish;});
  const provider={choose:async()=>{await delay;return {action:"stop"};}} as unknown as Runtime["provider"];
  const ledger=createReadLedger(localLimits());
  const ui=lookupPanel(desk,new Map([["SOCIAL",{scope:"TARGETS",lookup:true}]]),()=>{},()=>assert.fail(),
    new Map([["SOCIAL",login]]),{provider,ledger,useProvider:true,ready:()=>true});
  const guide=guidedReplies(()=>true);
  const chat=createByokChat(publicAgent({start:"Intake",plannerInstructions:"Planner",delegate:()=>true,
    allowedPeers:()=>[],accepts:()=>false, publicOptions:()=>({supported:[],investigation:"lookup",status:"status"})}));
  await chat.save(chat.review("https://fixture.example/v1","fixture","TYPED"),"test-key");
  let update:()=>void;
  let plan:object;
  let calls=0;
  let updated=false;
  t.mock.method(globalThis,"fetch",async()=>{
    const planner=++calls%2===0;
    if (planner) { update(); guide.refresh(); updated=true; }
    const content=JSON.stringify(planner ? plan : {delegate:"Planner"});
    return Response.json({choices:[{message:{content}}]});
  });
  const work=ui.advance();
  const redraw=()=>{ui.refreshStatement();guide.refresh();};
  const count=(checked=1+currentSummary()!.checked,moreUnknown=false)=>publishResults(desk,{...desk.progress(ledger.budget()),
    coverage:[{site:"SOCIAL",checked,known:30,held:0,unchecked:30-checked,missing:0,moreUnknown,cursorRejected:false}]},true,false);
  const other=()=>{
    const next=startInvestigation({...input,caseId:"other"},()=>undefined);
    assert.ok("authorize" in next);
    publishResults(next,next.progress(ledger.budget()),true,false);
    t.after(()=>next.close());
  };
  const edit=()=>field("#intake").dispatchEvent(new Event("input"));
  const scope=()=>Object.assign(field('[name="face"]'),{checked:true});
  const exclude=()=>assert.ok(exclusion(field("#site-access") as unknown as HTMLElement,"Weave")?.());
  const pause=()=>field("#site-access").querySelector(".pause-investigation")!.dispatchEvent(new Event("click"));
  async function send(output:object, change:()=>void, expected:string|false) {
    plan=output;
    update=change;
    updated=false;
    guide.refresh();
    const message="fields" in output ? "How far along are you?" : "Can I leave this tab open?";
    field("#chat-message").value=message;
    const event=new Event("submit",{cancelable:true});
    field("#chat-form").dispatchEvent(event);
    const request=guide.procedure(event)!;
    assert.equal(request.step,"progress");
    assert.ok(request.current() && request.progressSummary?.()===request.result);
    request.accept=request.apply=()=>assert.fail("a retired turn cannot accept or apply a change");
    const before=chat.session.view().replies;
    const attempts=calls;
    const taken=await chat.session.send(message,undefined,request);
    assert.equal(calls-attempts,2);
    assert.ok(updated);
    assert.equal(request.current(),false);
    assert.equal(taken,expected!==false,JSON.stringify(output));
    assert.deepEqual(chat.session.view().replies,expected ? [...before,expected] : before);
    assert.equal(chat.session.reviewRequest?.(),undefined);
  }
  return {send,redraw,count,edit,scope,pause,exclude,other,withdraw:()=>desk.withdraw("SOCIAL"),close:async()=>{release();await work;ui.end();}};
}

const general={kind:"explanation",reply:"Yes, you can leave this tab open."};
test("a general explanation survives redraws and new totals only during the same authorized run",async t=>{
  const {send,redraw,count,edit,pause,close}=await setup(t);
  try {
    await send(general,redraw,general.reply);
    await send(general,count,general.reply);
    await send(general,()=>{redraw();redraw();count();},general.reply);
    for (const output of [
      {kind:"discussion",reply:general.reply},
      {fields:[],edit:"pause"},{fields:[],edit:"withdraw:Weave"},{reviewSites:["Weave"],reviewRefs:[0]},
      {...general,reviewRefs:[]},{...general,answer:"Yes"},{...general,edit:"edit:region"},
      {...general,reply:"Possible matches: 3."},{...general,reply:"I submitted a report."},
    ]) await send(output,redraw,false);
    await send(general,()=>{edit();redraw();},false);
    await send(general,pause,false);
  } finally { await close(); }
});

const totals={fields:["checked","possible","held"]};
test("a read-only progress question uses device counts and status at display time",async t=>{
  const {send,redraw,count,close}=await setup(t);
  try {
    count(7,true);
    await send({fields:["checked"],reasons:["LIST_PENDING"]},()=>count(9),false);
    await send(totals,()=>{redraw();count(12);},"Weave — Checked: 12 · Possible matches: 0 · On hold: 0.");
    await send({site:"Weave",fields:["checked"]},()=>count(14),"Weave — Checked: 14.");
    await send({fields:[],status:true},()=>count(17),"Weave — 13 unchecked.");
    const mixed={...totals,kind:"discussion",reply:"All the matches are on hold."};
    await send(mixed,()=>count(18),"Weave — Checked: 18 · Possible matches: 0 · On hold: 0.");
    for (const extra of [{reply:"Check again."},{kind:"discussion",reply:general.reply,edit:"pause"},
      {...mixed,answer:"Yes"},{...mixed,suggestions:[]},{...mixed,fields:[]},{...mixed,site:"Frame"},
      {edit:"pause"},{answer:"Yes"},{reviewRefs:[0]},{reviewSites:["Weave"]},{suggestions:[]},
      {site:"Frame"},{reasons:["NO_SESSION"]},{fields:["checked","checked"]}])
      await send({...totals,...extra},count,false);
  } finally { await close(); }
});

for (const change of ["withdraw","exclude","pause","edit","scope","other"] as const)
  test(change+" invalidates a pending progress query",async t=>{
    const fixture=await setup(t);
    try { await fixture.send(totals,fixture[change],false); } finally { await fixture.close(); }
    const second=await setup(t);
    try { await second.send({kind:"discussion",reply:general.reply,...totals},second[change],false); }
    finally { await second.close(); }
  });

for (const change of ["withdraw","exclude"] as const)
  test(change+" invalidates a pending general explanation",async t=>{
    const fixture=await setup(t);
    try { await fixture.send(general,fixture[change],false); } finally { await fixture.close(); }
  });
