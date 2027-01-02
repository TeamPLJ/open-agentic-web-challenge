import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import { Device } from "../../investigation/device.ts";
import { startInvestigation } from "../../investigation/investigation.ts";
import { createPublicLookup, siteOrigin } from "../../executor/public-lookup.ts";
import { createReadLedger, localLimits } from "../../executor/read-ledger.ts";
import { draftPanel } from "./draft-panel.ts";
import { reviewCycle } from "./lookup-panel.ts";
import { selectReview } from "../review-request.ts";
import type { ReviewRequest } from "../types.ts";

class Control {
  children: Control[] = [];
  dataset: Record<string,string> = {};
  isConnected = true;
  textContent = "";
  name = "";
  value = "";
  tag = "";
  onclick?: () => void;
  onsubmit?: (event: {preventDefault(): void}) => void;
  reviewFocus?: () => void;
  addEventListener(type: string, task: () => void) {
    if (type === "click") this.onclick = task;
    if (type === "review-focus") this.reviewFocus = task;
  }
  dispatchEvent(event: Event) { if(event.type==="review-focus") this.reviewFocus?.(); }
  setAttribute() {}
  append(...nodes: Control[]) { this.children.push(...nodes); }
  prepend(node: Control) { this.children.unshift(node); }
  replaceChildren(...nodes: Control[]) {
    for (const node of this.all().slice(1)) node.isConnected = false;
    this.children = nodes;
  }
  get childElementCount() { return this.children.length; }
  all(): Control[] { return [this, ...this.children.flatMap(child => child.all())]; }
  find(text: string) { return this.all().find(node => node.textContent === text); }
  querySelector(tags: string) { return this.all().find(node => tags.split(", ").includes(node.tag)); }
}

async function matchedPanel(t:TestContext,both=false,reviewRequest?:()=>ReviewRequest|undefined,onReview?:()=>void) {
  const root = new Control();
  const message = new Control();
  const prior = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable:true, value:{
    createElement(tag: string) { const node = new Control(); node.tag = tag; return node; },
    querySelector(selector: string) { return selector === "#drafts" ? root : selector==="#chat-message" ? message : null; },
  }});
  let closePanel: (() => void) | undefined;
  let closeDesk: (() => void) | undefined;
  t.after(() => {
    closePanel?.();
    closeDesk?.();
    if (prior) Object.defineProperty(globalThis, "document", prior);
    else Reflect.deleteProperty(globalThis, "document");
  });
  const origin = siteOrigin("SOCIAL");
  const login = { site:"SOCIAL" as const, caseId:"case", person:"person", tab:"T", session:"S",
    account:"U1", space:1, expires:Date.now()+60000, origin };
  const frame={...login, site:"VIDEO" as const, origin:siteOrigin("VIDEO")};
  // This tests the UI after comparison. The device and site results are simulated.
  const device = new Device({ FACE_PAST:{
    current:scope => ({scope, revision:1, expiresAt:login.expires,
      evaluation:{module:"FACE",modelVersion:"m1",ready:true},
      reference:{ref:"T1",source:"SELF",purpose:"FACE_PAST",released:true,allowed:true,consented:true,
        module:"FACE",modelVersion:"m1",installed:"m1",ready:true,faces:1,case_id:"0123456789abcdef",
        from_records:2,expires_in:60}}),
    compare:async () => ({verdict:"MATCH",basis:"face",performed:["face"]}),
    destroy() {},
  }});
  const desk = startInvestigation({ ...login, subject:"SELF_ADULT", region:"US", intimate:false,
    type:"SYNTHETIC", types:["SYNTHETIC"], addresses:both ? [origin+"/PHOTO/11",frame.origin+"/VIDEO/51"] : ["11","12","13"].map(id => origin+"/PHOTO/"+id),
    statement:{id:"E",revision:1,targets:[],exceptions:["PHOTO/13"]} }, site => site==="VIDEO" ? frame : login, undefined, device);
  assert.ok("authorize" in desk);
  closeDesk = desk.close;
  const zero = {remote:0, depth:0, agent:0, parallel:0, seconds:0};
  const budget = {restored:false, chain:[], projected:zero,limits:{...zero,remote:10}};
  const clues = desk.authorize("SOCIAL",{scope:"TARGETS",lookup:true});
  if(both) clues.push(...desk.authorize("VIDEO",{scope:"TARGETS",lookup:true}));
  assert.equal(clues.length,both?2:3);
  desk.request("FACE_PAST",{consented:true,direct:true,source:"SELF",material:"local"});
  for (const clue of clues) {
    const plan = desk.plan({...clue,type:"SYNTHETIC"},{...budget,projected:{...zero,remote:1}});
    assert.ok("purpose" in plan && plan.purpose === "PUBLIC" && plan.postId && plan.service);
    const result = desk.receive(plan,{site:plan.site,service:plan.service,postId:plan.postId,version:1,
      public:true,code:"MATCH",alias:"example"});
    assert.ok(result);
    await desk.match({kind:"FACE_PAST",candidateRef:result.candidate},budget);
  }
  const ledger = createReadLedger(localLimits());
  const reads = createPublicLookup(desk, {ledger,propose:async () => assert.fail("no model")});
  const sessions=new Map<"SOCIAL"|"VIDEO",typeof login|typeof frame>([["SOCIAL",login]]);
  if(both) sessions.set("VIDEO",frame);
  const panel = draftPanel(desk, reads, ledger, () => assert.fail("no submission"), sessions,
    reviewRequest?{reviewRequest,siteWindow:()=>null,issue:()=>assert.fail("no number")}:undefined,
    undefined,undefined,undefined,onReview,onReview ? {ready:()=>true,relate:async()=>assert.fail()} : undefined);
  closePanel = panel.close;
  const active = () => root.all().filter(node => node.dataset.target && node.querySelector("textarea"));
  panel.draw(false);
  return {root,desk,panel,active,ledger};
}

