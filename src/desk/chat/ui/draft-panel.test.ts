import assert from "node:assert/strict";
import test from "node:test";
import { Device } from "../../investigation/device.ts";
import { startInvestigation } from "../../investigation/investigation.ts";
import { createPublicLookup, siteOrigin } from "../../executor/public-lookup.ts";
import { createReadLedger, localLimits } from "../../executor/read-ledger.ts";
import { draftPanel } from "./draft-panel.ts";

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
  addEventListener(type: string, task: () => void) { if (type === "click") this.onclick = task; }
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

test("the draft panel asks about one eligible version, keeps other posts on hold and respects withdrawal", async t => {
  const root = new Control();
  const prior = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable:true, value:{
    createElement(tag: string) { const node = new Control(); node.tag = tag; return node; },
    querySelector(selector: string) { return selector === "#drafts" ? root : null; },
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
    type:"SYNTHETIC", types:["SYNTHETIC"], addresses:["11","12","13"].map(id => origin+"/PHOTO/"+id),
    statement:{id:"E",revision:1,targets:[],exceptions:["PHOTO/13"]} }, () => login, undefined, device);
  assert.ok("authorize" in desk);
  closeDesk = desk.close;
  const zero = {remote:0, depth:0, agent:0, parallel:0, seconds:0};
  const budget = {restored:false, chain:[], projected:zero,limits:{...zero,remote:10}};
  const clues = desk.authorize("SOCIAL",{scope:"TARGETS",lookup:true});
  assert.equal(clues.length,3);
  desk.request("FACE_PAST",{consented:true,direct:true,source:"SELF",material:"local"});
  for (const clue of clues) {
    const plan = desk.plan({...clue,type:"SYNTHETIC"},{...budget,projected:{...zero,remote:1}});
    assert.ok("purpose" in plan && plan.purpose === "PUBLIC" && plan.postId);
    const result = desk.receive(plan,{site:"SOCIAL",service:"PHOTO",postId:plan.postId,version:1,
      public:true,code:"MATCH",alias:"example"});
    assert.ok(result);
    await desk.match({kind:"FACE_PAST",candidateRef:result.candidate},budget);
  }
  const ledger = createReadLedger(localLimits());
  const reads = createPublicLookup(desk, {ledger,propose:async () => assert.fail("no model")});
  const panel = draftPanel(desk, reads, ledger, () => assert.fail("no submission"), new Map([["SOCIAL",login]]));
  closePanel = panel.close;
  const active = () => root.all().filter(node => node.dataset.target && node.querySelector("textarea"));
  panel.draw(false);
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
