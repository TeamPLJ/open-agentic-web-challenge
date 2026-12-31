import assert from "node:assert/strict";
import {connectFixture} from "./fixture-connect.mjs";
import {consultationTurn, initialPlan, modelStep, choose, editDevice} from "./consultation-browser.mjs";

// Only replace the model provider and the local comparison core. Keep both
// site grants, image tickets, user choices and the live report controls.
const core=`
import {Device} from "../desk/investigation/device.js";
import {faceAdapter} from "../desk/investigation/face-adapter.js";
export function approvedDevice(){
  let records=0; const expiresAt=Date.now()+90000;
  const core={
    approved:()=>({ready:true,faceValidation:true,installed:"v1",modelVersion:"v1"}),
    async loadModel(){},
    async createCase(){return {case_id:"0123456789abcdef",ttl_sec:120}},
    async intake(){return {accepted:true,faces:1,original_destroyed:true,record_id:String(++records)}},
    async makeRecord(){},
    faceStatus:()=>({case_id:"0123456789abcdef",from_records:2,expires_in:90,expiresAt}),
    async compareFaces(){return {verdict:"MATCH",basis:"face",performed:["face"],crossChecked:true}},
    destroy(){}
  };
  return new Device({FACE_PAST:faceAdapter(core,async(_,load)=>{
    for(const name of ["det","auraface","sface"])await load(name,new ArrayBuffer(1));
  })});
}`;
export async function checkTwoSiteReview(browser,sites) {
  const ctx=await browser.newContext({serviceWorkers:"block"});
  const p=await ctx.newPage();
  p.setDefaultTimeout(5000);
  const origins=Object.values(sites).map(s=>s.origin);
  const blocked=[],errors=[],tickets=new Set();
  let summaries=0;
  p.on("pageerror",e=>errors.push(e.message));
  await ctx.route("**/*",route=>{
    const r=route.request(),url=new URL(r.url());
    if(r.url()==="https://model.example/v1/chat/completions"){
      const headers={"access-control-allow-origin":sites.DESK.origin,"access-control-allow-headers":"authorization,content-type"};
      if(r.method()==="OPTIONS")return route.fulfill({headers,status:204});
      const {role,data}=consultationTurn(r.postDataJSON().messages);
      const answer=role==="Intake"?{delegate:"Planner"}:role==="Planner"?initialPlan(["SYNTHETIC"]):
        data.step==="matches"?(summaries++,{question:"region",actions:["Yes","No"]}):modelStep(data);
      return route.fulfill({headers,json:{choices:[{message:{content:JSON.stringify(answer)}}]}});
    }
    if(!origins.includes(url.origin)||r.headers().authorization||url.pathname==="/private/work/report"){
      blocked.push(url.pathname);return route.abort();
    }
    if(url.origin===sites.DESK.origin&&url.pathname==="/match/cores.js")
      return route.fulfill({contentType:"text/javascript",body:core});
    if(url.pathname==="/compare/ticket"&&r.method()==="POST")tickets.add(url.origin);
    return route.continue();
  });
  const click=name=>choose(p,name);
  try{
    await p.goto(sites.DESK.origin);
    await connectFixture(p);
    await p.fill("#chat-message","Someone changed my photos.");
    await p.press("#chat-message","Enter");
    for(const answer of ["Yes","Yes","Unsure"])await click(answer);
    await editDevice(p,"addresses",sites.SOCIAL.origin+"/PHOTO/14\n"+sites.VIDEO.origin+"/VIDEO/51");
    for(const answer of ["Both sites","Face photos","Review investigation","Connect Weave","Connect Frame"])await click(answer);
    await p.setInputFiles("#face-photos",[1,2].map(i=>({name:i+".jpg",mimeType:"image/jpeg",buffer:Buffer.from([i])})));
    await click("I consent to face comparison on connected sites");
    await p.locator("#local-choices [data-stage-retry]").waitFor({timeout:15000});
    assert.deepEqual(tickets,new Set([sites.SOCIAL.origin,sites.VIDEO.origin]));
    assert.equal(summaries,1);
    await click("Review possible matches");
    const results=p.locator("#conversation-results");
    const rows=await results.innerText();
    assert.match(rows,/Weave photo .* — Possible match/);
    assert.match(rows,/Frame video .* — Possible match/);
    await results.getByRole("button",{name:"Review both · Weave first",exact:true}).click();
    await click("Not now");
    await click("Continue review on Frame");
    await click("Not now");
    await click("Continue review on Weave");
    await p.locator('main[data-task="prepare-SOCIAL"]').waitFor();
    assert.equal(await p.locator("[data-prepare-site]:checked,.approve-report,article[data-request]").count(),0);
    assert.equal(summaries,1);
    assert.deepEqual(blocked,[]);
    assert.deepEqual(errors,[]);
    console.log("PASS two-site comparison, failed AI summary, deferred review and switch back. No draft or submission.");
  }catch(e){
    console.log("Review",await p.getAttribute("main","data-task"),await p.innerText("#local-question"),await p.innerText("#local-choices"),blocked,errors,tickets);
    throw e;
  }finally{await ctx.close();}
}