test("the draft panel asks about one eligible version, keeps other posts on hold and respects withdrawal", async t => {
  const {root,desk,panel,active,ledger}=await matchedPanel(t);
  assert.equal(active().length,0);
  root.find("Allow Weave preparation")!.onclick!();
  await panel.pending();
  assert.equal(active().length,1);
  const first = active()[0];
  assert.notEqual(first.dataset.target,"PHOTO/13");
  first.find("Leave on hold")!.onclick!();
  assert.equal(active().length,1);
  const second = active()[0];
  assert.notEqual(second.dataset.target,first.dataset.target);
  assert.notEqual(second.dataset.target,"PHOTO/13");
  assert.equal(second.querySelector("textarea")!.value,"");
  second.find("Leave on hold")!.onclick!();
  assert.equal(active().length,0);
  root.find("Review held posts")!.onclick!();
  assert.equal(active().length,1);
  const current = active()[0];
  current.querySelector("textarea")!.value = "A different face was inserted in the picture.";
  current.querySelector("form")!.onsubmit!({preventDefault() {}});
  await panel.pending();
  assert.equal(active().length,1);
  assert.notEqual(active()[0].dataset.target,current.dataset.target);
  assert.equal(active()[0].querySelector("textarea")!.value,"");
  assert.equal(root.find("Approve and send demo report"),undefined);
  desk.revoke("FACE_PAST");
  panel.draw(false);
  assert.equal(active().length,0);
  assert.equal(ledger.report().used.remote,0);
});

