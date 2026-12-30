import assert from "node:assert/strict";
import {test} from "node:test";
import {bindIntake} from "./intake.ts";
import {startInvestigation} from "./investigation.ts";
import {Device, type DeviceModule} from "./device.ts";

const request = {caseId:"C",person:"P",purpose:"FACE_DISCOVERY",type:null,types:[],intimate:null,
  subject:"SELF_ADULT",region:"US",statement:{id:"s",revision:1,targets:[]}};
const ctx = {caseId:"C",person:"P",site:"VIDEO",origin:"https://video.example",tab:"tab",space:1,
  account:"A",session:"S",expires:Date.now()+60000};
const zero={depth:0,agent:0,remote:0,parallel:0,seconds:0};
const budget={remoteStep:true,restored:false,chain:[ctx.origin+"/VIDEO"],projected:{...zero,remote:1},limits:{...zero,remote:10,depth:5,agent:5}};
test("face-only intake requires explicit discovery scope, preserves unknown harm, never supplies a reason",()=>{
 const r=bindIntake(request);
 assert.ok("eligible" in r);
 assert.deepEqual(r.eligible.types,[]);
 assert.equal(r.eligible.type,null);
 for(const change of [{region:"OTHER"},{subject:"OTHER"},{purpose:"UNSUPPORTED"}])
  assert.deepEqual(bindIntake({...request,...change}),{state:"GUIDANCE",calls:0});
 for(const change of [{caseId:7},{caseId:" "},{purpose:undefined},{types:["NCII"]},{type:"NCII"},{types:undefined}])
  assert.deepEqual(bindIntake({...request,...change}),{state:"INVALID",calls:0});
});
for (const [count,scenario] of [[2,"withdraw"],[3,"version"],[2,"revoke"],[3,"end"],[3,"privacy"],[2,"identity"]] as const)
test("registration and separate site grants, MATCH stays on hold: "+count+" "+scenario,async t=>{
 let registrations=0;
 let ready=false;
 const module:DeviceModule={
  prepareFaces:async ()=>{registrations++;return ready=true},
  current:scope=>ready?{scope,revision:1,expiresAt:ctx.expires,evaluation:{ready:true,modelVersion:"v",module:"FACE"},
    reference:{allowed:true,consented:true,released:true,module:"FACE",ready:true,modelVersion:"v",installed:"v",
      source:"SELF",ref:"T1",purpose:"FACE_PAST",faces:1,case_id:"0123456789abcdef",from_records:count,expires_in:60}}:undefined,
  compare:async()=>({verdict:"MATCH",basis:"face",performed:["face"]}),destroy:()=>{ready=false}
 };
 t.mock.method(Device.prototype,"installed",()=>module);
 const d=startInvestigation(request,site=>site==="VIDEO"?ctx:{...ctx,site,origin:"https://social.example"});
 assert.ok("authorize" in d);
 t.after(()=>d.close());
 const page=()=>d.nextPage("VIDEO",10,budget);
 const consent={consented:true,source:"SELF",direct:true,material:"self"} as const;
 assert.equal(page(),undefined);
 d.authorize("VIDEO",{lookup:true,scope:"LIST",explore:true});
 assert.equal(page(),undefined);
 d.authorize("SOCIAL",{lookup:true,scope:"LIST",explore:true});
 d.request("FACE_PAST",{...consent,consented:false});
 assert.equal(page(),undefined);
 d.request("FACE_PAST",consent);
 assert.equal(await d.prepareFaces([new Uint8Array([1])]),false);
 assert.equal(page(),undefined);
 d.request("FACE_PAST",consent);
 assert.equal(registrations,0);
 assert.equal(await d.prepareFaces(Array.from({length:count},(_,i)=>new Uint8Array([i+1]))),true);
 assert.equal(registrations,1);
 const plan=page();assert.deepEqual(plan,{cursor:null,limit:10});
 const body={site:"VIDEO",code:"MATCH",posts:[{service:"VIDEO",postId:"51",version:1}],nextCursor:crypto.randomUUID()};
 const rows=d.receivePage("VIDEO",plan!,body);
 assert.ok(Array.isArray(rows) && rows.length===1);
 const local={restored:false,chain:[],projected:zero,limits:zero};
 assert.equal(await d.match({candidateRef:rows[0].candidate,kind:"FACE_PAST"},local),"MATCH");
 assert.equal(d.formSource(rows[0].candidate),undefined);
 assert.deepEqual(d.evidence(rows[0].candidate),{state:"HOLD"});
 const ref=rows[0].candidate;
 assert.equal(d.offerDiscoveryReview(),undefined);
 assert.equal(d.confirmPublication(rows[0],{site:"VIDEO",code:"MATCH",posts:[
  {service:"VIDEO",postId:"51",version:1,duration:36,alias:"acct51"}]}),true);
 assert.equal(d.formSource(ref),undefined);
 const offer=d.offerDiscoveryReview();assert.ok(offer);
 if(scenario==="privacy"){
  assert.ok(offer("NCII"));
  assert.deepEqual(d.evidence(ref,{private:true}),{state:"HOLD"});
  assert.deepEqual(d.evidence(ref,{private:true,denied:false}),{state:"HOLD"});
  for (const privacyPost of [undefined,{ref,version:2},{ref:"other",version:1}])
    assert.deepEqual(d.evidence(ref,{private:true,denied:true,privacyPost}),{state:"HOLD"});
  assert.ok("qualified" in d.evidence(ref,{private:true,denied:true,privacyPost:{ref,version:1}}));
  return;
 }
 if(scenario==="identity"){
  assert.equal(offer("IMPERSONATION",""),false);
  const plan2=d.nextPage("SOCIAL",10,{...budget,chain:["https://social.example/SOCIAL"]});
  assert.ok(plan2);
  const profile={service:"PHOTO",postId:"17",version:1};
  const result=d.receivePage("SOCIAL",plan2,{...body,site:"SOCIAL",posts:[profile]});
  assert.ok(Array.isArray(result)&&result.length);
  const candidateRef=result[0].candidate;
  assert.equal(await d.match({candidateRef,kind:"FACE_PAST"},local),"MATCH");
  assert.equal(d.confirmPublication(result[0],{site:"SOCIAL",code:"MATCH",...profile,alias:"acct17",bio:"I am Example Person"}),true);
  assert.equal(offer("SYNTHETIC"),false);
  const mixed=d.offerDiscoveryReview()!;
  assert.ok(mixed("IMPERSONATION","Example Person",mixed.targets.map(t=>t.startsWith("VIDEO/")?"SYNTHETIC":undefined)));
  assert.ok(d.formSource(ref)?.canDescribe);
  const life=new AbortController();
  assert.deepEqual(d.evidence(candidateRef,{operator:{ref:candidateRef,version:1}}),{state:"HOLD"});
  const review=d.reviewBio(candidateRef);
  assert.equal(review?.profile,"i am [identity]");
  review!.confirm(life.signal);
  assert.ok(d.formSource(candidateRef)?.askOperator);
  assert.deepEqual(d.evidence(candidateRef,{operator:{ref:candidateRef,version:2}}),{state:"HOLD"});
  assert.ok("qualified" in d.evidence(candidateRef,{operator:{ref:candidateRef,version:1}}));
  life.abort();
  assert.deepEqual(d.evidence(candidateRef,{operator:{ref:candidateRef,version:1}}),{state:"HOLD"});
  assert.deepEqual(d.evidence(ref,{operator:{ref,version:1}}),{state:"HOLD"});
  return;
 }
 if(scenario!=="withdraw") {
  assert.ok(offer("SYNTHETIC"));assert.equal(offer("SYNTHETIC"),false);
  assert.equal(d.eligibility()?.type,null);
  assert.ok(d.formSource(ref)?.canDescribe);
  assert.deepEqual(d.evidence(ref),{state:"HOLD"});
  const change="My face was pasted into a photo without my permission.";
  assert.deepEqual(d.evidence(ref,{forPost:{ref,version:1},change}),{state:"HOLD"});
  const proof=d.evidence(ref,{forPost:{ref,version:1},change,confirmedChange:change});
  assert.ok("qualified" in proof);
  assert.deepEqual(d.evidence(ref,{forPost:{ref,version:2},change:"A different face was pasted over mine."}),{state:"HOLD"});
 }
 if(scenario==="revoke"||scenario==="end"){
  if(scenario==="revoke")d.revoke("FACE_PAST");else d.close();
  assert.equal(d.formSource(ref),undefined);
  assert.equal(d.offerDiscoveryReview(),undefined);
  assert.deepEqual(d.evidence(ref,{forPost:{ref,version:1},change:"My face was added."}),{state:"HOLD"});
  return;
 }
 const late=page();assert.ok(late);
 assert.equal(d.formSource("missing"),undefined);
 assert.deepEqual(d.evidence("missing"),{state:"HOLD"});
 const social=()=>d.nextPage("SOCIAL",10,{...budget,chain:["https://social.example/SOCIAL"]});
 const first=social();assert.ok(first);
 const weave=d.receivePage("SOCIAL",first,{...body,site:"SOCIAL",posts:[{service:"PHOTO",postId:"17",version:1}]});
 assert.ok(Array.isArray(weave)&&weave.length===1);
 d.withdraw("VIDEO");
 assert.equal(offer("SYNTHETIC"),false);assert.equal(d.formSource(ref),undefined);
 assert.equal(d.receivePage("VIDEO",late,body),undefined);
 assert.equal(d.publicScope("VIDEO"),undefined);
 assert.equal(d.publicScope("SOCIAL"),"LIST");
 assert.equal(d.formSource(weave[0].candidate),undefined);
 assert.deepEqual(d.evidence(weave[0].candidate),{state:"HOLD"});
 const next=social();assert.ok(next);assert.equal(next.cursor,body.nextCursor);
 d.revoke("FACE_PAST");
 assert.equal(d.receivePage("SOCIAL",next,body),"UNKNOWN");
 assert.equal(social(),undefined);
 assert.equal(page(),undefined);
});
