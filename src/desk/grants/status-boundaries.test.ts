import { test } from "node:test";
import assert from "node:assert/strict";
import { issueGrant } from "./issue-grant.ts";
import { createStatusTab, runStatusRead, type StatusInput } from "../../runtime/read/read-status.ts";
import { planStatusCheck } from "../../runtime/recover/plan-status-check.ts";

const identity = {caseId:"C6",account:"U1",session:"S1"};
const pair={site:"VIDEO",requestId:"QV1"};
const issue=(requestId:string)=>issueGrant({...identity,sites:["VIDEO"],requestIds:[requestId],
  grant:crypto.randomUUID(),purposes:["STATUS"],consents:{statusCheck:true}});
const grant=issue(pair.requestId);
const base:StatusInput={...identity,restored:false,action:"report_status",args:{requestId:"QV1"},remaining:7,statusReads:2,
 site:"VIDEO",grantRecord:grant,spent:[],manifest:true,discovery:true,execute:true,bound:true,active:true,ready:true};
const stop={state:"STOP",calls:0};
for (const id of [" QV1","QV1 ","Q V1"]) test("reject malformed request number "+JSON.stringify(id),()=>{
 assert.equal(issue(id).active,false);
});
test("R11 refuses a padded request even if the provided copies agree",()=>{
 const next={...pair,requestId:" QV1"};
 assert.deepEqual(planStatusCheck({...next,...identity,requests:[next],newGrant:{...grant,requestIds:[next.requestId]},
  spent:[],login:true,fresh:true,retry:false,history:"UNKNOWN",sameTab:false,retries:0}),stop);
});
const invalid:Record<string,Partial<StatusInput>>={
 site:{site:"SOCIAL"},number:{args:{requestId:"QV2"}},otherCase:{caseId:"C7"},otherUser:{account:"U2"},
 otherSession:{session:"S2"},missing:{grantRecord:null},revoked:{grantRecord:{...grant,active:false}},
 mixedSites:{grantRecord:{...grant,sites:["VIDEO","SOCIAL"]}},mixedIds:{grantRecord:{...grant,requestIds:["QV1","QV2"]}},
 blankGrant:{grantRecord:{...grant,grant:" "}},padded:{grantRecord:{...grant,requestIds:[" QV1"]},args:{requestId:" QV1"}},
 spent:{spent:[grant.grant]},
};
for (const [name,change] of Object.entries(invalid))test("single STATUS rejects "+name+" without debit",async()=>{
 const tab=createStatusTab(2,[]);
 const calls:unknown[]=[];
 const io={callRemote:async(action:string,args:unknown)=>{calls.push([action,args]);return {ok:true}}};
 assert.deepEqual(await runStatusRead({...base,...change},io,tab),stop);
 assert.equal(tab.statusReads,2);
 assert.deepEqual(tab.spent,[]);
 assert.deepEqual(calls,[]);
 assert.equal((await runStatusRead(base,io,tab)).calls,1);
 assert.deepEqual(await runStatusRead(base,io,tab),stop);
 assert.equal(tab.statusReads,1);
 assert.deepEqual(tab.spent,[grant.grant]);
 assert.deepEqual(calls,[["report_status",{requestId:"QV1"}]]);
});