test("112 only an authorized AI thread can review a masked public bio during preparation", async t => {
  const root=new Control(), main=new Control();
  const prior=Object.getOwnPropertyDescriptor(globalThis,"document");
  Object.defineProperty(globalThis,"document",{configurable:true,value:{
    createElement(tag:string){const n=new Control(); n.tag=tag; return n;},
    querySelector(s:string){return s==="#drafts"?root:s==="main"?main:null;}
  }});
  t.after(()=>prior?Object.defineProperty(globalThis,"document",prior):Reflect.deleteProperty(globalThis,"document"));
  const origin=siteOrigin("SOCIAL");
  const login={site:"SOCIAL" as const,caseId:"case",person:"person",tab:"T",session:"S",
    account:"U1",space:1,expires:Date.now()+60000,origin};
  const desk=startInvestigation({caseId:"case",person:"person",subject:"SELF_ADULT",region:"US",intimate:false,
    type:"IMPERSONATION",types:["IMPERSONATION"],addresses:[origin+"/PHOTO/17"],
    statement:{id:"E",revision:1,identity:"Alex",targets:["PHOTO/17"],unauthorized:true,otherOperator:true}},()=>login);
  assert.ok("authorize" in desk);
  const [clue]=desk.authorize("SOCIAL",{scope:"TARGETS",lookup:true});
  const ledger=createReadLedger(localLimits());
  const reads=createPublicLookup(desk,{ledger,propose:async()=>assert.fail()});
  const sent:string[]=[];
  let permitted=false;
  main.dataset.thread="true";
  const panel=draftPanel(desk,reads,ledger,()=>assert.fail(),new Map([["SOCIAL",login]]),
    {siteWindow:()=>null,issue:()=>assert.fail(),draft:async()=>undefined},undefined,undefined,undefined,undefined,{
      ready:()=>true,canReviewBio:()=>permitted,relate:async()=>assert.fail(),
      bio:async profile=>{sent.push(profile);return true;}
    });
  t.after(()=>{panel.close();desk.close();});
  const label=panel.preparationChoice("SOCIAL",()=>true)!;
  assert.match(Array.from(label.children).join(" "),/kinds of evidence you confirmed for this post/);
  assert.match(Array.from(label.children).join(" "),/your category choice or, if you have not chosen one, an available AI suggestion/);
  const choice=label.children[0] as unknown as HTMLInputElement;
  choice.checked=true;
  choice.onchange!(new Event("change"));
  await panel.pending();
  const zero={depth:0,agent:0,remote:0,parallel:0,seconds:0};
  const plan=desk.plan({...clue,type:"IMPERSONATION"},{restored:false,chain:[],projected:{...zero,remote:1},limits:{...zero,remote:10}});
  assert.ok("purpose" in plan && plan.purpose==="PUBLIC");
  const row=desk.receive(plan,{site:"SOCIAL",service:"PHOTO",postId:"17",version:1,public:true,
    code:"MATCH",alias:"example",bio:"My name is Alex."})!;
  panel.prepareAllowed();await panel.pending();
  assert.deepEqual(sent,[]);
  permitted=true;
  main.dataset.thread="false";
  panel.prepareAllowed();await panel.pending();
  assert.deepEqual(sent,[]);
  main.dataset.thread="true";
  panel.prepareAllowed();await panel.pending();
  assert.deepEqual(sent,["my name is [identity]."]);
  assert.ok("qualified" in desk.evidence(row.candidate));
  panel.stop("SOCIAL");
  assert.deepEqual(desk.evidence(row.candidate),{state:"HOLD"});
});

