import assert from "node:assert/strict";
import { test } from "node:test";
import { issueGrant, type IssueInput, type Purpose } from "./issue-grant.ts";
import { discardGrant } from "./discard-grant.ts";
import { issueCancellationAuthority, cancellationFromDesk } from "../../platform/cancel/desk.ts";
import { solve as lookup } from "../../platform/status/index.ts";

const scope = { caseId:"C6", account:"U1", session:"S1", site:"VIDEO" as const,
  registration:"Z1", requestId:"QP1", receiptId:"RP1" };
const record = { site:"VIDEO", registration:"Z1", requestId:"QP1", receiptId:"RP1",
  code:"RESOLVED", enabled:true, revision:1 };
const status = lookup({ site:"VIDEO", requestId:"QP1", available:true, account:"U1", owner:"U1", record,
  currentRegistration:{ site:"VIDEO", owner:"U1", registration:"Z1", enabled:true } });
const goals = {lookup:["ACCOUNT","PUBLIC"],report:["REPORT"],fingerprint:["HASH"],pastFace:["FACE_PAST"],
  protect:["PROTECT"],notice:["NOTICE"],statusCheck:["STATUS"]} satisfies Record<string,Purpose[]>;
const all=Object.values(goals).flat();
const request = (goal:string): IssueInput => ({caseId:"C6",sites:["VIDEO"],account:"U1",session:"S1",
  grant:crypto.randomUUID(),purposes:all,consents:{[goal]:true},requestIds:goal==="statusCheck"?["QP1"]:[]});

test("no authority with an absent or blank grant number",()=>{
 for(const grant of [undefined,null,""," "," X ",7])
  assert.equal(issueGrant({...request("lookup"),grant:grant as string}).active,false);
});
for(const removed of [...Object.keys(goals),"cancel"]) test("withdraw only "+removed,()=>{
 const live=new Map<string,ReturnType<typeof issueGrant>>();
 for(const [goal,purposes] of Object.entries(goals)){
  const input=request(goal);
  assert.equal(issueGrant({...input,consents:{},active:true}).active,false);
  const grant=issueGrant(input);
  assert.deepEqual(grant.purposes,purposes);
  assert.ok(grant.active);
  live.set(goal,grant);
 }
 assert.equal(issueCancellationAuthority(scope,status,false,false),undefined);
 const cancel=issueCancellationAuthority(scope,status,true,false);
 assert.ok(cancel);
 assert.equal(new Set([...live.values()].map(g=>g.grant).concat(cancel.grant)).size,8);
 const snapshots=structuredClone(live);
 if(removed!=="cancel"){
  const issued=live.get(removed)!;
  const cleared=discardGrant({issued,derived:[1],answers:[2],approvals:[3],revoked:[]});
  assert.equal(cleared.issued.active,false);
  assert.equal(issueGrant({...request(removed),grant:issued.grant,revoked:cleared.revoked}).active,false);
  live.delete(removed);
  snapshots.delete(removed);
 }
 let calls=0;
 const prepare=()=>cancellationFromDesk(scope,status,cancel,removed!=="cancel",false,()=>{calls++;return "QC1"});
 prepare();
 assert.equal(calls,removed==="cancel"?0:1);
 assert.deepEqual(prepare(),{state:"STOP"});
 assert.deepEqual(live,snapshots);
});
