import assert from "node:assert/strict";
import test from "node:test";
import { privateProposal } from "./local-proposal.ts";

test("private proposals stay local, are bounded by the offered choices and never download a model", async () => {
  const controller = new AbortController();
  const run = (status:string, response:string) => privateProposal("region","private test",["Yes","No"],controller.signal,{
    availability:async()=>status,create:async()=>{ calls++;return {prompt:async()=>response,destroy:()=>{closed++;}}; },
  });
  let calls=0, closed=0;
  assert.equal(await run("downloadable",'{"choice":1}'),undefined);
  assert.equal(calls,0);
  assert.equal(await run("available",'{"choice":1}'),1);
  for (const response of ['{"choice":1,"grant":true}','{"choice":0,"choice":1}','{"choice":-1}','{"choice":2}',"Yes"])
    assert.equal(await run("available",response),undefined);
  assert.equal(closed,calls);
  controller.abort();
  assert.equal(await run("available",'{"choice":1}'),undefined);
});