for (const clear of [false,true]) test(clear ? "clearing an alteration retires an in-flight draft immediately" :
  "the panel shows the actual draft category and lets the visitor replace it with the earlier suggestion",async t=>{
  const root=new Control(), main=new Control();
  main.dataset.thread="true";
  const prior=Object.getOwnPropertyDescriptor(globalThis,"document");
  Object.defineProperty(globalThis,"document",{configurable:true,value:{
    createElement(tag:string){const n=new Control(); n.tag=tag; return n;},
    querySelector(s:string){return s==="#drafts"?root:s==="main"?main:null;}
  }});
  t.after(()=>prior?Object.defineProperty(globalThis,"document",prior):Reflect.deleteProperty(globalThis,"document"));
  const origin=siteOrigin("SOCIAL");
  const login={site:"SOCIAL" as const,caseId:"case",person:"person",tab:"T",session:"S",
    account:"U1",space:1,expires:Date.now()+60000,origin};
  const desk=startInvestigation({caseId:"case",person:"person",subject:"SELF_ADULT",region:"US",intimate:true,
    type:"NCII",types:["NCII","SYNTHETIC"],addresses:[origin+"/PHOTO/17"],
    statement:{id:"E",revision:1,targets:["PHOTO/17"],private:true,denied:true,ageAtCreation:"ADULT",
      change:"An alteration.",confirmedChange:"An alteration."}},()=>login);
  assert.ok("authorize" in desk);
  const [clue]=desk.authorize("SOCIAL",{scope:"TARGETS",lookup:true});
  const zero={depth:0,agent:0,remote:0,parallel:0,seconds:0};
  const plan=desk.plan({...clue,type:"NCII"},{restored:false,chain:[],projected:{...zero,remote:1},limits:{...zero,remote:10}});
  assert.ok("purpose" in plan && plan.purpose==="PUBLIC");
  assert.ok(desk.receive(plan,{site:"SOCIAL",service:"PHOTO",postId:"17",version:1,public:true,code:"MATCH",alias:"example"}));
  const ledger=createReadLedger(localLimits());
  const reads=createPublicLookup(desk,{ledger,propose:async()=>assert.fail()});
  // Completing a read and revoking its preview have independent listeners.
  reads.reportContext=async(_site,signal,read)=>read(signal,AbortSignal.any([signal]));
  const peer={closed:false,revoke(){},postMessage(raw:unknown,_origin:string,[port]:MessagePort[]){
    port.postMessage({...raw as object,type:"preview",account:"U1",session:"S",space:1,previewRef:"/preview/PHOTO/17/1"});
    port.close();
  }};
  const inputs:unknown[]=[];
  let begin!:()=>void, finish!:()=>void;
  const started=new Promise<void>(resolve=>{begin=resolve;});
  const release=new Promise<void>(resolve=>{finish=resolve;});
  const panel=draftPanel(desk,reads,ledger,()=>assert.fail("no submission"),new Map([["SOCIAL",login]]),{
    siteWindow:()=>peer,issue:()=>"Q"+inputs.length,suggest:()=>"SYNTHETIC",
    draft:async input=>{
      inputs.push([input.preferred,input.suggested]);
      if (clear && inputs.length===2) { begin(); await release; }
      return {category:input.preferred??"NCII",formId:"I1",request:"Please review the photo."};
    }
  });
  t.after(()=>{panel.close();desk.close();});
  const choice=panel.preparationChoice("SOCIAL",()=>true)!.children[0] as HTMLInputElement;
  choice.checked=true;
  choice.onchange!(new Event("change"));
  await panel.pending();
  const text=()=>root.all().map(node=>node.textContent).join(" ");
  assert.match(text(),/This draft uses NCII\./);
  assert.match(text(),/Form I1 · NCII · Request Q1/);
  assert.equal(root.find("Use NCII"),undefined);
  root.find("Use SYNTHETIC")!.onclick!();
  if (clear) {
    await started;
    try {
      const erase=root.find("Clear alteration")!;
      erase.onclick!();
      assert.ok(!erase.isConnected);
      assert.doesNotMatch(text(),/Request Q/);
    } finally { finish(); }
    await panel.pending();
    assert.doesNotMatch(text(),/Request Q|Approve and send demo report/);
    assert.equal(inputs.length,2);
    return;
  }
  await panel.pending();
  assert.match(text(),/This draft uses SYNTHETIC\./);
  assert.match(text(),/Form I1 · SYNTHETIC · Request Q2/);
  assert.doesNotMatch(text(),/Request Q1/);
  assert.deepEqual(inputs,[[undefined,"SYNTHETIC"],["SYNTHETIC",undefined]]);
});

test("correction filters questions across both sites without losing inventory or allowing an excluded answer",async t=>{
  let current=selectReview("Inspect photos only.",[],[0],["PHOTO"]);
  const {root,active,panel}=await matchedPanel(t,true,()=>current);
  for (const site of ["Weave","Frame"]) {
    root.find("Allow "+site+" preparation")!.onclick!();
    await panel.pending();
  }
  assert.deepEqual(active().map(node=>node.dataset.target),["PHOTO/11"]);
  const old=active()[0];
  current=selectReview("Actually, only videos.",current!,[0],["VIDEO"]);
  root.dispatchEvent(new Event("review-focus"));
  assert.equal(old.isConnected,false);
  assert.deepEqual(active().map(node=>node.dataset.target),["VIDEO/51"]);
  assert.deepEqual(root.all().filter(node=>node.dataset.target).map(node=>node.dataset.target).sort(),["PHOTO/11","VIDEO/51"]);
  assert.equal(root.find("Approve and send demo report"),undefined);
});

test("117 review-focus switches site questions while retaining both targets without submission",async t=>{
  const {root,active,panel,ledger}=await matchedPanel(t,true);
  for(const site of ["Weave","Frame"]) {
    root.find("Allow "+site+" preparation")!.onclick!();
    await panel.pending();
  }
  for(const site of ["SOCIAL","VIDEO","SOCIAL"]) {
    root.dataset.focusSite=site;
    root.dispatchEvent(new Event("review-focus"));
    assert.deepEqual(active().map(node=>node.dataset.site),[site]);
    assert.deepEqual(root.all().filter(node=>node.dataset.target).map(node=>node.dataset.target).sort(),["PHOTO/11","VIDEO/51"]);
    assert.equal(root.find("Approve and send demo report"),undefined);
  }
  assert.equal(ledger.report().used.remote,0);
});

test("site navigation preserves each current question or hold without repeating review",async t=>{
  const cycle=reviewCycle();
  const calls:string[]=[];
  let request=selectReview("Start with paid posts.",[],[0],undefined,"PAID","ORDER");
  const {root,active,panel,desk}=await matchedPanel(t,true,()=>request,()=>{
    const group=cycle.offer(panel.grouping());
    if(!group?.live()) return;
    const {service,ref}=group.facts[0];
    calls.push(service);
    assert.deepEqual(group.coverage.map(c=>c.service),[service]);
    const ask=service==="PHOTO";
    const grant=AbortSignal.any([desk.access(ask?"SOCIAL":"VIDEO")!.signal,...group.preparation]);
    assert.ok(group.apply(ask?ref:"",undefined,grant,[{choice:1,action:ask?"ASK":"CONTEXT"}],
      ask?"What looks different here, if anything?":undefined));
    cycle.complete(group,grant,ask?undefined:"Insufficient public context");
  });
  const focus=async (site:string)=>{
    root.dataset.focusSite=site;
    root.dispatchEvent(new Event("review-focus"));
    await new Promise<void>(resolve=>setImmediate(resolve));
  };
  for(const [site,name] of [["SOCIAL","Weave"],["VIDEO","Frame"]]){
    await focus(site);
    root.find("Allow "+name+" preparation")!.onclick!();
    await panel.pending();
  }
  for(const site of ["SOCIAL","VIDEO","SOCIAL","VIDEO"]) {
    await focus(site);
    if (site==="SOCIAL") {
      assert.deepEqual(active().map(node=>node.dataset.site),["SOCIAL"]);
      assert.ok(root.all().some(node=>node.textContent.includes("What looks different here, if anything?")));
    } else {
      assert.equal(active().length,0);
      assert.equal(cycle.reason(panel.grouping()!),"Insufficient public context");
    }
  }
  assert.deepEqual(calls,["PHOTO","VIDEO"]);
  request=selectReview("Videos only.",request!,[1,0],["VIDEO"],undefined,"LIMIT");
  await focus("VIDEO");
  await focus("SOCIAL");
  assert.equal(active().length,0);
  assert.equal(panel.grouping(),undefined);
  assert.deepEqual(calls,["PHOTO","VIDEO","VIDEO"]);
  await focus("VIDEO");
  const prior=panel.grouping()!;
  root.find("Withdraw Frame preparation")!.onclick!();
  assert.equal(prior.live(),false);
  root.find("Allow Frame preparation")!.onclick!();
  await panel.pending();
  assert.deepEqual(calls,["PHOTO","VIDEO","VIDEO","VIDEO"]);
  assert.equal(root.find("Approve and send demo report"),undefined);
});
